# CF Intelligence — Hosting Research & Production Deployment Plan

- **Prepared:** 2026-12-14
- **Target architecture:** Single-replica always-on Node.js 24 (`server/start.ts` serving `dist/`, `/api`, and the background Codeforces sync worker) + persistent PostgreSQL 16 + HTTPS reverse proxy + automated encrypted offsite backups.
- **Pricing & policy verification date:** December 2026 (verified directly against official provider documentation and pricing pages).

---

## 1. Runtime Constraints That Drive Hosting Choice

Before comparing providers, four verified characteristics of CF Intelligence rule out most free "serverless" tiers:

1. **Continuous 1-second worker polling (`server/start.ts:63, 95`):** While idle, the worker executes `runJob()` every 1 second (`~86,400` DB queries/day, `~2.6M`/month). Any serverless PostgreSQL free tier that relies on auto-suspend or operation caps fails quickly:
   - **Neon Free (`100 CU-hours/month`, auto-suspends after 5 idle min):** Never idles -> burns `0.25 CU × 730 h = 182.5 CU-hours/month`, exhausting the free tier in ~16 days.
   - **Prisma Postgres Free (`200k ops/month`):** Exhausted in ~2.3 days by the worker loop alone.
2. **Always-on single replica (`docs/ARCHITECTURE.md`):** Free web services that sleep on inactivity (Render Free after 15 min, Railway Free, Koyeb Free) stall queued syncs, 24-hour catalog refreshes, and hourly session cleanup. Conversely, running `> 1` replica breaks single-worker Codeforces pacing (`>= 2,150 ms`) and job coordination.
3. **Memory & storage footprint:** Local benchmarks (`INDEPENDENT_AUDIT.md`) measured `~68 MB` Node heap under synthetic load, `~3 MB` for the 11.6k problem catalog, and `~1.8 MB` per 2.2k-submission profile. With `overviewCache` (up to `25 MB` JSON ≈ `50–75 MB` V8 heap) plus `vite build` headroom, **`1 GB` RAM is the safe minimum** (`512 MB` is tight; `2–4 GB` is comfortable).
4. **Google OAuth public publishing requires an owned domain (`developers.google.com/identity/verification/authentication-verification`):**
   - CF Intelligence requests only non-sensitive scopes (`openid email profile`), so it **does not** require Google's sensitive-scope security review or show an "unverified app" warning.
   - However, publishing an External OAuth consent screen to the general public (beyond the 100-user `Testing` cap) with verified branding requires verifying ownership of the **top private domain** in Google Search Console plus a public home page and privacy policy on that domain. Shared platform suffixes (`onrender.com`, `fly.dev`, `up.railway.app`) cannot be verified in Search Console.

---

## 2. Hosting Provider Comparison (December 2026 Verified)

