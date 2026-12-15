# Deployment decision · ₹0 per month

**Production architecture, 14 December 2026** — one Render Free Node web service and one Neon Free
Postgres project in nearby regions. Use the assigned HTTPS hostname. The database outlives a
web process. A single origin keeps the API, cookies, OAuth callbacks and Vite assets together.
No separate worker service, paid domain, scheduled pings, paid authentication or expiring credits.

[Launch checklist](LAUNCH_CHECKLIST.md) · [Blueprint](../../render.yaml) · [Recovery](../SECURITY.md)

## Evidence and budget gates

The cloud proxy denied direct access to provider documentation sites (HTTP CONNECT 403).
Official GitHub sources were available for the facts marked **verified** below. Links to the
other provider pages are for rechecking before signup. The operator subsequently confirmed both Free plans,
Singapore hosting, GitHub login and live Codeforces access. The comparison below records prelaunch research.

| Candidate | Evidence, limits and decision |
|---|---|
| [Render Free](https://render.com/docs/free) · [pricing](https://render.com/pricing) | **Verified** Render's [official client](https://github.com/render-oss/terraform-provider-render/blob/e98b5cfb4ad3c542a6d7d4af11aa0c12d6d367be/internal/client/types_gen.go) defines Free and Node. Its [web service spec](https://github.com/render-oss/terraform-provider-render/blob/e98b5cfb4ad3c542a6d7d4af11aa0c12d6d367be/docs/resources/web_service.md) supports a health path and disabled automatic deployments. **Planning assumptions only** — 512 MiB, 0.1 CPU, 750 free instance hours per workspace/month, sleep after 15 minutes and wake on HTTP. Verify all of these, [Node version](https://render.com/docs/node-version), HTTPS *.onrender.com, bandwidth/build quotas, card requirements and suspension without charges. Ephemeral disk is sufficient. Avoid time-limited Render Postgres. |
| [Koyeb Free](https://www.koyeb.com/docs/reference/instances) · [pricing](https://www.koyeb.com/pricing) | Possible Node 24 container and HTTPS *.koyeb.app fallback. A free instance around 512 MB and 0.1 vCPU with idle scale-to-zero is an **unverified assumption**. CPU, hours, wake delay, eligibility, payment verification and overage behavior were unavailable. No local data durability assumed. Do not activate if billing or a trial is required. |
| [Neon Free](https://neon.com/docs/introduction/plans) | **Verified** [plan source](https://github.com/neondatabase/website/blob/c560bec6ea13848738ad957c3c6be83d7985b0ec/content/docs/introduction/plans.md) lists $0, 100 CU-hours and 5 GB public transfer per project per month, 1 GB per project (20 GB account total), autoscaling to 2 CU / 8 GB RAM, five-minute scale-to-zero. Connections wake compute. Compute or egress exhaustion suspends the project until reset or voluntary upgrade. Storage exhaustion can block writes including deletes. Six-hour history up to 1 GB of changes and one manual snapshot. Use manual dumps too. |
| [Supabase Free](https://supabase.com/docs/guides/platform/billing-on-supabase) | **Verified** [billing](https://github.com/supabase/supabase/blob/100fc86377dee58581a3cef170d8956a8e18a2c1/apps/docs/content/guides/platform/billing-on-supabase.mdx) lists 500 MB per database and 5 GB egress. [Low activity over seven days can pause a project](https://supabase.com/docs/guides/platform/free-project-pausing), requiring restoration from the dashboard. Plan for [manual backups](https://supabase.com/docs/guides/platform/backups). Verify CPU, RAM, connectivity, direct/session pooling, overage limits and recovery window. Smaller storage and a manual pause are less convenient for a portfolio. |
| [Cloud Run](https://cloud.google.com/run/pricing) and static hosting | Node containers could serve HTTPS but metered overages and CPU outside requests need separate safeguards. A static SPA alone cannot execute Fastify, OAuth or jobs. Neither is the launch path. |

Both database services are remote PostgreSQL options, independent of the web runtime and OAuth.
The app needs outgoing HTTPS to Codeforces and enabled identity providers plus TCP/TLS to Postgres.
Hosted cold-start times, Google eligibility and actual quota consumption remain unmeasured.
Use a **direct** Neon endpoint. [Neon pooling](https://neon.com/docs/connect/connection-pooling)
uses transaction mode, incompatible with the session advisory lock. Production validates TLS.
Three API connections time out after 20 idle seconds. One dedicated worker session closes on drain
with a 120-second database idle timeout as a safeguard against abandoned locks.

**Budget rule** — use new, isolated Free/Hobby workspaces with no payment method, paid add-ons,
purchase commitments or automatic upgrades. Check current quotas, build allowances and hard stops
in the dashboards first. If a card, billable overage, paid conversion or temporary credit is required,
stop. Accept suspension and wait for the free allocation to reset. Never enable a paid fallback.

## Capacity evidence

Local Node 24.22.3, PostgreSQL 16, one process, production assets. Values are observations on the
development machine, not Render benchmarks. Three current screenshots are linked from [README](../../README.md).

- Live server RSS after Chromium visited the landing page, privacy, overview and skills was about
  131 MiB. A separate bounded Node process measured 67 MiB baseline, 87 MiB after loading 11,585
  catalog entries and 2,209 submissions. Analysis took 119 ms and ranking 198 ms, reaching 116 MiB RSS.
  Repeating those submissions ten times with different IDs gave 22,090 rows, 378 ms analysis,
  434 ms ranking and 172 MiB peak RSS. This repeats problem identities and understates high-cardinality
  or simultaneous workloads. Hosting CPU may be much slower.
- Four simultaneous heavy requests are admitted per process. New ones get 503 when busy or above
  400 MiB production RSS. The 320 MiB V8 old-space target excludes native memory. Neither limit
  guarantees immunity to OOM. Full histories remain intact. Overview and peer cache budgets are
  8 and 2 decimal MB of serialized data. JS objects cost more. The shared catalog snapshot was
  about 1.36 million serialized characters. A cold profile read can transfer much more than the chart response.
- Local `pg_total_relation_size` including indexes was 1,835,008 bytes for 2,410 submissions
  across two profiles, roughly 761 bytes/row. Problems occupied 3.33 MB. Including ratings and
  index growth, **assume** 2 MB per 2,200-submission profile. Reserving 400 MB of 1,000 MB
  for schema, catalog, staging, bloat and private data leaves about **300 ordinary profiles**.
  Fifty accounts each using 5 MB would consume 250 MB before overhead. Monitor storage and egress
  well before those estimates. No eviction of private data. Exports stream in batches with a 6 MB ceiling.
- At 0.25 CU, 100 CU-hours allows 400 active hours. At 1 CU it allows 100. Constant activity
  for 730 hours even at 0.25 CU exceeds Free. The idle worker has no recurring SQL poll.
  After a real refresh and browser visits, a local liveness check and pg_stat_activity measurement
  showed zero other database connections after the idle timeout. Hosted autosuspension is unverified.

## Operational limits

One process owns an in-memory wake signal. PostgreSQL preserves work. A sleeping service cannot
make progress or guarantee a retry time. Startup, accepted sync requests and pending status reads
resume work. Delay can include a database wake, queue backlog and Codeforces cooldown. No self-pings.
Use `/api/live` for hosting and `/api/health` manually for database readiness. See
[architecture](../ARCHITECTURE.md) for scheduling and [security](../SECURITY.md) for response procedures.
