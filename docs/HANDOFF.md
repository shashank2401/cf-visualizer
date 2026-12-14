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

- **Iteration 3 remediation & remote CI verified (2026-12-14).** Remote `origin/v2-development` at
  `e1bf803ce15e2f9b0a0c3ff88c20d70cbeeabf02` passed all GitHub Actions checks in run `49193027241`
  (including sequential Vitest execution across `cf_test`, `38/38` Vitest tests, `5/5` Playwright tests,
  lint, typecheck, build, and `pnpm audit`). All 18 findings from [INDEPENDENT_AUDIT.md](INDEPENDENT_AUDIT.md)
  were addressed (`16` fixed, `2` low-severity items partially deferred; see [REMEDIATION.md](REMEDIATION.md)).
- **Final verification & targeted fixes completed (2026-12-14, see [FINAL_REVIEW.md](FINAL_REVIEW.md)).**
  Reviewed the full `047f894..e1bf803` diff (`33` files), identified 4 follow-up code issues (`FR-01`–`FR-04`),
  and resolved all 4 in code with targeted regression tests:
  - `FR-01`: Added timezone-aware civil date to `overviewCache` key + 10-minute TTL (`server/api.ts`).
  - `FR-02`: `GET /api/health` now returns structured HTTP `503` when `workerEnabled` & `worker: "inactive"`
    or during a PostgreSQL outage (`db: "down"`).
  - `FR-03`: Unified workspace quota byte accounting on `octet_length(...::jsonb::text)` in `server/auth.ts`.
  - `FR-04`: Wrapped `GET /api/private/export` pre-check (including wrapper overhead) and `.cursor(5)` stream
    in a single `REPEATABLE READ READ ONLY` snapshot and aborted on overflow instead of silently truncating.
  - **Fresh local validation (all PASS):** `pnpm lint`, `pnpm typecheck`, `pnpm test` (**41/41** passed across
    6 files), `pnpm build` (`2.03 s`), `pnpm e2e` (**5/5** passed in `18.6 s`), and `pnpm audit`
    (`No known vulnerabilities found`).
  - **Verdict: READY FOR STAGING DEPLOYMENT** (zero open code-level defects; 4 operational launch gates remain).
- **Deployment & UI redesign plans completed (2026-12-14).**
  - [DEPLOYMENT_PLAN.md](DEPLOYMENT_PLAN.md): Verified December 2026 provider pricing and limits. Recommends
    a single **Hetzner Cloud `CX23`** VPS (`€5.99/mo`, 4 GB RAM, Docker Compose + Caddy TLS) + **Cloudflare R2**
    free tier (`$0`, 10 GB) for encrypted nightly `pg_dump` backups (~`$7.50/mo` incl. domain), with **Fly.io**
    (`~$5.70/mo` net after `$5` credit for 1 GB Machine + Managed Postgres Developer) as the lowest-ops PaaS
    alternative. Explains why serverless free DBs (Neon/Prisma/Render) fail under the 1-second worker poll.
  - [UI_REDESIGN_PLAN.md](UI_REDESIGN_PLAN.md): Recommends **Tailwind CSS v4 + selective shadcn/ui (Radix)
    + existing Lucide React + existing Recharts v3** (rejects Tremor to avoid overlapping libraries) in a
    5-phase Linear/Vercel/GitHub-inspired rollout preserving all backend APIs and E2E hooks.
- **Remaining operational launch gates:** Real Google OAuth round-trip behind HTTPS with an owned domain,
  single-replica Node 24 + PostgreSQL 16 staging deployment with verified `TRUST_PROXY` client IP isolation,
  removal of incompatible `vercel.json`, and an executed `pg_dump`/`pg_restore` drill with least-privilege
  DB roles.

## Priorities in order

1. Prepare deployment artifacts (`Dockerfile`, `compose.prod.yaml`, `Caddyfile`, backup scripts, `/privacy`
   page, retire `vercel.json`) and push approved `v2-development` commits to verify remote CI.
2. Execute [DEPLOYMENT_PLAN.md](DEPLOYMENT_PLAN.md) Phases 1–3: provision staging (Hetzner `CX23` or Fly.io),
   verify `TRUST_PROXY` client IP isolation, test the real Google OAuth lifecycle with two accounts, and
   complete the `pg_dump`/`pg_restore` drill with least-privilege DB roles.
3. Execute [UI_REDESIGN_PLAN.md](UI_REDESIGN_PLAN.md) Phases 1–5 (Tailwind v4 + shadcn/ui + Recharts upgrade)
   either before public promotion or immediately after staging verification.
4. Deploy to production only after explicit approval and passing all staging gates above.

**Deferred post-launch** · `schema_migrations` version table (before next non-idempotent DDL), keyset cursor
pagination (`AUD-18`), CSRF-protected `POST`/Blob export (`AUD-16`), and richer coaching features.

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
