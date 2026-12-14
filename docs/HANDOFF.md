# CF Intelligence · release handoff

Read [AGENTS.md](../AGENTS.md) first. CF Intelligence turns public Codeforces history into
evidence-based diagnostics, adaptive practice and private training journals. The release target is **₹0**
including storage, domain and login. No paid fallback, automatic billing, trials or keep-alives.

## Establish the checkout

Work on `v2-development`. Verify the actual tip before editing. Preserve user changes and leave main alone.
Check `git status -sb`, `git log -1 --format='%H %s'` and `git merge-base --is-ancestor 354ccf5 HEAD`.
The release documentation follows that test checkpoint. Inspect the current source and later commits.

| Stage | Checkpoint and scope |
|---|---|
| 1–2 | `d1c90a1` and `f9d11e6` established SQL history, calendar metrics, Fastify, Google OIDC and private practice. |
| 3 | `d2081ee` includes [audit remediation](REMEDIATION.md), final review fixes, proxy parsing, quotas, persistent cooldowns, bounded caches and CI setup corrections. The early pnpm failure is historical. |
| 4 | `78a7492` redesigned all views. Verified descendant of `d2081ee` with unchanged backend and successful [UI CI](https://github.com/shashank2401/cf-visualizer/actions/runs/49267774582). Integrated by fast-forward. |
| 5 | `b383512` demand scheduling, `d7bc73d` GitHub login, `27d440c` Render and privacy, `354ccf5` regression tests. |

## Evidence and next actions

- **Release blocker after 8243fc9** · see the [worker incident](PROGRESS.md#worker-lock-incident--14-december-2026).
  The operator found an idle Neon advisory lock. Local tests reproduced contention and session loss.
  The fix on `v2-development` requires approval before merge or deployment. After rollout follow
  [lock recovery](LAUNCH_CHECKLIST.md#sync-lock-recovery-after-upgrading-from-8243fc9).
  The timeout cannot evict an existing legacy owner. Production recovery remains unverified.
  Local verification passed frozen installation, migrations, lint, types, 46 Vitest tests,
  build, seven Chromium workflows, audit and diff checks.

- **Verified locally in Iteration 5** · frozen install, migrations, lint, strict types, 45 Vitest tests,
  production build, six Playwright workflows and audit with no known vulnerabilities. A live public
  lookup completed and the pool drained after idle. Local public-schema restore counts matched.
  Check [Actions](https://github.com/shashank2401/cf-visualizer/actions) against the current SHA.
- **Historical** · [independent audit](INDEPENDENT_AUDIT.md), [final review](FINAL_REVIEW.md)
  and [UI plan](UI_REDESIGN_PLAN.md) describe earlier revisions. Use the current deployment guide
  for hosting, authentication and operational decisions.
- **Release** · application checkpoint `3484d50`. The operator confirmed Render Free Singapore,
  Neon Free direct, GitHub login, settings, sync and healthy probes on
  [production](https://cf-intelligence.onrender.com). The cloud network blocked independent HTTP checks
  and Render documentation. Local verification passed again (45 unit/integration, six browser tests,
  lint, types, build, audit and disposable restore). Provider exchanges used fixtures locally.
- **Operations** · after green main CI, follow the [branch switch](LAUNCH_CHECKLIST.md) and verify
  the deployed SHA. Production restore, per-client proxy isolation, sleep and Google remain unverified.
- Keep one worker. Large histories remain memory-sensitive. Polling stops after 200 status updates.
  Reopen pending profiles after sleep. No new features or redesign required for release.

## Navigation

- `src/main.tsx`, `src/Dashboard.tsx`, `src/views/`, `src/components/ui/` and `src/index.css`
  implement the shell, privacy, analytics, Tailwind v4 and Radix controls. `src/data.ts` owns polling.
- `src/Account.tsx` and `src/Training.tsx` separate guests from private workspaces. Review
  `server/auth.ts`, `server/github.ts` and `server/workspace.ts` for session ownership, CSRF,
  provider separation, account quotas and export. Never log secrets, codes or journal contents.
- `server/start.ts` and `worker.ts` coordinate lifecycle and locks. `sync.ts` publishes staged rows,
  `cf.ts` serializes requests, `api.ts` exposes reports and probes, `db.ts` sets TLS and pool limits.
  Keep migrations ordered in `server/migrate.ts`. See `tests/release.test.ts`, `tests/reliability.test.ts`,
  `tests/security.test.ts` and `e2e/` before changing recovery or authentication.

## Local startup

Use Node 24.22 or later in the 24 series, pnpm 11.25.0 and PostgreSQL 16. From the repository root
with Docker Compose v2, guest mode needs no secrets. For an existing development database set
`DATABASE_URL` and omit the Compose command. Confirm the database target before migrations.

```sh
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm migrate
pnpm dev
```

Open http://localhost:5173. Vite proxies the API to port 3001. For a single-origin preview, stop
the dev processes, run `pnpm build && pnpm start` and open http://localhost:3001.
Check `curl -fsS http://localhost:3001/api/health` for queue and worker state. Allow outbound HTTPS to
codeforces.com. Run only one worker. Use `docker compose stop` to retain local database storage.
For test commands and disposable database requirements see [AGENTS.md](../AGENTS.md) and [README](../README.md).

## Correctness and gaps

- Deduplicate by handle and submission ID. Group problems by contest ID and index, falling back to
  problemset, index and name when contest ID is absent. Compute first attempt and first OK across
  available lifetime history before applying inclusive filters. Distinguish attempted, accepted and
  newly solved identities. Lifetime first-try rate includes unresolved problems in its denominator.
- Activity counts days with any submission, acceptance counts any OK and new-problem counts first OK.
  Use one selected timezone for all calendar views. A streak through yesterday is pending today.
- **Historical public snapshot** from [ALGORITHMS.md](ALGORITHMS.md) recorded 2,209 submissions,
  1,054 OKs and 1,012 unique solves versus 1,029 reported on the official profile. Longest runs in
  the order above were 24/19/19 in UTC, 32/28/28 at UTC+3 and 41/41/41 in IST. The official 62-day
  span (23 July–22 September 2024) had gaps in the public data. The 17 missing identities remain
  unexplained. A completed API scan cannot guarantee full coverage. Never hardcode a correction.
- Public acceptance detection runs on viewing an open session. Persist detected progress explicitly.
  A preferred handle is unverified. Peer averages reflect a small local sample. Skill scores are heuristics.
- First loads publish progressively. Refreshes stage rows until successful completion. Retain the shared
  2,150 ms request spacing and Retry-After handling. Offset drift, delayed rejudges, disappeared rows,
  in-memory catalog retry timing and large-history aggregation remain review areas.

## References

[Architecture](ARCHITECTURE.md) · [OAuth](AUTHENTICATION.md) · [Security and recovery](SECURITY.md) ·
[Free hosting](DEPLOYMENT_PLAN.md) · [Engineering guide](LEARNING_GUIDE.md) · [Progress](PROGRESS.md)

After important work update this handoff and affected guides with the checkpoint, changes, evidence,
unresolved issues and next steps. Preserve focused commits. Never publish, merge or deploy without explicit approval.
