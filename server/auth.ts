import { github, githubIssuer, githubCallback } from "./github.ts";
import * as oidc from "openid-client";
import cookie from "@fastify/cookie";
import { createHash, randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { Readable } from "node:stream";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { sql, UserError } from "./db.ts";
import { handle } from "./cf.ts";
import { normalizeZone } from "../src/calendar.ts";
import {
  ActiveSessionConflictError,
  MAX_REVIEWS,
  SessionLifecycleError,
  WorkspaceLimitError,
  assertSessionLifecycle,
  documentSchemaVersion,
  workspace,
  mergeGuest,
  v2WritesEnabled,
  type Workspace,
} from "./workspace.ts";
export const MAX_WORKSPACES_PER_ACCOUNT = 25;
export const MAX_WORKSPACE_BYTES = 1_000_000;
export const MAX_ACCOUNT_STORAGE_BYTES = 5_000_000;
export const MAX_EXPORT_BYTES = 6_000_000;
const zoneSchema = z
  .string()
  .transform((v) => normalizeZone(v) ?? "")
  .refine((v) => v.length > 0, "Unsupported timezone.");
const issuer = "https://accounts.google.com";
const origin = process.env.APP_ORIGIN ?? "http://localhost:3001";
const secure = origin.startsWith("https://");
const callback = "/api/auth/callback";
const token = () => randomBytes(32).toString("base64url");
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const sid = secure ? "__Host-cfi" : "cfi";
const flow = secure ? "__Host-flow" : "flow";
const options = { path: "/", secure, httpOnly: true, sameSite: "lax" } as const;
const policy = { config: { rateLimit: { max: 12, timeWindow: "1 minute" } } };
const writePolicy = {
  config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
};
const strictPolicy = {
  config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
};
function validateOrigin() {
  if (!process.env.APP_ORIGIN && process.env.NODE_ENV === "production")
    throw Error("APP_ORIGIN required");
  if (
    new URL(origin).origin !== origin ||
    (!secure &&
      (process.env.NODE_ENV === "production" ||
        !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)))
  )
    throw Error("Invalid APP_ORIGIN");
}
async function finishLogin(
  req: FastifyRequest,
  reply: FastifyReply,
  issuer: string,
  subject: string,
) {
  const fresh = token();
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${subject}))`;
    let [identity] =
      await tx`select account from identities where issuer=${issuer} and subject=${subject}`;
    if (!identity) {
      const [created] =
        await tx`insert into accounts default values returning id`;
      [identity] =
        await tx`insert into identities values(${issuer},${subject},${created.id}) returning account`;
    }
    await tx`delete from sessions where digest=${digest(req)}`;
    await tx`insert into sessions(digest,account,csrf) values(${hash(fresh)},${identity.account},${token()})`;
  });
  return reply
    .setCookie(sid, fresh, { ...options, maxAge: 14 * 86400 })
    .redirect("/?account=1");
}
export function google(
  id = process.env.GOOGLE_CLIENT_ID,
  secret = process.env.GOOGLE_CLIENT_SECRET,
) {
  if (!id || !secret) return;
  validateOrigin();
  const config = new oidc.Configuration(
    {
      issuer,
      authorization_endpoint: issuer + "/o/oauth2/v2/auth",
      token_endpoint: "https://oauth2.googleapis.com/token",
      jwks_uri: "https://www.googleapis.com/oauth2/v3/certs",
    },
    id,
    { client_secret: secret, id_token_signed_response_alg: "RS256" },
    oidc.ClientSecretPost(secret),
  );
  oidc.enableNonRepudiationChecks(config);
  return config;
}
export type Account = {
  preferred: string | null;
  trainingHandle: string | null;
  trainingVersion: number;
  zone: string;
  csrf: string;
};
function digest(req: FastifyRequest) {
  return hash(req.cookies[sid] ?? "");
}
async function session(req: FastifyRequest) {
  if (!req.cookies[sid]) return;
  const [row] =
    await sql`select account,preferred,training_handle,training_version,zone,csrf from sessions join accounts on accounts.id=account where digest=${digest(req)} and expires>now()`;
  if (!row) return undefined;
  return {
    account: row.account as string,
    preferred: row.preferred as string | null,
    trainingHandle: row.training_handle as string | null,
    trainingVersion: row.training_version as number,
    zone: normalizeZone(row.zone as string) ?? "UTC",
    csrf: row.csrf as string,
  };
}
const profileKey = z.object({ h: handle });
export async function auth(
  api: FastifyInstance,
  provider = google(),
  gh = github(),
) {
  if (gh) validateOrigin();
  await api.register(cookie);
  api.addHook("onRequest", async (req, reply) => {
    if (req.url.startsWith("/api/auth/") || req.url.startsWith("/api/private/"))
      reply
        .header("Cache-Control", "private, no-store")
        .header("Referrer-Policy", "no-referrer");
  });
  api.get("/api/auth/session", async (req) => {
    const user = await session(req);
    return {
      enabled: !!provider || !!gh,
      google: !!provider,
      github: !!gh,
      workspaceSchema: {
        readerVersion: 2 as const,
        writerVersion: v2WritesEnabled() ? (2 as const) : (1 as const),
      },
      user: user
        ? {
            preferred: user.preferred,
            trainingHandle: user.trainingHandle,
            trainingVersion: user.trainingVersion,
            zone: user.zone,
            csrf: user.csrf,
          }
        : null,
    };
  });
  api.get("/api/auth/github", policy, async (_, reply) => {
    if (!gh)
      return reply.code(503).send({ error: "GitHub sign-in is unavailable." });
    const browser = token(),
      verifier = oidc.randomPKCECodeVerifier(),
      state = oidc.randomState();
    await sql`delete from signins where expires<=now()`;
    await sql`delete from sessions where expires<=now()`;
    // Bind the browser secret to this provider without changing the signins schema.
    await sql`insert into signins(digest,state,nonce,verifier) values(${hash("github:" + browser)},${state},${token()},${verifier})`;
    const query = new URLSearchParams({
      client_id: gh.id,
      redirect_uri: origin + githubCallback,
      state,
      scope: "",
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
    });
    return reply
      .setCookie(flow, browser, { ...options, maxAge: 600 })
      .redirect(githubIssuer + "/login/oauth/authorize?" + query);
  });
  api.get(githubCallback, policy, async (req, reply) => {
    reply.clearCookie(flow, options);
    const fail = () => reply.redirect("/?signin=failed");
    if (!gh || !req.cookies[flow]) return fail();
    try {
      const [row] =
        await sql`delete from signins where digest=${hash("github:" + req.cookies[flow])} and expires>now() returning *`;
      const url = new URL(req.url, origin);
      const q = url.searchParams;
      if (
        !row ||
        url.origin !== origin ||
        url.pathname !== githubCallback ||
        q.has("error") ||
        q.getAll("state").length !== 1 ||
        q.get("state") !== row.state ||
        q.getAll("code").length !== 1 ||
        !q.get("code")
      )
        return fail();
      const subject = await gh.subject(
        q.get("code")!,
        row.verifier,
        origin + githubCallback,
      );
      return await finishLogin(req, reply, githubIssuer, subject);
    } catch {
      return fail();
    }
  });
  api.get("/api/auth/google", policy, async (_, reply) => {
    if (!provider)
      return reply.code(503).send({ error: "Google sign-in is unavailable." });
    const browser = token(),
      verifier = oidc.randomPKCECodeVerifier(),
      state = oidc.randomState(),
      nonce = oidc.randomNonce();
    await sql`delete from signins where expires<=now()`;
    await sql`delete from sessions where expires<=now()`;
    await sql`insert into signins(digest,state,nonce,verifier) values(${hash(browser)},${state},${nonce},${verifier})`;
    const url = oidc.buildAuthorizationUrl(provider, {
      redirect_uri: origin + callback,
      scope: "openid email profile",
      response_type: "code",
      state,
      nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
    });
    return reply
      .setCookie(flow, browser, { ...options, maxAge: 600 })
      .redirect(url.href);
  });
  api.get(callback, policy, async (req, reply) => {
    reply.clearCookie(flow, options);
    const fail = () => reply.redirect("/?signin=failed");
    if (!provider || !req.cookies[flow]) return fail();
    try {
      const [row] =
        await sql`delete from signins where digest=${hash(req.cookies[flow])} and expires>now() returning *`;
      if (!row) return fail();
      const url = new URL(req.url, origin);
      if (url.origin !== origin || url.pathname !== callback) return fail();
      const tokens = await oidc.authorizationCodeGrant(provider, url, {
        pkceCodeVerifier: row.verifier,
        expectedState: row.state,
        expectedNonce: row.nonce,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      if (
        !claims?.sub ||
        claims.iss !== issuer ||
        claims.email_verified !== true ||
        (claims.azp && claims.azp !== provider.clientMetadata().client_id)
      )
        return fail();
      return await finishLogin(req, reply, issuer, claims.sub);
    } catch {
      return fail();
    }
  });
  await api.register(
    async (privateApi) => {
      const users = new WeakMap<FastifyRequest, string>();
      privateApi.addHook("onRequest", async (req, reply) => {
        const who = await session(req);
        if (!who) return reply.code(401).send({ error: "Sign in again." });
        if (
          (req.headers["x-csrf"] !== undefined &&
            req.headers["x-csrf"] !== who.csrf) ||
          (req.method !== "GET" &&
            (req.headers.origin !== origin ||
              req.headers["x-csrf"] !== who.csrf))
        )
          return reply
            .code(403)
            .send({ error: "Session changed. Reload before saving." });
        users.set(req, who.account);
      });
      const owner = (req: FastifyRequest) => users.get(req)!;
      privateApi.post("/logout", strictPolicy, async (req, reply) => {
        await sql`delete from sessions where digest=${digest(req)}`;
        return reply.clearCookie(sid, options).send({ ok: true });
      });
      privateApi.post("/revoke", strictPolicy, async (req, reply) => {
        await sql`delete from sessions where account=${owner(req)}`;
        return reply.clearCookie(sid, options).send({ ok: true });
      });
      privateApi.put("/settings", strictPolicy, async (req) => {
        const body = z
          .object({ preferred: handle.nullable(), zone: zoneSchema })
          .strict()
          .parse(req.body);
        await sql`update accounts set preferred=${body.preferred},zone=${body.zone} where id=${owner(req)}`;
        return { ok: true };
      });
      privateApi.put("/training-handle", strictPolicy, async (req) => {
        const choice = z
          .object({ handle, version: z.int().nonnegative() })
          .strict()
          .parse(req.body);
        const [changed] =
          await sql`update accounts set training_handle=${choice.handle},
          training_version=training_version+1
          where id=${owner(req)} and training_version=${choice.version}
          returning training_handle as "trainingHandle", training_version as "trainingVersion"`;
        if (!changed)
          throw new UserError(
            409,
            "Training handle changed. Reload before switching.",
          );
        return changed;
      });
      privateApi.get("/workspaces", strictPolicy, async (req) => ({
        workspaces: await sql`select handle,updated,
          jsonb_array_length(document->'sessions') as sessions,
          jsonb_array_length(jsonb_path_query_array(document, '$.sessions[*] ? (@.state == "Active")')) as active,
          (select count(*)::int from jsonb_object_keys(document->'notes')) as notes
          from workspaces where account=${owner(req)} order by updated desc,handle`,
      }));
      privateApi.get("/export", strictPolicy, async (req, reply) => {
        const accountId = owner(req);
        const reserved = await sql.reserve();
        let released = false;
        const finish = async () => {
          if (released) return;
          released = true;
          await reserved`rollback`.catch(() => {});
          reserved.release();
        };
        try {
          await reserved`begin transaction isolation level repeatable read read only`;
          const [acct] =
            await reserved`select preferred,training_handle,zone,created,(select coalesce(sum(octet_length(document::text)),0)::bigint from workspaces where account=accounts.id) bytes,(select coalesce(sum(octet_length(handle)+96),0)::bigint from workspaces where account=accounts.id) overhead from accounts where id=${accountId}`;
          if (!acct) {
            await finish();
            return reply.code(404).send({ error: "Account not found." });
          }
          const header = JSON.stringify({
            preferred: acct.preferred,
            trainingHandle: acct.training_handle,
            zone: normalizeZone(acct.zone as string) ?? "UTC",
            created: acct.created,
          });
          const estimatedMaxBytes =
            Buffer.byteLength(header) +
            32 +
            Number(acct.bytes) +
            Number(acct.overhead);
          if (estimatedMaxBytes > MAX_EXPORT_BYTES) {
            await finish();
            throw new UserError(
              413,
              "Account export exceeds size limit. Remove unused workspaces before exporting.",
            );
          }
          const stream = Readable.from(
            (async function* () {
              try {
                yield header.slice(0, -1) + ',"workspaces":[';
                let first = true;
                let emitted = Buffer.byteLength(header) + 16;
                const cursor =
                  reserved`select handle,document,updated from workspaces where account=${accountId} order by handle`.cursor(
                    5,
                  );
                for await (const batch of cursor) {
                  for (const row of batch) {
                    const entry = JSON.stringify({
                      handle: row.handle,
                      data: row.document,
                      updated: row.updated,
                    });
                    emitted += Buffer.byteLength(entry) + 1;
                    if (emitted > MAX_EXPORT_BYTES)
                      throw new Error("Export size limit exceeded");
                    yield (first ? "" : ",") + entry;
                    first = false;
                  }
                }
                yield "]}";
              } finally {
                await finish();
              }
            })(),
          );
          return reply
            .type("application/json; charset=utf-8")
            .header(
              "Content-Disposition",
              'attachment; filename="cf-intelligence.json"',
            )
            .send(stream);
        } catch (e) {
          await finish();
          throw e;
        }
      });
      privateApi.delete("/account", strictPolicy, async (req, reply) => {
        z.object({ confirm: z.literal("DELETE") })
          .strict()
          .parse(req.body);
        await sql`delete from accounts where id=${owner(req)}`;
        return reply.clearCookie(sid, options).send({ ok: true });
      });
      // Keep pre-confirmation legacy document access compatible. Once selected,
      // fence other handles and reject stale M4 tabs, including A → B → A.
      function checkTraining(
        req: FastifyRequest,
        h: string,
        row: { training_handle?: unknown; training_version?: unknown },
      ) {
        const version = req.headers["x-training-version"];
        if (
          (row.training_handle != null || version !== undefined) &&
          (row.training_handle !== h ||
            (version !== undefined && String(row.training_version) !== version))
        )
          throw new UserError(
            409,
            "Training handle changed. Reload to open the current workspace.",
          );
      }
      privateApi.get("/workspace/:h", async (req) => {
        const { h } = profileKey.parse(req.params);
        const [row] =
          await sql`select training_handle,training_version,version,document from accounts
            left join workspaces on accounts.id=workspaces.account and handle=${h}
            where accounts.id=${owner(req)}`;
        if (!row) throw new UserError(401, "Sign in again.");
        checkTraining(req, h, row);
        const doc = (row.document as Workspace | null) ?? {
          notes: {},
          sessions: [],
        };
        return {
          version: row.version ?? 0,
          schemaVersion: documentSchemaVersion(doc),
          writerVersion: v2WritesEnabled() ? 2 : 1,
          document: doc,
        };
      });
      privateApi.put(
        "/workspace/:h",
        { bodyLimit: 1048576, ...writePolicy },
        async (req, reply) => {
          const { h } = profileKey.parse(req.params);
          const { version, document, importGuest } = z
            .object({
              version: z.int().nonnegative(),
              document: workspace,
              importGuest: z.boolean().optional(),
            })
            .strict()
            .parse(req.body);
          const allowV2Writes = v2WritesEnabled();
          const result = await sql.begin(async (tx) => {
            const [account] =
              await tx`select training_handle,training_version from accounts where id=${owner(req)} for update`;
            if (!account) throw new UserError(401, "Sign in again.");
            checkTraining(req, h, account);
            const [row] =
              await tx`select version,document from workspaces where account=${owner(req)} and handle=${h}`;
            if ((row?.version ?? 0) !== version) return;
            const existingDoc = row
              ? workspace.parse(row.document)
              : undefined;
            const existingSchema = existingDoc
              ? documentSchemaVersion(existingDoc)
              : 1;
            const incomingSchema = documentSchemaVersion(document);
            // Fence stale V1 writers once a workspace has upgraded to V2 so
            // older clients can never silently strip V2 fields.
            if (!importGuest && existingSchema === 2 && incomingSchema === 1) {
              throw new UserError(
                409,
                "This workspace uses format V2. Reload the app before saving.",
              );
            }
            let next: Workspace;
            try {
              next =
                importGuest && existingDoc
                  ? mergeGuest(existingDoc, document)
                  : document;
              assertSessionLifecycle(existingDoc, next);
            } catch (e) {
              if (
                e instanceof WorkspaceLimitError ||
                e instanceof ActiveSessionConflictError ||
                e instanceof SessionLifecycleError
              )
                throw new UserError(e.statusCode, e.message);
              throw e;
            }
            const nextSchema = documentSchemaVersion(next);
            if (!allowV2Writes && nextSchema === 2 && existingSchema === 1) {
              throw new UserError(
                409,
                "Workspace V2 writes are not enabled on this server yet. Reload to save in V1 format.",
              );
            }
            // Legacy writers prepend and slice before PUT, so the array still
            // passes shape validation. Allow note edits and explicit deletion.
            for (const [id, note] of Object.entries(existingDoc?.notes ?? {})) {
              const saved = next.notes[id];
              if (
                note.reviews?.length === MAX_REVIEWS &&
                saved &&
                !isDeepStrictEqual(note.reviews, saved.reviews)
              ) {
                throw new UserError(
                  422,
                  `This problem has reached the ${MAX_REVIEWS}-review history limit. Existing reviews were preserved.`,
                );
              }
            }
            const nextJson = tx.json(next);
            const [usage] =
              await tx`select count(*)::int workspaces,coalesce(sum(octet_length(document::text)),0)::bigint bytes,octet_length(${nextJson}::jsonb::text)::int incoming from workspaces where account=${owner(req)} and handle<>${h}`;
            const incomingBytes = Number(usage.incoming);
            if (incomingBytes > MAX_WORKSPACE_BYTES)
              throw new UserError(
                413,
                "Workspace exceeds the 1 MB document limit. Reduce sessions or notes and retry.",
              );
            if (!row && Number(usage.workspaces) >= MAX_WORKSPACES_PER_ACCOUNT)
              throw new UserError(
                413,
                "Workspace limit reached (max " +
                  MAX_WORKSPACES_PER_ACCOUNT +
                  " handles per account). Delete unused data before adding another handle.",
              );
            if (Number(usage.bytes) + incomingBytes > MAX_ACCOUNT_STORAGE_BYTES)
              throw new UserError(
                413,
                "Account storage limit reached (max 5 MB across workspaces). Trim older sessions or notes before saving.",
              );
            await tx`insert into workspaces(account,handle,document) values(${owner(req)},${h},${nextJson}) on conflict(account,handle) do update set document=excluded.document,version=workspaces.version+1,updated=now()`;
            return {
              version: version + 1,
              schemaVersion: nextSchema,
              writerVersion: allowV2Writes ? 2 : 1,
              document: next,
            };
          });
          return (
            result ??
            reply.code(409).send({
              error:
                "Workspace changed on another device. Reload before saving.",
            })
          );
        },
      );
    },
    { prefix: "/api/private" },
  );
}
