# System and request lifecycle

```mermaid
flowchart LR
  UI[React and Query] -->|same origin REST| A[Fastify]
  A -->|enqueue and read| DB[(PostgreSQL)]
  W[Single worker] -->|claim and checkpoint| DB
  W -->|serialized HTTPS| CF[Codeforces]
  A --> F[Analytics functions]
  UI --> L[Browser localStorage]
```

## From search to practice

1. The handle form in src/main.tsx navigates to a shareable URL. src/data.ts posts a sync request, then polls status. Dashboard.tsx keys queries by progress, state and update timestamp so a completed batch can replace a partial view. URL history changes preserve cached data across tabs.
2. server/api.ts validates inputs with Zod and uses an error envelope with an error string. Bad input returns 400, a full queue or throttling returns 429, and practice returns 409 until complete. A missing status returns a missing state. A 202 only acknowledges a sync request. An upstream failure appears in the status resource.
3. server/sync.ts uses one profiles row per normalized handle as both persistent snapshot metadata and job. A transaction-level advisory lock serializes admission, including the 24-job waiting cap. Fresh results have a 15-minute TTL. Manual refresh can bypass freshness after a one-minute cooldown. Rows move from queued to syncing to complete or failed. A later request can retry failure. Last successful timestamps survive refreshes. During refresh rows may already reflect new pages.
4. The worker claims an ordered row with FOR UPDATE SKIP LOCKED. On startup it requeues interrupted jobs. A page transaction writes problem keys, attributed submissions and the next cursor together. A crash before commit repeats the same page. Repeated IDs update verdicts. A separate transaction replaces rating history. Full scans reconcile observed rows without deleting submissions that disappeared upstream.
5. server/cf.ts serializes request starts at least 2150 ms apart within one process, coalesces identical in-flight URLs, rejects redirects, aborts fetch after 20 seconds and retries temporary failures twice with jitter. A 429 can defer the shared queue. The application never accepts an arbitrary upstream URL.
6. Submission pages contain 500 records with a 50-row overlap. After ten full pages a long job returns to the queue. Multi-page scans reread the head and restart when the saved head falls outside that page. During a normal incremental refresh the 100th newest saved ID provides a stopping point. After seven days the next requested sync scans deeply again. Pending verdicts refresh when their page is revisited. Offset pagination cannot guarantee a snapshot during upstream edits or deletions.
7. When idle the worker checks catalog freshness hourly and replaces the catalog transactionally after 24 hours. Previous attempts remain available on catalog failure. The recommendation API excludes pending and solved items. Revision data never goes to the server.

## Storage

server/schema.sql is an idempotent initial migration executed inside server/migrate.ts. Add ordered migrations for future destructive or incompatible changes. Profiles have a lowercase primary key. The composite submissions key (handle, id) preserves team attribution across users. The (handle, sent DESC, id DESC) index supports stable newest-first pagination. The partial queue index excludes completed rows. Problems store tags and nullable difficulty inside JSONB, with one catalog flag per identity. Contest IDs link rating changes to contests. Timestamps use timestamptz or upstream Unix seconds. Raw validated snapshots avoid many joins while preserving evidence. There is deliberately some duplication between submissions and catalog entries.

## REST surface

| Method | Path under /api | Response |
|---|---|---|
| GET | /health | DB probe |
| POST | /:h/sync?force=1 | Status, force optional |
| GET | /:h/status | Profile, progress, cooldown, freshness |
| GET | /:h/overview or /:h/skills | Statistics or topic evidence |
| GET | /:h/submissions | 50 rows plus more flag |
| GET | /:h/contest/:id | Participation groups and timelines |
| GET | /:h/compare/:other | Two snapshots |
| GET | /:h/peers | Cohort size and optional means |
| GET | /:h/practice?mode=Balanced | Catalog size and ranked candidates |

Use since=YYYY-MM-DD and min=1200 for submission-derived metrics. History also accepts q and one-based page. Rating history is always all-time. The browser fetches each comparison side independently to expose progress. Read routes use stored data. Request sync before consuming a new handle.

## Deployment boundary

Serve dist and the API from a single long-running Node process behind TLS. Run migrations first, allow a drain interval on SIGTERM, and use persistent PostgreSQL, least-privilege roles and tested backups. Fastify logs requests, including handle URLs. Decide retention before public access. Helmet sets security headers and there is no permissive cross-origin policy. Apply edge abuse controls, protect the database and configure trusted proxy handling for the actual topology. IP limits otherwise see the proxy. The health probe checks SQL availability and does not measure worker lag.

**One replica only.** Startup recovery assumes exclusive worker ownership and request spacing is in memory. Multiple replicas require shared rate scheduling, leased jobs with expiry and a leader or separate worker. A serverless frontend alone cannot provide those guarantees. For large datasets measure query plans, cache derived snapshots by version, replace deep OFFSET with a cursor and move CPU-heavy aggregation off the event loop. Peer requests currently analyze up to 20 histories on demand.
