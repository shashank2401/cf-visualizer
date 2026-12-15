# CF Intelligence — Final Verification Review (Iteration 3)

> Historical record. See the [current guides](../README.md) for setup and operations.

- **Review date:** 2026-12-14
- **Branch:** `v2-development` (synced with `origin/v2-development`; working tree clean at review start; no unfinished changes from the interrupted review session)
- **Reviewed range:** `047f89451c04aa2bf4b795fa8b44924c59ed14da..e1bf803ce15e2f9b0a0c3ff88c20d70cbeeabf02` (9 commits across CI fix, audit, remediation Phases A–D, Retry-After refinement, and sequential Vitest execution)
- **Remote CI reference:** GitHub Actions run `49193027241` passed at `e1bf803`
- **Method:** Direct line-by-line review of every modified server, migration, client, and test file (`33` files, `+2,598 / -253` lines), followed by targeted adversarial tests run outside the repository (`scratch/final_review_checks.ts`) against PostgreSQL 16 (`cf_test`) using actual production Fastify/server modules. No application code was modified during this review.

---

## 1. Executive Verdict

**Production readiness verdict: READY FOR STAGING DEPLOYMENT (all confirmed code-level defects `AUD-01`–`AUD-18` and `FR-01`–`FR-04` resolved; 4 external operational launch gates remain before public production cutover).**

### Summary of Findings & Post-Review Resolution

- **Zero Critical, High, Medium, or Low code-level defects remain open.** All four High blockers from [INDEPENDENT_AUDIT.md](INDEPENDENT_AUDIT.md) (`AUD-01` through `AUD-04`) were verified fixed, and all four follow-up defects discovered during this review (`FR-01` through `FR-04`) were subsequently fixed and verified with targeted regression tests (`41/41` Vitest, `5/5` Playwright, lint, typecheck, build, and `pnpm audit` all passing).
- **Resolved during follow-up remediation (`FR-01`–`FR-04`):**
  - **`FR-01` (Fixed):** `overviewCache` (`server/api.ts`) now includes the timezone-aware civil date (`calendar(f.zone)(Date.now() / 1000)`) in its cache key and enforces a bounded 10-minute TTL (`OVERVIEW_CACHE_TTL_MS = 600_000`).
  - **`FR-02` (Fixed):** `GET /api/health` (`server/api.ts`) now returns HTTP `503` with `ok: false, ready: false` whenever `workerEnabled` is true and `worker` is `"inactive"` or `"delayed"`, and catches database errors to return structured HTTP `503` JSON (`db: "down"`, `queue: null`).
  - **`FR-03` (Fixed):** `PUT /api/private/workspace/:h` (`server/auth.ts`) now measures both existing and incoming documents identically via PostgreSQL `octet_length(...::jsonb::text)`.
  - **`FR-04` (Fixed):** `GET /api/private/export` (`server/auth.ts`) now runs its account lookup, overhead-inclusive byte pre-check, and `.cursor(5)` stream inside one `REPEATABLE READ READ ONLY` transaction on a reserved connection (with guaranteed rollback/release), and aborts on overflow instead of silently truncating valid JSON.
- **Operational launch gates remain mandatory:** Staging deployment behind HTTPS with verified `TRUST_PROXY` client IP isolation, a real Google OAuth round-trip with an owned domain, removal/replacement of incompatible `vercel.json`, and an executed `pg_dump`/`pg_restore` drill with least-privilege database roles.

---

## 2. Priority-Area Verification Results

### 2.1 Authentication and Cross-Account Isolation — **VERIFIED SOUND**

