import { settings } from "./workspace.ts";
export let heartbeat = 0;
export let cooldownUntil = 0;
export function beat() {
  heartbeat = Date.now();
}
export function setCooldown(until: number) {
  cooldownUntil = until;
}
import { auth, google } from "./auth.ts";
import { normalizeZone } from "../src/calendar.ts";
import { peers } from "./peers.ts";
import Fastify from "fastify";
import helmet from "@fastify/helmet";
import limit from "@fastify/rate-limit";
import assets from "@fastify/static";
import { resolve } from "node:path";
import { z } from "zod";
import { config, sql, UserError, type TrustProxy } from "./db.ts";
import {
  handle,
  type Info,
  type Rating,
  type Sub,
  type Problem,
} from "./cf.ts";
import { analyze, forensic, modes, recommend } from "./analytics.ts";
import { enqueue } from "./sync.ts";
const params = z.object({ h: handle });
const zoneSchema = z
  .string()
  .default("UTC")
  .transform((v) => normalizeZone(v) ?? "")
  .refine((v) => v.length > 0, "Unsupported timezone.");
const filters = z
  .object({
    zone: zoneSchema,
    until: z.iso.date().optional(),
    verdict: z.string().max(48).optional(),
    language: z.string().max(80).optional(),
    mode: z.string().max(40).optional(),
    since: z.iso.date().optional(),
    min: z.coerce.number().int().min(0).max(5000).default(0),
    q: z.string().max(80).default(""),
    page: z.coerce.number().int().positive().max(100000).default(1),
  })
  .refine((v) => !v.since || !v.until || v.since <= v.until);
