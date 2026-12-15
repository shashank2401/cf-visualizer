# CF Intelligence · release handoff

Read [AGENTS.md](../AGENTS.md) first. CF Intelligence turns public Codeforces history into
evidence-based diagnostics, adaptive practice and private training journals. The release target is **₹0**
including storage, domain and login. No paid fallback, automatic billing, trials or keep-alives.

## Establish the checkout

Training V2 uses `training-v2` under explicit project direction, based on
`origin/main` at `9ed926121425450d021a7b96da72b3048e8ee892`. Preserve
`main`, `v2-development` and `training-v2-design`. Verify the actual tip before editing.
Check `git status -sb`, `git log -1 --format='%H %s'` and `git merge-base --is-ancestor 354ccf5 HEAD`.
The release documentation follows that test checkpoint. Inspect the current source and later commits.

| Stage | Checkpoint and scope |
|---|---|
| 1–2 | `d1c90a1` and `f9d11e6` established SQL history, calendar metrics, Fastify, Google OIDC and private practice. |
| 3 | `d2081ee` includes [audit remediation](REMEDIATION.md), final review fixes, proxy parsing, quotas, persistent cooldowns, bounded caches and CI setup corrections. The early pnpm failure is historical. |
| 4 | `78a7492` redesigned all views. Verified descendant of `d2081ee` with unchanged backend and successful [UI CI](https://github.com/shashank2401/cf-visualizer/actions/runs/49267774582). Integrated by fast-forward. |
| 5 | `b383512` demand scheduling, `d7bc73d` GitHub login, `27d440c` Render and privacy, `354ccf5` regression tests. |

## Product Experience Redesign · Planning specification

- **Authoritative spec:** [PRODUCT_EXPERIENCE_REDESIGN.md](PRODUCT_EXPERIENCE_REDESIGN.md) with conceptual design assets in `docs/design/` (`cf_intelligence_prototype.html`, `redesign_today_hub.jpg`, `redesign_skill_map.jpg`, `redesign_practice_review.jpg`) on branch `product-experience-redesign` (branched from `main` at `ad62187`; `main` and production untouched).
- **Scope:** Frontend-only product experience redesign unifying Explore and My Training under one `AppShell`, introducing 3-layer progressive disclosure (Insight → Evidence → Model), grouped Skill Map, intent-first Practice builder, streamlined Active Session runner, single-card Focus Review, and an elevated, distinctive Light/Dark visual identity (prototype/mockups are conceptual references only; Astra has full creative freedom on visual craft). Zero backend or DB changes; 100% preservation of V1/V2 workspace compatibility and RV-01–RV-18 guards.
- **Audit evidence & gap:** Full frontend/backend source audit and inspection of checked-in screenshots (`docs/release-*.webp`, `docs/iter-*.png`, `docs/mobile.png`); direct browser requests to `https://cf-intelligence.onrender.com` were blocked at the sandbox proxy (`ERR_TUNNEL_CONNECTION_FAILED`).
- **Next steps (for Astra, when implementation is approved):** Execute Phases 0–5 in [PRODUCT_EXPERIENCE_REDESIGN.md](PRODUCT_EXPERIENCE_REDESIGN.md#12-prioritized-execution-plan-for-astra) sequentially, validating `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm e2e`, and Light/Dark desktop+mobile screenshots.

## Training V2 · Release acceptance

See [release acceptance](TRAINING_V2_RELEASE_ACCEPTANCE.md) for the final
finding matrix, production gates and rollout order. Application `6b85891` and
test checkpoint `4354ebf` supersede the earlier remediation tip. Verification
passed locally with 108 Vitest tests, 27 Chromium workflows, both real bundle
orders and an isolated mixed-format restore. Browsers without Web Locks can
read guest workspaces but cannot save guest changes safely.

Next verify Actions on the report SHA. Keep production unchanged pending
separate approval, a protected production restore drill and the operator
checks in the report. Stage 1 uses explicit 0. Stage 2 needs separate approval.

## Training V2 · Release Remediation (RV-01–RV-18)

Completed on `training-v2` on top of the independent release review (`9747676`,
[TRAINING_V2_RELEASE_REVIEW.md](TRAINING_V2_RELEASE_REVIEW.md) preserved untouched)
across four focused checkpoints pushed to `origin/training-v2`:

- **Checkpoint A (`0df2bf7`, `RV-01`–`RV-05`):** Isolated V2 guest storage under
  `cf-work-v2:<handle>` with Web Locks + snapshot checks and divergent-legacy
  reconciliation (`src/guestStorage.ts`), hard 500-review limit before mutation,
  lossless Stage 1 V1 editing (lossy client projection removed), fail-safe
  `WORKSPACE_V2_WRITES` startup validation (`0`/unset = Stage 1, explicit `1` =
  Stage 2, pinned `0` in `render.yaml`), and single-active-session enforcement
  across imports and persistence with explicit conflict resolution.
- **Checkpoint B (`d7d83dc`, `RV-06`–`RV-10`, `RV-12`, `RV-16`):** Preserved
  unknown legacy recall/assistance semantics in progress & mastery gating,
  reconciled disjoint `cf-work` + `cf-plan` guest keys on import, kept wrap-up
  drafts across rejected/failed saves with shared 500-char limit, reconciled
  solved retry reminders independently of re-queuing, fixed linked mistake
  attribution deduplication, separated exposure from attempts for Fresh mode,
  and handled 500-note quota errors cleanly without uncaught errors.
- **Checkpoint C (`20d0f09`, `RV-11`, `RV-13`–`RV-15`, `RV-17`, `RV-18`):**
  Bound recommendation previews to workspace/snapshot fingerprints with stale
  response cancellation and Save-time exclusion recheck; hardened interactive &
  format filtering (`753/B`, conflicting disqualifiers, conservative
  `legacy_untyped` quarantine with automatic on-demand catalog refresh, positive
  interactive opt-in); persisted shared minimum 10s catalog `429`/`503`
  cooldowns; saturated wire `mistakeCounts` at 500 while preserving analytics &
  complete exclusions; aligned `afterDifficultyWindow` with actual slot/tier
  rules; and added Neumaier compensated mass accumulation with boundary
  tolerance.
- **Harness isolation (`877a9bd`):** Added loopback-only `/fixture/session/:subject`
  in `tests/browser-server.ts` so remediation E2E suites stay within the 12/min
  production OAuth login rate limit (keeping `e2e/account.spec.ts` on real OAuth
  via `/fixture/:subject`) and closed `tabB` before switching handles in
  `e2e/remediation-a.spec.ts`.
- **Full finding matrix:** [TRAINING_V2_REMEDIATION.md](TRAINING_V2_REMEDIATION.md).
- **Fresh validation (Node 24.24.0, pnpm 11.25.0, PostgreSQL 16.16, Chromium):**
  `pnpm migrate` (×2), `pnpm lint`, `pnpm typecheck`, `pnpm build` (`1.32s`),
  **108/108** Vitest tests (13 files), **24/24** Playwright workflows (zero
  leaked queued profiles), two-bundle Chromium test (`9ed9261` production-main
  vs candidate `dist` on same origin, both write orders passed), `pnpm audit`
  (0 vulnerabilities), `git diff --check`, and local populated PostgreSQL 16
  custom-format backup & isolated restore drill (mixed V1/V2 workspaces,
  matching row counts and JSONB MD5 checksums, truncated restored
  `sessions`/`signins`, idempotent migration reapplication).
- **Unresolved / unverified production boundaries:** Live OAuth providers
  (GitHub/Google), production Neon grants/quotas, Render Free cold-start/sleep
  overlap, and real production traffic remain unverified locally. No merge into
  `main` or deployment was performed.
- **Ordered next steps (only when approved):**
  1. Independent verification of all 18 remediations on the final `training-v2`
     commit and confirmation of green GitHub Actions CI.
  2. Production backup/restore drill on operator-managed storage before any
     approved rollout.
  3. Approved Stage 1 deploy (`WORKSPACE_V2_WRITES=0`), followed by separate
     approval for Stage 2 (`WORKSPACE_V2_WRITES=1`) per
     [LAUNCH_CHECKLIST.md](LAUNCH_CHECKLIST.md#training-v2--workspace-v2-staged-rollout-and-rollback-m5).

## Training V2 · Milestone 5

Implemented on `training-v2` on top of Milestone 4 (`1486964`) across three
focused checkpoints:

- **M5A (`c74ec60`):** Strict dual-version `workspaceV1`/`workspaceV2` reader &
  validator (`server/workspace.ts`), non-mutating legacy normalizers (preserving
  legacy `Manual`/`Public AC` as unknown assistance and legacy note due semantics),
  mixed-version `mergeGuest`, `WORKSPACE_V2_WRITES` staged rollout gate, and
  HTTP `409` fencing against stale V1 writers overwriting V2 workspaces
  (`server/auth.ts`, `tests/workspace-compat.test.ts`).
- **M5B (`fa422b6`):** Pure lifecycle & adaptive revision engine
  (`server/learning.ts`, `tests/learning.test.ts`) with single-active-session
  guard, 5 per-problem outcomes with stable `eventId` edits/undo, explicit
  per-item Public AC confirmation/dismissal, lightweight wrap-up with selective
  enqueue defaults, Bookmarks vs Retry Reminders vs Revision separation,
  CP-calibrated 4-grade SM-2 scheduling, explicit Mastered retirement +
  reactivation, and top-5 daily focus batching.
- **M5C (HEAD):** Closed-loop `buildPracticeSignals()` consuming V2 outcomes and
  feeding private stuck items into `Retry` mode while preserving `everCompleted`
  and deduplicating `sourceEventId`-linked reflections; Mistake Intelligence
  (30d vs prior 30d, Mistake × Topic fractional attribution, `< 3` insufficient
  evidence gate) and honest Training Progress; upgraded Today, Practice,
  Revision & Journal, and Progress & History views (`src/Training.tsx`,
  `src/TrainingSession.tsx`, `src/TrainingRevision.tsx`, `src/TrainingPanels.tsx`).
- **Validation:** Local Node 24.24.0, pnpm 11.25.0, PostgreSQL 16 and Chromium
  passed `pnpm migrate`, `pnpm lint`, `pnpm typecheck`, `pnpm build` (2.42s),
  **87/87** Vitest tests (12 files), **14/14** Playwright workflows (including
  full `Generate → Save → Start → Outcome → Wrap-up → Revise → Next session`
  loop), `pnpm audit` (0 vulnerabilities), and `git diff --check`.
- **Operational rollout & unresolved items:** See
  [Workspace V2 staged rollout](LAUNCH_CHECKLIST.md#training-v2--workspace-v2-staged-rollout-and-rollback-m5)
  (backup/restore → Stage 1 `WORKSPACE_V2_WRITES=0` → Stage 2 enable V2 writes;
  never roll back to strict V1-only reader after V2 writes occur). No live
  OAuth provider test, production deploy, or merge into `main` was performed.
- **Next steps (only when approved):** Independent final review across M1–M5 on
  `training-v2`, staging/production backup drill, and user-approved staged
  rollout.

## Training V2 · Milestone 4

Based on `e659367` on `training-v2`. Explore is public. `/training` now hosts
Today, Practice, Revision & Journal and Progress & History. The chooser lists
owned workspaces and guest handles separately. Confirmation is explicit even
with legacy preferences or deep links. M2/M3 inputs follow the selected handle.
Public OK prompts require a per-item action. V1 workspace JSONB remains unchanged.

- See [identity decisions](TRAINING_V2_REVIEW.md#milestone-4-implementation-decisions)
  and [migration 008](LAUNCH_CHECKLIST.md#training-identity-rollout-and-rollback).
  Local populated upgrade and reapplication, lint, strict types, production build,
  71 Vitest tests, 13 Chromium workflows, audit and diff checks passed. The
  account workflow also passed after adding the pre-sign-out draft guard.
- No live provider or production test. External account changes discard unsaved
  in-memory drafts to isolate sessions. Older clients omit selection versions.
  No merge or deployment.
- Next, only when requested, start M5 with dual-reader compatibility tests
  against saved V1 sessions, notes, guest import and export. Establish outcome
  semantics before enabling a new writer, adaptive revision or learning metrics.
  Keep comprehensive independent assessment and recommendation review for the
  final review phase.

## Training V2 · Milestones 2 & 3

- Implemented on `training-v2` on top of Milestone 1 (`b636f66`) following
  [TRAINING_V2_REVIEW.md](TRAINING_V2_REVIEW.md):
  - **Milestone 2 (`118999f`):** Versioned skill assessment (`server/assessment.ts`)
    wired into `server/analytics.ts` with V1 `skills[].score` preserved unchanged;
    updated `src/views/Skills.tsx` and `src/views/Overview.tsx` with descriptive
    heuristics, target-band bottlenecks, stale re-assessment, and unseen core gaps.
  - **Milestone 3:** Recommendation engine V2 (`server/recommend.ts`), `problem.type`
    ingestion and canonical key helpers (`server/cf.ts`), pure V1-compatible
    `buildPracticeSignals(doc)` with fail-closed 48 KB private exclusion checks
    (`server/workspace.ts`, `server/api.ts`), structured empty/partial diagnostics
    and per-item spoiler reveal (`src/Training.tsx`), plus a 375px header status
    pill truncation fix (`src/Dashboard.tsx`).
- **Verification:** Local Node 24.24.0, pnpm 11.25.0, PostgreSQL 16 and Chromium
  passed `pnpm migrate`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, 71/71 Vitest
  tests (including `tests/assessment.test.ts` and `tests/recommend.test.ts`), 9/9
  Playwright workflows, `pnpm audit` (0 vulnerabilities), and `git diff --check`.
  No persisted workspace schema changes; Milestone 1 sync reliability guarantees
  and all protected branches (`main`, `v2-development`, `training-v2-design`) remain untouched.

## Training V2 · Milestone 1

- [Review](TRAINING_V2_REVIEW.md) supersedes conflicting [proposal](TRAINING_V2_SPEC.md)
  decisions. Design blob copied unchanged from `5cba462`. See
  [retry operations](LAUNCH_CHECKLIST.md#training-v2-sync-recovery) before any approved rollout.
- Migration 007 persists a four-retry budget per admission. Preserve lock
  74362, the 120-second idle timeout and the 3+1 connection split. Delayed
  jobs yield to ready work. Dashboards show retry deadlines and failures.
  No schema or behavior changes to private training.
- [Local verification](PROGRESS.md#training-v2--milestone-1--14-december-2026)
  passed on PostgreSQL 16, including a populated upgrade, 53 Vitest tests,
  eight browser workflows, lint, types, build and audit. Codeforces was mocked.
  Production sleep and capacity remain untested.

## Earlier release evidence

- **Historical blocker after 8243fc9** · see the [worker incident](PROGRESS.md#worker-lock-incident--14-december-2026).
  The operator found an idle Neon advisory lock. Local tests reproduced contention and session loss.
  The operator reports the fix reached production at `9ed9261`. For incident history see
  [lock recovery](LAUNCH_CHECKLIST.md#sync-lock-recovery-after-upgrading-from-8243fc9).
  The timeout cannot evict an existing legacy owner. No independent production verification here.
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
- `src/Account.tsx`, `src/TrainingHub.tsx` and `src/Training.tsx` separate guest and account data. Review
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
