# Security review and operations

## Boundaries

- Treat profile data as public and untrusted. Handle validation and URL encoding, fixed upstream endpoints, rejected Codeforces redirects, `https://userpic.codeforces.org/` avatar sanitization, Zod schemas, parameterized SQL, React text rendering and Helmet reduce injection risks. No permissive cross-origin policy is needed. Helmet enables `upgrade-insecure-requests` automatically when `APP_ORIGIN` uses `https://`. Content security policy is a second line of defense. A same-origin script injection could still read the CSRF value and act as a user.
- See [authentication](AUTHENTICATION.md) for cookie, CSRF, identity and revocation checks. Auth and private routes request no-store. Keep these paths and all callback query strings out of CDN caches, tracing and access logs. Do not record request bodies, tokens, notes or database URLs. Application request logging is disabled. Restrict infrastructure log access and retain only necessary operational metadata.
- Guest storage is readable by people sharing the browser. Import is optional per handle and leaves a local copy. Practice sends selected filters, up to 200 assignment keys and a feedback number for ranking. Private writes store validated documents with transactional per-account limits (`25` handles max, `1 MB` per workspace, `5 MB` aggregate per account). `GET /api/private/export` pre-checks aggregate size and streams workspaces through a PostgreSQL cursor bounded at `6 MB`. Confirmed account deletion cascades to sessions, identities and private documents. It leaves public data, guest copies and existing backups intact.
- Expired sessions and sign-in flows fail immediately and are cleaned both at sign-in initiation and during the worker's hourly maintenance tick (`signins(expires)` and `sessions(expires)` indexed). No automatic retention limit exists for profiles or active accounts. Before launch, define deletion, backup expiry, abuse response and retention periods. Enforce hosting-level storage alerts alongside per-account quotas.
- Fastify applies a default 180 requests per minute per IP (`60/min` workspace writes, `20/min` account/settings/export/delete, `12/min` login/callback/sync/peers, `24/min` adaptive practice). The sync queue admits `24` waiting profiles globally and at most `3` active (`queued`/`syncing`) profiles per hashed client IP (`profiles.queued_by`). `TRUST_PROXY` defaults to `false` and rejects indiscriminate `true`; behind a reverse proxy, set `TRUST_PROXY` to an exact hop count (`1`–`10`) or explicit trusted proxy IPs/CIDRs and verify real client IP isolation in staging. Strip untrusted forwarding headers at the edge and never expose the origin or database directly.

## Hosting plan

Use one always-on Node 24 service with Fastify serving dist, /api and the background worker. Terminate HTTPS at a reverse proxy. Connect over a private authenticated network to persistent PostgreSQL 16 with TLS and certificate verification appropriate to the provider. Use an encrypted volume and separate backup location. Start capacity testing around 1 vCPU and 1–2 GiB application RAM, with extra headroom during builds. This is an estimate. Measure peak heap, CPU, connection saturation and disk growth with large profiles and peer comparisons. The pool allows eight connections. Allow room for staging a second copy of a large history, indexes, WAL and backups.

The current vercel.json rewrites all paths to index.html. It cannot keep the worker alive or route the backend on its own. Keep one replica, including during updates. Two workers could reclaim one another's jobs and exceed the shared upstream quota.

1. Install from the lockfile with pnpm install --frozen-lockfile including build dependencies. Run pnpm build. Package dist, server, imported src TypeScript modules, manifests and runtime dependencies. Exclude tests, local files and secrets. A static dist upload is insufficient.
2. Inject DATABASE_URL, NODE_ENV=production, HOST, PORT, TRUST_PROXY plus APP_ORIGIN and optional Google credentials as described in the sign-in guide. Use 0.0.0.0 only on an isolated network when required. Leave DISABLE_WORKER and VITEST unset. Never use local Compose credentials publicly.
3. Back up first. Run pnpm migrate once with a migration role. Use a separate runtime role with only the required schema and table permissions. All additive scripts (`schema.sql` through `006-hardening.sql`) run in one transaction. For rollback, keep compatible tables while reverting the service, or restore a tested snapshot into a separate database.
4. Start with pnpm start. Confirm `/api/health` returns HTTP `200` with `ok: true`, `db: "ok"`, `live: true`, `ready: true`, and `worker: "running"` (or `"cooldown"` with `cooldownUntil` during an upstream `Retry-After` deferral). `/api/health` returns HTTP `503` (`ok: false`, `ready: false`, `worker: "delayed"`) when an active worker heartbeat is older than 90 seconds. Check `/api/auth/session` without a cookie. Monitor latency, failed syncs, last successes, PostgreSQL capacity and 429s.
5. On SIGTERM or SIGINT the process aborts the worker's `AbortController`, closes the API and waits for in-flight page commits and database shutdown. Active jobs interrupted cleanly are requeued without losing `cursor_page` or `refresh_rows`. Startup waits 2.15 seconds, requeues syncing jobs, and restores persisted `upstream_state.cooldown_until` so restarts honor long upstream `Retry-After` instructions. After a worker exception the loop attempts recovery following a delay; transient catalog failures retry with bounded exponential backoff (`30 s` to `15 m`).

## Backup and restore exercise

Use managed automated backups with point-in-time recovery where available. Also test regular encrypted logical backups. Run the following template on a trusted operations host outside the repository using PostgreSQL service definitions for the source and an **empty isolated restore target**. Use restrictive credentials and confirm the target before making any changes. Keep test schemas out of production.

```sh
umask 077
pg_dump --format=custom --no-owner --file=cf-backup.dump --dbname='service=cf_source'
pg_restore --list cf-backup.dump
pg_restore --exit-on-error --no-owner --no-acl --single-transaction --dbname='service=cf_restore' cf-backup.dump
psql 'service=cf_restore' -v ON_ERROR_STOP=1 -c 'TRUNCATE sessions, signins'
```

Reapply grants. In isolation compare profile, submission and workspace counts, check foreign keys, reconcile deletion requests since the backup and run migration and guest smoke checks. Keep the restored worker disabled until cutover. Validate ownership with disposable accounts. Invalidate sessions before allowing traffic. Record recovery time, test backup readability regularly and expire old copies. The sample restore procedure has not been exercised on a production database.

## Release gate

Local automated tests use disposable schemas and simulated Google keys. They do not replace a real Google round trip, review of logs and TLS settings, load testing, a restore drill or a security assessment. Pin an approved origin, verify proxy limits and backups, then run those checks in staging before considering general access.
