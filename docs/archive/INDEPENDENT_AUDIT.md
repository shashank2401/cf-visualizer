# CF Intelligence — Iteration 3 Independent Engineering Audit

> Historical record. See the [current guides](../README.md) for setup and operations.

- **Audit date:** 2026-12-14
- **Target branch:** `v2-development`
- **Audited application baseline:** `047f89451c04aa2bf4b795fa8b44924c59ed14da` (with isolated CI workflow fix in local commit `ab6fe73`)
- **Environment verified:** Node.js `v24.24.0`, pnpm `11.25.0`, PostgreSQL 16 (Docker Compose), Playwright Chromium `v1259`
- **Scope:** Independent source review, adversarial auth/authorization testing, database and sync fault checks, analytics and recommendation edge-case testing, local performance measurement, and production readiness assessment. No application source code was modified during this audit.

---

## 1. Executive Assessment

**Production readiness verdict: NOT READY for public production deployment without targeted pre-launch fixes (GO for controlled single-user / internal staging after fixing the 4 High blockers).**

The core engineering foundation built across Iterations 1 and 2 is notably disciplined. Parameterized SQL via `postgres.js`, strict Zod validation, pinned Google OIDC endpoints with PKCE/state/nonce/RS256 verification, SHA-256 hashed HttpOnly session cookies with rotation on login, server-derived session ownership, optimistic concurrency on versioned JSONB workspaces (`FOR UPDATE` + HTTP `409`), single-process Codeforces pacing (`>= 2,150 ms`), and staged refresh publication all held up under adversarial testing. **Zero Critical vulnerabilities** (no auth bypass, SQL injection, XSS, SSRF, IDOR, session fixation, or open redirect) were found.

However, independent testing uncovered **18 confirmed defects** (`0 Critical`, `4 High`, `9 Medium`, `5 Low`) plus several important architectural trade-offs and unverified operational paths. Four **High** issues directly block safe public launch:

1. **Reverse-proxy rate-limit collapse (`AUD-01`):** Fastify runs with `trustProxy: false` and no configuration option, so behind any TLS reverse proxy every user shares one single IP bucket (`12/min` auth/sync, `180/min` global).
2. **Unbounded per-account workspace storage & export OOM (`AUD-02`):** Any authenticated user can create 1 MB workspaces for arbitrary non-existent handles at `180/min` with no per-account cap, and `GET /api/private/export` builds one unstreamed `json_agg(...)` payload.
3. **Timezone crash in PostgreSQL 16 (`AUD-03`):** 18 of Node 24's 421 `Intl` timezones exposed in the UI and accepted by Zod (including `Asia/Calcutta` and `Europe/Kiev`) fail inside PostgreSQL `AT TIME ZONE` with HTTP `500`.
4. **Unbounded `Retry-After` worker freeze (`AUD-04`):** A large upstream `Retry-After` header (e.g., `86400`) schedules a 24-hour sleep with no cap, freezing the single sync worker and graceful shutdown.

### Summary of Confirmed Findings

| Severity | Count | Launch Blockers | Finding IDs |
|---|---:|---:|---|
| **Critical** | 0 | 0 | — |
| **High** | 4 | 4 | `AUD-01`, `AUD-02`, `AUD-03`, `AUD-04` |
| **Medium** | 9 | 0 | `AUD-05` – `AUD-13` |
| **Low** | 5 | 0 | `AUD-14` – `AUD-18` |
| **Total Confirmed Defects** | **18** | **4** | — |

### Baseline Validation & Temporary Test Scripts

- Existing suite verified fresh before the audit: `pnpm migrate` (idempotent repeat), `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test` (`18/18` passed), `pnpm e2e` (`5/5` passed), `pnpm audit` (`No known vulnerabilities found`), and live `shashank2401` sync (`2,209` submissions, `1,054` OKs, `1,012` unique solves, `11,585` catalog problems).
- Three temporary TypeScript audit scripts (`audit_security_auth.ts`, `audit_sync_db.ts`, `audit_analytics_recommend_perf.ts`) were executed outside the repository in the conversation artifact scratch directory (`scratch/`). **No temporary test files were created or retained in the repository.**
- **CI configuration fix:** Local commit `ab6fe73` moves `pnpm/action-setup@v5` before `actions/setup-node@v5` in [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) so `setup-node@v5`'s default `package-manager-cache: true` finds `pnpm` on `PATH`. Validated locally with Prettier YAML parsing and `git diff --check`; **a live remote GitHub Actions run has not occurred yet** because changes have not been pushed.

---

## 2. Security Findings (API & Application Surface)

### `AUD-01` — Missing `trustProxy` Configuration Collapses All Rate Limits Behind a Reverse Proxy

- **Severity:** High | **Category:** Confirmed Defect | **Confidence:** High | **Blocks public deployment:** Yes
- **Location:** `server/api.ts:109-122`, `server/db.ts:3-12`
- **Explanation:** Fastify is instantiated without `trustProxy` (defaulting to `false`), and `server/db.ts` exposes no environment variable to configure trusted proxy hops or CIDRs. Because `docs/SECURITY.md` requires TLS termination at a reverse proxy in production, `req.ip` on every request will resolve to the reverse proxy's address rather than the client IP.
- **Evidence from code:**
  ```ts
  // server/api.ts:109-122
  const api = Fastify({
    logger: serve,
    logController: new Fastify.LogController({ disableRequestLogging: true }),
    bodyLimit: 4096,
  });
  ...
  await api.register(limit, { max: 180, timeWindow: "1 minute" });
  ```
- **Reproduction:** Sent 13 sequential `GET /api/auth/google` requests via `api.inject()` with 13 distinct `X-Forwarded-For` addresses (`203.0.113.1`–`203.0.113.13`). Requests 1–12 returned `302`; request 13 returned `429`.
- **Realistic impact:** Behind any reverse proxy, a single user or bot issuing 12 login or sync requests in one minute blocks **all other users globally** from signing in (`12/min`), triggering syncs (`12/min`), loading peers (`6/min`), or browsing (`180/min`).
- **Recommended fix:** Add an explicit `TRUST_PROXY` environment variable validated in `server/db.ts` (accepting `false`, hop count integer, or explicit proxy CIDR/IP list—never blindly enabling `true` on an exposed origin) and pass it to `Fastify({ trustProxy })`. Pair with edge rate limiting at the reverse proxy.
- **Estimated complexity:** Low.

### `AUD-07` — Unauthenticated `POST /api/:h/sync` Enables Trivial Global Queue Exhaustion

- **Severity:** Medium | **Category:** Confirmed Defect | **Confidence:** High | **Blocks public deployment:** No (recommended before wider promotion)
- **Location:** `server/api.ts:159-171`, `server/sync.ts:16-33`
- **Explanation:** `POST /api/:h/sync` is anonymous (`12/min` per IP) and shares one global 24-profile waiting cap (`profiles where state='queued'`). There is no per-IP cap on queued jobs and no separation between anonymous new-handle discovery and refreshes of existing profiles.
- **Evidence from code:**
  ```ts
  // server/sync.ts:28-31
  const [q] = await tx`select count(*)::int n from profiles where state='queued'`;
  if (q.n >= 24) return false;
  await tx`insert into profiles(handle,state) values(${h},'queued') ...`;
  ```
