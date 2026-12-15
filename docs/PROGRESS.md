Base 750190a on v2-development verified identical to origin/main. Baseline build 5.36s / 688 KiB JS, lint 11 errors + 2 warnings, production audit 30 advisories. Moving from independent browser fetches to a single Node process and Postgres. Replacing unused Express, crypto and analytics packages. Initial schema in server/schema.sql. Next verify dependencies, migration and ingestion.

Postgres healthy via Compose, pnpm install, migration and strict backend type check passed. server/cf.ts serializes requests, server/sync.ts saves overlapping batches and requeues long jobs. Live profile lookup and page writes succeeded. Next build analytics and routes.

Live shashank2401 snapshot: 2209 submissions, 1054 accepted, 1012 distinct solved via SQL. Catalog 11585. Full pnpm audit clean after upgrading static and refreshing vulnerable transitive packages. server/analytics.ts and server/api.ts pass strict checking. Vitest initially exposed a fake-clock mismatch with timers/promises, switched the scheduler to mockable timers. Next connect the React client.

React migration: profile, search, charts, skills, forensics, comparison and training implemented in src. First build attempted before CSS existed, then passed once style.css landed. Visual inspection showed missing upstream avatars and clipped mobile tab. Added initials fallback and active-tab scrolling. Next verify Playwright and finish cohort summary, CI and documentation.

## Integrated checkpoint

Phase 9 and verification completed for the first integrated release. Added explicit-peer comparison and server/peers.ts for up to 20 recent complete profiles with a minimum of three within ±150. The live database only had one profile, so the empty state was observed and cohort math was tested synthetically. No additional users were harvested. Tab navigation reuses query data. Browser-local revision includes a due list, manual completion, mistake labels and editorial flags.

- Frozen pnpm install, repeated migration against PostgreSQL 16, ESLint, strict tsc, 11 Vitest tests including SQL, Vite production build and 3 Playwright tests passed. Full audit returned no known vulnerabilities. Browser test first failed on an ambiguous text locator, corrected to exact matching.
- Production health returned ok. A separate Chromium smoke check used the real saved profile across overview, skills, contest, submissions, peer fallback and practice. Screenshots are in docs. GitHub Actions is configured but has not run remotely.
- Same workspace single Vite builds measured 5.36s initially and 0.61s at final build. Initial single JS asset was about 688 KiB. Final entry is 228.54 kB decimal plus lazy dashboard 16.82 kB, training 3.36 kB and charts 434.10 kB. Build versions and cache states differ. These are observations, not application latency benchmarks.
- Deployment remains untouched. Use README.md for commands and ARCHITECTURE.md for hosting. Node, SQL and CSS were chosen directly to keep one package and explicit transaction boundaries. Browser tests use fixtures, never production statistics.
- Remaining work: measure large-history and cohort costs, add cursor pagination for deep browsing, monitor rejudge drift and handle deleted upstream rows, distinguish repeated virtual runs, and evaluate ranking with consented longitudinal data. Add leased jobs and shared rate coordination before horizontal scaling. Local notes have no export or account sync. Durable production storage is unverified.
- Recommended next check: run CI against a disposable database and simulate process termination during a multi-batch scan. Verify checkpoint recovery and quota spacing across actual restarts before public deployment.

## Iteration 2 · foundation
Started clean at d1c90a1. Added IANA dates, lifetime-first windows, three streaks, optional signed Google OIDC flow, private account and workspace migrations and staged refreshes. PostgreSQL migration and 14 Vitest tests passed including two accounts, invalid signed-token claims, process termination during a transaction, checkpoint recovery, queue capacity and stale snapshot preservation. No live Google credentials. Next integrate the account and training UI, contest analysis and analytics controls.