async function status(h: string) {
  const [r] =
    await sql`select state,error,info,progress,updated,updated is null or updated<now()-interval '15 minutes' stale, greatest(0,ceil(extract(epoch from requested+interval '1 minute'-now())))::int cooldown from profiles where handle=${h}`;
  if (!r)
    return {
      state: "missing",
      progress: 0,
      stale: true,
      cooldown: 0,
      info: null,
      error: null,
      updated: null,
    };
  return {
    state: r.state as string,
    partial: !r.updated && r.progress > 0,
    coverage: "public API only",
    retryable: r.state === "failed" && !r.cooldown,
    error: r.error as string | null,
    info: r.info as Info | null,
    progress: Number(r.progress),
    updated: r.updated as string | null,
    stale: Boolean(r.stale || r.state === "failed"),
    cooldown: Number(r.cooldown),
  };
}
export type Status = Awaited<ReturnType<typeof status>>;
async function history(
  h: string,
  f = filters.parse({}),
  paged = false,
  contest?: number,
) {
  const data = await sql`select data from submissions where handle=${h}
 ${f.since ? sql`and (sent at time zone ${f.zone})::date>=${f.since}::date` : sql``}
 ${f.until ? sql`and (sent at time zone ${f.zone})::date<=${f.until}::date` : sql``}
 ${f.verdict ? sql`and coalesce(data->>'verdict','PENDING')=${f.verdict}` : sql``}
 ${f.language ? sql`and data->>'programmingLanguage'=${f.language}` : sql``}
 ${f.mode ? sql`and data->'author'->>'participantType'=${f.mode}` : sql``}
 ${f.min ? sql`and (data->'problem'->>'rating')::int >= ${f.min}` : sql``}
 ${contest ? sql`and (data->'problem'->>'contestId')::int=${contest}` : sql``}
 ${f.q ? sql`and strpos(lower(concat_ws(' ',data->'problem'->>'name',data->'problem'->>'tags',data->>'verdict',data->>'programmingLanguage',data->'problem'->>'contestId')),lower(${f.q}::text))>0` : sql``}
 order by sent desc,id desc ${paged ? sql`limit 51 offset ${(f.page - 1) * 50}` : sql``}`;
  return data.map((r) => r.data as Sub);
}
async function overview(h: string, f = filters.parse({})) {
  const s = await status(h);
  const rows = await history(h);
  const ratings = (
    await sql`select data from ratings where handle=${h} order by changed`
  ).map((r) => r.data as Rating);
  const events = [
    ...new Set(
      rows
        .filter((r) =>
          ["VIRTUAL", "CONTESTANT"].includes(r.author.participantType),
        )
        .flatMap((r) => (r.problem.contestId ? [r.problem.contestId] : [])),
    ),
  ];
  return {
    status: s,
    ratings,
    events,
    contestStats: contestStats(rows),
    stats: analyze(rows, s.info?.rating, undefined, f),
  };
}
export type Overview = Awaited<ReturnType<typeof overview>>;
export async function app(
  serve = false,
  provider = google(),
  trustProxy: TrustProxy = config.TRUST_PROXY,
) {
  const api = Fastify({
    logger: serve,
    logController: new Fastify.LogController({ disableRequestLogging: true }),
    bodyLimit: 4096,
    trustProxy,
  });
  await api.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        "img-src": ["'self'", "data:", "https://userpic.codeforces.org"],
        "upgrade-insecure-requests": null,
      },
    },
  });
  await api.register(limit, { max: 180, timeWindow: "1 minute" });
  api.setErrorHandler((e, req, reply) => {
    if (e instanceof UserError)
      return reply.code(e.statusCode).send({ error: e.message });
    const code =
      e instanceof z.ZodError
        ? 400
        : e instanceof Error && "statusCode" in e
          ? Number(e.statusCode)
          : 500;
    const unsupportedZone =
      e instanceof z.ZodError &&
      e.issues.some((i) => i.path.includes("zone"));
    reply.code(code).send({
      error:
        code === 413
          ? "Request too large. Reduce the amount of data and retry."
          : unsupportedZone
            ? "Unsupported timezone. Choose a standard IANA timezone."
            : code === 400 && req.url.startsWith("/api/private/")
              ? "Invalid account settings or training data. Check lengths and limits."
              : code === 400 && req.url.endsWith("/practice")
                ? "Check the practice settings and difficulty range."
                : code === 400
                  ? "Invalid handle or filter."
                  : code === 429
                    ? "Too many requests. Please wait."
                    : "Request failed. Try again later.",
    });
  });
  await api.register(async (scoped) => auth(scoped, provider));
  api.get("/api/health", async () => {
    const [queue] =
      await sql`select count(*)::int depth from profiles where state='queued'`;
    const now = Date.now();
    const inCooldown = cooldownUntil > now;
    const worker = !heartbeat
      ? "inactive"
      : now - heartbeat >= 90000
        ? "delayed"
        : inCooldown
          ? "cooldown"
          : "running";
    return {
      ok: true,
      queue: queue.depth,
      worker,
      ...(inCooldown
        ? { cooldownUntil: new Date(cooldownUntil).toISOString() }
        : {}),
    };
  });
  api.post(
    "/api/:h/sync",
    { config: { rateLimit: { max: 12, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const { h } = params.parse(req.params);
      const { force } = z
        .object({ force: z.literal("1").optional() })
        .parse(req.query);
      if (!(await enqueue(h, !!force)))
        return reply.code(429).send({ error: "Sync queue full. Retry later." });
      return reply.code(202).send(await status(h));
    },
  );
  api.get("/api/:h/status", async (req) => status(params.parse(req.params).h));
  api.get("/api/:h/overview", async (req) =>
    overview(params.parse(req.params).h, filters.parse(req.query)),
  );
  api.get(
    "/api/:h/peers",
    { config: { rateLimit: { max: 6, timeWindow: "1 minute" } } },
    async (req) =>
      peers(params.parse(req.params).h, filters.parse(req.query).zone),
  );
  api.get(
    "/api/:h/skills",
    async (req) =>
      (await overview(params.parse(req.params).h, filters.parse(req.query)))
        .stats.skills,
  );
  api.get("/api/:h/submissions", async (req) => {
    const rows = await history(
      params.parse(req.params).h,
      filters.parse(req.query),
      true,
    );
    return { rows: rows.slice(0, 50), more: rows.length > 50 };
  });
  api.get("/api/:h/contest/:id", async (req) => {
    const { h, id } = params
      .extend({ id: z.coerce.number().int().positive() })
      .parse(req.params);
    return forensic(await history(h, undefined, false, id));
  });
  api.get("/api/:h/compare/:other", async (req) => {
    const { h, other } = params.extend({ other: handle }).parse(req.params);
    const { zone } = filters.parse(req.query);
    const f = filters.parse({ zone });
    return Promise.all([overview(h, f), overview(other, f)]);
  });
  api.get(
    "/api/:h/practice",
    { config: { rateLimit: { max: 24, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const { h } = params.parse(req.params);
      const { mode } = z
        .object({ mode: z.enum(modes).default("Balanced") })
        .parse(req.query);
      const s = await status(h);
      if (s.state !== "complete")
        return reply.code(409).send({ error: "Wait for complete history." });
      const catalog = await sql`select data from problems where catalog`;
      return {
        catalog: catalog.length,
        items: recommend(
          await history(h),
          catalog.map((r) => r.data as Problem),
          s.info?.rating,
          mode,
        ),
      };
    },
  );
  api.post(
    "/api/:h/practice",
    {
      bodyLimit: 16384,
      config: { rateLimit: { max: 24, timeWindow: "1 minute" } },
    },
    async (req, reply) => {
      const { h } = params.parse(req.params);
      const { options, exposure, feedback } = z
        .object({
          options: settings,
          exposure: z.array(z.string().max(24)).max(200),
          feedback: z.number().min(-1).max(1),
        })
        .strict()
        .parse(req.body);
      const s = await status(h);
      if (s.state !== "complete")
        return reply.code(409).send({ error: "Wait for complete history." });
      const catalog = await sql`select data from problems where catalog`;
      return {
        catalog: catalog.length,
        items: recommend(
          await history(h),
          catalog.map((r) => r.data as Problem),
          s.info?.rating,
          options.mode,
          undefined,
          options,
          exposure,
          feedback,
        ),
      };
    },
  );
  api.get("/api/:h/acceptances", async (req) => {
    const { h } = params.parse(req.params);
    const rows =
      await sql`select problem,min(extract(epoch from sent))::float8 first,max(extract(epoch from sent))::float8 latest from submissions where handle=${h} and data->>'verdict'='OK' group by problem`;
    return Object.fromEntries(
      rows.map((r) => [
        JSON.parse(r.problem).join("/"),
        [r.first * 1000, r.latest * 1000],
      ]),
    );
  });
  if (serve) {
    await api.register(assets, { root: resolve("dist") });
    api.setNotFoundHandler((req, reply) =>
      req.url.startsWith("/api/") || req.method !== "GET"
        ? reply.code(404).send({ error: "Not found" })
        : reply.sendFile("index.html"),
    );
  }
  return api;
}

function contestStats(rows: Sub[]) {
  const grouped = new Map<number, Sub[]>();
  for (const r of rows) {
    const id = r.problem.contestId;
    if (!id || !["VIRTUAL", "CONTESTANT"].includes(r.author.participantType))
      continue;
    if (!grouped.has(id)) grouped.set(id, []);
    grouped.get(id)!.push(r);
  }
  return Object.fromEntries(
    [...grouped].map(([id, list]) => {
      const ac = list.filter((s) => s.verdict === "OK");
      const times = ac.flatMap((s) =>
        s.relativeTimeSeconds != null && s.relativeTimeSeconds < 2147483647
          ? [s.relativeTimeSeconds]
          : [],
      );
      return [
        id,
        {
          modes: [...new Set(list.map((s) => s.author.participantType))],
          solved: new Set(ac.map((s) => s.problem.index)).size,
          total: list.length,
          ok: ac.length,
          first: times.length ? Math.min(...times) : null,
        },
      ];
    }),
  );
}