- **Reproduction:** Concurrent `enqueue()` burst test with 30 distinct handles admitted 24 and rejected 6 (`429 Sync queue full. Retry later.`). Two IPs at `12/min` (or one IP over 2 minutes) fill all 24 slots.
- **Realistic impact:** Low-effort anonymous denial of service against profile syncing; legitimate visitors receive `429` until the single worker drains the attacker's handles at `>= 2.15 s` per API call.
- **Recommended fix:** Enforce tighter per-IP/per-subnet sync admission limits (e.g., max 2–3 active queued handles per IP), consider lower rate limits for brand-new handles not yet in `profiles`, and enforce edge abuse protection (WAF/Turnstile/rate limits) on `POST /api/*/sync`.
- **Estimated complexity:** Medium.

### `AUD-16` — Defense-in-Depth Hardening Gaps (Export GET, Production CSP, Avatar URL, Client Path Regex)

- **Severity:** Low | **Category:** Confirmed Defect | **Confidence:** High | **Blocks public deployment:** No
- **Location:** `server/auth.ts:149-155, 178-187`, `server/api.ts:114-121`, `server/cf.ts:15`, `src/main.tsx:26`
- **Explanation:** Four minor defense-in-depth gaps were identified:
  1. `GET /api/private/export` requires no CSRF token (so `<a href="/api/private/export">` works). With `SameSite=Lax`, a cross-site top-level navigation (`<a href>` / `window.open`) can trigger an unsolicited file download on the victim's device (though SOP + `Cross-Origin-Resource-Policy: same-origin` prevent reading its contents).
  2. `server/api.ts:118` disables `upgrade-insecure-requests: null` unconditionally, even when `NODE_ENV=production` over HTTPS.
  3. `server/cf.ts:15` accepts any string for `profile.avatar` without restricting the URL scheme/host (currently mitigated by Helmet CSP `img-src: 'self' data: https://userpic.codeforces.org`).
  4. `src/main.tsx:26` parses URL handles with `/^[\w.-]{1,24}$/` without the `/[a-z0-9]/i` check used in `server/cf.ts:6`, allowing paths like `/u/..` to fire malformed client API requests.
- **Evidence from code & tests:** Inspected live Helmet response headers (`csp`, `hsts`, `x-frame-options: SAMEORIGIN`, `x-content-type-options: nosniff`, `cross-origin-resource-policy: same-origin`, `cache-control: private, no-store`, `referrer-policy: no-referrer`) and verified `GET /api/private/export` returned `200` on a bare cookie GET.
- **Realistic impact:** Low; none of these allow cross-origin data theft, script execution, or unauthorized writes.
- **Recommended fix:** Trigger export via `fetch("/api/private/export", { headers: { "x-csrf": user.csrf } })` + `Blob` download (requiring `x-csrf` on `export`); keep `upgrade-insecure-requests` enabled when `APP_ORIGIN` is `https://`; validate `avatar` starts with `https://userpic.codeforces.org/` (or drop it); align `src/main.tsx:26` handle validation with `server/cf.ts`.
- **Estimated complexity:** Low.

### Verified Negative Checks (API & App Security)

- **SQL injection:** Audited every `sql\`...\`` query across `server/*.ts`. All user values are parameterized; the only dynamic table names (`server/sync.ts:48, 91`) are boolean ternaries between `"refresh_rows"` and `"submissions"`. **No SQL injection found.**
- **XSS:** Zero `dangerouslySetInnerHTML`, `innerHTML`, `eval`, or `new Function` in `src/` or `server/`. Problem links construct fixed `https://codeforces.com/(contest|gym)/<int>/problem/<encodeURIComponent(index)>` URLs. **No XSS found.**
- **SSRF:** Upstream requests are restricted to 4 hardcoded Codeforces API methods (`server/cf.ts:117-125`) with `redirect: "error"`, and pinned Google OIDC endpoints (`server/auth.ts:35-40`). **No SSRF found.**
- **Sensitive logging & DB error leaks:** Confirmed `disableRequestLogging: true` suppressed all HTTP request logs on the live Fastify dev server; simulated PostgreSQL outage (`port 5999`) returned generic `HTTP 500 {"error":"Request failed. Try again later."}` across `/api/health`, `/api/auth/session`, and `/api/shashank2401/overview` with no credentials or stack traces leaked.
- **Test helper isolation:** Confirmed via `rg` that `tests/provider.ts`, `tests/browser-server.ts`, and `tests/interrupt.ts` are never imported by `server/` or `src/`. `tests/browser-server.ts` enforces `VITEST=1`, `NODE_ENV=test`, and `APP_ORIGIN=http://127.0.0.1:3187` and binds loopback only.

---

## 3. Authentication and Authorization Findings

### `AUD-02` — Unbounded Per-Account Workspace Creation & Unstreamed Export OOM Risk

- **Severity:** High | **Category:** Confirmed Defect | **Confidence:** High | **Blocks public deployment:** Yes
- **Location:** `server/auth.ts:178-187, 201-236`, `server/002-private.sql:19-23`
- **Explanation:** `PUT /api/private/workspace/:h` validates that a single workspace document is `<= 1,000,000` serialized bytes, but imposes **no limit on the number of distinct handles** one authenticated account can create workspaces for, does not require `:h` to exist in `profiles`, and inherits the global `180 req/min` rate limit rather than a tighter write limit. Furthermore, `GET /api/private/export` aggregates every workspace for the account in one unstreamed `json_agg(...)` PostgreSQL query and buffers the entire response in Node memory.
- **Evidence from code:**
  ```ts
  // server/auth.ts:201-227 (no workspace count check, no route-specific rate limit)
  privateApi.put("/workspace/:h", { bodyLimit: 1048576 }, async (req, reply) => { ... });
  // server/auth.ts:179-181 (unstreamed full json_agg)
  await sql`select preferred,zone,created,(select json_agg(...) from workspaces where account=accounts.id) workspaces from accounts where id=${owner(req)}`;
  ```
- **Reproduction:** Executed 5 `PUT /api/private/workspace/nonexistent_handle_0..4` calls from one synthetic account; all 5 returned `200` and persisted rows without any matching `profiles` record.
- **Realistic impact:** A single signed-in Google account can write up to ~180 MB/min of arbitrary JSONB into PostgreSQL, exhausting disk/storage quotas on small managed databases, and then trigger PostgreSQL/Node OOM via `GET /api/private/export` on a 1–2 GiB server.
- **Recommended fix:** Enforce a per-account workspace cap (e.g., max 10–20 handles per account) inside the `FOR UPDATE` account transaction in `PUT /api/private/workspace/:h`, tighten write rate limits on `/api/private/*` (e.g., `30/min` per account/IP), and cap total serialized export size or stream workspace rows.
- **Estimated complexity:** Low–Medium.