| Option | Monthly Cost | Compute / RAM | PostgreSQL 16 | Idle / Expiry Limits | Backups | Verdict |
|---|---|---|---|---|---|---|
| **Hetzner Cloud `CX23` VPS + Docker Compose + Caddy + Cloudflare R2** | **€5.99/mo** (~$6.50/mo excl. VAT) + **$0** R2 (10 GB free) | 2 vCPU, **4 GB RAM**, 40 GB NVMe, 20 TB traffic | Self-hosted PG 16 in Compose (same host, private bridge) | **None** (always-on, no sleep, no DB expiry) | Nightly encrypted `pg_dump` to Cloudflare R2 (`$0` up to 10 GB) + optional Hetzner VM backups (+20%) | **Recommended (Primary)** — Best reliability, RAM headroom, cost predictability, and full control of `TRUST_PROXY` |
| **Fly.io (`shared-cpu-1x` + Managed Postgres Developer)** | **~$2.69/mo** (512 MB) or **~$5.70/mo** (1 GB) net after **$5/mo Free-plan credit** (card required) | 1 shared vCPU, 512 MB (`$3.69`) or 1 GB (`$6.70`) | Managed Postgres Developer (`$4.00/mo`: 2-node cluster, 5 GB, 20 conns; stays awake while app holds connection) | **None while connected** (app `auto_stop_machines="off"`, PG pauses only after 15 min with zero connections) | Developer PG has no 10-day managed backups (Basic is `$38/mo`); pair with scheduled GitHub Actions `pg_dump` -> R2 (`$0`) | **Best Low-Ops PaaS Alternative** — Cheapest managed option with zero server patching |
| **Railway Hobby** | **$5/mo min** (~**$8–$15/mo** realistic always-on Node + PG) | Usage-billed vCPU + RAM (`$5` credit included) | Managed PG volume on Railway private network | None on Hobby (`Free` plan sleeps) | Manual/cron `pg_dump` -> R2 (Pro adds higher retention) | **Viable PaaS** — Great GitHub UX, higher variable monthly bill |
| **Render Paid (Starter Web + Basic Postgres)** | **$13/mo** (512 MB web `$7` + 256 MB PG `$6`); **$31/mo** for 2 GB web | 0.5 CPU / 512 MB (no 1 GB tier; next step is 2 GB at `$25`) | Managed PG Basic (`$6/mo`, 256 MB RAM) | Free web sleeps after 15 min; **Free PG deleted after 30 + 14 days** | Automated backups on paid PG | **Not recommended for budget** — Free tier fails requirements; paid 1 GB+ tier is expensive |
| **Oracle Cloud Always Free (Ampere A1)** | **$0/mo** (card required for signup) | Up to 2 ARM vCPU, 12 GB RAM (updated June 2026) | Self-hosted PG 16 in Compose | **High risk:** Official OCI idle policy reclaims A1 VMs if 95th-pct CPU, network, AND memory are all `< 20%` over 7 days; frequent out-of-capacity errors | Self-managed `pg_dump` -> R2 | **Not recommended for production** — Idle reclamation risk on low-traffic apps unless upgraded to PAYG |
| **Koyeb / Vercel** | N/A | Scales to zero / serverless | Koyeb free DB requires paid plan (since Feb 2026) & caps at 5 compute hrs/mo | Sleeps on idle; `vercel.json` is static SPA rewrite only | N/A | **Incompatible** — Cannot host an always-on worker |

### Official Sources Verified
- Hetzner Cloud Cost-Optimized pricing: `https://www.hetzner.com/cloud/cost-optimized/` (`CX23` 2 vCPU / 4 GB RAM / 40 GB NVMe from `€5.99/mo`; `CAX11` ARM from `€6.49/mo`)
- Fly.io Resource Pricing: `https://docs.fly.io/about/pricing` (`$5/mo` credit with card on Free plan; `shared-cpu-1x` 512 MB `$3.69/mo`, 1 GB `$6.70/mo`; Managed Postgres Developer `$4.00/mo`, Basic `$38/mo`)
- Railway Pricing & Billing: `https://docs.railway.com/pricing/free-plan` and `https://docs.railway.com/pricing/understanding-your-bill` (`Free` sleeps; `Hobby` `$5/mo` base with `$5` credit, usage-billed)
- Render Free & Pricing: `https://render.com/docs/free` (15-min idle spin-down; free Postgres expires at 30 days, deleted 14 days later, no backups)
- Neon Free Tier: `https://neon.com/docs/guides/ai-agent-integration` (`100 CU-hours/mo`, `1 GB` storage, 5-min auto-suspend)
- Supabase Free Tier: `https://supabase.com/docs/guides/platform/free-project-pausing` and `backups` (`500 MB`, 7-day inactivity pause, no automatic backups)
- Oracle Cloud Always Free Reclamation: `https://docs.oracle.com/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm`
- Cloudflare R2 Pricing: `https://developers.cloudflare.com/r2/pricing/` (`10 GB-month` storage, `1M` Class A ops, `10M` Class B ops, zero egress free)
- Google OAuth Brand & Domain Verification: `https://developers.google.com/identity/verification/authentication-verification`

