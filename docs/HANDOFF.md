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

- **Iteration 3 remediation & final fixes verified on remote CI (2026-12-14).** Remote `origin/v2-development`
  at `d2081eee4dc3547fd648e002852e1e241e9e30ba` passed all GitHub Actions checks in run `49261287406` (`41/41`
  Vitest tests, `5/5` Playwright tests, lint, typecheck, build, `pnpm audit`). All 18 findings from
  [INDEPENDENT_AUDIT.md](INDEPENDENT_AUDIT.md) and all 4 follow-up findings (`FR-01`–`FR-04`) from
  [FINAL_REVIEW.md](FINAL_REVIEW.md) are resolved.
- **Iteration 4 UI redesign (Phases 1–3) implemented on local branch `ui-redesign` (2026-12-14, unpushed).**
  See [UI_REDESIGN_PLAN.md](UI_REDESIGN_PLAN.md). Built on `ui-redesign` branched from `d2081ee`:
  - **Foundation:** Tailwind CSS v4 (`@tailwindcss/vite`), self-hosted Inter & JetBrains Mono variable fonts,
    selective Radix UI primitives (`Dialog`/`Sheet`, `Popover`, `Tooltip`, `DropdownMenu`, `Slot`), reusable
    `src/components/ui/*` library, searchable `ZonePicker`, `⌘K` `HandleSwitcher`, and `Heatmap`.
  - **Redesigned surfaces:** Landing page (`src/views/Landing.tsx` with interactive workspace preview),
    Application shell (`src/Dashboard.tsx` persistent desktop sidebar, mobile Sheet drawer + tab bar, sticky
    header, filter toolbar with date presets, `AccountMenu` Radix Dialog), and Overview dashboard
    (`src/views/Overview.tsx`, upgraded Recharts `src/Charts.tsx`). Un-redesigned tabs (`Skills`, `Contests`,
    `Practice`, `Revision`, `Submissions`, `Compare`) remain 100% functional under scoped `.legacy-view`.
  - **Fresh local validation on `ui-redesign` (all PASS):** `pnpm lint`, `pnpm typecheck`, `pnpm test`
    (**41/41**), `pnpm build` (`2.07 s`), `pnpm e2e` (**5/5**, updated only the timezone combobox selector in
    `e2e/workflows.spec.ts`), `pnpm audit` (`0` vulnerabilities), and visual QA across `1920×1080`,
    `1440×900`, `1024×768`, and `390×844` (zero horizontal overflow in all 4 viewports, light & dark themes).
- **Remaining operational launch gates (see [DEPLOYMENT_PLAN.md](DEPLOYMENT_PLAN.md)):** Real Google OAuth
  round-trip behind HTTPS with an owned domain, single-replica Node 24 + PostgreSQL 16 staging deployment
  (Hetzner `CX23` or Fly.io) with verified `TRUST_PROXY` client IP isolation, removal of incompatible
  `vercel.json`, and an executed `pg_dump`/`pg_restore` drill with least-privilege DB roles.

## Priorities in order

1. Review the `ui-redesign` visual direction (before/after screenshots and live preview) before deciding
   whether to extend the redesign to Phases 4–5 (`Skills`, `Contests`, `Submissions`, `Compare`, `Practice`,
   `Revision`) and retire `src/styles/legacy.css`.
2. Merge approved UI changes into `v2-development` (only after explicit approval) and verify remote CI.
3. Prepare deployment artifacts (`Dockerfile`, `compose.prod.yaml`, `Caddyfile`, backup scripts, `/privacy`
   page, retire `vercel.json`) and execute [DEPLOYMENT_PLAN.md](DEPLOYMENT_PLAN.md) Phases 1–3 on staging.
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