## Iteration 2 · practice and interface
Connected account settings, guest import, journal and structured sessions to the private API. Added session feedback and time budgets, hidden topic evidence, three calendar streaks, skill drill-downs, contest timelines and filters. Verified 18 Vitest tests. Inspected Chromium screenshots with real public data at 1360, 820 and 390 pixels. The page widths matched each viewport. Captured the new views alongside the original screenshots. Fixed the untimed acceptance display and added a loopback-only test provider for browser checks. Final validation and operational notes follow separately.

## Iteration 2 · validation and limits

- The live public refresh for shashank2401 returned 2,209 submissions, 1,054 OKs and 1,012 distinct public solves. UTC, UTC+3 and IST reproduced the three streak series in ALGORITHMS.md. Verified comparison returns the same zone on both sides. No private or official-calendar activity was inferred.
- Browser testing initially exposed a cookie setup error in the isolated fixture, ambiguous deletion and verdict locators and a race navigating after logout. Fixed cookie forwarding, targeted the button and table cell, waited for redirect and supplied acceptance fixtures. All five workflows passed. A separate 360px synthetic test with a 24-character handle and large totals exposed overlapping verdict labels. Added wrapping and rechecked for overflow, touch, dialog Tab and Escape, and dark theme.
- Repeated idempotent migrations, frozen dependency install, lint, typecheck, 18 Vitest tests, build, Chromium suite and audit passed locally. No known dependency vulnerabilities were reported. A separate app instance pointing at an unavailable database returned generic HTTP 500 errors on health, session and private reads. Restarted the normal local service and checked queue and heartbeat.
- Remaining work includes a real Google flow in a protected test environment, restore and load tests, proxy and privacy review, and cross-browser accessibility checks. Browser notes require explicit saves. Acceptance detection runs when viewing a session and saving detected progress persists it. Weekly reporting is limited to counts. Cross-contest reporting describes observations and does not diagnose recurring causes. Peer evidence remains a small local sample. The API cannot verify ownership, missing submissions or independent mastery. No deployment, remote push or merge.

## Iteration 3 · independent engineering audit

- Re-established the full local environment (Node 24.24.0, pnpm 11.25.0, PostgreSQL 16 via Docker Compose, Playwright Chromium v1259) and freshly verified frozen install, repeat migrations, lint, strict typecheck, 18/18 Vitest tests, production build, 5/5 Playwright workflows, dependency audit (0 advisories), and live `shashank2401` sync (2,209 submissions, 1,054 OKs, 1,012 solves, 11,585 catalog problems) in browser preview.
- Fixed the GitHub Actions setup order in `.github/workflows/ci.yml` (`pnpm/action-setup@v5` before `actions/setup-node@v5`) in isolated local commit `ab6fe73` (not pushed; remote run pending).
- Completed an independent source, security, authorization, DB/sync, analytics, recommendation, and local performance audit documented in [INDEPENDENT_AUDIT.md](archive/INDEPENDENT_AUDIT.md). Confirmed 18 defects (`0 Critical`, `4 High`, `9 Medium`, `5 Low`) with zero application source modifications. The 4 High launch blockers are missing `trustProxy` config (`AUD-01`), unbounded per-account workspaces and unstreamed export (`AUD-02`), 18 Node `Intl` timezones crashing PostgreSQL 16 with HTTP 500 (`AUD-03`), and unbounded upstream `Retry-After` freezing the single sync worker (`AUD-04`). No push, merge, or deployment performed.

## Iteration 3 · targeted remediation

