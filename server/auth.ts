import * as oidc from "openid-client";
import cookie from "@fastify/cookie";
import { createHash, randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { sql } from "./db.ts";
import { handle } from "./cf.ts";
import { zones } from "../src/calendar.ts";
import { workspace, mergeGuest, type Workspace } from "./workspace.ts";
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
export function google(
  id = process.env.GOOGLE_CLIENT_ID,
  secret = process.env.GOOGLE_CLIENT_SECRET,
) {
  if (!id || !secret) return;
  if (!process.env.APP_ORIGIN && process.env.NODE_ENV === "production")
    throw Error("APP_ORIGIN required");
  if (
    new URL(origin).origin !== origin ||
    (!secure &&
      (process.env.NODE_ENV === "production" ||
        !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)))
  )
    throw Error("Invalid APP_ORIGIN");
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
export type Account = { preferred: string | null; zone: string; csrf: string };
function digest(req: FastifyRequest) {
  return hash(req.cookies[sid] ?? "");
}
async function session(req: FastifyRequest) {
  const [row] =
    await sql`select account,preferred,zone,csrf from sessions join accounts on accounts.id=account where digest=${digest(req)} and expires>now()`;
  return row as (Account & { account: string }) | undefined;
}
const profileKey = z.object({ h: handle });
export async function auth(api: FastifyInstance, provider = google()) {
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
      enabled: !!provider,
      user: user
        ? { preferred: user.preferred, zone: user.zone, csrf: user.csrf }
        : null,
    };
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
      const fresh = token();
      await sql.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtext(${claims.sub}))`;
        let [identity] =
          await tx`select account from identities where issuer=${issuer} and subject=${claims.sub}`;
        if (!identity) {
          const [created] =
            await tx`insert into accounts default values returning id`;
          [identity] =
            await tx`insert into identities values(${issuer},${claims.sub},${created.id}) returning account`;
        }
        await tx`delete from sessions where digest=${digest(req)}`;
        await tx`insert into sessions(digest,account,csrf) values(${hash(fresh)},${identity.account},${token()})`;
      });
      return reply
        .setCookie(sid, fresh, { ...options, maxAge: 14 * 86400 })
        .redirect("/?account=1");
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
      privateApi.post("/logout", async (req, reply) => {
        await sql`delete from sessions where digest=${digest(req)}`;
        return reply.clearCookie(sid, options).send({ ok: true });
      });
      privateApi.post("/revoke", async (req, reply) => {
        await sql`delete from sessions where account=${owner(req)}`;
        return reply.clearCookie(sid, options).send({ ok: true });
      });
      privateApi.put("/settings", async (req) => {
        const body = z
          .object({ preferred: handle.nullable(), zone: z.enum(zones) })
          .strict()
          .parse(req.body);
        await sql`update accounts set preferred=${body.preferred},zone=${body.zone} where id=${owner(req)}`;
        return { ok: true };
      });
      privateApi.get("/export", async (req, reply) => {
        const [data] =
          await sql`select preferred,zone,created,(select json_agg(json_build_object('handle',handle,'data',document,'updated',updated)) from workspaces where account=accounts.id) workspaces from accounts where id=${owner(req)}`;
        return reply
          .header(
            "Content-Disposition",
            'attachment; filename="cf-intelligence.json"',
          )
          .send(data);
      });
      privateApi.delete("/account", async (req, reply) => {
        z.object({ confirm: z.literal("DELETE") })
          .strict()
          .parse(req.body);
        await sql`delete from accounts where id=${owner(req)}`;
        return reply.clearCookie(sid, options).send({ ok: true });
      });
      privateApi.get("/workspace/:h", async (req) => {
        const { h } = profileKey.parse(req.params);
        const [row] =
          await sql`select version,document from workspaces where account=${owner(req)} and handle=${h}`;
        return row ?? { version: 0, document: { notes: {}, sessions: [] } };
      });
      privateApi.put(
        "/workspace/:h",
        { bodyLimit: 1048576 },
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
          const result = await sql.begin(async (tx) => {
            await tx`select id from accounts where id=${owner(req)} for update`;
            const [row] =
              await tx`select version,document from workspaces where account=${owner(req)} and handle=${h}`;
            if ((row?.version ?? 0) !== version) return;
            const next =
              importGuest && row
                ? mergeGuest(row.document as Workspace, document)
                : document;
            if (Buffer.byteLength(JSON.stringify(next)) > 1000000)
              throw Object.assign(Error(), { statusCode: 413 });
            await tx`insert into workspaces(account,handle,document) values(${owner(req)},${h},${tx.json(next)}) on conflict(account,handle) do update set document=excluded.document,version=workspaces.version+1,updated=now()`;
            return { version: version + 1, document: next };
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