- **Code inspected:** `server/auth.ts:1-332`, `server/workspace.ts:1-126`, `src/Account.tsx:1-245`
- **Verified controls:**
  - Google OIDC uses pinned endpoints (`server/auth.ts:54-66`), PKCE `S256`, `state`, `nonce`, `RS256` non-repudiation checks, atomic `DELETE ... RETURNING` flow consumption (`line 130`), `email_verified === true`, `iss` and `azp` verification (`lines 141-147`), and advisory-locked identity creation (`line 150`).
  - Session tokens use `randomBytes(32)` stored as SHA-256 hex digests; login deletes any prior session cookie digest (`line 159`) and issues a fresh cookie (`__Host-cfi` with `Secure; HttpOnly; SameSite=Lax; Path=/` when `APP_ORIGIN` is `https://`).
  - Every private read/write derives ownership strictly from `owner(req)` populated from the verified session (`lines 171-187`), with exact `Origin` and `x-csrf` checks on all non-GET private routes.
  - **Fresh targeted test (`final_review_checks.ts`):** Two synthetic accounts (`revA`, `revB`) operating on the exact same Codeforces handle (`shared_h`) confirmed zero leakage: after Account A saved 500 notes, Account B read `{ version: 0, notes: {} }` and wrote its own workspace with HTTP `200`.
- **Remaining caveat:** Real Google OAuth consent, HTTPS `__Host-` cookies, and production callback behavior remain unverified until staging deployment (expected, as no Google OAuth credentials exist in this environment).

### 2.2 Trusted Reverse Proxy Configuration and Rate Limiting — **VERIFIED SOUND (WITH DEPLOYMENT GUARDRAILS)**

- **Code inspected:** `server/db.ts:4-43, 59-62`, `server/api.ts:186-206, 267-285`
- **Verified controls:**
  - `parseTrustProxy()` defaults to `false`, explicitly throws on `"true"`, accepts hop counts `1..10` (compiled to `(_address, hop) => hop < hops`), and validates `loopback`/`linklocal`/`uniquelocal` keywords plus IPv4/IPv6/CIDR ranges via `node:net.isIP`.
  - **Fresh targeted test (`final_review_checks.ts`) — hop-count mode via real Fastify `app()`:**
    - `parseTrustProxy("1")` with `remoteAddress: "10.0.0.2"` isolated 14 distinct `X-Forwarded-For` clients (`14/14` returned `302`).
    - Prepending rotating spoofed IPs (`198.51.100.i, 203.0.113.99`) behind `10.0.0.2` correctly rate-limited the real client on request `#13` (`429`).
    - **Important deployment constraint verified:** Sending `X-Forwarded-For` *directly* to an app configured with `TRUST_PROXY=1` allowed rate-limit bypass (`14/14` returned `302`), because numeric hop counts trust the TCP peer regardless of address. Therefore, `TRUST_PROXY=1` is safe **only** when the Node origin is unreachable directly from the internet (e.g., behind Fly Proxy/Render/Railway or a firewalled VPS). On a self-hosted VPS, prefer `TRUST_PROXY=loopback` or the exact Caddy Docker bridge CIDR plus host firewalling.
  - **Important operational amplification verified (`final_review_checks.ts`):** Because `POST /api/:h/sync` keys per-client admission (`MAX_QUEUED_PER_CLIENT = 3`) on `clientKey(req.ip)`, leaving `TRUST_PROXY=false` behind a reverse proxy collapses the entire site's sync queue to **3 concurrent queued/syncing profiles globally** (4 distinct `X-Forwarded-For` requests returned `[202, 202, 202, 429]`). Staging verification of `TRUST_PROXY` is therefore a hard launch gate.

### 2.3 Transactional Workspace Quotas and Bounded Exports — **VERIFIED WITH TWO LOW ISSUES (`FR-03`, `FR-04`)**

- **Code inspected:** `server/auth.ts:16-19, 204-253, 267-327`, `server/workspace.ts:79-125`
- **Verified controls:**
  - `PUT /api/private/workspace/:h` serializes per-account writes via `SELECT id FROM accounts WHERE id=$1 FOR UPDATE` (`line 281`), enforces optimistic concurrency (`409`), `MAX_WORKSPACES_PER_ACCOUNT = 25`, `MAX_WORKSPACE_BYTES = 1_000_000`, `MAX_ACCOUNT_STORAGE_BYTES = 5_000_000`, and `MergeLimitError` (`422` with exact combined note/session counts).
  - Route rate limits were tightened to `60/min` on workspace PUTs and `20/min` on settings, export, logout, revoke, and account deletion.
  - `GET /api/private/export` streams rows in batches of 5 via `postgres.js` `.cursor(5)` instead of unstreamed `json_agg(...)`.