### `AUD-13` — Guest Import Fails with Generic `400` When Combined Notes or Sessions Exceed Caps

- **Severity:** Medium | **Category:** Confirmed Defect | **Confidence:** High | **Blocks public deployment:** No
- **Location:** `server/workspace.ts:79-89`, `server/auth.ts:219-222`
- **Explanation:** When `importGuest: true` merges an existing cloud workspace with a local guest workspace, `mergeGuest()` concatenates all unique notes and sessions and runs `workspace.parse(...)`. If the combined total exceeds 500 notes or 150 sessions, `workspace.parse()` throws `ZodError`, causing Fastify to return a generic `400 Invalid account settings or training data. Check lengths and limits.`
- **Evidence from code:**
  ```ts
  // server/workspace.ts:79-89
  export function mergeGuest(existing: Workspace, incoming: Workspace) {
    const ids = new Set(existing.sessions.map((s) => s.id));
    return workspace.parse({
      notes: { ...incoming.notes, ...existing.notes },
      sessions: [...existing.sessions, ...incoming.sessions.filter((s) => !ids.has(s.id))],
      settings: existing.settings ?? incoming.settings,
    });
  }
  ```
- **Reproduction:** Saved 400 cloud notes (`200`), then submitted 150 distinct guest notes with `importGuest: true` (`550` combined). Server returned `400` with generic validation error.
- **Realistic impact:** Active users migrating substantial guest notes into an already-populated cloud workspace hit a dead end without knowing how many entries to prune or having an option to import up to capacity.
- **Recommended fix:** Return a specific `409`/`422` message stating exact combined counts vs limits (e.g., `550/500 notes`) or provide a deterministic bounded merge strategy (retaining existing cloud items + newest guest items up to cap, reported clearly in the UI).
- **Estimated complexity:** Low.

### Verified Authentication & Isolation Controls

All of the following were independently verified against `cf_test` using signed RS256 OIDC fixtures (`audit_security_auth.ts`):
- **Callback replay:** Second submission of a valid `/api/auth/callback` with the same `flow` cookie and `code` redirected to `/?signin=failed` and issued no cookie (`DELETE ... RETURNING` consumes flows atomically).
- **Cross-flow cookie swap:** Submitting Flow 2's callback with Flow 1's `flow` cookie failed (`/?signin=failed`, no cookie).
- **Expired sign-in flow (>10 min) & expired session (>14 days):** Both rejected (`/?signin=failed` for flow; `user: null` on `/api/auth/session` and `401` on `/api/private/*` for session).
- **Session fixation & rotation:** Signing in while holding an existing `cfi` cookie deleted the old session digest (`oldSess1Invalidated: true`), issued a fresh 256-bit random base64url token (`32` bytes via `randomBytes(32)` stored as SHA-256 hex digest), and left unrelated device sessions intact until `revoke` or `account` deletion.
- **Cross-account isolation & CSRF/Origin enforcement:** Account B could not read Account A's workspace on the same handle (`version: 0`, zero leaked notes), failed with `403` on missing `Origin`, evil `Origin`, or Account A's CSRF token, and failed with `400` when injecting `account` into payloads (`.strict()`).
- **Concurrent workspace updates:** Two simultaneous `PUT`s at `version: 0` were serialized by `SELECT id FROM accounts WHERE id=$1 FOR UPDATE`, returning `[200, 409]` with zero lost updates.
- **Account deletion cascade:** `DELETE /api/private/account` immediately invalidated **all** concurrent sessions of Account A (`401` on both Device 1 and Device 2) via `ON DELETE CASCADE`, while leaving Account B's session and public profile data intact.
- **Client cache isolation:** `IdentityProvider` (`src/Account.tsx:88-93`) keys `Clock.Provider` on `session?.user?.csrf ?? "guest"` and listens on `BroadcastChannel("cf-account")` and `pageshow` (`bfcache`), remounting private React state on login, logout, and account switch. Private workspaces are never placed in TanStack Query's shared cache.
- **OIDC outbound timeout:** Verified `openid-client@6.9.1` enforces a default 30-second `AbortSignal.timeout` on token and JWKS requests.
- **Open redirects:** All redirects are hardcoded relative paths (`/?signin=failed`, `/?account=1`) or built from the pinned `https://accounts.google.com/o/oauth2/v2/auth` endpoint.

---

## 4. Database and Synchronization Findings

### `AUD-04` — Unbounded `Retry-After` Header Can Freeze the Single Sync Worker Indefinitely

- **Severity:** High | **Category:** Confirmed Defect | **Confidence:** High | **Blocks public deployment:** Yes
- **Location:** `server/cf.ts:73-78`
- **Explanation:** When Codeforces (or an intermediate CDN/WAF) returns HTTP `429` or `5xx` with a `Retry-After` header, `server/cf.ts` advances `next` without any upper bound. The next retry waits `sleep(next - Date.now())` inside the serialized `tail` queue.
- **Evidence from code:**
  ```ts
  // server/cf.ts:73-78
  if (res.status === 429 || res.status >= 500) {
    const raw = res.headers.get("retry-after");
    const retry = Number(raw) || (raw ? (Date.parse(raw) - Date.now()) / 1000 : 0);
    if (retry > 0) next = Math.max(next, Date.now() + retry * 1000);
    throw Error("busy");
  }
  ```
- **Reproduction:** Mocked a `429` with `Retry-After: 86400` in `audit_sync_db.ts` (intercepting `setTimeout` delay values). Observed scheduled sleep of **`86,399,998 ms` (~24 hours)**.
- **Realistic impact:** A single malformed or long `Retry-After` value stalls the entire single-worker sync queue for hours, stops worker heartbeats (`/api/health` flips to `"delayed"`), and causes graceful shutdown (`SIGTERM`) to hang indefinitely until `SIGKILL`.
- **Recommended fix:** Cap parsed `Retry-After` delays (e.g., max `120` seconds for in-process wait; if upstream asks for longer, fail the current job with a retryable error or record a bounded backoff timestamp in PostgreSQL and yield the worker loop so heartbeats and `SIGTERM` remain responsive).
- **Estimated complexity:** Low.

### `AUD-05` — Transient `catalog()` Failure Delays Catalog Initialization by 60 Minutes

- **Severity:** Medium | **Category:** Confirmed Defect | **Confidence:** High | **Blocks public deployment:** No
- **Location:** `server/start.ts:20-29`
- **Explanation:** In the worker loop, `check = Date.now() + 3600000` is updated *before* checking `catalog_sync` and running `await catalog()`. If `catalog()` throws (e.g., transient Codeforces 503/timeout on cold startup), `catch` resets `reset = true` and sleeps 5 seconds, **but never resets `check`**.
- **Evidence from code:**
  ```ts
  // server/start.ts:20-29
  if (Date.now() > check) {
    check = Date.now() + 3600000;
    const [fresh] = await sql`select updated from catalog_sync where updated>now()-interval '24 hours'`;
    if (!fresh) await catalog();
  }
  ```