---

## 3. Recommended Production Architecture (Primary Choice: Hetzner `CX23` + Caddy + Cloudflare R2)

```text
Internet (HTTPS :443)
   │
   ▼
Caddy Reverse Proxy (Docker, automatic Let's Encrypt TLS, strips spoofed XFF)
   │  private Docker bridge (internal only; port 3001 never exposed publicly)
   ▼
CF Intelligence App Container (Node 24.24+, single replica)
   ├── Fastify HTTP (:3001, HOST=0.0.0.0, TRUST_PROXY=<caddy-subnet>)
   ├── Static Vite dist/ + /api/*
   └── Background Worker (2,150 ms paced outbound HTTPS to codeforces.com)
   │  private Docker bridge (port 5432 never exposed publicly)
   ▼
PostgreSQL 16 Container (named volume on NVMe, least-privilege runtime role)
   │
   ▼ (nightly systemd timer / cron: pg_dump -Fc -> age encrypt -> rclone copy)
Cloudflare R2 Private Bucket (10 GB free, 30-day retention)
```

### Total Estimated Cost
- **Hetzner Cloud `CX23`** (4 GB RAM, 40 GB NVMe, EU/US/Singapore): **`€5.99/mo`** (~`$6.50/mo`, excl. VAT)
- **Cloudflare R2** (encrypted backups, `< 10 GB`): **`$0/mo`**
- **Custom Domain** (Cloudflare Registrar / Porkbun `.com`/`.dev`): **`~$10–$12/yr`** (`~$1/mo`)
- **Uptime Monitoring** (UptimeRobot / Healthchecks.io free tier): **`$0/mo`**
- **Google OAuth** (Web Client, non-sensitive scopes): **`$0/mo`**
- **Total:** **`~$7.50/mo`** (`~$90/yr`) with zero sleep, 4 GB RAM, 40 GB SSD, and zero serverless gotchas.

*(If you prefer zero Linux/Docker VPS administration, **Fly.io** `shared-cpu-1x 1 GB` + `Managed Postgres Developer` + R2 backup via GitHub Actions is the best managed alternative at **`~$5.70/mo` + domain**).*

---

## 4. Concrete Step-by-Step Deployment Plan

Each step explicitly distinguishes **[Agent-automatable]** (code/config files we can prepare in Git once approved) from **[User action required]** (external accounts, DNS, secrets, and billing).

### Phase 0 — Pre-Deployment Repo Preparation **[Agent-automatable]**

1. **Fix `FR-01` & `FR-02`** from [FINAL_REVIEW.md](FINAL_REVIEW.md) (include civil date in `overviewCache` key + HTTP `503` on unready/DB-down `/api/health`) and add regression tests.
2. **Retire `vercel.json`**: Remove the incompatible static SPA rewrite file so accidental Vercel deployments cannot occur.
3. **Add production container & deployment artifacts** (on `v2-development`):
   - `Dockerfile` (multi-stage `node:24-slim` + `pnpm@11.25.0`: builder runs `pnpm install --frozen-lockfile && pnpm build`; runtime copies `dist/`, `server/`, `src/calendar.ts`, `src/modes.ts`, `package.json`, `pnpm-lock.yaml`, runs `pnpm install --prod --frozen-lockfile`, runs as non-root `node` user).
   - `compose.prod.yaml` (single `app` service with `stop_grace_period: 20s`, `restart: unless-stopped`, `db` PostgreSQL 16 with healthcheck on internal network only, `caddy` reverse proxy on `80`/`443`).
   - `Caddyfile` (automatic HTTPS for `${APP_DOMAIN}`, security header pass-through, exact `X-Forwarded-For` overwrite so spoofed client headers are stripped at the edge).
   - `deploy/backup.sh` and `deploy/restore-drill.sh` (`umask 077`, `pg_dump --format=custom --no-owner`, `age` encryption, `rclone` upload to Cloudflare R2, retention pruning).
   - `.github/workflows/deploy.yml` (manual `workflow_dispatch` or tag-triggered deploy after CI passes: builds image or SSH-deploys to staging/production, stops worker, runs `pnpm migrate`, starts single replica, verifies `/api/health`).
