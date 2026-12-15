# CF Intelligence

**[Open CF Intelligence](https://cf-intelligence.onrender.com)** · [Run locally](#run-locally) · [How it works](#how-it-works) · [Privacy](https://cf-intelligence.onrender.com/privacy)

CF Intelligence turns public Codeforces submissions into a practice plan. Enter a handle to see which problems took several attempts, where a contest went off track, and which topics might be worth revisiting. You can try it without signing in.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-dark.jpg">
  <img src="docs/screenshots/overview-light.jpg" alt="Profile overview with rating history, distinct solves, first-try rate, a solve streak and a suggested practice topic">
</picture>

*Screenshots use sample data. The displayed estimates and journal entries are illustrative.*

## From a contest to your next practice session

1. **Review a round.** Open Contests to replay submissions in order, see failed attempts before each acceptance and find problems solved later in practice. Compare two handles across shared rated rounds.
2. **Choose a focus.** Expand a topic in Skill Map to see results by difficulty and compare contest attempts with practice. Topics with little evidence are grouped separately.
3. **Build a set.** Pick a time budget and a goal such as Speed, Retry or Upsolve. Keep tags hidden while solving on Codeforces. Record whether you solved independently, used a hint or editorial, or got stuck.
4. **Come back tomorrow.** Today shows your current session and due reviews. Try recalling the key idea before revealing your note. Track repeated mistakes and revisit unresolved problems separately.

<p align="center">
  <img src="docs/screenshots/skill-map.jpg" width="31%" alt="Skill Map showing dynamic programming results by difficulty">
  <img src="docs/screenshots/practice.jpg" width="31%" alt="Practice builder with six modes, time presets and an optional topic">
  <img src="docs/screenshots/review.jpg" width="31%" alt="Focus Review after revealing a note, with four recall grades and the next interval for each">
</p>

## How it works

- **Topic assessment.** A first-try solve carries more weight than a solve after several attempts. The model fits a difficulty level to rated problems, gives recent attempts more weight and splits evidence across tags. Sparse topic estimates stay close to the overall estimate. These are descriptions of past performance, not official ratings or forecasts.
- **Recommendations.** A deterministic ranking combines your goal, difficulty history, topic evidence and practice feedback. It excludes completed and already assigned problems. If too few match your filters, the builder explains what you can change.
- **Revision.** A modified SM-2 schedule uses your recall grades. Forgetting brings a problem back tomorrow. Needing a hint keeps your independent recall streak unchanged. Independent recalls generally extend the interval. Bookmarks stay outside the due queue.

See [Algorithms](docs/ALGORITHMS.md) for scoring rules, worked examples and limitations.

## Run locally

Use Node.js 24.22 or later in the 24.x series, pnpm 11.25.0 and Docker Compose v2. The included Compose file runs PostgreSQL 16 on local port 5432.

```sh
git clone --branch main https://github.com/shashank2401/cf-visualizer.git
cd cf-visualizer
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm migrate
pnpm dev
```

Open [localhost:5173](http://localhost:5173). Vite forwards API requests to Fastify on port 3001. Guest mode needs no OAuth credentials. For four-grade revision on a **fresh local installation**, set `WORKSPACE_V2_WRITES=1` in an untracked `.env` before starting the server. The default keeps new workspaces in compatibility mode. See [.env.example](.env.example) for optional settings.

Stop the dev server with Ctrl+C, then run `docker compose stop` to keep the database volume.

## Architecture

React, TypeScript, Tailwind CSS, Radix UI, TanStack Query and Recharts power the client. One Fastify process serves the production build and API. Its on-demand worker fetches public Codeforces data with rate limits and retries. PostgreSQL stores sync checkpoints, public snapshots and private account workspaces.

[Documentation](docs/README.md) · [Architecture](docs/ARCHITECTURE.md) · [Authentication](docs/AUTHENTICATION.md) · [Security](docs/SECURITY.md) · [Trace a lookup](docs/LEARNING_GUIDE.md) · [Development and tests](AGENTS.md#run-and-verify)

## Privacy and limits

- **Public profiles.** Anyone can look up a handle. The server retains public history for analytics. A handle does not establish ownership. Restricted submissions, rejudges and refresh delays can cause differences from Codeforces totals.
- **Private training.** Guest notes and sessions stay in the browser unless imported. Practice requests send settings, problem identifiers and feedback summaries for ranking. Signing in lets you sync, export or delete private account data. A public acceptance requires confirmation before it counts as a training outcome.
- **Free hosting.** The public site uses Render Free and Neon Free. The first request after inactivity can be slow. Hosting quotas and upstream limits can delay sync. A failed refresh leaves the last successful snapshot available.

CF Intelligence is an independent project and is not affiliated with Codeforces.