- **Reproduction:** Direct code trace: throwing inside `catalog()` leaves `check` 3,600,000 ms in the future, skipping the `if (Date.now() > check)` branch for an entire hour.
- **Realistic impact:** On a cold deploy or 24-hour catalog refresh encountering a single transient Codeforces outage, the problem catalog remains empty (`catalog: 0`) or stale for a full hour, degrading Practice mode to previously-attempted problems only.
- **Recommended fix:** Advance `check` by 1 hour only *after* `catalog()` succeeds (or when `fresh` is truthy), and back off by e.g. 2–5 minutes on failure.
- **Estimated complexity:** Low.

### `AUD-06` — Health Endpoint Masks Dead/Delayed Worker and Graceful Shutdown Ignores In-Flight Work

- **Severity:** Medium | **Category:** Confirmed Defect | **Confidence:** High | **Blocks public deployment:** No (important for reliable production deploys)
- **Location:** `server/api.ts:146-158`, `server/start.ts:8-42`
- **Explanation:**
  1. `GET /api/health` always returns HTTP `200` with `ok: true` as long as PostgreSQL answers `SELECT count(*)`, even when `worker` is `"delayed"` or `"inactive"`. Standard HTTP health checks will report a wedged worker as healthy.
  2. `stop()` (`server/start.ts:35-40`) sets `stopping = true`, closes Fastify, and awaits `done`. However, `stopping` is never passed into `runJob()`, `pages()`, `cf.ts` sleeps, or `sleep(5000)`. During a 10-page sync batch (`>= 21.5 s` normal, or minutes under retries/timeouts), shutdown blocks until the platform sends `SIGKILL`.
- **Evidence from code:** `server/api.ts:149-157` returns `{ ok: true, queue, worker }` unconditionally with status `200`. `server/start.ts:9, 19, 29, 31` has no `AbortSignal` passed to sleeps or `runJob()`.
- **Realistic impact:** Silent worker stalls go undetected by uptime probes, and rolling deploys frequently hard-kill active sync transactions (replaying pages on restart).
- **Recommended fix:** Expose a separate readiness/worker-health status (or return `503` when `worker === "delayed"` and `DISABLE_WORKER !== "1"`), and thread an `AbortController` from `SIGINT`/`SIGTERM` into worker sleeps and between `pages()` iterations so `runJob()` exits cleanly after committing the current page.
- **Estimated complexity:** Low–Medium.

### `AUD-17` — Schema & Maintenance Rough Edges (`refresh_rows`, Unindexed `signins`, Stale Session Cleanup, Redundant Batch Calls)

- **Severity:** Low | **Category:** Confirmed Defect | **Confidence:** High | **Blocks public deployment:** No
- **Location:** `server/003-sync.sql:2`, `server/002-private.sql:9-12`, `server/auth.ts:82-83`, `server/sync.ts:75-84`
- **Explanation:**
  1. `refresh_rows.problem` lacks `NOT NULL` (unlike `submissions.problem`), creating a subtle constraint mismatch before merge.
  2. `signins` has no index on `expires` (unlike `sessions(expires)`).
  3. Expired `sessions` and `signins` are only deleted when someone hits `GET /api/auth/google`; if OAuth is disabled or rarely used, expired rows accumulate indefinitely.
  4. Multi-batch syncs (`cursor_page > 1`) re-fetch `user.info` and `user.rating` on every 10-page batch (wasting 2 API calls / `~4.3 s` per batch on large profiles).
- **Realistic impact:** Minor storage/latency inefficiency; no data loss.
- **Recommended fix:** Add a forward migration setting `refresh_rows.problem NOT NULL` and indexing `signins(expires)`, run periodic expired-row cleanup in the worker loop alongside the hourly catalog check, and skip `user.rating` fetch until the final page (`cursor === 0`) or cache it per job.
- **Estimated complexity:** Low.

### Verified Database & Sync Strengths + External Limitations

- **Verified strengths (`audit_sync_db.ts`):**
  - Advisory lock (`pg_advisory_xact_lock(74361)`) cleanly enforced the 24-job queue cap under 30 concurrent `enqueue()` calls (`24` admitted, `6` rejected).
  - Staged refresh failure preserved `submissions`, `updated`, wiped `refresh_rows` (`1 -> 0`), and reset `cursor_page` to `1`.
  - `recover()` cleanly requeued interrupted `syncing` jobs while preserving `cursor_page`.
  - Round-robin 10-page batch requeuing (`requested = now()`) prevents a single giant profile from starving smaller queued profiles.
- **External limitation (documented, empirically reproduced):**
  - **Offset pagination under >50 upstream deletions:** In `audit_sync_db.ts`, deleting 60 newest submissions mid-scan on a 1,500-submission history skipped **10 surviving records** (`ids 550..541`) because the 50-row overlap could not bridge a 60-row downward offset shift outside the top-500 head re-read. This is inherent to Codeforces' offset-only `user.status` API and cannot be eliminated without cursor support from Codeforces.
  - **Full reconciliation does not delete disappeared upstream rows**, and incremental sync stops at the 100th newest ID so older rejudges or newly-rated problems lag up to 7 days.

---

## 5. Analytics Correctness Findings

### `AUD-03` — 18 Node `Intl` Timezones Accepted by API/UI Crash PostgreSQL 16 with HTTP `500`

- **Severity:** High | **Category:** Confirmed Defect | **Confidence:** High | **Blocks public deployment:** Yes
- **Location:** `src/calendar.ts:1-8`, `server/api.ts:28, 73-74`, `server/auth.ts:172`
- **Explanation:** `src/calendar.ts` builds the allowed timezone list (`zones`) from Node 24's `Intl.supportedValuesOf("timeZone")` (421 zones). Both the UI `<Zone>` selector and Zod (`z.enum(zones)`) accept all 421 values, including legacy IANA aliases like `Asia/Calcutta` (still returned as the default browser timezone on many Indian Windows/Android systems) and `Europe/Kiev`. However, PostgreSQL 16 on Debian Bookworm (`postgres:16` official image, without `tzdata-legacy`) rejects 18 of those 421 names in `(sent AT TIME ZONE $zone)::date` with SQLSTATE `22023` (`time zone "..." not recognized`), causing an unhandled HTTP `500`.
- **Evidence from code:**
  ```ts
  // src/calendar.ts:1-8
  export const zones = [...new Set(["UTC", "Etc/GMT-3", "Asia/Kolkata", ...Intl.supportedValuesOf("timeZone")])];
  // server/api.ts:73-74
  ${f.since ? sql`and (sent at time zone ${f.zone})::date>=${f.since}::date` : sql``}
  ```