- Resolved all 4 High blockers (`3e99c8d`), all 9 Medium reliability/performance/analytics/recommendation findings (`2616ac1`, `9fb8d4b`), and all 5 Low findings (3 fixed, 2 partially fixed with documented deferrals in `21bea4d`). Full status table in [REMEDIATION.md](archive/REMEDIATION.md).
- Added ordered migrations `004-reliability.sql`, `005-reliability-perf.sql`, and `006-hardening.sql`, bounded public LRU caches (`server/cache.ts`), precomputed `profiles.peer_stats`, per-client sync admission limits (`MAX_QUEUED_PER_CLIENT = 3`), persistent `upstream_state` cooldowns, canonical IANA timezone normalization, and 20 new permanent Vitest regression tests across `tests/security.test.ts`, `tests/reliability.test.ts`, and `tests/correctness.test.ts`.
- Verified fresh locally: `pnpm install --frozen-lockfile`, repeat `pnpm migrate`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (`38/38` passed), `pnpm build`, `pnpm e2e` (`5/5` passed), `pnpm audit` (0 advisories), `shashank2401` parity (exact), and local latency reductions (warm `/overview` `68.3 ms → 3.5 ms`, warm `/compare` `132.1 ms → 19.9 ms`, warm `/practice` `172.6 ms → 99.3 ms`, 20-peer cohort `9.8 ms`). Remote CI, real Google OAuth, staging hosting/proxy check, and backup/restore drill remain open operational gates. No push, merge, or deployment performed.

## Iteration 5 · free release preparation

Confirmed ui-redesign at 78a7492 passed GitHub Actions and descended from d2081ee. Integrated
by fast-forward without changing main. Added on-demand scheduling, idle pool release, separate liveness,
optional GitHub PKCE login, privacy controls, Render configuration and release guides.
Removed the obsolete Vercel rewrite. Local frozen install, migrations, lint, type checks, 45 Vitest tests,
build, six Chromium workflows and dependency audit passed. Public sync succeeded. A schema-specific
restore first collided with the default public schema. A fresh isolated restore with clean/if-exists matched
counts. No private workspaces were present in the drill. No public deployment or real OAuth exchange.
Check the final SHA in Actions. Follow LAUNCH_CHECKLIST.md for user-owned launch gates.

## Production release · 14 December 2026