4. **Add a minimal public Privacy Policy route/page** (e.g., `/privacy`, linked from footer/landing) explaining Google Sign-In data usage (`openid email profile` -> issuer+subject only, no email stored unless needed, account export and deletion controls) — required for Google OAuth brand verification.

### Phase 1 — Infrastructure & External Accounts **[User action required]**

1. **Domain & DNS:** Register a custom domain (e.g., `cfintelligence.dev` or similar) and create `A` / `AAAA` records for `staging.<domain>` and `<domain>`.
2. **Provision VPS (Hetzner Cloud):**
   - Create a `CX23` instance (Ubuntu 24.04 LTS, closest region to target users — e.g., Helsinki/Falkenstein or Singapore for India/Asia; note Codeforces is EU-hosted so EU or Singapore works cleanly).
   - Add SSH public key; disable password SSH authentication.
   - Configure **Hetzner Cloud Firewall**: allow inbound TCP `80`, `443`, and `22` (restricted to your IP or SSH key + fail2ban); **deny all other inbound ports** (ports `3001` and `5432` must never be reachable externally).
3. **Provision Offsite Backup Bucket (Cloudflare R2):**
   - Create a private R2 bucket (e.g., `cf-intelligence-backups`) and a scoped S3 API token (write + list on that bucket only).
   - Generate an `age` keypair (`age-keygen`) locally and store the decryption private key offline in a password manager (keep only the public key on the VPS so a compromised VPS cannot decrypt historical backups).
4. **Provision Google Cloud OAuth Projects (separate Staging & Production projects per Google policy):**
   - Create a Google Cloud project for staging (Consent screen: `External`, status: `Testing`, add 2+ personal test Google accounts; scopes: `openid`, `email`, `profile`).
   - Create a Web OAuth 2.0 Client with exact redirect URI: `https://staging.<domain>/api/auth/callback`.
   - Record `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (never commit to Git).
   - Repeat in a second Google Cloud project for production (`https://<domain>/api/auth/callback`), verify your top private domain in Google Search Console, complete automated brand verification, and publish consent screen when ready for public launch.

### Phase 2 — Database Roles, Environment & Staging Bring-Up **[User + Agent-assisted commands]**

