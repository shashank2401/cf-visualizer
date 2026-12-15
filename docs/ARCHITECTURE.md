# System and request lifecycle

```mermaid
flowchart LR
  UI[React and Query] -->|same origin REST| A[Fastify]
  A -->|enqueue and read| DB[(PostgreSQL)]
  W[Single worker] -->|claim and checkpoint| DB
  W -->|serialized HTTPS| CF[Codeforces]
  A --> F[Analytics functions]
  UI --> L[Guest localStorage]
  A -->|code exchange and keys| G[Google OIDC or GitHub OAuth]
  A -->|session owner and version| P[(Private tables in PostgreSQL)]
```

## Explore and My Training

`src/main.tsx` routes public `/u/:h` and comparison links to Explore. The public dashboard
renders Overview, Skills, Contests, Submissions and Compare. It can show the confirmed
training handle from the session or guest preference. It never mounts a workspace or
requests training acceptance evidence. Skills can pass a chosen topic with the target
handle visible. Overview suggestions and contest upsolves stay specific to their profile.

`src/TrainingHub.tsx` resolves identity before mounting a workspace. Today at `/training`
resumes sessions and opens due reviews. The subpaths `/practice`, `/revision` and
`/progress` under that root share the same document, including draft notes in memory.
History and recent counts use existing records. `src/trainingRoutes.ts` limits practice
links to known modes and bounded tag text. The legacy `/u/:h/practice` and
`/u/:h/revision` paths enter the training router before public sync. A matching
selection replaces the URL. A mismatch offers continue or switch. With no selection
the link only suggests a handle.

## From search to practice

1. The handle form in src/main.tsx navigates to a shareable URL. src/data.ts posts a sync request, then polls status. Dashboard.tsx keys queries by progress, state and update timestamp so a completed batch can replace a partial view. URL history changes preserve cached data across tabs.
2. server/api.ts validates inputs with Zod and uses an error envelope with an error string. Bad input returns 400, a full queue or throttling returns 429, and practice returns 409 until complete. A missing status returns a missing state. A 202 only acknowledges a sync request. An upstream failure appears in the status resource.
3. server/sync.ts uses one profiles row per normalized handle as both persistent snapshot metadata and job. A transaction-level advisory lock serializes admission, enforcing both the 24-job global waiting cap and a 3-job active cap per hashed client IP (`profiles.queued_by`) while coalescing duplicate requests. Fresh results have a 15-minute TTL. Manual refresh can bypass freshness after a one-minute cooldown. Rows move from queued to syncing to complete or failed. Only explicit force readmits a failed job after the one-minute guard. Last successful timestamps survive refreshes. First loads publish progress. Refresh pages go to refresh_rows until successful publication.
4. The worker claims an ordered row with FOR UPDATE SKIP LOCKED. On startup it requeues interrupted jobs and restores any persisted `upstream_state.cooldown_until`. A page transaction writes problem keys, attributed submissions and the next cursor together. A crash before commit repeats the same page. Repeated IDs update verdicts. The completion transaction fetches `user.rating` on the final batch, merges staged rows, replaces ratings, precomputes `profiles.peer_stats`, clears `queued_by`, and updates profile metadata. Independent read queries can straddle that commit. Full scans reconcile observed rows without deleting submissions that disappeared upstream.
5. server/cf.ts serializes request starts at least 2150 ms apart within one process, coalesces identical in-flight URLs, rejects redirects, aborts fetch after 20 seconds (or on shutdown `AbortSignal`), and retries temporary failures up to twice with jitter. Skip an inline retry if the planned start plus a 20-second timeout would exceed 45 seconds from the logical request start. Short `Retry-After` headers (`<= 15 s`) wait inline; longer valid headers (including `> 1 h`, rejecting negative/malformed/overflowing values) are preserved intact without shortening, throwing `CooldownError`, persisting `upstream_state.cooldown_until` across restarts, charging an actual failed round to the job, and deferring with one cancellable timer. Short deadlines are also persisted. The application never accepts an arbitrary upstream URL.
6. Submission pages contain 500 records with a 50-row overlap. If consecutive pages show zero ID overlap (upstream deletions `> 50`), `pages()` performs up to 3 bounded backsteps to bridge the gap. After ten full pages a long job returns to the queue. Multi-page scans reread the head and restart when the saved head falls outside that page. During a normal incremental refresh the 100th newest saved ID provides a stopping point. After seven days the next requested sync scans deeply again. Pending verdicts refresh when their page is revisited. Offset pagination cannot guarantee full snapshot isolation under extreme concurrent deletions beyond the backstep budget.
7. On demand after the queue drains, the worker purges expired auth rows and checks catalog freshness at most hourly after a successful check, replacing the catalog transactionally after 24 hours (or immediately on demand if any rated catalog row lacks `type`) and invalidating the in-memory catalog cache. Exhausted catalog `429`/`503` responses persist the same monotone minimum 10-second `upstream_state.cooldown_until` pause as profile retries (preserving any longer `Retry-After` deadline) and release the worker DB connection before parking; other failures back off locally from 30 seconds to 15 minutes. Previous attempts remain available on catalog failure. The recommendation API (`server/recommend.ts`) excludes pending, solved, interactive/unsuitable-format (including title cues such as `753/B` and conflicting disqualifiers across sources, quarantining untyped legacy catalog rows conservatively unless refreshed), and privately excluded items (fail-closed up to 48 KB / 64 KB POST body limit), requiring explicit `topic="interactive"` or `includeInteractive: true` opt-in for interactive sets. Training.tsx binds previews to workspace/snapshot fingerprints, cancels late responses, and submits options, fail-closed `exclusions`, and validator-bounded `feedbackProfile` from `buildPracticeSignals(doc)` to `recommendV2()`. Guest notes stay local unless imported.

