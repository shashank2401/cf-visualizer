# CF Intelligence handoff

## Start here

Read [AGENTS.md](../AGENTS.md) and this file before implementation. The objective is to turn public
Codeforces submissions into reproducible analytics and useful personal practice while protecting private records.

**Implementation baseline** · [v2-development](https://github.com/shashank2401/cf-visualizer/tree/v2-development)
at [f9d11e6](https://github.com/shashank2401/cf-visualizer/commit/f9d11e657e0e637c53a3a3431ef41b5a9e1ac886).
This handoff adds documentation after that checkpoint. Check the actual tip on every checkout.

```sh
git status -sb
git branch --show-current
git log -1 --format='%H %s'
git merge-base --is-ancestor f9d11e6 HEAD
```

Confirm the branch is `v2-development` and the ancestry check succeeds. Inspect changes since the baseline
and relevant source before editing. Preserve user edits. Leave `main` untouched.

## Evidence and release status

- **Verified during Iteration 3 remediation, 2026-12-14.** All 18 confirmed findings from
  [INDEPENDENT_AUDIT.md](INDEPENDENT_AUDIT.md) were addressed across four focused local commits on
  `v2-development` (`3e99c8d`, `2616ac1`, `9fb8d4b`, `21bea4d`; see [REMEDIATION.md](REMEDIATION.md)):
  **16 fixed**, **2 partially fixed with explicit low-priority deferrals** (`AUD-16` bare-GET export link
  compatibility, `AUD-18` keyset cursor pagination). All 4 High code-level launch blockers (`AUD-01`–`AUD-04`)
  are resolved with permanent regression tests.
- **Fresh local validation (all PASS):** `pnpm install --frozen-lockfile`, repeat `pnpm migrate`
  (6 transactional migrations `schema.sql` through `006-hardening.sql`), `pnpm lint`, `pnpm typecheck`,
  `pnpm test` (**38/38** passed across 6 files), `pnpm build` (`1.81 s`), `pnpm e2e` (**5/5** passed in
  `17.7 s`), and `pnpm audit` (`No known vulnerabilities found`). Verified `shashank2401` parity
  (`2,209` submissions, `1,054` OKs, `1,012` solves, UTC `24/19/19`, UTC+3 `32/28/28`, IST `41/41/41`,
  `Asia/Calcutta` filtered query `HTTP 200`) and local latency gains (warm `/overview` `68.3 ms → 3.5 ms`,
  warm `/compare` `132.1 ms → 19.9 ms`, warm `/practice` `172.6 ms → 99.3 ms`, 20-peer cohort `9.8 ms`).
- **Pre-publication verification, 2026-12-14.** Refined `AUD-04` (`server/cf.ts`) to remove the 1-hour
  `MAX_COOLDOWN_MS` truncation so legitimate multi-hour `Retry-After` deadlines (e.g., 24 h) are preserved
  exact without premature requests while individual scheduling waits remain bounded (`<= 15 s` inline,
  `<= 1 s` worker ticks) and Date-overflowing values are rejected. Audited all unpublished commits and
  historical diffs (`047f894..HEAD`) for secrets, credentials, private data, and sensitive unresolved
  details: clean. Re-verified `pnpm lint`, `pnpm typecheck`, `pnpm test` (`38/38`), and `git diff --check`.
- **CI setup fix (`ab6fe73`).** Reordered `pnpm/action-setup@v5` before `actions/setup-node@v5` in
  [ci.yml](../.github/workflows/ci.yml) so `setup-node`'s default package-manager cache finds `pnpm`.
- **Remaining operational launch gates:** Real Google OAuth round-trip behind HTTPS, production
  single-replica Node 24 + PostgreSQL 16 hosting with verified `TRUST_PROXY` topology, removal/replacement
  of incompatible `vercel.json`, and a tested `pg_dump`/`pg_restore` drill. Do not claim full production
  readiness until these gates pass.

## Priorities in order

1. Review local commits on `v2-development`, approve push, and verify remote GitHub Actions passes all steps.
2. Provision a single-replica Node 24 + managed PostgreSQL 16 staging environment behind TLS, configure
   `TRUST_PROXY` to match the reverse proxy, verify real client IP isolation, and retire/replace `vercel.json`.
3. Configure a dedicated Google Cloud Web OAuth client and test the full real sign-in lifecycle (two
   accounts on the same handle, `__Host-` HTTPS cookies, guest import, export, revocation, and deletion).
4. Execute the `pg_dump`/`pg_restore` backup drill in [SECURITY.md](SECURITY.md) with least-privilege DB roles
   and run bounded multi-user concurrency/load checks against staging.
5. Deploy to production only after explicit approval and passing all gates above.

**Deferred until after launch gate** · UI polish, keyset cursor pagination for deep history browsing,
CSRF-protected `POST`/Blob export, and richer weekly/contest coaching features.

## What exists and where to look

| Implementation | Entry points and rationale |
|---|---|
| Iteration 1 · `288656a` to `d1c90a1` | Replaced limited client history with paginated public sync, PostgreSQL snapshots, profile and rating charts, skills, contests, submissions, comparisons, guest practice and revision. |
| Iteration 2 · `43188fb`, `ad80c89`, `f8adcb9`, `f9d11e6` | Added calendar-aware metrics, staged refreshes, optional identity, private workspaces, adaptive sessions, feedback, review history, contest timelines and responsive reports. |
| Client | `src/main.tsx` routes, `data.ts` public query caching, `Dashboard.tsx` filters and reports, `Charts.tsx` plots, `Account.tsx` identity and `Training.tsx` session and journal state. |
| HTTP and jobs | `server/start.ts` serves the Vite build and runs the worker. `api.ts` validates requests. `cf.ts` serializes upstream calls. `sync.ts` persists jobs so browser disconnects do not lose progress. |
| Evidence | `server/analytics.ts` computes streaks, skills, contest observations and deterministic rankings. `server/peers.ts` summarizes local cohorts. `src/calendar.ts` converts civil dates. |
| Storage | `server/migrate.ts` applies `schema.sql`, `002-private.sql` and `003-sync.sql` transactionally. Versioned JSONB simplifies atomic workspace saves. A stale write returns 409. |
| Security and tests | `server/auth.ts` checks identity and ownership. `server/workspace.ts` validates documents and merges guest records. Inspect `tests/*.test.ts`, `tests/interrupt.ts` and `e2e/*.spec.ts`. Keep `tests/provider.ts` and `tests/browser-server.ts` isolated. |

## Local startup

Use Node 24.22 or later in the 24 series, pnpm 11.25.0 and PostgreSQL 16. From the repository root
with Docker Compose v2, guest mode needs no secrets. For an existing development database set
`DATABASE_URL` and omit the Compose command. Confirm the database target before migrations.

```sh
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm migrate
pnpm dev
```

Open http://localhost:5173. Vite proxies the API to port 3001. For a single-origin preview, stop
the dev processes, run `pnpm build && pnpm start` and open http://localhost:3001.
Check `curl -fsS http://localhost:3001/api/health` for queue and worker state. Allow outbound HTTPS to
codeforces.com. Run only one worker. Use `docker compose stop` to retain local database storage.
For test commands and disposable database requirements see [AGENTS.md](../AGENTS.md) and [README](../README.md).

## Correctness and gaps

- Deduplicate by handle and submission ID. Group problems by contest ID and index, falling back to
  problemset, index and name when contest ID is absent. Compute first attempt and first OK across
  available lifetime history before applying inclusive filters. Distinguish attempted, accepted and
  newly solved identities. Lifetime first-try rate includes unresolved problems in its denominator.
- Activity counts days with any submission, acceptance counts any OK and new-problem counts first OK.
  Use one selected timezone for all calendar views. A streak through yesterday is pending today.
- **Historical public snapshot** from [ALGORITHMS.md](ALGORITHMS.md) recorded 2,209 submissions,
  1,054 OKs and 1,012 unique solves versus 1,029 reported on the official profile. Longest runs in
  the order above were 24/19/19 in UTC, 32/28/28 at UTC+3 and 41/41/41 in IST. The official 62-day
  span (23 July–22 September 2024) had gaps in the public data. The 17 missing identities remain
  unexplained. A completed API scan cannot guarantee full coverage. Never hardcode a correction.
- Public acceptance detection runs on viewing an open session. Persist detected progress explicitly.
  A preferred handle is unverified. Peer averages reflect a small local sample. Skill scores are heuristics.
- First loads publish progressively. Refreshes stage rows until successful completion. Retain the shared
  2,150 ms request spacing and Retry-After handling. Offset drift, delayed rejudges, disappeared rows,
  in-memory backoff across restarts and large-history aggregation remain review areas.

## Identity and operations

Google OIDC code flow with PKCE, state, nonce and signed-token checks is implemented. Login is optional.
Identity uses issuer and subject. Private workspaces are scoped by session account and normalized handle.
Review HttpOnly cookie rotation, expiry, Origin and CSRF checks, guest import consent and deletion cascades.
Never store secrets in client variables, Git or logs.

Follow [AUTHENTICATION.md](AUTHENTICATION.md) for consent, test users and a Google Web client.
Set server-only `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `APP_ORIGIN`. For Vite use
`http://localhost:5173` with exact redirect `http://localhost:5173/api/auth/callback`.
Use port 3001 for the built app and separate HTTPS origins and clients for staging and production.

**Hosting assumption** · One always-on Node service behind HTTPS plus persistent PostgreSQL is the
initial design. The existing Vercel SPA rewrite cannot run the worker. Plan least-privilege database
access, migrations, encrypted backups, restoration drills, proxy limits, monitoring and graceful shutdown.
Scaling beyond one replica requires shared quota enforcement and job leases. No provider is selected here.

See [architecture](ARCHITECTURE.md), [security and recovery](SECURITY.md) and [learning guide](LEARNING_GUIDE.md).
After important work update affected guides and this handoff with changes, checkpoint, checks and outcomes,
open issues and next steps. Preserve focused local commits. Never push, merge or deploy without explicit approval.