1. **Install Docker Engine + Compose v2** on the VPS (`docker.io` / official Docker apt repo).
2. **Create `.env.prod` (chmod `600`, outside Git):**
   ```env
   NODE_ENV=production
   HOST=0.0.0.0
   PORT=3001
   APP_ORIGIN=https://staging.<domain>
   TRUST_PROXY=172.28.0.0/16
   DATABASE_URL=postgres://cf_app:<strong-runtime-password>@db:5432/intelligence
   MIGRATE_DATABASE_URL=postgres://cf_migrator:<strong-migrator-password>@db:5432/intelligence
   GOOGLE_CLIENT_ID=<staging-client-id>
   GOOGLE_CLIENT_SECRET=<staging-client-secret>
   ```
   *(Pin a dedicated Docker subnet `172.28.0.0/16` in `compose.prod.yaml` so `TRUST_PROXY` trusts only Caddy's internal Docker subnet — never `"true"` and safer than unfirewalled hop count. Confirm `DISABLE_WORKER` and `VITEST` are unset.)*
3. **Create least-privilege PostgreSQL roles** (run once via `psql` as superuser):
   - `cf_migrator` (owns schema `public`, runs `pnpm migrate` with `MIGRATE_DATABASE_URL`).
   - `cf_app` (no `CREATE` / `DROP` / `ALTER` privileges; `GRANT USAGE ON SCHEMA public`, `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public`, plus `ALTER DEFAULT PRIVILEGES FOR ROLE cf_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cf_app`).
4. **Run initial migration and start single replica:**
   - Stop any running app container -> run one-off migration container with `DATABASE_URL=$MIGRATE_DATABASE_URL pnpm migrate` -> start `app` and `caddy` (`docker compose -f compose.prod.yaml up -d`).
   - Verify outbound connectivity from `app` to `https://codeforces.com/api/user.info?handles=tourist` (or wait for the initial catalog sync to populate `11,000+` problems).

### Phase 3 — Mandatory Staging Launch Gates **[User + Automated Verification]**

Do not open public production traffic until every gate below passes on staging:

1. **Health & TLS verification:**
   - `curl -fsS https://staging.<domain>/api/health` returns HTTP `200`, `ok: true`, `db: "ok"`, `ready: true`, `worker: "running"`.
   - Confirm HTTP `80` redirects to HTTPS `443`, `Strict-Transport-Security` and CSP `upgrade-insecure-requests` headers are present, and ports `3001` / `5432` are unreachable from outside.
2. **`TRUST_PROXY` client IP isolation check:**
   - Send 13 requests to `/api/auth/google` from IP A -> #13 returns `429`. Immediately send a request from IP B (e.g., mobile cellular network) -> returns `302` (proves real client IP isolation).
   - Send requests from IP A with forged `X-Forwarded-For: 1.2.3.4` -> still blocked (`429`, proves edge strips/overrides spoofed headers).
3. **Real Google OAuth end-to-end check (2 test Google accounts):**
   - Sign in with Account A -> inspect browser DevTools to verify `__Host-cfi` has `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`.
   - Save preferred handle + timezone + guest import + practice session + note on a handle `H`.
   - Sign in with Account B in an incognito window on the **same handle `H`** -> confirm zero visibility into Account A's notes/sessions.
   - Test `GET /api/private/export`, `POST /api/private/revoke`, and `DELETE /api/private/account` (`DELETE` confirmation) -> verify immediate session invalidation across tabs/devices.
4. **Backup & restore drill (`docs/SECURITY.md`):**
   - Run `deploy/backup.sh` -> verify encrypted dump lands in Cloudflare R2.
   - Download and decrypt dump on an isolated database (`cf_restore`), execute `pg_restore --exit-on-error --no-owner --no-acl --single-transaction`, `TRUNCATE sessions, signins`, reapply grants, compare row counts (`profiles`, `submissions`, `workspaces`, `problems`), and record recovery time.
5. **Monitoring & Operator Runbook verification:**
   - Point UptimeRobot / Healthchecks.io at `https://<domain>/api/health` (5-min interval, alert on non-200 or JSON `"worker":"delayed"`).
   - Add a daily check (or healthchecks.io ping from cron) verifying nightly backup success and alerting if `upstream_state.cooldown_until > now() + interval '24 hours'`.
   - **Operator runbook — clearing a rogue/stuck upstream cooldown:**
     ```sh
     docker compose -f compose.prod.yaml exec db psql -U cf_app -d intelligence \
       -c "UPDATE upstream_state SET cooldown_until = '-infinity', updated = now() WHERE singleton;"
     ```
     *(Use only after verifying Codeforces is actually accepting requests and not enforcing a real long-term ban/block.)*

### Phase 4 — Production Cutover **[User approval required]**

1. Merge approved `v2-development` into release branch / tag (never push to `main` without explicit approval).
2. Switch production `.env.prod` to `APP_ORIGIN=https://<domain>` and the verified Production Google OAuth client.
3. Deploy via GitHub Actions workflow (`stop app -> migrate -> start single replica -> verify /api/health`), confirm catalog sync completes, and verify live smoke test on a public profile.