## Storage

server/schema.sql is an idempotent initial migration executed inside server/migrate.ts alongside ordered additive migrations `002-private.sql`, `003-sync.sql`, `004-reliability.sql`, `005-reliability-perf.sql`, `006-hardening.sql`, `007-sync-retry.sql` and `008-training-identity.sql`. Profiles have a lowercase primary key, `queued_by` admission tracking, and precomputed `peer_stats`. `upstream_state` persists long upstream cooldown deadlines across restarts. The composite submissions key (handle, id) preserves team attribution across users. The (handle, sent DESC, id DESC) index supports stable newest-first pagination. The partial queue index excludes completed rows. Problems store tags, nullable difficulty and optional `type` inside JSONB, with one catalog flag per identity. Contest IDs link rating changes to contests. Timestamps use timestamptz or upstream Unix seconds. Raw validated snapshots avoid many joins while preserving evidence. There is deliberately some duplication between submissions and catalog entries.

## REST surface

| Method | Path under /api | Response |
|---|---|---|
| GET | /live | Process liveness only, no SQL |
| GET | /health | SQL probe, `db`/`live`/`ready` flags, queue depth, worker heartbeat/cooldown (`503` when delayed) |
| POST | /:h/sync?force=1 | Status, force optional |
| GET | /:h/status | Profile, progress, cooldown, freshness, retryCount, nextRetryAt, deferredUntil |
| GET | /:h/overview or /:h/skills | Statistics (`stats.skills` + versioned `stats.assessment`) or topic evidence (backed by bounded public LRU cache) |
| GET | /:h/submissions | 50 rows plus more flag (`page <= 2000`) |
| GET | /:h/contest/:id | Participation groups and timelines |
| GET | /:h/compare/:other | Two snapshots |
| GET | /:h/peers | Cohort size and optional means (precomputed `peer_stats` + grouped SQL active days) |
| GET | /:h/practice?mode=Balanced | V2 recommendation envelope (`catalog`, `target`, `fallbackApplied`, `diagnostics`, `items`) |
| POST | /:h/practice | Options (including optional `includeInteractive`) + optional fail-closed `exclusions` / validator-bounded `feedbackProfile` (or legacy `exposure`/`feedback`) in (64 KB cap, `413` on over-budget exclusions), V2 recommendation envelope out |
| GET | /:h/acceptances | First and latest observed OK instants by key in milliseconds |
| GET | /auth/session, /auth/google, /auth/callback, /auth/github, /auth/github/callback | Session status, sign-in and return |
| GET | /private/workspaces | Session owner's saved handles, update times and session, active and note counts |
| PUT | /private/training-handle | Confirm normalized handle with current selection version, return new handle and version |
| GET, PUT | /private/workspace/:h | Own document and version (25 handles / 5 MB aggregate cap) |
| PUT, GET, DELETE | /private/settings, /private/export, /private/account | Update, streamed bounded export (`<= 6 MB`) or remove own account |
| POST | /private/logout, /private/revoke | End one or all sessions |

Use since=YYYY-MM-DD, until=YYYY-MM-DD, zone=Asia/Kolkata (legacy aliases like `Asia/Calcutta` and `Europe/Kiev` canonicalize automatically; unsupported zones return `400`) and min=1200 for submission-derived metrics. History also accepts verdict, mode, language, q and one-based page (`1..2000`). Rating history is always all-time. The browser fetches each comparison side independently to expose progress. Read routes use stored data. Request sync before consuming a new handle.

