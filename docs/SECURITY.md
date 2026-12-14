# Security review and operations

## Boundaries

- Treat profile data as public and untrusted. Handle validation and URL encoding, fixed upstream endpoints, rejected Codeforces redirects, Zod schemas, parameterized SQL, React text rendering and Helmet reduce injection risks. No permissive cross-origin policy is needed. Content security policy is a second line of defense. A same-origin script injection could still read the CSRF value and act as a user.
- See [authentication](AUTHENTICATION.md) for cookie, CSRF, identity and revocation checks. Auth and private routes request no-store. Keep these paths and all callback query strings out of CDN caches, tracing and access logs. Do not record request bodies, tokens, notes or database URLs. Application request logging is disabled. Restrict infrastructure log access and retain only necessary operational metadata.
- Guest storage is readable by people sharing the browser. Import is optional per handle and leaves a local copy. Practice sends selected filters, up to 200 assignment keys and a feedback number for ranking. Private writes store validated documents. Export downloads settings and workspaces. Confirmed account deletion cascades to sessions, identities and private documents. It leaves public data, guest copies and existing backups intact.
- Expired sessions and sign-in flows fail immediately and are cleaned at sign-in initiation. No automatic retention limit exists for profiles or active accounts. Before launch, define deletion, backup expiry, abuse response and retention periods. Add scheduled cleanup if sign-ins are infrequent. Enforce aggregate quotas before accepting large numbers of accounts or handles. Per-document limits alone cannot bound total storage.
- Fastify applies a default 180 requests per minute per IP. Login, callback and sync have 12 per minute, adaptive practice 24. The queue admits 24 waiting profiles. Behind a proxy, the application may see one shared IP. Enforce edge limits per real client and configure only the trusted proxy addresses before scaling. Strip untrusted forwarding headers. Avoid exposing the origin or database directly.

## Hosting plan

Use one always-on Node 24 service with Fastify serving dist, /api and the background worker. Terminate HTTPS at a reverse proxy. Connect over a private authenticated network to persistent PostgreSQL 16 with TLS and certificate verification appropriate to the provider. Use an encrypted volume and separate backup location. Start capacity testing around 1 vCPU and 1–2 GiB application RAM, with extra headroom during builds. This is an estimate. Measure peak heap, CPU, connection saturation and disk growth with large profiles and peer comparisons. The pool allows eight connections. Allow room for staging a second copy of a large history, indexes, WAL and backups.

The current vercel.json rewrites all paths to index.html. It cannot keep the worker alive or route the backend on its own. Keep one replica, including during updates. Two workers could reclaim one another's jobs and exceed the shared upstream quota.

1. Install from the lockfile with pnpm install --frozen-lockfile including build dependencies. Run pnpm build. Package dist, server, imported src TypeScript modules, manifests and runtime dependencies. Exclude tests, local files and secrets. A static dist upload is insufficient.
2. Inject DATABASE_URL, NODE_ENV=production, HOST and PORT plus APP_ORIGIN and optional Google credentials as described in the sign-in guide. Use 0.0.0.0 only on an isolated network when required. Leave DISABLE_WORKER and VITEST unset. Never use local Compose credentials publicly.
3. Back up first. Run pnpm migrate once with a migration role. Use a separate runtime role with only the required schema and table permissions. The three additive scripts run in one transaction. For rollback, keep compatible tables while reverting the service, or restore a tested snapshot into a separate database.
4. Start with pnpm start. Confirm /api/health returns ok, worker running after startup and a draining queue under load. Check /api/auth/session without a cookie. Monitor latency, failed syncs, last successes, PostgreSQL capacity and 429s. A heartbeat older than 90 seconds is delayed. A long job can cause that signal, so investigate before restarting.
5. On SIGTERM or SIGINT the process closes the API and waits for the worker and database. Allow time for upstream retries. Forced termination may replay a page. Startup waits 2.15 seconds and requeues syncing jobs. After a worker exception the loop attempts recovery following a delay. Rate timing and longer Retry-After deadlines are in memory and reset on restart. Check queue recovery manually after an outage.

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