- **Reproduction:**
  1. Tested all 421 zones in `audit_sync_db.ts` against PostgreSQL 16: **18 rejected** (`Africa/Asmera`, `America/Buenos_Aires`, `America/Catamarca`, `America/Cordoba`, `America/Godthab`, `America/Indianapolis`, `America/Jujuy`, `America/Louisville`, `America/Mendoza`, `Asia/Calcutta`, `Asia/Katmandu`, `Asia/Rangoon`, `Asia/Saigon`, `Atlantic/Faeroe`, `Europe/Kiev`, `Pacific/Enderbury`, `Pacific/Ponape`, `Pacific/Truk`).
  2. Verified end-to-end via Fastify `api.inject()`: `GET /api/shashank2401/submissions?zone=Asia%2FCalcutta&since=2024-01-01` and `?zone=Europe%2FKiev&since=2024-01-01` both returned **`HTTP 500 {"error":"Request failed. Try again later."}`** (whereas omitting `since`/`until` returned `200`).
- **Realistic impact:** Users in India, Ukraine, Argentina, Vietnam, Nepal, Myanmar, etc., whose browser reports a legacy alias or who select it in the timezone dropdown, experience broken Submissions date filtering (HTTP `500`) across the app and can persist an invalid PostgreSQL zone in `accounts.zone`.
- **Recommended fix:** Canonicalize legacy aliases to modern IANA names (e.g., `Asia/Calcutta` -> `Asia/Kolkata`, `Europe/Kiev` -> `Europe/Kyiv`, etc.) in `src/calendar.ts` and filter `zones` to PostgreSQL-compatible canonical IANA identifiers (validated by a database test in `tests/database.test.ts`!).
- **Estimated complexity:** Low.

### `AUD-12` — Windowed Skill Evidence Penalizes Already-Solved Problems on Later Non-OK Submissions

- **Severity:** Medium | **Category:** Confirmed Defect | **Confidence:** High | **Blocks public deployment:** No
- **Location:** `server/analytics.ts:168-177`
- **Explanation:** In `analyze()`, the skill evidence loop computes `win = Number(cohort.some((x) => x.verdict === "OK"))` where `cohort = list.filter(inWindow)`. If a user already solved problem P prior to `since` and submits a later experimental `WRONG_ANSWER`/`TLE` inside the date window, `cohort` contains only the failure (`win = 0`), penalizing the user's topic skill score as an unsolved problem (`residual = -0.5`).
- **Evidence from code:**
  ```ts
  // server/analytics.ts:168-176
  for (const list of groups.values()) {
    const cohort = list.filter(inWindow);
    if (!cohort.length) continue;
    ...
    const win = Number(cohort.some((x) => x.verdict === "OK"));
  ```
- **Reproduction:** In `audit_analytics_recommend_perf.ts`, submitted `OK` on `2025-01-01` and `WRONG_ANSWER` on `2025-02-01` for problem `1/A` (`dp`, 1200). Calling `analyze(..., { since: "2025-02-01" })` produced `skills[0] = { n: 1, wins: 0, residual: -0.5 }`.
- **Realistic impact:** Distorts windowed topic diagnostics for users who re-test or optimize previously solved problems.
- **Recommended fix:** Either restrict skill observations in a window to problems *first attempted* or *first solved* in that window, or evaluate `win` against lifetime `list` (or skip problems already solved before `since`).
- **Estimated complexity:** Low.

### `AUD-14` — Virtual Contest Grouping Splits One Run on ±1 Second Timestamp Jitter

- **Severity:** Low | **Category:** Confirmed Defect | **Confidence:** High | **Blocks public deployment:** No
- **Location:** `server/analytics.ts:451-458`
- **Explanation:** `forensic()` groups `VIRTUAL` submissions by exact string equality `"VIRTUAL/" + (creationTimeSeconds - relativeTimeSeconds)`. Because Codeforces records `creationTimeSeconds` and `relativeTimeSeconds` independently, a ±1 s rounding difference splits a single virtual contest into multiple separate runs in the Contests tab.
- **Evidence from code:**
  ```ts
  // server/analytics.ts:451-458
  const start = s.relativeTimeSeconds != null && s.relativeTimeSeconds < 2147483647
    ? s.creationTimeSeconds - s.relativeTimeSeconds : undefined;
  const run = s.author.participantType === "VIRTUAL" ? "VIRTUAL/" + start : "CONTESTANT";
  ```
