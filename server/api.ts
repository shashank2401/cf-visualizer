import {
  ExclusionBudgetError,
  MAX_PRACTICE_BYTES,
  feedbackProfileSchema,
  practiceExclusions,
  settings,
} from "./workspace.ts";
import { createHash } from "node:crypto";
import { BoundedCache } from "./cache.ts";
type Phase =
  "backoff" | "idle" | "running" | "waiting-lock" | "retrying" | "stalled";
let phase: Phase = "running";
export function setPhase(value: Phase) {
  phase = value;
}
function workerState(pending: boolean) {
  const now = Date.now();
  if (phase === "stalled" || phase === "retrying" || phase === "waiting-lock")
    return phase;
  if (cooldownUntil > now) return "cooldown";
  if (phase === "idle" && workerEnabled) return pending ? "stalled" : "idle";
  if (phase !== "running") return phase;
  if (!heartbeat) return "inactive";
  return now - heartbeat >= 90000 ? "delayed" : "running";
}
export let heartbeat = 0;
export let cooldownUntil = 0;
export let workerEnabled = false;
export function beat(now = Date.now()) {
  heartbeat = now;
}
export function setCooldown(until: number) {
  cooldownUntil = until;
}
export function setWorkerEnabled(enabled: boolean) {
  workerEnabled = enabled;
}
import { github } from "./github.ts";
import { auth, google } from "./auth.ts";
import { calendar, normalizeZone } from "../src/calendar.ts";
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
import { analyze, forensic, modes, recommendV2 } from "./analytics.ts";
import { enqueueResult } from "./sync.ts";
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
    page: z.coerce.number().int().positive().max(2000).default(1),
  })
  .refine((v) => !v.since || !v.until || v.since <= v.until);