- **Confirmed low-severity issues:**
  - **`FR-03` (Asymmetric byte accounting):** Existing workspace bytes are measured in PostgreSQL via `octet_length(document::text)` while the incoming document is measured via `Buffer.byteLength(JSON.stringify(next))`. Empirically measured on a realistic 500-note workspace: `196,201` bytes compact vs `213,203` bytes in `jsonb::text` (**+8.7% expansion** from PostgreSQL pretty-spacing after `:` and `,`). Effective compact capacity is therefore ~`4.6 MB` rather than `5.0 MB`, and a save right near 5 MB can expand slightly over 5 MB once stored.
  - **`FR-04` (Export silent truncation guard):** Under normal 5 MB quotas with the 6 MB export cap (and `jsonb::text` always larger than compact `JSON.stringify`), normal accounts will not hit the streaming break (`server/auth.ts:237`); empirically, 6 workspaces totaling `6,010,866` `document::text` bytes were cleanly rejected by the pre-check with HTTP `413`. However, because the pre-check (`line 206`) and cursor scan (`line 225`) do not share a repeatable-read snapshot, concurrent growth past `6 MB` (or legacy pre-quota rows) would silently break out of the loop and return HTTP `200` with valid but truncated JSON and no indicator.

### 2.4 Persistent Upstream Cooldowns and Worker Reliability — **VERIFIED WITH ONE LOW ISSUE (`FR-02`)**

- **Code inspected:** `server/cf.ts:60-217`, `server/sync.ts:20-33, 131-245`, `server/start.ts:18-107`, `server/api.ts:237-266`
- **Verified controls:**
  - `parseRetryAfter()` (`server/cf.ts:80-94`) preserves legitimate multi-hour `Retry-After` headers without premature shortening (`d010a2f`), while rejecting `<= 0`, malformed strings, and values exceeding `MAX_DATE_MS`.
  - Delays `> 15 s` (`INLINE_RETRY_CAP_MS`) never block inside `sleep()`: they persist monotonically to `upstream_state.cooldown_until`, throw `CooldownError`, requeue the profile preserving `cursor_page` and `refresh_rows`, and yield to `start.ts`, which refreshes heartbeats (`beat()`) in `<= 1 s` abortable ticks.
  - `AbortController` wired from `SIGINT`/`SIGTERM` aborts active sleeps, fetches, and page loops; interrupted refreshes requeue cleanly without destroying `refresh_rows` or replacing the last good `submissions` snapshot.
  - Transient `catalog()` failures use bounded exponential backoff (`30 s` → `60 s` → `2 m` → `4 m` → `8 m` → `15 m` cap) and only advance `check` by 1 hour after success.
- **Confirmed low-severity issue (`FR-02`):**
  - Empirically verified (`final_review_checks.ts`): when `workerEnabled = true` and `heartbeat = 0` (startup window before the first `beat()`, or if worker startup hangs prior to `beat()`), `GET /api/health` returns **HTTP `200`** with `{"ok": true, "db": "ok", "live": true, "ready": false, "workerEnabled": true, "queue": 0, "worker": "inactive"}`. `ok: true` and HTTP `200` contradict `ready: false`. Additionally, during a PostgreSQL outage, `/api/health` falls into the generic error handler and returns HTTP `500` rather than structured `503` JSON (`db: "down"`).
- **Operational trade-off confirmed (`final_review_checks.ts`):**
  - Because multi-hour `Retry-After` values are intentionally preserved exact, a rogue or extreme upstream header (e.g., `Retry-After: 31536000`) persists `2027-12-14T00:00:00.000Z` monotonically in `upstream_state` until cleared manually. Production monitoring must alert if `worker === "cooldown"` persists beyond 24 hours, and the operator runbook must document resetting `upstream_state`.

### 2.5 Synchronization Reliability and Queue Abuse Protection — **VERIFIED SOUND**

- **Code inspected:** `server/sync.ts:37-73, 131-223`, `server/cf.ts:221-279`
- **Verified controls:**
  - Global queue bound (`24`) and per-client bound (`3` active `queued`/`syncing` handles per hashed IP `profiles.queued_by`) execute atomically under `pg_advisory_xact_lock(74361)`. Duplicate requests coalesce without consuming additional client slots, and `queued_by` clears on completion or failure.
  - `user.rating` is fetched only on the final batch (`!cursor`), saving 1 upstream call per intermediate 10-page batch.
  - Bounded gap backstepping (`<= 3` backsteps per `pages()` call) recovers from `> 50` mid-scan upstream deletions within a batch.