## Demand scheduling

The browser requests sync on lookup. A committed admission or a pending status read wakes
`server/worker.ts`. A pending flag coalesces concurrent wakes and catches a request arriving
during the last empty query. Startup also runs a recovery pass. Each drain opens one dedicated direct PostgreSQL
session, sets a 120-second idle session timeout and takes advisory lock 74362 before recovery.
All job reads, checkpoints and publication use that session. Closing it on drain releases the lock.
Loss aborts in-flight requests and retires the client. The next owner reclaims interrupted jobs.
Keep one replica. If a deploy overlaps, pending work retries lock acquisition every five seconds
for up to 130 seconds before parking until new demand. No work means no lock retry.
Readiness returns 503 for waiting-lock, retrying, delayed or stalled work. A queued or interrupted
job with a parked worker is stalled. A known upstream deadline is a separate cooldown state.
A page slice yields to the queue. A cooldown releases the session and arms a bounded timer.
A worker exception gets three delayed retries before waiting for new demand. SIGTERM cancels
timers and fetches, then drains the server and pool. A killed process resumes committed work
on its next start. An idle process runs no periodic job, catalog or session SQL.

### Checkpoint-preserving retries

PostgreSQL keeps `profiles.retry_count` across claims, commits, ten-page yields,
head restarts and worker recovery. A transient round (network or body read
failure, timeout, HTTP 429/5xx or temporary API error) leaves the cursor,
staging and admission owner intact. Queue with `next_retry_at` after 15, 45,
120 then 300 seconds. A long Retry-After response consumes a round immediately.
A persisted deadline alone never consumes a round. Exhausted inline 429/503
responses also request a ten-second shared pause. Use the later deadline.
A bad handle, permanent refusal or invalid structured result fails immediately.

Claim only eligible rows, oldest eligibility first, then request time and
handle. Use the small existing partial queue index. When only delayed work
remains, close the worker session before arming one timer. Fresh demand
interrupts this profile wait. Global cooldowns, lock and DB retries remain
protected. Concurrent admissions during session close trigger a new pass.
Readiness distinguishes healthy `backoff` (earliest queued retry) and
`cooldown` (shared minimum start time) from unhealthy `retrying` (worker
exception). Browser status includes per-job dates even while another job runs.

Bridge writes retain the unsaved page offset. Terminal pages retain their
own offset until head verification, ratings and publication finish. Replays
upsert by ID. Publication resets retry metadata. A fifth failed round clears
admission and any refresh staging atomically and keeps the last successful
snapshot. Initial partial submissions and cursor survive. A manual retry
starts a fresh budget. Maintenance removes terminal orphan staging only.

Status polling pauses for both deadlines and stops on errors, settled profiles after the short
refresh countdown, or 200 status updates. Reopen a profile to resume. Session changes use
focus and cross-tab notifications instead of a repeating timer. Authorization still checks
expiry on every private request. A sleeping instance cannot serve background updates.

## Deployment boundary

Serve dist and the API from a single sleep-capable Node process behind TLS. Run migrations first, allow a drain interval on SIGTERM, and use persistent PostgreSQL, least-privilege roles and tested backups. Application request logging is disabled to protect callback URLs. Decide retention before public access. Helmet sets security headers (enabling `upgrade-insecure-requests` automatically on `https://` `APP_ORIGIN`) and there is no permissive cross-origin policy. Configure `TRUST_PROXY` explicitly for the actual reverse proxy topology (rejecting indiscriminate `true`) and apply edge abuse controls. `/api/health` returns `503` if an active worker heartbeat lags beyond 90 seconds, and `200` with `worker: "cooldown"` during upstream rate-limit deferrals.

**One replica only.** The API pool closes idle connections after 20 seconds and uses three slots. The worker uses the fourth only on demand. Recovery assumes exclusive worker ownership, and `server/cache.ts` (public-only bounded LRU caches for `overview`, `peers`, and `catalog`, never mixing private data) plus 2.15 s request spacing live in memory. Multiple replicas require shared rate scheduling, leased jobs with expiry and a leader or separate worker. A serverless frontend alone cannot provide those guarantees. For very large datasets replace deep `OFFSET` with keyset cursors and move cold-cache aggregation off the event loop if needed. `server/peers.ts` uses precomputed `profiles.peer_stats` plus one grouped SQL active-days query across up to 20 peers.

## Workspace lifecycle

