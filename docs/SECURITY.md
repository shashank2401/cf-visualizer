# Security review and operations

## Boundaries

- Treat profile data as public and untrusted. Handle validation and URL encoding, fixed upstream endpoints, rejected Codeforces redirects, `https://userpic.codeforces.org/` avatar sanitization, Zod schemas, parameterized SQL, React text rendering and Helmet reduce injection risks. No permissive cross-origin policy is needed. Helmet enables `upgrade-insecure-requests` automatically when `APP_ORIGIN` uses `https://`. Content security policy is a second line of defense. A same-origin script injection could still read the CSRF value and act as a user.
- See [authentication](AUTHENTICATION.md) for cookie, CSRF, identity and revocation checks. Auth and private routes request no-store. Keep these paths and all callback query strings out of CDN caches, tracing and access logs. Do not record request bodies, tokens, notes or database URLs. Application request logging is disabled. Restrict infrastructure log access and retain only necessary operational metadata.
- Guest storage is readable by people sharing the browser (versioned V2 documents under `cf-work-v2:<handle>`, legacy V1 under `cf-work:<handle>` and `cf-plan:<handle>`). Import is optional per handle, reconciles legacy and current keys explicitly, and leaves local copies intact. Adaptive practice (`POST /api/:h/practice`, `Cache-Control: private, no-store`) sends selected options (including optional `includeInteractive`), fail-closed complete private exclusions (up to `48 KB` within a `64 KB` request body cap), bounded recent exposure (up to `200` items), stuck items (up to `100`), and validator-bounded per-category mistake/feedback summaries (up to `500`), without sending journal prose. Private writes store validated documents with transactional per-account limits (`25` handles max, `1 MB` per workspace, `5 MB` aggregate per account). `GET /api/private/export` pre-checks aggregate size and streams workspaces through a PostgreSQL cursor bounded at `6 MB`. Confirmed account deletion cascades to sessions, identities and private documents. It leaves public data, guest copies and existing backups intact.
- Expired sessions and sign-in flows fail immediately and are cleaned both at sign-in initiation and opportunistically after synchronization demand (`signins(expires)` and `sessions(expires)` indexed). No automatic retention limit exists for profiles or active accounts. Define a backup expiry and deletion policy before launch. Enforce hosting-level storage alerts alongside per-account quotas.
- Fastify applies a default 180 requests per minute per IP (`60/min` workspace writes, `20/min` account/settings/export/delete, `12/min` login/callback/sync/peers, `24/min` adaptive practice). The sync queue admits `24` waiting profiles globally and at most `3` active (`queued`/`syncing`) profiles per hashed client IP (`profiles.queued_by`). `TRUST_PROXY` defaults to `false` and rejects indiscriminate `true`; behind a reverse proxy, set `TRUST_PROXY` to an exact hop count (`1`–`10`) or explicit trusted proxy IPs/CIDRs and verify real client IP isolation in staging. Strip untrusted forwarding headers at the edge and never expose the origin or database directly.

## Hosting

Follow the [manual launch guide](operations/LAUNCH_CHECKLIST.md). Keep one process and use a dedicated database
role. The startup migration needs schema privileges. Do not reuse a role across projects.
Use production mode for both startup commands. The direct database connection requires a trusted
certificate and hostname. Keep backups, access control, usage alerts and TLS checks outside the app.

## Backup and restore exercise

Run these commands on a trusted computer with PostgreSQL client tools at least as new as the server.
Use a private folder on encrypted storage **outside the repository**. Use a direct connection, not
a transaction pooler. Ensure there is enough egress before dumping. On Linux or macOS create
`~/.pg_service.conf` with two sections named `[cf_source]` and `[cf_restore]`. Under each put
`host=`, `port=5432`, `dbname=`, `user=`, `sslmode=verify-full` and `sslrootcert=system` on
separate lines with the actual connection details. Use a trusted CA bundle path if the client lacks
system CA support. Protect the file with `chmod 600 ~/.pg_service.conf`. Use password prompts or a
protected password file. Do not put secrets in shell history. Use a new, empty test database for
cf_restore, with no users or worker. Verify the database names and hosts independently.

```sh
set -e
umask 077
mkdir -p "$HOME/cfi-private"
cd "$HOME/cfi-private"
dump="cf-$(date -u +%Y%m%dT%H%M%SZ).dump"
pg_dump --format=custom --schema=public --no-owner --file="$dump" --dbname='service=cf_source'
pg_restore --list "$dump"
psql 'service=cf_restore' -c 'SELECT current_database(), current_user' -c '\dt public.*'
```

**Stop if the restore target contains data or is the source.** The following command removes
matching objects on the disposable target, including its default public schema. Never run it on
the live database. A schema-specific dump includes CREATE SCHEMA, so restoring into a default
database without handling the existing schema can fail.

```sh
pg_restore --clean --if-exists --exit-on-error --no-owner --no-acl --single-transaction --dbname='service=cf_restore' "$dump"
psql 'service=cf_restore' -v ON_ERROR_STOP=1 -c 'TRUNCATE sessions, signins'
for service in cf_source cf_restore; do
  psql "service=$service" -c 'SELECT (SELECT count(*) FROM profiles), (SELECT count(*) FROM submissions), (SELECT count(*) FROM problems), (SELECT count(*) FROM workspaces)'
done
```

Reapply role grants, honor account deletions since backup and verify disposable account isolation
before any cutover. Stop the old worker first. Retain only protected copies for a limited period.
Local PostgreSQL 16.16 drills succeeded on both public-only and populated mixed V1/V2 private
datasets: the latest isolated restore verified 2 profiles, 3 submissions, 3 typed catalog rows,
2 accounts (`training_handle`/`training_version`), 2 identities, and 2 workspaces (1 V2, 1 V1)
with identical row counts and ordered JSONB MD5 checksums, truncated restored `sessions` and
`signins` to 0, and reapplied migrations cleanly. Local drills do not exercise hosted grant
restrictions, production credentials, or provider disaster recovery.

## Troubleshooting

| Symptom | Action |
|---|---|
| Slow first visit | Allow web and database cold starts. Check Render Events, then /api/live. Avoid synthetic traffic. |
| Readiness 503 | Inspect /api/health manually. Check direct host, credentials, TLS, role grants and Neon usage. Never disable TLS verification. |
| Queue stalled | Check worker status and logs, ensure a single worker and direct connection, then reopen the profile. For delayed jobs inspect upstream availability before restarting. Failed jobs can retry after the visible cooldown. |
| Codeforces cooldown | Wait until cooldownUntil. Restarts retain the deadline. Do not clear the database row or bypass limits. |
| Quota exhausted | Pause traffic or suspend the web service. Compute and egress reset periodically. Storage needs free space. Preserve backups, check staging and bloat, avoid destructive cleanup or a paid upgrade. Seek explicit approval before any data removal. |
| Memory pressure | Reduce concurrency and inspect history sizes. A busy response is retryable. Persistent pressure needs a controlled restart and investigation. |
| Login fails | Check registered callback, exact APP_ORIGIN, enabled provider pair, consent, clock and cookie domain. Start a fresh flow. Avoid logging the URL or tokens. |
| Restore fails | Leave the original untouched. Verify client version, roles and available storage. Retry on a new empty target only. |
