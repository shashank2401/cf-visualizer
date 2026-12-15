# Production updates · CF Intelligence

[Live service](https://cf-intelligence.onrender.com) · Render Free Singapore with direct Neon Free PostgreSQL.
The operator deployed from `v2-development`. Use the existing service and keep the same hostname.

1. Confirm green CI for the approved main SHA. Follow the [backup procedure](SECURITY.md#backup-and-restore-exercise)
   on a trusted machine. Restore only to an isolated empty database. Never paste secrets into chat.
2. Render Dashboard → cf-intelligence → Settings → Build & Deploy. Keep Auto-Deploy off.
   Edit Branch to `main` and save. Check Events for a deployment. If none started for the target
   SHA, choose Manual Deploy → Deploy a specific commit and select it once.
3. Keep Free, one instance, health check `/api/live`, production settings below and
   `APP_ORIGIN=https://cf-intelligence.onrender.com`. Preserve the direct database URL and GitHub
   credentials. The callback stays `https://cf-intelligence.onrender.com/api/auth/github/callback`.
4. Keep `TRUST_PROXY=false`. The [Render web service docs](https://render.com/docs/web-services)
   were inaccessible during release verification. A successful health response cannot establish
   header sanitization or hop count. Shared proxy addresses may share limits (180 requests/minute
   by default and 12/minute for sync). If investigating 429s, compare remaining rate-limit headers
   on one normal GET per network within a minute. Do not exhaust quotas. Require Render confirmation
   of the trusted path and header handling before narrowing trust to verified proxies.
5. Check Events and Logs for a healthy deploy, then run section 4 below. Confirm GitHub sign-in
   and existing settings. Check Neon compute, transfer and storage after normal use and idle time.
   Keep free limits and avoid scheduled readiness probes.

---

## Reference for a fresh installation

The repository includes the app, migrations, [Render settings](../render.yaml), health endpoints and tests.
**You control account creation, secrets, billing choices, deployment and release approval.** The service already exists. Skip provisioning for updates. Dashboard labels can change. Check the [cost and evidence table](DEPLOYMENT_PLAN.md)
before proceeding. Stop if a checkout screen asks for payment, a card, credits, a trial or metered overages.

## 1. Confirm the version

- [ ] On [GitHub Actions](https://github.com/shashank2401/cf-visualizer/actions) confirm the intended
  `main` commit passed **Verify CF Intelligence**. Use only an approved release.
- [ ] Use free personal accounts and separate workspaces without a payment method. Confirm no paid
  features or automatic upgrades and that exhausting quotas suspends service without charging.
  Never add keep-alive traffic. Review the free allowances after each provider plan change.

## 2. Create persistent storage

- [ ] Go to [Neon](https://console.neon.tech), sign up and choose **New project**. Select **Free**,
  name it `cf-intelligence`, choose PostgreSQL 16 if available and a region close to your Render service.
  Use the default database and a dedicated project role that can create tables. Keep scale-to-zero enabled.
- [ ] Choose **Connect**, select the project database and role, turn **Connection pooling** off and copy
  the **direct** PostgreSQL connection string. Its hostname should not contain `-pooler`.
  Keep the encoded password intact. Store it in a password manager. This is `DATABASE_URL`.
  Never share it in chat, screenshots, source code or a build command.

## 3. Create one web service

- [ ] Sign in to [Render](https://dashboard.render.com). Use the free Hobby workspace. Select
  **New → Web Service → Git Provider → GitHub**. Grant access only to
  `shashank2401/cf-visualizer`. Choose **Connect**. Use **Web Service**, not Static Site or Background Worker.
- [ ] Pick a unique name, the nearest region, branch **main**, root directory blank,
  runtime **Node**, instance type **Free**, one instance. Leave disks, preview instances, cron,
  databases, paid features and auto-deploy off. Do not also create a Blueprint service.
- [ ] Enter the following **Build Command**. It uses the pinned package manager and build dependencies.

```sh
NODE_ENV=development npx --yes pnpm@11.25.0 install --frozen-lockfile && npx --yes pnpm@11.25.0 build
```

- [ ] Enter this **Start Command**. Migrations run before listening on each process start.
  An error stops startup. Inspect logs before retrying.

```sh
node server/migrate.ts && exec node --max-old-space-size=320 server/start.ts
```

- [ ] Under **Advanced / Health Check Path**, enter `/api/live`. Regular checks of `/api/health`
  wake Postgres. Avoid external monitors that keep the instance awake.
- [ ] Under **Environment → Add Environment Variable**, add the following as individual values.

| Name | Value |
|---|---|
| NODE_VERSION | `24.22.3` |
| NODE_ENV | `production` |
| HOST | `0.0.0.0` |
| DATABASE_URL | Secret direct Neon URL from step 2. Production uses certificate-verified TLS and discards URL query options. |
| TRUST_PROXY | `false` initially. See validation below. |
| WORKSPACE_V2_WRITES | `0` for Stage 1 (default if unset). Only explicit `1` enables Stage 2 V2 upgrades; invalid values fail startup. |
| APP_ORIGIN | Exact assigned origin such as `https://YOUR-SERVICE.onrender.com` without trailing slash. Set after first deploy if unknown. |

Let Render set PORT. Leave VITEST and DISABLE_WORKER unset. Never use VITE_ for any credential.
The optional Blueprint sets the same base values and prompts for DATABASE_URL. Add APP_ORIGIN and
provider credentials separately. The manual procedure above is sufficient.

## 4. Deploy and check guests first

- [ ] Confirm the total is zero and select **Create Web Service** or **Deploy Web Service** when ready.
  Watch **Events** and **Logs**. Copy the assigned HTTPS URL. Save APP_ORIGIN if necessary and restart.
- [ ] Open `/`, `/privacy`, `/api/live` (live true) and `/api/health` (ready true, db ok,
  worker idle, running, backoff or cooldown). Do not publish an unhealthy instance.
- [ ] Search one public handle, allow the queue to finish, then check charts, a submission page,
  practice and revision. Try a direct profile URL after a cold start. Confirm the public API responds
  from this host. A proxy block or upstream error must not be presented as complete data.
- [ ] Check the provider's current trusted proxy topology. Keep `false` if unknown. It can group users
  under one rate-limit bucket. Only set an exact trusted hop count or proxy addresses after confirming
  the edge controls forwarding headers and prevents direct origin access. Verify independent clients
  have independent limits before advertising the site. Never set `true`.
- [ ] Close the app and check Neon usage later. Expect suspension after about five minutes without
  database activity. A manual readiness request wakes it. Check both providers' usage and billing panels.

## 5. Optional login

- [ ] For GitHub open [Developer settings](https://github.com/settings/developers) → **OAuth Apps →
  New OAuth App**. Enter a name, the assigned origin as Homepage URL and
  `https://YOUR-SERVICE.onrender.com/api/auth/github/callback` as Authorization callback URL.
  Leave device flow disabled. Choose **Register application**, copy the Client ID and
  **Generate a new client secret**. Add `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in Render,
  save and restart. Use a dedicated app with no repository permissions.
- [ ] Google is optional. Follow [Google setup](AUTHENTICATION.md) for a Web application client,
  test audience, branding and domain checks. Register
  `https://YOUR-SERVICE.onrender.com/api/auth/callback`. Set `GOOGLE_CLIENT_ID` and
  `GOOGLE_CLIENT_SECRET` only if allowed. If domain proof is unavailable, leave both unset.
- [ ] Substitute your actual host everywhere. For each enabled provider test sign-in, cancellation,
  settings, explicit guest import, a saved note after reload, export, logout and revocation.
  Use two disposable accounts on the same public handle to check isolation. Verify deletion with
  disposable data only. Different providers create separate accounts. Disable unverified providers.

## 6. Maintain and release

- [ ] Before real private data or upgrades, install matching PostgreSQL client tools and perform the
  [manual backup and restore drill](SECURITY.md#backup-and-restore-exercise) outside the repository.
  Verify a fresh restore, invalidate restored sessions and protect backups. Repeat before schema changes.
- [ ] Use **Logs** for startup and worker errors and Neon **Monitoring / Usage** for storage, compute
  and transfer. See [troubleshooting](SECURITY.md#troubleshooting). Never paste credentials or callback URLs containing codes.
- [ ] After successful live checks, request release approval. For updates, approve and push a reviewed
  checkpoint, wait for green CI, take a backup, then **Manual Deploy → Deploy a specific commit**
  (or **Deploy latest commit** after verifying its hash). Recheck step 4. Roll back only to a schema-compatible
  commit. Keep one worker and do not merge into main without separate approval.

## Sync lock recovery after upgrading from 8243fc9

Use one Render instance and confirm the Neon URL is direct. Keep the health path at `/api/live`.
Check `/api/health` manually. If it says `waiting-lock`, check Render Events for an overlapping
deployment. In the Neon SQL Editor for the application database, inspect only lock metadata.

```sql
SELECT a.pid, a.application_name, a.backend_start, a.state,
       now() - a.state_change AS time_in_state, a.xact_start
FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
WHERE l.locktype = 'advisory' AND l.classid = 0 AND l.objid = 74362
  AND l.objsubid = 1 AND l.granted AND a.datname = current_database();
```

A worker may be idle in PostgreSQL while fetching Codeforces data. Check progress before intervening.
The new timeout applies only to new worker sessions. For a persistent legacy lock, stop the old
service instance gracefully and check again. If the owner remains after all old instances have exited,
verify its identity and age with the database administrator before disconnecting that specific orphan.
Never clear the queue, terminate unrelated sessions or bypass the lock. Unlocking from another session
does not work. Reopen the pending handle to wake the worker, verify progress and completion, then
try one uncached comparison after idle. Expect queue zero, worker idle and no remaining lock.

## Training identity rollout and rollback

For an approved release, verify a restorable backup and apply the normal
transactional migrations before serving the matching client and API. Allow
a brief table lock on `accounts`. Migration 008 adds a nullable training handle
and an integer version defaulting to zero. Reapplication preserves selections.
There is no preference backfill, workspace rewrite, new worker or polling job.

- Verify an existing account sees its preferred handle as a suggestion and its
  own saved workspaces in the chooser. Confirm one, switch away and back, and
  verify the notes, export and session history. Check that a stale tab receives
  409 and that a guest can still use legacy local data. Refresh older tabs.
- Prefer a forward fix. If a rollback is necessary, keep the two new columns
  and restore a matched client and server. Pre-M4 releases ignore the selection,
  lose its stale-write protection and return to profile-based training. Avoid
  mixed versions and recheck the selected handle on re-upgrade. Preserve all
  workspace rows and the existing recovery counters.

## Training V2 sync recovery

For an approved rollout only, verify a backup and stop the old worker before
switching versions. Use the normal transactional startup migration. Migration
007 adds an integer counter defaulting to zero and a nullable timestamp.
Reapplying it leaves in-flight budgets and data intact. Allow for a brief
table lock. One direct worker connection plus three API slots remains the limit.

- Probe the host with `/api/live` only. For manual inspection use `/api/health`
  and `/api/:h/status`. Healthy backoff can show a nonempty queue with no
  worker connection. Compare `nextRetryAt` with `deferredUntil`. A shared
  cooldown can outlast all four local delays. Sleeping hosts resume on demand.
- Inspect sanitized `job-retry`, `retry-exhausted`, `upstream-http`,
  `lock-busy` and `session-lost` events. Never log request URLs or payloads.
  For contention follow the lock recovery procedure above. A stalled worker
  needs demand after connectivity returns. Reopen a pending profile.
- After terminal failure, use Retry sync (or POST `/api/:h/sync?force=1`)
  once the refresh guard expires. A new admission is still subject to queue
  caps and upstream deadlines. Do not clear cooldowns or edit checkpoint rows.
- To roll back, stop new admissions and drain pending jobs with the new
  worker first. Confirm no queued or syncing rows. Stop it, keep the additive
  columns and run the prior application. Old code ignores local delays and
  budgets and can discard staging on transient failures. If jobs cannot
  drain, keep workers stopped and fix forward or reconcile pending work from
  a verified backup. Before upgrading again, check for obsolete counters left
  by older writers. No private document format changes in this milestone.

## Training V2 · Workspace V2 staged rollout and rollback (M5)

Milestone 5 introduces strict dual-version (`V1` + `V2`) workspace JSONB
validation with zero SQL schema changes beyond migration 008. Because an older
strict V1-only release rejects V2 JSONB documents (`schemaVersion: 2`), deploy
M5 in two explicitly gated stages and verify backups before enabling V2 writes:

- **Fail-safe activation rule (`WORKSPACE_V2_WRITES`):** Missing/unset or `0`
  disables upgrades (`writerVersion: 1`). Only explicit `1` enables Stage 2
  upgrades (`writerVersion: 2`). Any other configured value fails startup
  immediately. Missing server capability metadata is treated conservatively as
  `writerVersion: 1` on the client. Both authenticated and guest workspaces
  honor Stage 1 vs Stage 2 coherently.

1. **Backup & restore verification:** Take a fresh PostgreSQL backup following
   the [backup procedure](SECURITY.md#backup-and-restore-exercise) and verify a
   clean restore into a disposable database, confirming `accounts`,
   `workspaces` counts, and JSONB checksums before touching production.
2. **Stage 1 — Dual-reader deploy (`WORKSPACE_V2_WRITES=0`, pinned in `render.yaml`):**
   - Keep `WORKSPACE_V2_WRITES=0` (or unset) in Render environment variables and
     deploy the reviewed release commit.
   - Verify `/api/auth/session` reports `workspaceSchema: { readerVersion: 2, writerVersion: 1 }`.
   - Confirm existing V1 cloud and guest workspaces load cleanly in lossless V1
     compatibility mode (incompatible V2 controls disabled with explanation;
     zero lossy projection; guests keep writing strict V1 to `cf-work:<handle>`
     without creating `cf-work-v2:<handle>`), exports succeed, and V1→V2
     upgrade writes are fenced (`409`).
   - While in Stage 1, rollback to the prior M4 release is safe **only if zero
     V2 cloud rows and zero V2 guest documents (`cf-work-v2:<handle>`) were
     written**. Prefer staying on a known-good dual-reader build.
3. **Stage 2 — Explicit enablement (`WORKSPACE_V2_WRITES=1`):**
   - Requires separate release approval. Explicitly set `WORKSPACE_V2_WRITES=1`
     (never rely on an unset variable) and restart the Render service.
   - Verify `/api/auth/session` reports `workspaceSchema: { readerVersion: 2, writerVersion: 2 }`.
   - Confirm upgraded cloud workspaces persist `schemaVersion: 2`, upgraded
     guest workspaces isolate V2 data under `cf-work-v2:<handle>` (leaving
     `cf-work:<handle>` and `cf-plan:<handle>` intact), stale V1 tabs are
     fenced with `409`, mixed guest imports reconcile legacy + modern keys with
     active-session conflict detection (`409`) and quota enforcement (`422`/`413`),
     and `/api/private/export` streams V2 workspaces intact.
4. **Rollback boundary & incident response after Stage 2:**
   - **Do NOT roll back to a pre-M5 strict V1-only server after any V2 write
     has occurred** — older strict V1 readers reject `schemaVersion: 2` JSONB
     documents and would lock affected users out of their workspaces.
   - **Disabling new upgrades ≠ freezing all existing V2 writes:** Setting
     `WORKSPACE_V2_WRITES=0` stops *new* V1→V2 cloud and guest upgrades while
     intentionally continuing to allow safe reads and writes on already-upgraded
     V2 workspaces (so upgraded users are not locked out or downgraded).
   - **If V2 mutations themselves become unsafe during an incident:**
     1. Immediately set `WORKSPACE_V2_WRITES=0` to stop further V1→V2 upgrades.
     2. Freeze unsafe mutations separately (suspend the Render web service or
        deploy a targeted read-only/fixed dual-reader hotfix) rather than
        rolling back to a pre-M5 strict V1 binary.
     3. Preserve the latest database state and take a fresh backup before any
        remediation. Fix forward on a dual-reader build.
     4. Never replace the live dataset with a pre-Stage-2 dump as a routine
        rollback; a point-in-time restore requires explicit reconciliation of
        all post-backup writes and account deletions before resuming service.
