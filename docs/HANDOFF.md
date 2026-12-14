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

- **Verified during Iteration 3 independent audit, 2026-12-14.** Established full local environment on
  `v2-development` (Node `24.24.0`, pnpm `11.25.0`, PostgreSQL 16 via Docker Compose, Playwright Chromium
  `v1259`). Freshly re-ran frozen install, repeat idempotent migrations, `pnpm lint`, `pnpm typecheck`,
  `pnpm test` (`18/18` passed), `pnpm build`, `pnpm e2e` (`5/5` passed), `pnpm audit` (0 vulnerabilities),
  and live `shashank2401` sync (`2,209` submissions, `1,054` OKs, `1,012` solves, `11,585` catalog problems)
  with browser preview verification.
- **CI setup fix committed locally (not pushed).** Runs `49179719244`, `49182905125`, and `49184112577`
  all failed in `actions/setup-node@v5` because `package-manager-cache` defaults to `true` before pnpm
  was installed. Local commit `ab6fe73` reorders `pnpm/action-setup@v5` before `actions/setup-node@v5` in
  [ci.yml](../.github/workflows/ci.yml) (YAML/Prettier validated locally; remote GitHub Actions execution
  remains unverified until pushed with approval).
- **Independent audit findings ([INDEPENDENT_AUDIT.md](INDEPENDENT_AUDIT.md)).** Audited auth/OIDC,
  cross-account isolation, API security, DB/sync reliability, analytics correctness, recommendation
  heuristics, and local performance using targeted adversarial scripts (run in external scratch directory;
  no test files added to repo, no application source code modified). Found **18 confirmed defects**
  (`0 Critical`, `4 High`, `9 Medium`, `5 Low`). Verdict: **NOT READY for public launch** until the
  4 High blockers and operational gates below are resolved.
- **Confirmed High launch blockers:**
  1. `AUD-01`: Missing `trustProxy` configuration collapses all Fastify IP rate limits behind a reverse proxy.
  2. `AUD-02`: No per-account workspace handle cap (`PUT /api/private/workspace/:h` accepts 1 MB on arbitrary
     handles at `180/min`) and unstreamed `json_agg` in `GET /api/private/export` risks OOM.
  3. `AUD-03`: 18 of 421 Node `Intl` timezones in `src/calendar.ts` (including `Asia/Calcutta`, `Europe/Kiev`)
     crash PostgreSQL 16 `AT TIME ZONE` queries with HTTP `500`.
  4. `AUD-04`: Unbounded upstream `Retry-After` header can freeze the single sync worker and shutdown for hours.
- **Still untested / external operational gates:** Remote CI run after `ab6fe73`, real Google OAuth round-trip,
  production TLS/proxy hosting, `pg_dump`/`pg_restore` drill, extreme live profiles, and multi-user load test.

## Priorities in order

1. Get approval to push `v2-development` (including `ab6fe73`) and confirm remote GitHub Actions passes all steps.
2. Remediate the 4 High launch blockers (`AUD-01` `trustProxy`, `AUD-02` workspace cap & bounded export,
   `AUD-03` PostgreSQL-safe canonical timezones, `AUD-04` bounded `Retry-After`) with regression tests.
3. Remediate Medium reliability, performance, and correctness findings (`AUD-05` catalog retry backoff,
   `AUD-06` health/shutdown abort signal, `AUD-07` per-IP sync queue limits, `AUD-08` catalog/peer/overview
   caching, `AUD-09`–`AUD-13` recommendation/analytics/merge defects).
4. Remediate Low hardening and edge-case items (`AUD-14`–`AUD-18`) and remove/replace incompatible `vercel.json`.
5. Prepare single-replica Node 24 + PostgreSQL 16 staging host behind HTTPS, run real Google OAuth full
   lifecycle test (two accounts, same handle), and execute the `pg_dump`/`pg_restore` drill.
6. Run final CI, browser, security, and restore validation. Deploy only with explicit approval.

**Deferred until after remediation & launch gate** · UI polish and additional features, including richer weekly
reports, recurring contest bottleneck analysis, expanded benchmarks and recommendation calibration.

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
