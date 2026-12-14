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
- **Iteration 4 UI redesign (Phases 1–5 complete) implemented on branch `ui-redesign` (2026-12-14).**
  See [UI_REDESIGN_PLAN.md](UI_REDESIGN_PLAN.md). Built on `ui-redesign` branched from `d2081ee` with zero backend changes:
  - **Foundation:** Tailwind CSS v4 (`@tailwindcss/vite`), self-hosted Inter & JetBrains Mono variable fonts,
    selective Radix UI primitives (`Dialog`/`Sheet`, `Popover`, `Tooltip`, `Slot`), reusable
    `src/components/ui/*` library, shared `ProblemLink`/`VerdictBadge`/`RatingPill`, searchable `ZonePicker`,
    `⌘K` `HandleSwitcher`, and `Heatmap`.
  - **All surfaces redesigned:** `Landing` (`src/views/Landing.tsx`), `Dashboard` shell & `AccountMenu`
    (`src/Dashboard.tsx`, `src/Account.tsx`), `Overview` & Recharts (`src/views/Overview.tsx`, `src/Charts.tsx`),
    `Skills` (`src/views/Skills.tsx`), `Contests` (`src/views/Contests.tsx`), `Submissions`
    (`src/views/Submissions.tsx`), `Compare` & `Peers` (`src/views/Compare.tsx`), and `Practice` & `Revision`
    (`src/Training.tsx`, replacing `window.confirm()` with an accessible Radix confirmation dialog).
    Removed `src/styles/legacy.css`, unused `src/components/ui/dropdown-menu.tsx`, and unused
    `@radix-ui/react-dropdown-menu`.
  - **Fresh local validation on `ui-redesign` (all PASS):** `pnpm lint`, `pnpm typecheck`, `pnpm test`
    (**41/41**), `pnpm build`, `pnpm e2e` (**6/6**, including new regression test for `⌘K` handle switcher,
    expandable skill diagnostics, Radix session-delete confirmation dialog, and revision queue filters),
    `pnpm audit` (`0` vulnerabilities), `git diff --check`, and visual QA across desktop (`1920×1080`,
    `1440×900`), tablet (`1024×768`), and mobile (`390×844`) in light & dark themes (zero horizontal overflow,
    zero console errors).
- **Upcoming deployment budget constraint (recorded 2026-12-14, not yet implemented):**
  - The hosting budget is **strictly ₹0/month**, including database and domain.
  - Cold starts and on-demand synchronization are accepted for this portfolio side project.
  - Do **not** assume paid hosting (e.g., Hetzner `CX23` or paid Fly.io) for deployment; adapt the
    deployment architecture in the next iteration to fit ₹0/month free-tier constraints while preserving
    security, rate-limit spacing, and data integrity.
- **Remaining operational launch gates:** Adapting deployment and sync scheduling for the ₹0/month constraint,
  real Google OAuth round-trip behind HTTPS, verified `TRUST_PROXY` client IP isolation behind the selected
  free-tier proxy, removal/replacement of incompatible `vercel.json`, and an executed backup/restore drill.

## Priorities in order

1. Review the complete `ui-redesign` branch on GitHub and merge into `v2-development` (only after explicit
   approval) with remote CI verification.
2. Design and implement the **₹0/month** deployment adaptation (free-tier web host + free-tier PostgreSQL +
   free subdomain/HTTPS, cold-start and on-demand sync handling, `/privacy` page, retiring `vercel.json`).
3. Verify real Google OAuth round-trip, `TRUST_PROXY` client IP isolation, and backup/restore drill on the
   deployed staging environment.
4. Promote to public production only after explicit approval and passing all staging gates above.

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