Operator confirmed the [live deployment](https://cf-intelligence.onrender.com), GitHub sign-in,
settings, healthy probes and Codeforces sync. Runtime unchanged since `3484d50`. Local suite and
disposable restore passed. See [handoff](HANDOFF.md) for verification limits and branch switching.

## Worker lock incident · 14 December 2026

A production session held advisory lock 74362 idle for over nine minutes. On 8243fc9 a
competing owner reproduced queued profiles and false idle readiness. Losing the reserved
session during a job also crashed the local process on unlock. Ordinary idle wake-up worked.
The reason the original session became stranded is unknown.

The worker now uses the lock connection for job SQL, closes it on drain and limits PostgreSQL
session idleness to 120 seconds. The API reports lock contention and retry states. On local
PostgreSQL 16 a frozen worker lost its lock at 120 seconds. Its replacement had completed
the fixture by 130 seconds. Live Codeforces lookups from a local server completed on both
sides of a full pool drain. A third resumed after SIGTERM and startup.

## Training V2 · Milestone 1 · 14 December 2026

Branched from `9ed9261` on `training-v2`. [Reviewed decisions](archive/TRAINING_V2_REVIEW.md)
and unchanged design reference recorded at `16cc8b0`. Implemented persistent
profile retries, shared deadline enforcement, interruptible local waits,
terminal checkpoint replay and independent feedback for both comparison handles.
No training, credential, private document or deployment changes.

Local Node 24.22.3, pnpm 11.25.0, disposable PostgreSQL 16 and Chromium.
Frozen installation, repeat migrations (including a populated 006 upgrade),
lint, strict types, 53 Vitest tests, build and eight Playwright tests passed.
Audit reported no known vulnerabilities. The mocked browser suite now reads
built assets directly to avoid exhausting the shared fixture rate limit and
checks both handles by name. The real worker tests use fixture Codeforces
responses. Production sleep, upstream behavior and tier headroom are unverified.
See [upgrade and rollback](operations/LAUNCH_CHECKLIST.md#training-v2-sync-recovery).

## Training V2 · Milestones 2 & 3 · 14 December 2026

Continued on `training-v2` from `b636f66` following [TRAINING_V2_REVIEW.md](archive/TRAINING_V2_REVIEW.md).

- **Milestone 2 (`118999f`, Skill assessment):** Added `server/assessment.ts` (`version: 2`) wired into `server/analytics.ts` while preserving V1 `skills[].score` bit-for-bit. Implemented discrete difficulty-bucketed 400-scale regularized logistic fitting (`[400, 3800]`, endpoint saturation flags, `< 0.01` bisection), neutral context weights (`CONTESTANT`, `VIRTUAL`, `OUT_OF_COMPETITION`, `PRACTICE` split separately), equal unique-tag weight conservation, 120-day recency decay (0.20 floor), graded outcomes (`0.55` timed-miss upsolve), target-zone `[B-200, B+300]` bottleneck detection (`>= 3` problems, `mass >= 2`, shrunk residual `<= -0.12`), stale re-assessment override, and unseen curriculum coverage gaps (excluding `interactive`). Updated `src/views/Skills.tsx` and `src/views/Overview.tsx` with descriptive heuristic framing.
- **Milestone 3 (Recommendation engine V2):** Added `server/recommend.ts` (`recommendV2()`), preserved `problem.type` on ingestion in `server/cf.ts` with canonical key ↔ private ID conversion helpers, added pure V1-compatible `buildPracticeSignals(doc)` and fail-closed exclusion byte-budget validation (48 KB / 64 KB POST cap, HTTP 413 on overflow) in `server/workspace.ts` without modifying persisted workspace schemas. Upgraded all 6 modes (4-tier Weak topics fallback with topic-calibrated aims, broadened Speed excluding heavy tags automatically, Progression `on_track`/`strength` Tier 1, Retry incubation & stuck-item adapter, Upsolve official → labeled virtual fallback), non-stacking feedback, structured funnel diagnostics with 1-click recovery, and per-item spoiler-safe reveal in `src/Training.tsx`. Also fixed a 375px mobile header status pill overflow in `src/Dashboard.tsx`.
- **Measured local benchmarks (Node 24.24.0):** `assessSkills()` ran in `59.3 ms` (2,200 unique problems, `118.3 MiB` RSS), `118.8 ms` (10,000 unique, `191.3 MiB`), and `150.2 ms` (22,000 unique, `295.7 MiB`). `recommendV2()` on an 11,585-problem catalog ran in `138.5–221.5 ms` (2,200 submissions) and `142.1–229.0 ms` (22,000 submissions, `203–227 MiB` RSS).
- **Fresh local verification:** `pnpm install --frozen-lockfile`, `pnpm migrate`, `pnpm lint`, `pnpm typecheck`, `pnpm build` (2.05s), `pnpm test` (**71/71** Vitest tests across 10 files including 18 new assessment/recommendation/API tests), `pnpm e2e` (**9/9** Chromium workflows), `pnpm audit` (0 advisories), and `git diff --check`. Milestones 4 and 5 remain pending.

## Training V2 · Milestone 4 · Personal training

- Built on `e659367` on `training-v2`. Separated Explore and the four My Training
  routes. Guarded old practice and revision links and tied recommendations,
  private signals and explicit public OK prompts to the confirmed handle.
- Added account selection versioning in migration 008, owner-only workspace
  discovery, guest confirmation and stale-response protection. Retained V1
  document formats and M1–M3 algorithms. See the [handoff](HANDOFF.md) for
  limitations and the next checkpoint.
- Verified frozen install, repeatable migrations including a populated upgrade,
  lint, strict types, production build, 71/71 Vitest tests, 13/13 Playwright
  workflows, dependency audit and diff checks. Rebuilt and reran the account
  workflow after adding protection for unsaved edits before sign-out.
  Two targeted browser workflows also passed after covering a repeat public
  acceptance, explicit confirmation and persistence after reload.

## Training V2 · Milestone 5 · Integrated practice, adaptive revision & feedback · 14 December 2026

- Continued on `training-v2` from `1486964` in three logical checkpoints (`M5A` `c74ec60`, `M5B` `fa422b6`, and `M5C`).
- **M5A (Dual-version workspace compatibility):** Added strict `workspaceV1` + `workspaceV2` (`schemaVersion: 2`) union validation in `server/workspace.ts`, non-mutating normalizers preserving legacy unknown assistance and legacy note due semantics, mixed-version `mergeGuest`, `WORKSPACE_V2_WRITES` staged rollout gate, `schemaVersion`/`writerVersion` reporting on session & workspace APIs, and `409` fencing against stale V1 writers overwriting V2 workspaces (`server/auth.ts`, `tests/workspace-compat.test.ts`).
- **M5B (Practice lifecycle & adaptive revision):** Created `server/learning.ts` with single-active-session enforcement, 5 per-problem outcomes (`solved_independent`, `solved_hint`, `solved_editorial`, `attempted_stuck`, `skipped`) with stable `eventId` edits/undo, explicit per-item Public AC confirmation/dismissal (including repeat ACs), lightweight wrap-up with reviewed selective enqueue defaults preserving existing notes/reviews, clean separation of Bookmarks vs Retry Reminders vs Revision, CP-calibrated 4-grade SM-2 scheduler (`forgot`/`hard`/`good`/`easy`, `[1.3, 2.8]` ease bounds, non-advancing `hard` streak, `+1d` future `forgot` preserving `everCompleted`), explicit Mastered retirement + reactivation, and top-5 daily focus batching (`tests/learning.test.ts`).
- **M5C (Closed feedback loop, mistake intelligence & My Training views):** Upgraded `buildPracticeSignals()` in `server/workspace.ts` to consume V2 outcomes, surface private stuck items in `Retry` mode, preserve `everCompleted` after failed recall, deduplicate `sourceEventId`-linked reflections, and keep untouched bookmarks out of `attemptedIds`. Added `computeMistakeIntelligence()` (30d vs prior 30d, fractional Mistake × Topic drill links, `< 3` insufficient-evidence gating, never dating by `due`) and `computeTrainingProgress()` (excluding legacy unknown assistance from independent rates). Completed all four My Training views across `src/Training.tsx`, `src/TrainingSession.tsx`, `src/TrainingRevision.tsx`, and `src/TrainingPanels.tsx`, plus Stage 1 (`writerVersion === 1`) V1 projection compatibility.
- **Measured local benchmarks (Node 24.24.0, 150 sessions × 12 items + 500 notes × 50 reviews = 25,000 reviews, 2.2 MB JSON):** `workspace.parse` `65.3 ms`, `buildPracticeSignals` `45.5 ms` (`36.4 KB` exclusions < `48 KB` budget), `partitionRevisionQueue` `1.8 ms`, `computeMistakeIntelligence` `6.4 ms`, `computeTrainingProgress` `61.1 ms`.
- **Fresh local verification:** `pnpm migrate`, `pnpm lint`, `pnpm typecheck`, `pnpm build` (`2.42s`), `pnpm test` (**87/87** Vitest tests across 12 files), `pnpm e2e` (**14/14** Playwright Chromium workflows including full `Generate → Save → Start → Outcome → Wrap-up → Revise → Next session` loop and mobile 375px overflow check), `pnpm audit` (0 advisories), and `git diff --check`. Documented Stage 1 → Stage 2 rollout, backup/restore, and rollback boundary in [LAUNCH_CHECKLIST.md](operations/LAUNCH_CHECKLIST.md#training-v2--workspace-v2-staged-rollout-and-rollback-m5). No merge or deployment performed.

## Training V2 · Release Remediation (RV-01–RV-18) · 15 December 2026

- Resolved all 18 confirmed defects from the independent release review ([TRAINING_V2_RELEASE_REVIEW.md](archive/TRAINING_V2_RELEASE_REVIEW.md), preserved untouched) on `training-v2` across focused checkpoints: Checkpoint A (`0df2bf7`: `RV-01`–`RV-05`), Checkpoint B (`d7d83dc`: `RV-06`–`RV-10`, `RV-12`, `RV-16`), Checkpoint C (`20d0f09`: `RV-11`, `RV-13`–`RV-15`, `RV-17`, `RV-18`), and E2E harness isolation (`877a9bd`). Full finding-by-finding resolution matrix recorded in [TRAINING_V2_REMEDIATION.md](archive/TRAINING_V2_REMEDIATION.md).
- **Key fixes:** Versioned guest storage (`cf-work-v2:<handle>`) with Web Locks + snapshot checks and divergent-legacy reconciliation (`src/guestStorage.ts`); hard 500-review stop before mutation; lossless Stage 1 V1 mode with lossy projection removed; fail-safe `WORKSPACE_V2_WRITES` default (`0`/unset = Stage 1, explicit `1` = Stage 2, invalid fails startup) pinned in `render.yaml`; single-active-session enforcement across imports and persistence with explicit conflict resolution; unknown legacy recall/assistance preservation in progress and mastery; two-key (`cf-work` + `cf-plan`) guest reconciliation on import; wrap-up draft preservation on failed saves with shared 500-char limit; solved retry reminder reconciliation; non-suppressing linked mistake attribution; exposure vs attempt separation for Fresh mode; atomic 500-note capacity error handling; fingerprint-bound recommendation previews; interactive title-cue filtering (`753/B`), conflicting-source disqualifiers, conservative `legacy_untyped` quarantine with automatic on-demand catalog refresh, and explicit interactive opt-in; persisted 10s minimum shared catalog `429`/`503` cooldown; validator-saturated wire mistake counts (`500`) preserving full analytics and complete exclusions; slot/tier-accurate `afterDifficultyWindow` diagnostics; and Neumaier compensated mass accumulation with epsilon boundary tolerance.
- **Fresh local verification (Node 24.24.0, pnpm 11.25.0, PostgreSQL 16.16, Chromium):** `pnpm migrate` (×2), `pnpm lint`, `pnpm typecheck`, `pnpm build` (`1.32s`), `pnpm test` (**108/108** across 13 files), `pnpm e2e` (**24/24** Chromium workflows, zero leaked queued profiles), two-bundle Chromium compatibility check against actual `9ed9261` production-main and candidate `dist` in both write orders (`PASS`), `pnpm audit` (`0` vulnerabilities), `git diff --check`, and a local populated PostgreSQL 16 custom-format backup & isolated restore drill (mixed V1/V2 workspaces with identical row counts and JSONB MD5 checksums, truncated restored `sessions`/`signins`, idempotent migration reapplication). No merge or deployment performed.

## Training V2 · Release acceptance · 15 December 2026

[Independent verification](archive/TRAINING_V2_RELEASE_ACCEPTANCE.md) closed residual
cases in RV-01, RV-02, RV-04, RV-05, RV-10 and RV-15 through `6b85891`.
Browser harness checkpoint `4354ebf` retained real authentication coverage.
Local lint, types, build, 108 Vitest tests, 27 Chromium workflows, two built
bundles and isolated restore passed. No merge, activation or deployment.

## Product experience redesign · 2026-12-16

Completed the six frontend phases on `product-experience-redesign` from `b2989289` through `af0a977`. Unified navigation, reorganized public analysis around evidence and practice actions, and simplified the daily training and recall loop. Preserved the existing V1/V2 and public acceptance safeguards. See [handoff](archive/HANDOFF.md#product-experience-redesign) for validation and release boundaries.

## Community README · 2026-12-16

Updated the README for the released redesign with sample-data screenshots, setup from `main`, and links to the engineering guides. Checked all six public branch histories for credentials and private artifacts. No history or branches were removed. See the [release handoff](HANDOFF.md#current-release).


## Documentation cleanup · 2026-12-16

Grouped [operations](operations/LAUNCH_CHECKLIST.md) and [archived records](archive/README.md) separately from the [current guides](README.md). Updated branch guidance and checked the five README images against sample-data renders from the released source.
