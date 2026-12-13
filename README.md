# CF Intelligence

Explore public Codeforces history, diagnose topic gaps and turn missed problems into a practice queue. Start with a handle at **/**, share **/u/handle** or compare two profiles at **/compare/first/second**.

![Profile overview using synchronized Codeforces records](docs/overview.png)

[Search page](docs/landing.png) · [Mobile practice](docs/mobile.png) · [Architecture](docs/ARCHITECTURE.md) · [Metrics and formulas](docs/ALGORITHMS.md) · [Learning guide](docs/LEARNING_GUIDE.md) · [Checkpoint log](docs/PROGRESS.md)

## What works

- Progressive sync with a shared problem catalog, persisted page checkpoints and incremental refresh.
- UTC activity, rating and solve trends, first attempts, language and verdict breakdowns, and searchable, paginated submissions.
- Difficulty-adjusted topic evidence, contest timelines, virtual participation, practice follow-ups and head-to-head ranks.
- Balanced, weak-topic, progression, speed, retry and upsolve practice sets with direct links and selection reasons.
- Browser-local saved queue, mistake journal, editorial flags and scheduled reviews.
- Pairwise comparison for rated and unrated profiles. The optional peer summary needs three other complete profiles within 150 rating points.

## Run locally or in a cloud workspace

Use Node 24.22 or newer in the Node 24 line, pnpm 11.25.0 and Docker Compose v2. Run from the repository root on your development branch. Docker is only needed for the bundled PostgreSQL database.

```sh
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm migrate
pnpm dev
```

Open http://localhost:5173. Vite forwards API requests to port 3001. For a single-origin preview, stop the dev processes and run the following.

```sh
pnpm build
pnpm start
```

Open http://localhost:3001 or forward that port privately from the cloud workspace. Check /api/health for database connectivity. The first lookup may take several minutes for large histories. Refresh progress is visible on the profile. Node uses environment proxy settings. Check outbound HTTPS access to codeforces.com if sync fails.

Defaults match [.env.example](.env.example). Set DATABASE_URL in the environment or an untracked .env to use another PostgreSQL 16 database. HOST defaults to loopback and PORT defaults to 3001. Expose HOST=0.0.0.0 only behind suitable access controls. DISABLE_WORKER=1 is for isolated browser tests. Stop local Postgres with `docker compose stop`. The named volume is local to Docker and may disappear when a cloud machine is replaced.

## Verify

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm exec playwright install --with-deps chromium
pnpm e2e
pnpm audit
```

Vitest needs a disposable PostgreSQL database with schema creation rights and uses the cf_test schema. Export DATABASE_URL in the shell when overriding the test database. Playwright uses system Chromium if present. It mocks API responses and can launch the built app automatically. The screenshots above use real synchronized data.

## Architecture and limits

React 19, strict TypeScript, TanStack Query, Recharts and CSS run in the browser. One Fastify process serves the Vite build and runs one worker. PostgreSQL stores normalized handles and relationships alongside validated JSONB records. Migrations and queries use postgres.js and explicit SQL. No external AI, account system or paid services.

Use a long-running Node service and persistent PostgreSQL with backups. The existing Vercel SPA rewrite alone cannot run the worker. Never expose the Compose credentials in production. The public handle grants no ownership. Notes remain readable to anyone using the same browser profile and can be lost with site data. Topic indices are exploratory. Older rejudges can lag until the next full scan. See the architecture document before hosting.

## Contributing

Branch from v2-development, keep test fixtures isolated from live requests, add regression coverage for changed semantics, and run the checks above. Include migration and rollback considerations for schema changes. Keep .env, generated output and personal notes out of commits. CI verifies changes without deployment.
