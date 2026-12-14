# CF Intelligence

**Read your history. Train with precision.** Explore a public Codeforces profile, examine the evidence
behind a difficult contest and build a practice session that targets specific weaknesses.

[**Open CF Intelligence**](https://cf-intelligence.onrender.com) · Guest access and GitHub sign-in

[Launch guide](docs/LAUNCH_CHECKLIST.md) · [How the numbers work](docs/ALGORITHMS.md) · [Engineering guide](docs/LEARNING_GUIDE.md)

![CF Intelligence overview showing rating progression and difficulty distribution](docs/release-overview.webp)

[Landing page](docs/release-home.webp) · [Skill diagnostics](docs/release-skills.webp) · Captured locally in Chromium. Profile screenshots use public synchronized records.

## From profile to practice

On the `training-v2` branch, **Explore** opens any public profile. **My Training**
opens `/training`. Confirm a Codeforces handle there to see Today, Practice,
Revision & Journal and Progress & History. Sign-in protects an account. It
cannot verify who owns a handle. Use **Switch handle** to return to saved
workspaces. Guest data stays on this device unless you choose to import it.

- Search a handle or compare two solvers. Inspect rating history, difficulty, activity, head-to-head ranks and small local peer samples.
- Switch timezones and date ranges. Explore activity, acceptance and new-problem streaks, submission filters and contest timelines.
- Review topic evidence and choose balanced, speed, progression, weak-topic, retry or upsolve sessions. Reveal tags when ready.
- Resume a session, distinguish public acceptance evidence from editorial help and record mistakes for spaced review.
- Stay a guest or configure optional GitHub and Google login for private synchronized workspaces.

## Design

```mermaid
flowchart LR
  UI[React and TypeScript] -->|same origin| API[Fastify]
  UI --> Local[Guest browser storage]
  API -->|read and enqueue| DB[(PostgreSQL)]
  API -->|wake| Worker[In-process worker]
  Worker -->|checkpoints| DB
  Worker -->|rate limited| CF[Codeforces public API]
  API -->|optional| Auth[GitHub OAuth or Google OIDC]
```

Vite, Tailwind CSS v4, Radix primitives, Lucide, self-hosted Inter and JetBrains Mono, TanStack Query
and Recharts power the interface. Fastify validates requests with Zod and uses postgres.js with explicit SQL.
One Node process serves the production build and owns a demand-driven synchronization worker.
PostgreSQL keeps the queue, overlapping page checkpoints, staged refreshes and retry deadlines.
Temporary Codeforces failures allow four automatic retries. If they run out, use Retry
after the refresh countdown. A failed refresh keeps the last successful snapshot visible.
Idle connections close so a free database can suspend. The trade-off is slower first visits and delayed work
during sleep. [Architecture](docs/ARCHITECTURE.md)

**Analytics.** First attempts and first accepted submissions come from lifetime public history before windowing.
The skill index compares observed outcomes with a difficulty-based expectation, divides multi-tag evidence
and shrinks sparse samples toward zero. Deterministic ranking considers recent difficulty, goals, prior
attempts, feedback and topic diversity. Public history can omit restricted activity. The scores are heuristics.

**Privacy.** A handle conveys no ownership. Guests keep their journal locally. Optional accounts use
server-managed sessions and versioned private workspaces with explicit import, export and deletion.
Provider identities remain separate. See the in-app `/privacy` page, [authentication](docs/AUTHENTICATION.md)
and [security](docs/SECURITY.md).

## Run locally

Use Node 24.22+ in the 24 series, pnpm 11.25.0 and Docker Compose v2 for PostgreSQL 16.

```sh
git clone --branch v2-development https://github.com/shashank2401/cf-visualizer.git
cd cf-visualizer
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm migrate
pnpm dev
```

Open http://localhost:5173. No credentials are needed for guest mode. Vite proxies requests to port 3001.
See [.env.example](.env.example) for optional settings. Keep local secrets in an untracked .env.
For a single-origin preview stop development processes, run `pnpm build && pnpm start` and open
http://localhost:3001. Use `docker compose stop` to retain data.

## Verification

Use a disposable database with schema creation rights. Export DATABASE_URL in the shell if overriding
the local Compose defaults. The suites share the cf_test schema and run sequentially.

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm exec playwright install --with-deps chromium
pnpm e2e
pnpm audit
git diff --check
```

[GitHub Actions](.github/workflows/ci.yml) runs installation, migrations, static checks, tests, build
and Chromium workflows on pushes and pull requests. Run audit and diff checks locally. Provider tests use
controlled responses. A successful hosted OAuth round trip requires separate validation.

## Free hosting and limits

One Render Free service in Singapore serves the UI and API with a direct Neon Free PostgreSQL connection.
The first request can take longer while the service or database wakes. Sync resumes on demand.
Google sign-in is optional and unverified on this host. See the [operations checklist](docs/LAUNCH_CHECKLIST.md).
[Deployment trade-offs and measurements](docs/DEPLOYMENT_PLAN.md) · [Render configuration](render.yaml)

No uptime guarantee. Quotas can interrupt service, large reports consume memory, and rejudges can lag.
No keep-alive traffic or horizontal scaling. Back up the database before upgrades.

Contributors should read [AGENTS.md](AGENTS.md) and [the handoff](docs/HANDOFF.md) first.