The migration runner applies `schema.sql`, `002-private.sql`, `003-sync.sql`, `004-reliability.sql`, `005-reliability-perf.sql`, `006-hardening.sql`, `007-sync-retry.sql` and `008-training-identity.sql` together in one transaction. Each account has an internal UUID, linked issuer and subject, zero or more sessions and a versioned workspace per normalized handle. Public profiles have no ownership relation to accounts. A guest can open a public profile without creating an identity. See [the sign-in exchange](AUTHENTICATION.md).

An explicit choice sets `accounts.training_handle` and increments `training_version`
atomically. Existing accounts begin at null and zero, regardless of `preferred`.
Neither confirmation nor discovery creates a workspace. The client includes the
selection version on workspace requests. The server checks the current handle and
version on reads and under the account lock on writes, independently of the JSONB
document version. A stale selection, including a switch away and back, returns 409.
Session and selection changes remount the private tree and abort in-flight work.
Private documents stay outside the public query cache.

`Training.tsx` waits for complete public history for the chosen handle before generating
practice. The same handle selects the assessment, rating, history and workspace signals
via `buildPracticeSignals(doc)`. During active Practice, a public OK after session start
offers an explicit per-item confirmation. Other edits and session completion never
record a pending OK. V1 records carry no proof of independent solving.

Guests choose a handle in `cf-training-handle`. Stage 1 guest saves remain strict V1 in `cf-work:<handle>` (with `cf-plan:<handle>` as legacy note fallback). In Stage 2, [`src/guestStorage.ts`](../src/guestStorage.ts) isolates upgraded V2 guest documents under `cf-work-v2:<handle>` so older deployed browser tabs cannot overwrite V2 history, preserves original `cf-work`/`cf-plan` copies, prefers `cf-work-v2` on read, surfaces divergent legacy edits for explicit reconciliation without silent merges, and coordinates concurrent current-generation tabs via Web Locks (`navigator.locks`) plus optimistic snapshot checks. Explicit guest import combines disjoint records across `cf-work-v2`, `cf-work`, and `cf-plan` (in that precedence order) without mutating originals, applies cloud-wins rules, enforces quotas (`422`/`413`), and detects conflicting active sessions (`409`) before committing.

server/workspace.ts checks nested records. A row lock on accounts serializes writes and enforces per-account quotas even when a workspace does not exist yet. A stale version returns HTTP 409. Reload before retrying. One JSONB document makes consistent exports and atomic updates simple, with per-document limits (`150` sessions, `500` notes, `500` reviews per note enforced before mutation without silent eviction, `4,000` characters per note, `500` characters per reflection, `1,000,000` bytes) and per-account limits (`25` handles, `5,000,000` aggregate bytes, streamed `6,000,000`-byte export cap). See [hosting and recovery](SECURITY.md).

### Dual-version workspaces & learning engine (M5)

`server/workspace.ts` validates strict `workspaceV1` (legacy documents without `schemaVersion`) and `workspaceV2` (`schemaVersion: 2`, adding bounded per-item outcomes, stable `eventId`s, reflections, note `kind` (`revision` | `retry` | `bookmark` | `legacy`), SM-2 fields (`ease`, `intervalDays`, `lapses`, `everCompleted`, `state`), and `sourceEventId` links) via a strict union without mutating stored rows on read.

- `workspaces.version` remains the monotone optimistic concurrency counter (`409` on mismatch), separate from `document.schemaVersion` (`1` or `2`) and `accounts.training_version`.
- `GET /api/auth/session` and `GET`/`PUT /api/private/workspace/:h` report `schemaVersion` and `writerVersion`. `WORKSPACE_V2_WRITES` is fail-safe: unset or `0` keeps Stage 1 (`writerVersion: 1`), only explicit `1` activates Stage 2 (`writerVersion: 2`), invalid values fail startup, and missing client capability metadata defaults conservatively to `1`. In Stage 1, V1 workspaces expose only lossless V1 edits (no lossy client projection; incompatible V2 controls disabled before entry) while existing V2 documents remain readable and safely editable. Once Stage 2 is active, stale V1 writers attempting to overwrite a V2 document are fenced with `409`.
- `server/learning.ts` and `server/workspace.ts` enforce the single-active-session invariant across both UI actions and persistence/imports (`409` explicit conflict resolution while keeping historically ambiguous documents readable for corrective closes), guard terminal session transitions, reject 501st reviews and 501st notes atomically before mutation, preserve unknown legacy recall/assistance semantics in progress and mastery gating, reconcile solved retry reminders independently of re-queuing, separate exposure from attempt evidence, deduplicate only matching linked mistake categories, and saturate wire ranking counts at validator bounds (`500`) without altering analytics totals. See [TRAINING_V2_REMEDIATION.md](archive/TRAINING_V2_REMEDIATION.md).