- **Reproduction:** In `audit_analytics_recommend_perf.ts`, two `VIRTUAL` submissions with inferred starts `1700000000` and `1700000001` (1 s apart) split into `2` separate runs. (Note: `shashank2401`'s 56 real virtual submissions had 0 multi-start splits, so frequency depends on upstream rounding.)
- **Realistic impact:** Fragmented timelines, inaccurate per-run solve counts, and broken consecutive-AC intervals when jitter occurs.
- **Recommended fix:** Cluster sorted `VIRTUAL` submissions whose inferred `start` timestamps fall within a small tolerance (e.g., `<= 120` seconds) rather than exact equality.
- **Estimated complexity:** Low.

### `AUD-15` — Minor Analytics & Recommendation Edge Cases (Clock Skew on Streak, `recommend()` Dedup, `count = 3` Staging)

- **Severity:** Low | **Category:** Confirmed Defect | **Confidence:** High | **Blocks public deployment:** No
- **Location:** `server/analytics.ts:31-38, 284-286, 395`
- **Explanation:** Three small correctness edge cases confirmed in `audit_analytics_recommend_perf.ts`:
  1. `streak()` checks `last === today` / `last === shift(today, -1)`; if `last > today` (e.g., slight server clock skew or timezone offset ahead of UTC), it classifies an active streak as `"broken"` (`current: 0`).
  2. `recommend()` does not deduplicate input `rows` by submission `id` (unlike `analyze()`) and sorts without an `a.id - b.id` tiebreaker; direct callers passing duplicate rows inflate attempt counts (`"3 previous submissions"` for 3 copies of ID 99).
  3. Staged `Balanced`/`Progression` with `count = 3` computes `delta = Math.round(-1 + 3*i/2) * 100` -> `[-100, +100, +200]`, skipping `0 / Consolidate` (`Warm-up`, `Stretch`, `Challenge`).
- **Realistic impact:** Low (DB PK prevents duplicates on HTTP paths; clock skew is rare; `count = 3` is a mild pacing quirk).
- **Recommended fix:** Treat `last >= today` as `"active"` in `streak()`; deduplicate and tie-break by `id` in `recommend()`; adjust `count = 3` delta to `[-100, 0, +100]` or `[-100, 0, +200]`.
- **Estimated complexity:** Low.

### Verified Analytics Strengths

- Leap-day continuity (`2024-02-28` -> `2024-02-29` -> `2024-03-01` -> `current: 3, state: "active"`), DST transitions (23 h and 25 h days via UTC-midnight `shift()`), empty history, unrated users, untagged rated problems (`tags: []` produces zero `NaN`/`Infinity`), and lifetime-first window semantics all behaved accurately.

---

## 6. Recommendation Engine Findings

### `AUD-09` — Hardcoded `distance > 400` Cutoff Silently Overrides Explicit User Difficulty Bounds

- **Severity:** Medium | **Category:** Confirmed Defect | **Confidence:** High | **Blocks public deployment:** No
- **Location:** `server/analytics.ts:334-341, 357-358`
- **Explanation:** Even when a user explicitly configures `min` and `max` difficulty in the Practice Builder (e.g., a 1200-rated user intentionally choosing `min = 1800, max = 2000` to practice harder problems), line 358 unconditionally drops any candidate with `Math.abs(p.rating - target) > 400` in `Balanced`, `Weak topics`, `Progression`, and `Speed` modes.
- **Evidence from code:**
  ```ts
  // server/analytics.ts:357-358
  const distance = p.rating ? Math.abs(p.rating - target) : 600;
  if (distance > 400 && mode !== "Retry" && mode !== "Upsolve") continue;
  ```
- **Reproduction:** In `audit_analytics_recommend_perf.ts`, passed `rating = 1200`, `options = { mode: "Balanced", min: 1800, max: 2000, ... }` with two matching catalog problems (`1800`, `1900`). `recommend()` returned **`0` items**.
- **Realistic impact:** Users setting custom difficulty ranges outside `±400` of their auto-target receive empty sessions and a misleading notice to widen their range.
- **Recommended fix:** Relax or bypass the `distance > 400` cutoff whenever explicit `options.min > 0` or `options.max < 5000` (or `options.target > 0`) is supplied by the user, and anchor `aim` within `[options.min, options.max]`.
- **Estimated complexity:** Low.

### `AUD-10` — Unseen/Untagged Bonus (`+3`) Outscores Weak Topics (`-1`/`-2`), Weak-Mode Threshold Mismatch, and Topic-Filter Penalty Conflict

- **Severity:** Medium | **Category:** Confirmed Defect | **Confidence:** High | **Blocks public deployment:** No
- **Location:** `server/analytics.ts:350-364, 412`, `src/Dashboard.tsx:265, 529`
- **Explanation:**
  1. When selecting a problem's representative tag (`line 352`), missing/low-evidence scores default to `0`, yet in `score` (`line 362`) `-(adjustment ?? -3)` awards a **`+3` bonus** to unseen or untagged problems (`tags: []` -> `"mixed"`). Consequently, an untagged or completely unseen problem outscores a confirmed negative-evidence topic with index `-1` or `-2` (`+1` or `+2`).
  2. `Weak topics` mode (`line 355`) includes any tag with `adjustment < 0` (`-1`, `-2`), whereas `src/Dashboard.tsx:265, 529` classifies `-2..+2` as **`Near reference`** and only `<= -3` as **`Below reference`**.
  3. When a user explicitly requests `options.topic` (e.g., `"dp"`), slot 1 adds `"dp"` to `used`, and every subsequent slot applies `-12` (`used.has(c.tag) ? 12 : 0`) to pure `"dp"` problems while favoring multi-tag problems carrying an unrelated secondary tag.
- **Reproduction:** In `audit_analytics_recommend_perf.ts`, constructed history with `dp` at `score = -2`. In `Balanced` mode, fresh `Untagged` (score `3`) and `UnseenFFT` (score `3`) outranked fresh `WeakDP` (score `2`). In `Weak topics` mode, `dp` (`-2`) was returned despite UI defining weak as `<= -3`.
- **Realistic impact:** Reduces trust in topic-targeted and weak-topic practice rankings and creates visible contradiction between Skills labels and Practice selection.
- **Recommended fix:** Use consistent fallback (`0` instead of `-3`, or `<= -3` threshold aligned with UI for `Weak topics`); when `options.topic` is explicitly set, report `options.topic` as the primary explanation tag and diversify on secondary tags rather than penalizing the requested topic.
- **Estimated complexity:** Low.

### `AUD-11` — Adaptive Feedback Is Wiped Out by Unmarked Planned Sessions and Has a Rounding Dead Zone for Positive Reviews

- **Severity:** Medium | **Category:** Confirmed Defect | **Confidence:** High | **Blocks public deployment:** No
- **Location:** `src/Training.tsx:486-504`, `server/analytics.ts:310`
- **Explanation:** Does the documented adaptive behavior genuinely exist? **Partially — it works when the user marks `Hard`/`Easy`/`Editorial` on the most recent saved session, but breaks down in two common cases:**
  1. `Training.tsx:486-497` slices the first 12 items of `doc.sessions` (`items.slice(0, 12)`) *before* filtering for items with feedback. Because newly generated `Planned` sessions are prepended (`[s, ...doc.sessions]`), saving 3 Planned sessions of 4 problems fills all 12 slots with unmarked items, erasing all feedback from earlier completed sessions.
  2. Positive review outcomes contribute `+0.25` (`Training.tsx:502`), while `recommend()` rounds `(reference + goal + drift + feedback * 100)` to the nearest `100` (`server/analytics.ts:310`). Even 5 consecutive successful reviews (`feedback = +0.25` -> `+25`) cannot cross the `+50` rounding boundary at an exact 100-multiple rating, producing zero difficulty progression (empirically reproduced: `aim` remained `1200` at both `feedback = 0` and `feedback = 0.25`).
- **Realistic impact:** Users who plan ahead or rely on revision progress see no adaptive difficulty adjustment, while a single missed review (`-1`) immediately drops difficulty by `-100`.
- **Recommended fix:** Filter to items that actually have feedback/completion signals *before* taking `.slice(0, 12)` (or only consider `Completed`/`Active` sessions), and calibrate positive review weight or target rounding so sustained positive reviews can move `target`.
- **Estimated complexity:** Low.

### Recommendation Architectural Trade-offs (Informational)

- **Cosmetic spoiler prevention (`server/api.ts:251-263`, `src/Training.tsx:655-659`):** `POST /api/:h/practice` sends full `p.tags` and `why` to the browser; `Training.tsx` merely hides them behind React state (`reveal`). Already documented honestly in `docs/ALGORITHMS.md`.
- **Client-clock acceptance detection (`src/Training.tsx:328-334`):** Comparing Codeforces `creationTimeSeconds` against client `Date.now()` (`s.created`) is susceptible to browser clock skew (already documented in `docs/ALGORITHMS.md`).

---

## 7. Performance and Scalability Findings

### `AUD-08` — Uncached Full-History Reads and Synchronous Event-Loop Aggregation (`overview`, `practice`, `compare`, `peers`)

- **Severity:** Medium | **Category:** Confirmed Defect | **Confidence:** High | **Blocks public deployment:** No (acceptable for tiny initial traffic; blocks moderate concurrency or large profiles)
- **Location:** `server/api.ts:84-106, 182-187, 202-265`, `server/peers.ts:25-46`
- **Explanation:** Every read to `/overview`, `/skills`, `/compare/:other`, `/practice`, and `/peers` fetches all raw JSONB rows from PostgreSQL and executes synchronous JS aggregation on the single Node event loop, with zero caching of either the 24-hour problem catalog (`11,585` rows) or per-snapshot analytics (`(handle, updated, filter)`). `GET /api/:h/skills` calls full `overview()` (fetching `ratings` and computing `contestStats` only to discard them). Worst of all, `server/peers.ts:33-44` runs up to **20 sequential `N+1` full-history queries** and executes full `analyze()` 20 times synchronously per request.
- **Actual Local Measurements (PostgreSQL 16 + Node 24.24.0, this VM):**

| Workload | Scope | Measured Latency / Size |
|---|---|---|
| `GET /api/shashank2401/overview` (cold / warm) | 2,209 subs (DB + `analyze`) | `138.7 ms` / `68.3 ms` |
| `POST /api/shashank2401/practice` | 2,209 subs + 11,585 catalog (DB + `recommend`) | `172.6 ms` |
| `GET /api/shashank2401/compare/shashank2401` | 2 × 2,209 subs (DB + 2 × `analyze`) | `132.1 ms` |
| `GET /api/shashank2401/submissions?q=dp` | 2,209 subs (unindexed JSONB `strpos`) | `7.3 ms` |
| `GET /api/shashank2401/submissions?page=40` | 2,209 subs (`OFFSET 1950`) | `8.1 ms` |
| Synthetic `analyze(10,000 subs)` | CPU only (blocks event loop) | `124.7 ms` |
| Synthetic `analyze(25,000 subs)` | CPU only (blocks event loop) | `223.8 ms` |
| Synthetic `recommend(10k subs, 12 slots, 11,585 catalog)` | CPU only (blocks event loop) | `153.5 ms` |
| Synthetic `peers()` (`20 × 5,000 subs` loop) | CPU only (excludes 20 DB queries for 100k rows) | **`1,168.0 ms`** |
| PostgreSQL storage (`problems`: 11,619 rows) | Table + indexes (`pg_total_relation_size`) | `2,968 kB` (`2,328 kB` + `600 kB`) |
| PostgreSQL storage (`submissions`: 2,209 rows) | Table + indexes (`pg_total_relation_size`) | `1,768 kB` (~`800 B` / submission) |
| Node heap after synthetic 25k + 11.6k benchmark | `process.memoryUsage().heapUsed` | `67.6 MB` |

- **Realistic impact:** For 1–5 concurrent visitors viewing normal profiles (~2,000 submissions), latency is acceptable (`70–175 ms`). However, even a handful of concurrent `/peers` or `/compare` requests on large profiles (10k–25k submissions) will stall the single-threaded event loop for >1 second per request, starving all other visitors and delaying worker heartbeats.
- **Recommended fix:**
  1. Cache the 24-hour catalog in memory (invalidated on `catalog_sync.updated`) — eliminates 11,585-row JSONB queries on every `/practice` call.
  2. Cache or persist lightweight peer summary stats (`solved`, `activeDays`, `tags`) at sync completion time rather than re-analyzing 20 full histories on demand in `server/peers.ts`.
  3. Add a bounded LRU cache keyed by `(handle, updated, zone, since, until, min)` for `overview` (or precompute default unfiltered stats on sync completion).
  4. Avoid calling `overview()` inside `GET /api/:h/skills`.
- **Estimated complexity:** Medium.

### `AUD-18` — Minor Client State & Deep-Offset Pagination Issues

- **Severity:** Low | **Category:** Confirmed Defect | **Confidence:** High | **Blocks public deployment:** No
- **Location:** `src/Training.tsx:339-346, 685`, `server/api.ts:36, 80-81`
- **Explanation:**
  1. `GET /api/:h/submissions` permits `page` up to `100,000` (`OFFSET 4,999,950`) combined with unindexed JSONB substring search (`strpos(lower(concat_ws(...)), ...)`).
  2. In `src/Training.tsx:685`, `Journal` initializes `const [draft, edit] = useState(n.note)` without syncing when `n.note` changes externally (e.g., after import/reload).
  3. In `src/Training.tsx:339-346`, changing a difficulty feedback dropdown calls `update({ ...s, items })`, which also persists any unconfirmed auto-detected `Public AC` items in the same session without clicking "Save detected acceptances".
- **Realistic impact:** Low; deep offsets only hurt very large histories, and the UI edge cases are minor.
- **Recommended fix:** Cap `page` or switch to keyset `(sent, id)` cursor pagination for large histories; key `Journal` on `id(n.p) + ":" + n.note` (or sync on non-dirty change); keep `patch()` updates scoped to `s.items` unless the user clicks "Save detected acceptances".
- **Estimated complexity:** Low–Medium.

---

## 8. Deployment Blockers

Before opening CF Intelligence to public traffic, **all 4 High findings plus 3 operational prerequisites** must be resolved:

| # | Blocker | Type | Why it blocks public launch |
|---|---|---|---|
| 1 | **`AUD-01`** (`trustProxy` missing) | Code defect | Behind a TLS reverse proxy, all users share one IP rate-limit bucket; trivial global DoS of auth and sync. |
| 2 | **`AUD-02`** (unbounded workspaces & unstreamed export) | Code defect | Any signed-in user can write 1 MB per arbitrary handle at `180/min` and OOM `/api/private/export`. |
| 3 | **`AUD-03`** (18 `Intl` zones crash PG 16) | Code defect | Users in `Asia/Calcutta`, `Europe/Kiev`, etc. hit HTTP `500` on filtered Submissions queries. |
| 4 | **`AUD-04`** (unbounded `Retry-After`) | Code defect | A large `Retry-After` freezes the single worker and shutdown indefinitely. |
| 5 | **Live CI verification** | Operational | Local commit `ab6fe73` fixes `.github/workflows/ci.yml` locally, but must be pushed (with approval) and confirmed green remotely. |
| 6 | **Real Google OAuth round-trip** | Operational | Only simulated RS256 OIDC has been tested; real Google consent, redirect URI, cookie flags (`__Host-`), and revocation remain unverified. |
| 7 | **Hosting & backup/restore drill** | Operational | Single-replica Node 24 + managed PostgreSQL 16, HTTPS proxy, least-privilege DB roles, `vercel.json` removal/replacement, and a tested `pg_dump`/`pg_restore` drill are not yet executed. |

---

## 9. Existing Test Coverage Gaps

The existing 18 Vitest tests and 5 Playwright specs cover core happy paths well, but missed every confirmed defect above due to specific blind spots:

1. **No PostgreSQL timezone compatibility test:** `tests/core.test.ts` tests only 4 zones in JS (`UTC`, `Etc/GMT-3`, `Asia/Kolkata`, `America/New_York`) and never tests `zones` against PostgreSQL `AT TIME ZONE` (`AUD-03`).
2. **No reverse-proxy / `X-Forwarded-For` rate-limit test** (`AUD-01`).
3. **No workspace quota / abuse or guest-import overflow test** (`AUD-02`, `AUD-13`).
4. **No `Retry-After` upper-bound or worker `catalog()` failure-recovery test** (`AUD-04`, `AUD-05`).
5. **No graceful `SIGTERM` test during an active multi-page sync** (`AUD-06`).
6. **No `/api/health` degraded-worker test** (`AUD-06`).
7. **No recommendation boundary tests** for explicit `min`/`max` outside `target ± 400` (`AUD-09`), unseen/untagged vs `-1`/`-2` weak topics (`AUD-10`), `options.topic` diversity conflict (`AUD-10`), or unmarked `Planned` sessions wiping feedback (`AUD-11`).
8. **No windowed skill regression test** for post-solve experimental failures (`AUD-12`) or ±1 s virtual contest jitter (`AUD-14`).
9. **No SQL/load test for `peers()`** (`server/peers.ts` SQL query is untested in `tests/database.test.ts`; only pure `summarize()` is tested).
10. **No real browser E2E test against live `server/api.ts` public endpoints** (`e2e/workflows.spec.ts` mocks all `/api/**` routes in Playwright).

---

## 10. Prioritized Remediation Plan

### Phase 1 — Pre-Launch Blockers (Must Fix Before Public Exposure)
1. **Push & verify CI fix (`ab6fe73`)** once approved; confirm remote GitHub Actions passes all steps.
2. **Fix `AUD-01`:** Add validated `TRUST_PROXY` env config in `server/db.ts` and pass to `Fastify()`.
3. **Fix `AUD-02`:** Enforce per-account workspace handle cap (e.g., 20) inside the `FOR UPDATE` transaction, tighten `/api/private/*` write rate limits, and bound/stream `/api/private/export`.
4. **Fix `AUD-03`:** Canonicalize legacy `Intl` timezone aliases and verify all allowed `zones` against PostgreSQL 16 in `tests/database.test.ts`.
5. **Fix `AUD-04`:** Cap in-process `Retry-After` wait (e.g., `<= 120 s`) and fail/requeue gracefully beyond cap.

### Phase 2 — Reliability, Correctness & Abuse Resistance (Strongly Recommended Before Launch)
6. **Fix `AUD-05` & `AUD-06`:** Retry failed `catalog()` after short backoff instead of 1 hour; make `/api/health` reflect degraded worker state cleanly and wire `AbortController` into worker shutdown.
7. **Fix `AUD-07`:** Add per-IP queued-job caps on `POST /api/:h/sync` and separate edge rate limits.
8. **Fix `AUD-08`:** Cache the 24-hour catalog in memory, precompute/store lightweight peer metrics on sync completion (eliminating 20× `N+1` full-history scans), and add bounded snapshot caching for `/overview`.
9. **Fix `AUD-09`, `AUD-10`, `AUD-11`, `AUD-12`, `AUD-13`:** Honor explicit user `min`/`max` ranges, align weak-topic scoring/thresholds, filter unmarked items before slicing feedback, fix windowed post-solve skill penalty, and provide actionable guest-import limit errors.

### Phase 3 — Hardening, Staging Verification & Polish (Pre-GA / Post-Launch)
10. **Fix `AUD-14` – `AUD-18`:** Virtual contest ±120 s clustering, `streak()` clock-skew tolerance, `recommend()` dedup, `x-csrf` on export download, production `upgrade-insecure-requests`, `refresh_rows.problem NOT NULL`, periodic session/signin cleanup, `vercel.json` cleanup.
11. **Operational launch gate:** Provision single-replica Node 24 + PostgreSQL 16 staging host behind HTTPS, run real Google OAuth full lifecycle test (two accounts on same handle), execute documented `pg_dump`/`pg_restore` drill, and run bounded multi-user load verification.

---

## 11. Features and Architectural Decisions Implemented Well

Independent inspection confirmed several genuinely strong engineering practices worth preserving:
- **Zero-dependency, explicit SQL with disciplined transactions:** `server/migrate.ts` applies all schema scripts in one transaction; `persist()` atomically writes problems, submissions, and `cursor_page`; `runJob()` stages refreshes into `refresh_rows` and merges atomically on completion so failed refreshes never corrupt the last good snapshot.
- **Solid OIDC & session security model:** Pinned Google endpoints, RS256 signature verification via `openid-client`, PKCE (`S256`), single-use `DELETE ... RETURNING` sign-in flows, `(issuer, subject)` identity (avoiding email-based account takeover), 256-bit random tokens stored as SHA-256 digests, session rotation on sign-in, `__Host-` + `Secure` cookies on HTTPS, `Origin` + `x-csrf` enforcement on private writes, and `ON DELETE CASCADE` on account deletion.
- **Race-safe private workspace updates:** `SELECT id FROM accounts WHERE id=$1 FOR UPDATE` serializes concurrent workspace writes even before a workspace row exists, reliably turning lost-update races into HTTP `409`.
- **Client-side privacy hygiene:** Private workspace data stays out of TanStack Query's shared cache, `Clock.Provider` remounts private state on `csrf` change, `BroadcastChannel` syncs logout across tabs, and `disableRequestLogging: true` keeps callback queries and cookies out of logs.
- **Fair, polite Codeforces client:** Shared `2,150 ms` start spacing, in-flight URL coalescing, `redirect: "error"`, 20 s abort timeouts, permanent vs transient error classification, and 10-page round-robin requeuing (`requested = now()`) so huge profiles do not starve small ones.
- **Honest analytical semantics:** Lifetime-first deduplication before inclusive window filtering, DST-safe UTC-midnight `shift()`, distinct activity/acceptance/new-problem streaks, explicit handling of Codeforces' `2147483647` sentinel `relativeTimeSeconds`, and transparent caveats about public API coverage.

---

## 12. Remaining Uncertainties

The following areas were **not** (and could not be) verified in this isolated environment and remain open risks until staging validation:
1. **Remote GitHub Actions execution:** Local commit `ab6fe73` has not been pushed; whether `ubuntu-latest` + `pnpm/action-setup@v5` + `actions/setup-node@v5` + Playwright `--with-deps chromium` completes cleanly end-to-end on GitHub runners is unverified until pushed.
2. **Real Google OAuth integration:** No real Google Cloud OAuth credentials exist in this environment. Real consent screen, redirect URI matching behind TLS proxy, `__Host-` cookie behavior across browsers, Google JWKS rotation/caching, and error UX on denied consent are unverified.
3. **Production infrastructure, TLS, and backup restoration:** Managed PostgreSQL TLS certificate verification, least-privilege runtime vs migration DB roles, `pg_dump`/`pg_restore` recovery time objective, and real multi-user concurrency under network latency have not been exercised.
4. **Extreme real-world Codeforces profiles:** Only `shashank2401` (`2,209` submissions) was synced live; extreme real profiles (`15,000–50,000+` submissions, unusual gym/team/rejudge edge cases, or Cloudflare WAF interstitials during sustained syncing) have not been tested against live Codeforces.
5. **Cross-browser & accessibility verification:** Playwright only runs Chromium headless; Safari/WebKit (especially `SameSite=Lax`, `<dialog>`, and `Intl` formatting) and Firefox have not been tested.