export type Overview = {
  status: Status;
  ratings: Rating[];
  events: number[];
  contestStats: ReturnType<typeof contestStats>;
  stats: ReturnType<typeof analyze>;
};
export const OVERVIEW_CACHE_TTL_MS = 10 * 60_000;
const overviewCache = new BoundedCache<Overview>(
  80,
  8_000_000,
  OVERVIEW_CACHE_TTL_MS,
);
const peersCache = new BoundedCache<Awaited<ReturnType<typeof peers>>>(
  80,
  2_000_000,
  60_000,
);
let catalogSnapshot: {
  updated: string | null;
  checkedAt: number;
  items: Problem[];
} | null = null;
export function invalidateCatalogCache() {
  catalogSnapshot = null;
}
export function clearPublicCaches() {
  overviewCache.clear();
  peersCache.clear();
  catalogSnapshot = null;
}
async function cachedCatalog(): Promise<Problem[]> {
  const now = Date.now();
  if (catalogSnapshot && now - catalogSnapshot.checkedAt < 30_000)
    return catalogSnapshot.items;
  const [meta] = await sql`select updated from catalog_sync where singleton`;
  const stamp = meta?.updated ? new Date(meta.updated).toISOString() : null;
  if (catalogSnapshot && catalogSnapshot.updated === stamp) {
    catalogSnapshot.checkedAt = now;
    return catalogSnapshot.items;
  }
  const rows = await sql`select data from problems where catalog`;
  const items = rows.map((r) => r.data as Problem);
  catalogSnapshot = { updated: stamp, checkedAt: now, items };
  return items;
}
function clientKey(ip: string) {
  return "ip:" + createHash("sha256").update(ip).digest("hex").slice(0, 16);
}
async function status(h: string) {
  const [r] =
    await sql`select state,error,info,progress,updated,retry_count,next_retry_at,
    (select cooldown_until from upstream_state where cooldown_until>now()) deferred,
    updated is null or updated<now()-interval '15 minutes' stale, greatest(0,ceil(extract(epoch from requested+interval '1 minute'-now())))::int cooldown from profiles where handle=${h}`;
  if (!r)
    return {
      state: "missing",
      retryCount: 0,
      nextRetryAt: null,
      progress: 0,
      stale: true,
      cooldown: 0,
      info: null,
      error: null,
      updated: null,
    };
  const pending = r.state === "queued" || r.state === "syncing";
  const until = Math.max(cooldownUntil, r.deferred?.getTime() ?? 0);
  return {
    state: r.state as string,
    retryCount: Number(r.retry_count),
    nextRetryAt: (r.next_retry_at as Date | null)?.toISOString() ?? null,
    worker: pending ? workerState(true) : undefined,
    deferredUntil:
      pending && until > Date.now() ? new Date(until).toISOString() : null,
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
async function overview(h: string, f = filters.parse({})): Promise<Overview> {
  const s = await status(h);
  const stamp = s.updated ? new Date(s.updated).toISOString() : "";
  const today = calendar(f.zone)(Date.now() / 1000);
  const cacheKey = [
    h,
    s.state,
    stamp,
    s.progress,
    f.zone,
    today,
    f.since ?? "",
    f.until ?? "",
    f.min,
  ].join("|");
  const hit = overviewCache.get(cacheKey);
  if (hit) return { ...hit, status: s };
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
  const result: Overview = {
    status: s,
    ratings,
    events,
    contestStats: contestStats(rows),
    stats: analyze(rows, s.info?.rating, undefined, f),
  };
  if (s.state !== "missing") {
    const approxBytes = Buffer.byteLength(JSON.stringify(result));
    overviewCache.set(cacheKey, result, approxBytes);
  }
  return result;
}
export async function app(
  serve = false,
  provider = google(),
  trustProxy: TrustProxy = config.TRUST_PROXY,
  wake?: () => void,
  gh = github(),
) {
  const api = Fastify({
    logger: serve,
    logController: new Fastify.LogController({ disableRequestLogging: true }),
    bodyLimit: 4096,
    trustProxy,
  });
  const httpsOrigin = (process.env.APP_ORIGIN ?? "").startsWith("https://");
  await api.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        "img-src": ["'self'", "data:", "https://userpic.codeforces.org"],
        "upgrade-insecure-requests": httpsOrigin ? [] : null,
      },
    },
  });
  await api.register(limit, { max: 180, timeWindow: "1 minute" });
  // Bound simultaneous full-history reads without truncating user history.
  const expensive = new Set<import("fastify").FastifyRequest>();
  api.addHook("preHandler", async (req, reply) => {
    if (
      !/^\/api\/:h\/(overview|skills|practice|compare|contest|acceptances|peers)\b/.test(
        req.routeOptions.url ?? "",
      )
    )
      return;
    if (
      expensive.size >= 4 ||
      (process.env.NODE_ENV === "production" &&
        process.memoryUsage().rss > 400 * 1024 * 1024)
    )
      return reply
        .code(503)
        .send({ error: "Analytics capacity is busy. Retry shortly." });
    expensive.add(req);
    reply.raw.once("close", () => expensive.delete(req));
  });
  api.addHook("onResponse", async (req) => {
    expensive.delete(req);
  });
  api.setErrorHandler((e, req, reply) => {
    if (
      e instanceof Error &&
      "code" in e &&
      [
        "53100",
        "53200",
        "53300",
        "57P03",
        "ECONNREFUSED",
        "CONNECT_TIMEOUT",
      ].includes(String(e.code))
    )
      return reply
        .code(503)
        .send({ error: "Database unavailable or at capacity. Retry later." });
    if (e instanceof UserError)
      return reply.code(e.statusCode).send({ error: e.message });
    const code =
      e instanceof z.ZodError
        ? 400
        : e instanceof Error && "statusCode" in e
          ? Number(e.statusCode)
          : 500;
    const unsupportedZone =
      e instanceof z.ZodError && e.issues.some((i) => i.path.includes("zone"));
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
  await api.register(async (scoped) => auth(scoped, provider, gh));
  api.get("/api/live", { config: { rateLimit: false } }, async () => ({
    live: true,
  }));
  api.get("/api/health", async (_, reply) => {
    let depth: number, pending: boolean, nextRetryAt: Date | null;
    try {
      const [queue] =
        await sql`select count(*) filter(where state='queued')::int depth, count(*)>0 pending, min(next_retry_at) next from profiles where state in ('queued','syncing')`;
      depth = queue.depth;
      pending = queue.pending;
      nextRetryAt = queue.next;
    } catch {
      return reply.code(503).send({
        ok: false,
        db: "down",
        live: true,
        ready: false,
        workerEnabled,
        queue: null,
        worker: workerState(false),
      });
    }
    const worker = workerState(pending);
    const cooldownField =
      worker === "cooldown"
        ? { cooldownUntil: new Date(cooldownUntil).toISOString() }
        : {};
    const ready =
      worker === "backoff" ||
      worker === "idle" ||
      worker === "running" ||
      worker === "cooldown" ||
      (!workerEnabled && worker === "inactive");
    const payload = {
      ok: ready,
      db: "ok",
      live: true,
      ready,
      workerEnabled,
      queue: depth,
      nextRetryAt,
      worker,
      ...cooldownField,
    };
    return reply.code(ready ? 200 : 503).send(payload);
  });
  api.post(
    "/api/:h/sync",
    { config: { rateLimit: { max: 12, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const { h } = params.parse(req.params);
      const { force } = z
        .object({ force: z.literal("1").optional() })
        .parse(req.query);
      const outcome = await enqueueResult(h, !!force, clientKey(req.ip));
      if (!outcome.ok)
        return reply.code(429).send({
          error:
            outcome.reason === "client_limit"
              ? "Too many profiles queued from your connection. Wait for one to finish."
              : "Sync queue full. Retry later.",
        });
      // Wake immediately after commit, even if the subsequent status read fails.
      if (!outcome.delayed || phase !== "backoff") wake?.();
      return reply.code(202).send(await status(h));
    },
  );
  api.get("/api/:h/status", async (req) => {
    const s = await status(params.parse(req.params).h);
    if (
      (s.state === "queued" || s.state === "syncing") &&
      (!s.nextRetryAt || s.worker !== "backoff")
    )
      wake?.();
    return s;
  });
  api.get("/api/:h/overview", async (req) =>
    overview(params.parse(req.params).h, filters.parse(req.query)),
  );
  api.get(
    "/api/:h/peers",
    { config: { rateLimit: { max: 12, timeWindow: "1 minute" } } },
    async (req) => {
      const h = params.parse(req.params).h;
      const zone = filters.parse(req.query).zone;
      const s = await status(h);
      const key = [
        h,
        zone,
        s.updated ? new Date(s.updated).toISOString() : "",
      ].join("|");
      const hit = peersCache.get(key);
      if (hit) return hit;
      const res = await peers(h, zone);
      peersCache.set(key, res, Buffer.byteLength(JSON.stringify(res)));
      return res;
    },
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
      const catalog = await cachedCatalog();
      if (catalog.some((p) => p.type === undefined && p.rating != null)) {
        wake?.();
      }
      return recommendV2(await history(h), catalog, s.info?.rating, mode);
    },
  );
  api.post(
    "/api/:h/practice",
    {
      bodyLimit: MAX_PRACTICE_BYTES,
      config: { rateLimit: { max: 24, timeWindow: "1 minute" } },
    },
    async (req, reply) => {
      const { h } = params.parse(req.params);
      reply.header("Cache-Control", "private, no-store");
      const {
        options,
        exposure,
        feedback,
        feedbackProfile,
        exclusions,
        includeInteractive,
      } = z
        .object({
          options: settings,
          exposure: z.array(z.string().max(24)).max(200).optional(),
          feedback: z.number().finite().min(-1).max(1).optional(),
          feedbackProfile: feedbackProfileSchema.optional(),
          exclusions: practiceExclusions.optional(),
          includeInteractive: z.boolean().optional(),
        })
        .strict()
        .parse(req.body);
      const s = await status(h);
      if (s.state !== "complete")
        return reply.code(409).send({ error: "Wait for complete history." });
      const catalog = await cachedCatalog();
      if (catalog.some((p) => p.type === undefined && p.rating != null)) {
        wake?.();
      }
      try {
        return recommendV2(
          await history(h),
          catalog,
          s.info?.rating,
          options.mode,
          undefined,
          {
            options,
            exposure,
            feedback,
            feedbackProfile,
            exclusions,
            includeInteractive,
          },
        );
      } catch (e) {
        if (e instanceof ExclusionBudgetError) {
          throw new UserError(e.statusCode, e.message);
        }
        throw e;
      }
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