- **Documented external limitations (non-defects):**
  - Gap backstepping does not span requeued 10-page batch boundaries (`prevIds` resets on resume), and Codeforces' offset API cannot guarantee snapshot isolation for arbitrarily large mid-scan mutations.
  - IPv6 clients rotating addresses within a `/64` or distributed multi-IP bots can still bypass per-IP limits; edge/proxy rate limiting remains the right defense layer.

### 2.6 Cache Invalidation and Stale Analytics — **ONE CONFIRMED MEDIUM DEFECT (`FR-01`)**

- **Code inspected:** `server/api.ts:61-94, 145-185, 290-308`, `server/cache.ts:1-52`, `server/peers.ts:35-65`
- **Verified strengths:**
  - Private account workspaces are strictly excluded from all shared caches.
  - `BoundedCache` enforces entry count, approximate byte budget, and optional TTL with LRU eviction.
  - `cachedCatalog()` checks `catalog_sync.updated` every 30 s and is invalidated immediately by `invalidateCatalogCache()` after a worker catalog refresh (`server/start.ts:72`).
  - `computePeerStats()` SQL matches `analyze()` first-OK problem/tag deduplication semantics and eliminates the `20× N+1` full-history peer scan.
  - `peersCache` carries a 60-second TTL, bounding staleness when a peer profile updates.
- **Confirmed Medium defect (`FR-01`):**
  - **Location:** `server/api.ts:61, 148-159`
  - **Defect:** `overviewCache` is created with `ttlMs = 0` (infinite lifetime until eviction or key change), and `cacheKey` (`[h, s.state, stamp, s.progress, f.zone, f.since, f.until, f.min]`) omits the current civil date in `f.zone`. Because `analyze()` computes `streak`, `acceptStreak`, `solveStreak`, and 90-day skill recency relative to `Date.now()`, cached `/overview`, `/skills`, and `/compare/:other` responses serve **stale streak states across midnight rollovers and for days afterward** whenever `profiles.updated` has not changed (including during the 15-minute `fresh` window immediately after midnight or on `/compare/:other`, which does not re-sync `other`).
  - **Fresh reproduction (`final_review_checks.ts`):**
    - Profile with submission on `2026-12-13` queried at `2026-12-14T23:59:00Z` -> cached `{ current: 1, state: "pending today" }`.
    - Clock advanced 2 minutes to `2026-12-15T00:01:00Z` -> cache hit returned `{ current: 1, state: "pending today" }` (incorrect; streak is broken).
    - Clock advanced 3 days to `2026-12-17T23:59:00Z` -> cache hit **still** returned `{ current: 1, state: "pending today" }`.
    - Clearing cache returned ground truth `{ current: 0, state: "broken" }`.
  - **Recommended fix (trivial, ~2 lines):** Include `calendar(f.zone)(Date.now() / 1000)` in `cacheKey` (and optionally add a bounded TTL such as `10 * 60_000` ms so 90-day recency weights cannot linger indefinitely).
- **Non-defect sizing note:** `overviewCache`'s `25 MB` cap is measured by `JSON.stringify` byte length (`server/api.ts:181`), whereas V8 JS object graphs occupy roughly `2×–3×` that size in heap (~`50–75 MB` worst-case across 80 large profiles). That is well within a `1–4 GB` deployment footprint, though worth keeping in mind on `512 MB` instances.

### 2.7 Database Migration Safety — **SAFE TODAY, VERSION TABLE RECOMMENDED BEFORE FUTURE SCHEMA WORK**

