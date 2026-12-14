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

- **Verified during handoff, 2026-12-14.** The starting tree was clean and local and remote tips matched
  the baseline. Reviewed the scripts, workflow, key source paths and prior guides. Only agent documentation
  was added. No dependency installation, CI repair or local application test run was part of this change.
- **Confirmed CI failure.** [Verify CF Intelligence, run 49182905125](https://github.com/shashank2401/cf-visualizer/actions/runs/49182905125)
  failed in `actions/setup-node@v5` with “Unable to locate executable file: pnpm”.
  In [ci.yml](../.github/workflows/ci.yml), pnpm setup follows Node setup. Installation, migrations,
  tests and build were skipped. Check newer runs before acting. A setup-order change is a proposed fix.
- **Previously reported locally** in [PROGRESS.md](PROGRESS.md) for Iteration 2. Frozen install,
  repeat migrations, ESLint, strict TypeScript, 18 Vitest tests including SQL and simulated OIDC,
  production build and 5 Chromium workflows passed. The dependency audit then reported no known
  vulnerabilities. Recovery checks included killing a transaction and preserving a stale snapshot.
  These results do not establish a passing hosted workflow or independent security review.
- **Untested or pending.** Real Google sign-in, production configuration, backup restoration, load,
  independent security validation and deployment. Treat the project as development software.

## Priorities in order

1. Fix CI setup. Check pnpm lookup and caching, make the pinned pnpm available before use and verify
   that the hosted job reaches and passes the test and build steps. Get approval before pushing.
2. Conduct an independent source and security review. Inspect input boundaries, SQL, dependencies,
   logs, proxy trust, session handling and test-only routes. Record findings and regression cases.
3. Verify authentication, authorization and private isolation with two accounts using the same handle.
   Exercise expiry, CSRF, switching, conflicting writes, import, export, revocation and deletion.
4. Verify synchronization under crashes, moving pages, duplicate jobs, throttling, timeouts and database
   outages. Check cursor recovery, quota spacing and preservation of successful snapshots.
5. Prepare affordable hosting and a recovery plan. Validate costs, networking, backups and resource limits.
6. Configure real Google OAuth in a controlled environment and test the full lifecycle.
7. Run final validation including CI, browser, security and restore checks. Deploy only with explicit approval.

**Deferred until independent validation** · UI polish and additional features, including richer weekly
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
