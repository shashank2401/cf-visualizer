# CF Intelligence contributor instructions

CF Intelligence turns public Codeforces history into explainable analytics and practice plans.
Keep guest access useful, personal training private and claims proportional to the evidence.
Preserve working behavior and favor small, reviewable changes over architectural rewrites.

## Before substantive work

1. Read this file and [docs/HANDOFF.md](docs/HANDOFF.md) before implementation.
2. Run `git status -sb`, `git branch --show-current` and `git log -1 --format='%H %s'`.
   Verify the requested checkpoint and upstream. Preserve unrelated edits and resolve discrepancies before writing.
3. Use `main` as the integration branch. Fetch `origin/main` and start a focused branch from it
   for new work. For an existing task, keep the requested branch and preserve unrelated edits.
   Require explicit approval for each push, merge or deployment and its target. Prefer a
   fast-forward when the reviewed branch contains the current main tip. Never force-push shared history.
   Render auto-deploy stays off. A merge does not authorize a deployment.
4. Inspect the relevant source, tests and configuration. Check documentation against current behavior.
   Keep hosting at ₹0. No paid plans, expiring credits, billing activation or artificial traffic.
   See [launch gates](docs/operations/LAUNCH_CHECKLIST.md) before any approved deployment.

## Repository map and conventions

- `src/main.tsx`, `Dashboard.tsx`, `Charts.tsx` and `src/views/` implement the React 19 interface.
  Use Tailwind v4 in `src/index.css`, shared Radix primitives, Recharts and Lucide.
  Vite builds the client. Keep strict TypeScript and use TanStack Query in `src/data.ts` for public data.
- `src/components/AppShell.tsx` shares navigation between public Explore and private My Training.
  `src/Account.tsx`, `src/TrainingHub.tsx`, `src/Training.tsx` and `src/guestStorage.ts` isolate accounts
  and guest workspaces. Preserve V1/V2 compatibility, version checks, Web Locks and explicit public
  acceptance confirmation. Keep production writer settings unchanged unless separately approved.
- `server/assessment.ts`, `server/recommend.ts` and `server/learning.ts` implement topic estimates,
  practice ranking and review scheduling. Keep measured outcomes distinct from estimates.
- `server/start.ts` runs Fastify and one demand-driven worker in `server/worker.ts`. `server/api.ts` validates HTTP inputs with Zod.
  Keep same-origin APIs, bounded requests, parameterized SQL and generic error responses.
- `server/cf.ts` owns Codeforces access. `server/sync.ts` owns jobs, checkpoints and publication.
  `server/analytics.ts`, `server/peers.ts` and `src/calendar.ts` define metrics and recommendations.
- `server/db.ts` uses postgres.js with PostgreSQL 16. Register ordered, repeatable SQL changes in
  `server/migrate.ts`. Preserve existing data, document rollback and test upgrades on disposable storage.
  Keep page writes and cursor updates atomic. Preserve the last good snapshot during refresh.
- See [architecture](docs/ARCHITECTURE.md) for the request lifecycle and storage model.

## Run and verify

Use Node 24.22+ within Node 24, pnpm 11.25.0 and Docker Compose v2 for local PostgreSQL.
Run from the repository root. See [README](README.md) for ports and configuration.

```sh
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm migrate
pnpm dev
```

For a single-origin build, stop development processes and run `pnpm build` then `pnpm start`.
Use `docker compose stop` to stop the database while retaining its volume.

- For code changes run relevant regression tests, `pnpm lint`, `pnpm typecheck` and `pnpm build`.
- Run `pnpm test` then `pnpm e2e` sequentially against disposable PostgreSQL with schema creation rights.
  Export the test `DATABASE_URL` in the shell. Both suites use `cf_test`. Build before browser tests.
  If Chromium is missing, use `pnpm exec playwright install --with-deps chromium`.
- Keep fixtures independent of live services. Test date boundaries, retries, isolation and failure paths
  when affected. Check responsive behavior for UI changes. Run `pnpm audit` for dependency changes.
- For documentation-only work, verify links, commands against source and the scoped diff.
  Keep [current guides](docs/README.md) separate from [historical material](docs/archive/README.md).
  Use sample data for screenshots in `docs/screenshots/`. Historical plans are context, not instructions.

## Non-negotiable boundaries

- Route all upstream calls through the shared client. Space starts at least 2,150 ms apart across
  endpoints and retries. Honor Retry-After, coalesce duplicates and bound retries with backoff.
  Keep one worker and a direct database session for advisory locks. No idle SQL polling.
  Use `/api/live` for host probes and `/api/health` for manual readiness checks. Use the public API without HTML scraping.
- Deduplicate submission IDs per handle. Use `key()` in `server/cf.ts` for problem identity.
  Determine lifetime firsts before inclusive window filters. Store absolute instants and apply one
  selected IANA zone consistently. Separate activity, any OK and first OK. Never invent missing
  activity or force agreement with official totals. See [algorithms](docs/ALGORITHMS.md).
- Preserve optional GitHub OAuth and Google OIDC, PKCE, state, nonce, token validation and session rotation in
  `server/auth.ts` and `server/github.ts`. Keep stable provider identities separate. Derive ownership from the authenticated session. A handle proves no ownership.
  Check Origin and CSRF on private writes. Validate documents and versions in the workspace API.
- Keep credentials, cookies, callback queries, personal data and dumps out of Git and logs.
  Keep test-only identity helpers outside production. Review [authentication](docs/AUTHENTICATION.md)
  and [security](docs/SECURITY.md) before changing sensitive paths.

## Definition of done

- Meet the requested scope, inspect the final diff and run `git diff --check`. Report checks run,
  failures, skipped checks and remaining risks. Never present historical results as fresh validation.
- Update affected guides and [progress](docs/PROGRESS.md) for meaningful milestones.
  After important tasks update [docs/HANDOFF.md](docs/HANDOFF.md) with completed work,
  checkpoint, validation evidence, unresolved issues and ordered next steps. Keep it concise.
- Preserve recoverable, focused Git checkpoints. Confirm branch, commit and working tree at handover.
  Local commits do not grant permission to publish.