- **Code inspected:** `server/migrate.ts:1-16`, `server/schema.sql`, `server/002-private.sql` through `server/006-hardening.sql`
- **Assessment:**
  - All 6 scripts execute atomically inside one `sql.begin(...)` transaction and are currently idempotent (`IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, guarded `DELETE`).
  - **Limitation 1 (No migration registry):** `server/migrate.ts` has no `schema_migrations` table and re-runs all 6 SQL files on every deploy. Adding future non-idempotent migrations (backfills, renames, type changes) will require introducing a version table first.
  - **Limitation 2 (Lock on repeat run):** `server/006-hardening.sql` re-runs `DELETE FROM refresh_rows WHERE problem IS NULL` and `ALTER TABLE refresh_rows ALTER COLUMN problem SET NOT NULL` on every deploy, acquiring an `ACCESS EXCLUSIVE` lock on `refresh_rows`. Because deploys must already stop the single worker before migrating, this is safe under stop-migrate-start deploys, but should not be run concurrently with active sync writes.
  - **Limitation 3 (Role grants):** `004-reliability.sql` creates `upstream_state`, and `server/peers.ts:56` performs lazy `UPDATE profiles SET peer_stats=...` during `GET /api/:h/peers`. Production least-privilege runtime DB roles must hold `SELECT, INSERT, UPDATE, DELETE` on all application tables including `upstream_state` (with `ALTER DEFAULT PRIVILEGES` configured for the migration role).

### 2.8 Regression Test Quality — **STRONG COVERAGE, FOUR TARGETED GAPS**

- **Code inspected:** `tests/security.test.ts` (`396` lines), `tests/reliability.test.ts` (`286` lines), `tests/correctness.test.ts` (`380` lines), `e2e/account.spec.ts`, `e2e/workflows.spec.ts`
- **Strengths:**
  - Tests genuinely exercise production Fastify routes, PostgreSQL 16 `AT TIME ZONE` across every canonical zone, real `FOR UPDATE` 3-way concurrency races, real advisory-locked queue bursts, streamed cursor exports, and non-trivial analytics/recommendation regressions—not tautological formula copies.
  - Commit `e1bf803` (`vitest run --no-file-parallelism tests`) eliminated the CI race against the shared `cf_test` schema.
- **Identified coverage gaps (non-blocking, good candidates for next cleanup):**
  1. **No test for `overviewCache` civil-date rollover (`FR-01`)** — `tests/reliability.test.ts:206-225` tests invalidation on `updated` change, not midnight clock rollover.
  2. **No Fastify integration test for hop-count `TRUST_PROXY`** — `tests/security.test.ts` unit-tests `parseTrustProxy("1")` directly and tests Fastify with `["127.0.0.1"]`, omitting `app(false, config, parseTrustProxy("1"))` (verified in our scratch run above).
  3. **No integration test of `server/start.ts` worker loop** — `start.ts` startup cooldown recovery, `SIGTERM` drain, and catalog failure loop are verified only through unit helpers (`nextCatalogDelay`, `sleep`, `runJob`), not end-to-end process signaling.
  4. **`e2e/workflows.spec.ts` mocks all `/api/**` routes** — protects UI flows cleanly without upstream flakiness, while `e2e/account.spec.ts` hits the real local server and PostgreSQL `cf_test`. Note also `tests/reliability.test.ts` relies on real `2,150 ms` spacing (~`17 s` runtime) and `runJob()` claims any queued row in `cf_test` if a prior run aborted dirty.

### 2.9 Analytics and Recommendation Correctness — **VERIFIED SOUND**

- **Code inspected:** `server/analytics.ts:1-557`, `server/workspace.ts:84-103`, `src/Training.tsx:22-39, 457-663`, `src/calendar.ts:1-52`
- **Verified fixes:**
  - `AUD-09`: `customRange` activates only when `options.min > 0 || options.max < 5000` (matching `Training.tsx` defaults `min: 0, max: 5000`), correctly bypassing `distance > 400` and clamping `target` and staged `aim` into `[Math.max(800, min), max]`.
  - `AUD-10`: `Weak topics` requires `adjustment <= -3` (matching `Dashboard.tsx:265, 529`), unseen/untagged fallback is `0` instead of `-3`, and explicit `options.topic` explains on the requested topic while diversifying on secondary tags.
  - `AUD-11`: `computeFeedback()` filters to items with feedback/editorial signals *before* `.slice(0, 12)` so unmarked `Planned` sessions preserve prior feedback; positive reviews (`+0.5`) with `feedback * 120` symmetrically cross the 100-point rounding threshold. (Note: small mixed feedback with `|f| < ~0.42` still rounds to `0`—a normal quantization trade-off, not a defect.)
  - `AUD-12`: Windowed skill evidence skips problems whose lifetime first `OK` predates `since`, preventing post-solve tinkering from penalizing solved topics while still crediting problems first failed before `since` and solved inside the window.
  - `AUD-14` & `AUD-15`: Virtual runs cluster within `±120 s`, `streak()` treats `last >= today` as `"active"`, `recommend()` deduplicates and tie-breaks by `id`, and `count = 3` stages `[-100, 0, +200]`.
  - `AUD-03`: All 18 legacy `Intl` aliases map cleanly to PostgreSQL-16-compatible canonical IANA names in `src/calendar.ts`, and unsupported zones return HTTP `400`.

---

## 3. Consolidated Review Issues & Resolution Table

| ID | Severity | Status | Location | Evidence / Resolution | Blocks Launch? |
|---|---|---|---|---|---|
| **FR-01** | **Medium** | **Fixed** | `server/api.ts` | Added `calendar(f.zone)(Date.now() / 1000)` to `overviewCache` key and bounded TTL (`OVERVIEW_CACHE_TTL_MS = 10 min`). Regression test in `tests/reliability.test.ts` (PASS). | No |
| **FR-02** | **Low** | **Fixed** | `server/api.ts` | `GET /api/health` returns HTTP `503` (`ok: false, ready: false`) when `workerEnabled && !ready`, and catches DB failures to return structured HTTP `503` (`db: "down", queue: null`). Regression tests in `tests/reliability.test.ts` (PASS). | No |
| **FR-03** | **Low** | **Fixed** | `server/auth.ts` | `PUT /api/private/workspace/:h` now measures both existing and incoming documents with `octet_length(...::jsonb::text)` inside the `FOR UPDATE` transaction. Boundary regression test in `tests/security.test.ts` (PASS). | No |
| **FR-04** | **Low** | **Fixed** | `server/auth.ts` | `GET /api/private/export` runs pre-check (including per-workspace wrapper overhead) and `.cursor(5)` inside a single `REPEATABLE READ READ ONLY` snapshot on a reserved connection and throws rather than silently truncating. Regression tests in `tests/security.test.ts` (PASS). | No |
| **OP-01** | **High (Ops)** | Open (Ops gate) | Hosting / `.env` / `server/db.ts` | Misconfigured `TRUST_PROXY` collapses both rate limits (`12/min`) and sync admission (`3` global slots). Numeric `TRUST_PROXY=1` allows spoofing if origin is directly reachable. Must be matched to proxy topology and verified in staging. | **Yes (Operational gate)** |
| **OP-02** | **High (Ops)** | Open (Ops gate) | `server/auth.ts` / Google Cloud | Real Google OAuth round-trip over HTTPS (`__Host-` cookies, owned domain verification for public consent screen) has not been executed yet. | **Yes (Operational gate)** |
| **OP-03** | **High (Ops)** | Open (Ops gate) | `vercel.json` / DB backups | Incompatible `vercel.json` remains in repo; production hosting, least-privilege DB roles, `pg_dump`/`pg_restore` drill, and `>24h` cooldown monitoring/runbook are not yet provisioned. | **Yes (Operational gate)** |
| **LT-01** | **Info** | Architectural limitation | `server/migrate.ts`, `server/start.ts`, `server/cf.ts` | No `schema_migrations` table; no forced-exit timeout in `stop()`; gap backstepping does not span 10-page batch boundaries; single-worker limit; bare-GET export (`AUD-16`) and `OFFSET` pagination (`AUD-18`) deferred. | No |

---

## 4. Recommended Next Actions Before Launch

1. **Execute [DEPLOYMENT_PLAN.md](../operations/DEPLOYMENT_PLAN.md):** Prepare deployment artifacts (`Dockerfile`, `compose.prod.yaml`, `Caddyfile`, backup scripts, `/privacy` page, retire `vercel.json`), provision staging, verify `TRUST_PROXY` IP isolation, complete the real Google OAuth round-trip, and run the `pg_dump`/`pg_restore` drill.
2. **Execute [UI_REDESIGN_PLAN.md](UI_REDESIGN_PLAN.md)** in clean phases (either right before public promotion or immediately after staging verification).
