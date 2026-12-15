# CF Intelligence · Training Intelligence V2 Release Remediation

> Historical record. See the [current guides](../README.md) for setup and operations.

15 December 2026 · Branch `training-v2` · Remediating [TRAINING_V2_RELEASE_REVIEW.md](TRAINING_V2_RELEASE_REVIEW.md)

## Overview

This document records the finding-by-finding resolution of all **18 confirmed defects** (`RV-01` through `RV-18`) identified in the independent pre-production release review of Training Intelligence V2 (reviewed application tip `d2c7c2cd25867b86eec6994d3d8d492e32851824`, review documentation commit `9747676`, production `main` merge base `9ed9261`). The original review document is preserved untouched as historical evidence.

Remediation was delivered across focused commits on `training-v2`:

| Checkpoint | Commit | Scope |
|---|---|---|
| Checkpoint A | `0df2bf7` | Critical/High release blockers (`RV-01`–`RV-05`) |
| Checkpoint B | `d7d83dc` | Learning lifecycle & workspace correctness (`RV-06`–`RV-10`, `RV-12`, `RV-16`) |
| Checkpoint C | `20d0f09` | Recommendation & synchronization correctness (`RV-11`, `RV-13`–`RV-15`, `RV-17`, `RV-18`) |
| Harness isolation | `877a9bd` | E2E fixture session isolation from OAuth rate limits & cross-tab cleanup |

All existing architectural constraints were preserved: ₹0 Render Free + Neon Free hosting, React/TypeScript/Fastify/PostgreSQL 16 stack, account isolation, CSRF/Origin checks, workspace quotas, training selection-version protection, advisory lock `74362`, dedicated 3+1 database connections, persistent sync checkpoints, bounded retries, zero idle SQL polling, and bounded public LRU caches.

---

## Finding-by-finding resolution matrix

### Checkpoint A · Critical data integrity and release safety

#### RV-01 · Critical · An open production guest tab can erase a V2 workspace

- **Resolution status:** Resolved
- **Root cause:** Both production `main` (`9ed9261`) and the candidate V2 bundle read and wrote guest data to the single key `cf-work:<handle>`. A production tab kept its in-memory V1 state and blindly overwrote `cf-work:<handle>` on save, permanently erasing upgraded V2 learning history, while concurrent current-generation tabs lacked atomic cross-tab coordination.
- **Implemented correction:**
  - Added [`src/guestStorage.ts`](../../src/guestStorage.ts) to isolate V2 guest documents under a versioned key `cf-work-v2:<handle>` inaccessible to legacy `main` writers while leaving original `cf-work:<handle>` and `cf-plan:<handle>` copies untouched.
  - On read, `readGuestWorkspace` prefers `cf-work-v2:<handle>` when present, records a baseline digest of legacy storage at upgrade, and detects subsequent divergent legacy edits (`hasDivergentLegacy`) to display an explicit reconciliation banner in [`src/Training.tsx`](../../src/Training.tsx) without silently merging conflicting histories.
  - Coordinated current-generation tab commits via `navigator.locks` (Web Locks API) plus raw-snapshot equality verification, refusing stale commits with a visible conflict notice and falling back conservatively when Web Locks are unavailable.
  - Kept Stage 1 (`writerVersion === 1`) guest saves strictly V1 in `cf-work:<handle>` without writing `cf-work-v2:<handle>`.
- **Regression test reference:**
  - [`e2e/remediation-a.spec.ts`](../../e2e/remediation-a.spec.ts): `RV-01: isolates V2 guest data under cf-work-v2, survives legacy cf-work overwrites, detects concurrent tabs, and stays V1 in Stage 1`
  - Independent two-bundle Chromium verification (`verify-two-bundles.mjs`) running the actual built `9ed9261` production-main bundle and the candidate `dist` bundle on the same local origin in both write orders with reloads.
- **Verification result:** Passed (Playwright suite + both two-bundle write orders: `TWO_BUNDLE_WRITE_ORDER_1: PASS`, `TWO_BUNDLE_WRITE_ORDER_2: PASS`).
- **Remaining limitations:** Browser `localStorage` quotas and Web Locks support vary by browser/device; when `navigator.locks` is unavailable, optimistic snapshot verification still guards sequential races, though two tabs executing synchronously in the same millisecond without Web Locks cannot be serialized at the browser storage layer.

#### RV-02 · Critical · Review 501 deletes review 1

- **Resolution status:** Resolved
- **Root cause:** [`server/learning.ts`](../../server/learning.ts) (`reviewNoteV2`) and [`src/Training.tsx`](../../src/Training.tsx) prepended a new review and sliced `.slice(0, 500)`, silently evicting the oldest review whenever a note already had 500 reviews.
- **Implemented correction:**
  - Introduced `ReviewLimitError` (`MAX_REVIEWS_PER_NOTE = 500`) in [`server/learning.ts`](../../server/learning.ts) and enforced the limit *before* mutating the note, due date, scheduling fields, or workspace document in both V2 (`reviewNoteV2`) and Stage 1 V1 (`reviewNoteV1`) paths.
  - Added defensive server-side rejection in [`server/workspace.ts`](../../server/workspace.ts) / [`server/auth.ts`](../../server/auth.ts) and surfaced a clear limit error banner in [`src/Training.tsx`](../../src/Training.tsx) and [`src/TrainingRevision.tsx`](../../src/TrainingRevision.tsx) while preserving unsaved note drafts and leaving optimistic `version` and export intact.
  - Audited sibling mutation paths (sessions, notes, bookmarks) to verify none silently truncate persisted history.
- **Regression test reference:**
  - [`tests/learning.test.ts`](../../tests/learning.test.ts): `RV-02: allows 499->500 review and rejects 501st review without mutating state for V1 and V2`
  - [`e2e/remediation-a.spec.ts`](../../e2e/remediation-a.spec.ts): `RV-02: refuses 501st review before mutation, preserving history, due date, version, draft and export for V1 and V2`
- **Verification result:** Passed (Vitest + Chromium E2E across 499→500 and rejected 501st review for V1/V2, guest/cloud, verifying unchanged history, due date, version, and export).
- **Remaining limitations:** Notes that legitimately reach 500 logged reviews cannot record a 501st review without deleting or archiving old entries manually; this is intentional to prevent silent history loss and stay within workspace byte quotas.

#### RV-03 · High · Stage 1 saves a lossy projection

- **Resolution status:** Resolved
- **Root cause:** Under Stage 1 (`WORKSPACE_V2_WRITES=0`), the UI allowed users to interact with V2 controls (outcomes, reflections, SM-2 grades, bookmarks) on a V1 workspace and then silently projected the edited document down to V1 before `PUT`, discarding V2 fields while returning HTTP 200.
- **Implemented correction:**
  - Removed the lossy V2→V1 client projection path completely from [`src/Training.tsx`](../../src/Training.tsx).
  - Added lossless Stage 1 V1 helpers (`reviewNoteV1`, `saveNoteV1`, `markItemDoneV1`, `completeSessionV1`, etc.) in [`server/learning.ts`](../../server/learning.ts) that only perform edits representable without loss in strict V1 JSON.
  - Updated [`src/Training.tsx`](../../src/Training.tsx), [`src/TrainingSession.tsx`](../../src/TrainingSession.tsx), and [`src/TrainingRevision.tsx`](../../src/TrainingRevision.tsx) so that when `writerVersion === 1` on a V1 workspace, incompatible V2 controls (5-outcome grading, wrap-up reflections/selective queue, 4-grade SM-2, bookmarks, mastery retirement) are disabled *before* user input with an explicit V1 compatibility notice; incompatible operations are also rejected before mutating local or persisted state.
  - Existing V2 documents remain readable and editable safely without downgrade.
- **Regression test reference:**
  - [`tests/learning.test.ts`](../../tests/learning.test.ts): `RV-03: Stage 1 V1 helpers produce strictly lossless V1 documents with zero V2 fields`
  - [`tests/workspace-compat.test.ts`](../../tests/workspace-compat.test.ts): `enforces Stage 1 dual-reader gate, fail-safe unset default, Stage 2 fencing, RV-05 lifecycle, and export integrity`
  - [`e2e/remediation-a.spec.ts`](../../e2e/remediation-a.spec.ts): `RV-03 & RV-04: disables incompatible controls in Stage 1, preserves lossless V1 saves, rejects stale tabs across activation, and treats missing capability conservatively`
- **Verification result:** Passed (Vitest + PostgreSQL API + Chromium E2E including stale tabs across activation and field-by-field export verification).
- **Remaining limitations:** Users on V1 workspaces during Stage 1 have intentionally reduced V2 functionality until Stage 2 is explicitly activated; V2 guest exports cannot be losslessly downgraded into a Stage 1 V1 cloud workspace.

#### RV-04 · High · Missing or mistyped configuration activates upgrades

- **Resolution status:** Resolved
- **Root cause:** `v2WritesEnabled()` treated unset, empty, or mistyped values of `WORKSPACE_V2_WRITES` as enabled (`true`), `render.yaml` omitted the variable, the checklist allowed unset for Stage 2, and the client defaulted missing server capability metadata to `writerVersion = 2`.
- **Implemented correction:**
  - Changed `v2WritesEnabled()` and added startup validation (`validateWorkspaceConfig()`) in [`server/workspace.ts`](../../server/workspace.ts) (called at server boot in [`server/api.ts`](../../server/api.ts) / [`server/auth.ts`](../../server/auth.ts)): missing/unset or `"0"` disables upgrades (`writerVersion: 1`); only explicit `"1"` enables Stage 2 (`writerVersion: 2`); any other configured value throws at startup.
  - Changed [`src/Training.tsx`](../../src/Training.tsx) and [`src/TrainingHub.tsx`](../../src/TrainingHub.tsx) to treat missing `workspaceSchema.writerVersion` capability metadata conservatively as `1` (applying coherent Stage 1 gating to both guest and authenticated workspaces).
  - Pinned `WORKSPACE_V2_WRITES: "0"` in [`render.yaml`](../../render.yaml) and [`.env.example`](../../.env.example), and updated [`docs/operations/LAUNCH_CHECKLIST.md`](../operations/LAUNCH_CHECKLIST.md) with explicit Stage 2 enablement and incident-response guidance distinguishing upgrade disabling from mutation freezing.
- **Regression test reference:**
  - [`tests/workspace-compat.test.ts`](../../tests/workspace-compat.test.ts): `enforces fail-safe WORKSPACE_V2_WRITES parsing (RV-04)` and `enforces Stage 1 dual-reader gate, fail-safe unset default, Stage 2 fencing, RV-05 lifecycle, and export integrity`
  - [`e2e/remediation-a.spec.ts`](../../e2e/remediation-a.spec.ts): `RV-03 & RV-04: ... and treats missing capability conservatively`
- **Verification result:** Passed (configuration matrix tested for unset, `"0"`, `"1"`, `"true"`, `"false"`, `"off"`, `"no"`, `"yes"`, `"2"` against session responses and `PUT` persistence, plus missing capability metadata in browser).
- **Remaining limitations:** As documented in [`docs/operations/LAUNCH_CHECKLIST.md`](../operations/LAUNCH_CHECKLIST.md), flipping `WORKSPACE_V2_WRITES` back to `"0"` halts *new* V1→V2 upgrades while still permitting reads and writes on already-upgraded V2 workspaces; stopping V2 mutations entirely during a live incident requires a separate hotfix or service pause.

#### RV-05 · High · Import bypasses the single-active-session guard

- **Resolution status:** Resolved
- **Root cause:** The single-active-session invariant was only checked in UI Start controls. `mergeGuest()` unioned distinct session UUIDs without counting active sessions, persistence did not verify lifecycle transitions, and pure helpers allowed invalid terminal transitions (restarting or re-finishing closed sessions).
- **Implemented correction:**
  - Enforced the single-active-session invariant in `mergeGuest()` and `assertSessionLifecycle()` in [`server/workspace.ts`](../../server/workspace.ts) and [`server/auth.ts`](../../server/auth.ts), throwing `ActiveSessionConflictError` (HTTP `409` with structured `conflict: "active_session"` payload) before committing merged documents when two distinct active sessions collide, while preserving cloud-wins for same-ID sessions.
  - Added an explicit active-session conflict resolution workflow in [`src/Training.tsx`](../../src/Training.tsx) allowing the user to close either the cloud or guest active session without losing recorded outcomes before retrying import.
  - Kept historically ambiguous documents (≥2 active sessions already stored) readable and permitted corrective closes/abandons via `assertSessionLifecycle()`, while blocking creation of *additional* active sessions, restarting completed/abandoned sessions, or duplicate finalization in [`server/learning.ts`](../../server/learning.ts) and persistence checks.
- **Regression test reference:**
  - [`tests/workspace-compat.test.ts`](../../tests/workspace-compat.test.ts): `rejects distinct active sessions on mixed V1/V2 mergeGuest while allowing same-ID cloud wins (RV-05)` and `keeps historically ambiguous 2-active-session documents readable and allows corrective closes (RV-05)`
  - [`tests/learning.test.ts`](../../tests/learning.test.ts): `RV-05: guards terminal transitions, restarting closed sessions, and duplicate finalization`
  - [`e2e/remediation-a.spec.ts`](../../e2e/remediation-a.spec.ts): `RV-05: detects distinct active sessions on import and lets user resolve explicitly without losing outcomes`
- **Verification result:** Passed (Vitest + PostgreSQL API + Chromium E2E across V1/V2 mixed imports, same-ID cloud precedence, distinct active UUIDs, corrective closes, and terminal transition guards).
- **Remaining limitations:** Already-persisted ambiguous legacy documents remain open until the user explicitly closes one of the active sessions; the system intentionally avoids automatically closing or discarding either session.

---

### Checkpoint B · Learning lifecycle and workspace correctness

#### RV-06 · Medium · Unknown recall becomes independent recall and qualifies for mastery

- **Resolution status:** Resolved
- **Root cause:** Legacy V1 binary review records (`{ at, ok: true }` without `grade`) and legacy `Manual`/`Public AC` session outcomes carried no proof of independent solving, yet mastery eligibility and 30-day recall rate counted them as independent recall, and the session item editor preselected `solved_independent`.
- **Implemented correction:**
  - Updated [`server/learning.ts`](../../server/learning.ts) (`canRetireMastered`, `computeTrainingProgress`, `reviewNoteV2`) to separate affirmative independent grades (`good`/`easy`) from legacy binary reviews (`unknownRecallCount`), exclude legacy binary reviews from `recallRate30d` (returning `null` when fewer than 3 graded reviews exist), and require affirmative independent review streak evidence (not legacy stage carry-over) for mastery retirement.
  - Updated [`src/TrainingPanels.tsx`](../../src/TrainingPanels.tsx), [`src/TrainingRevision.tsx`](../../src/TrainingRevision.tsx), and [`src/TrainingSession.tsx`](../../src/TrainingSession.tsx) to show legacy binary review counts separately and display an explicit unclassified state in the assignment editor until the user selects a known outcome.
- **Regression test reference:**
  - [`tests/learning.test.ts`](../../tests/learning.test.ts): `RV-06: keeps legacy binary reviews distinct from independent recall and requires affirmative independent streak for mastery`
  - [`e2e/remediation-b.spec.ts`](../../e2e/remediation-b.spec.ts): `RV-06: preserves unknown legacy assistance in session edit dropdown, review history, progress, and mastery gating`
- **Verification result:** Passed (Vitest + Chromium E2E across binary-only, mixed, and all-Hard histories, minimum denominator gating, and graduation after upgrade).
- **Remaining limitations:** Users migrating from V1 notes must log affirmative `Good`/`Easy` V2 reviews to build an independent mastery streak rather than inheriting automatic mastery from unverified V1 stage numbers.

#### RV-07 · Medium · Guest import misses legacy-only notes when both keys exist

- **Resolution status:** Resolved
- **Root cause:** Guest storage lookup short-circuited on the first existing key (`cf-work:<handle>`), ignoring disjoint legacy notes present in `cf-plan:<handle>` during explicit account import.
- **Implemented correction:**
  - Added `collectGuestImportBundle()` in [`src/guestStorage.ts`](../../src/guestStorage.ts) to read all three guest keys (`cf-work-v2:<handle>`, `cf-work:<handle>`, `cf-plan:<handle>`), reconcile missing legacy records in strict precedence order (`cf-work-v2` > `cf-work` > `cf-plan`) without mutating originals, surface malformed sibling keys explicitly without dropping valid keys, enforce combined note/active-session quotas, and wire the combined bundle into explicit guest import in [`src/Training.tsx`](../../src/Training.tsx).
- **Regression test reference:**
  - [`tests/guest-storage.test.ts`](../../tests/guest-storage.test.ts): 4 tests covering disjoint key reconciliation, precedence on conflicts, malformed sibling handling, and quota/active-session enforcement.
  - [`e2e/remediation-b.spec.ts`](../../e2e/remediation-b.spec.ts): `RV-07: reconciles disjoint cf-work and cf-plan keys on import, preserves originals, and handles malformed keys`
- **Verification result:** Passed (Vitest + Chromium E2E across disjoint keys, conflicts, malformed JSON, original key preservation, and Stage 1/2 quota boundaries).
- **Remaining limitations:** If a guest previously deleted a note in `cf-work` while an older copy remained in `cf-plan`, explicit import surfaces legacy-key counts so the user knows legacy-only items are included; guest storage does not keep tombstones for deleted legacy keys.

#### RV-08 · Medium · Wrap-up discards the draft on a rejected save

- **Resolution status:** Resolved
- **Root cause:** UI wrap-up inputs allowed `maxLength={600}` while server validation capped reflections at `500` characters; `WrapUpDialog` closed immediately on click before persistence succeeded, and the save handler swallowed rejection errors.
- **Implemented correction:**
  - Exported shared `MAX_REFLECTION_LENGTH = 500` from [`server/workspace.ts`](../../server/workspace.ts) / [`server/learning.ts`](../../server/learning.ts), aligned UI `maxLength` and validation in [`src/TrainingSession.tsx`](../../src/TrainingSession.tsx), changed wrap-up submission to await `Promise<boolean>` persistence confirmation before closing the dialog, and retained all reflection/note/queue drafts with inline error feedback on 400, 409, or transient network failure so users can adjust and retry without retyping.
- **Regression test reference:**
  - [`tests/learning.test.ts`](../../tests/learning.test.ts): `RV-08: enforces MAX_REFLECTION_LENGTH (500) cleanly and rejects 501+ without mutating`
  - [`e2e/remediation-b.spec.ts`](../../e2e/remediation-b.spec.ts): `RV-08: keeps WrapUpDialog open with drafts intact on rejected/failed saves and succeeds on retry`
- **Verification result:** Passed (Vitest + Chromium E2E testing 500/501 limits, simulated 409/500 save rejection, preserved draft text, and clean retry).
- **Remaining limitations:** Refreshing or closing the browser tab while a wrap-up dialog is open still discards unsaved in-memory modal drafts (standard SPA behavior).

#### RV-09 · Medium · A solved Retry still has an unresolved reminder

- **Resolution status:** Resolved
- **Root cause:** When a user solved a previously stuck problem independently in a subsequent session, wrap-up defaulted its queue action to `none` and returned early without reconciling the existing `kind: "retry"` note, leaving an active overdue retry reminder with `everCompleted: false`.
- **Implemented correction:**
  - Updated `finishSessionWithWrapUp()` in [`server/learning.ts`](../../server/learning.ts) so completing a problem (independently or with assistance) always reconciles an existing `kind: "retry"` note even when `enqueue === "none"`: it marks `everCompleted = true`, clears the active retry reminder (`state: "resolved"` / transitions cleanly out of due retries), and preserves existing note prose and review history without forcing a new revision schedule.
- **Regression test reference:**
  - [`tests/learning.test.ts`](../../tests/learning.test.ts): `RV-09: resolves existing retry reminders upon later completion even when enqueue is none`
  - [`e2e/remediation-b.spec.ts`](../../e2e/remediation-b.spec.ts): `RV-09: completing a stuck problem in a later session clears its retry reminder cleanly`
- **Verification result:** Passed (Vitest + Chromium E2E covering stuck → Retry → independent solve with no re-queue, assisted opt-out, subsequent lapse, and export/Today/Revision consistency).
- **Remaining limitations:** None known.

#### RV-10 · Medium · Linking a note can suppress a distinct mistake

- **Resolution status:** Resolved
- **Root cause:** Both `computeMistakeIntelligence()` and `buildPracticeSignals()` skipped any note whose `sourceEventId` matched a surviving session item even when the session item had no mistake category (`undefined`) or a different independently recorded category, and wrap-up could overwrite `sourceEventId` on an already-independent note.
- **Implemented correction:**
  - Updated [`server/learning.ts`](../../server/learning.ts) (`computeMistakeIntelligence`, `finishSessionWithWrapUp`, `saveNoteV2`) and [`server/workspace.ts`](../../server/workspace.ts) (`buildPracticeSignals`) so a note's `sourceEventId` suppresses double-counting *only* when the linked source event actually carries the same mistake category; editing a note's mistake independently detaches or records the distinct category without suppressing it, and wrap-up avoids relinking an unrelated existing note with its own mistake.
- **Regression test reference:**
  - [`tests/learning.test.ts`](../../tests/learning.test.ts): `RV-10: counts independently classified mistakes and avoids false deduplication while keeping linked copies at 1`
- **Verification result:** Passed (Vitest covering unclassified source events, category corrections, pre-existing independent notes, identical linked copies counting once, and source session deletion).
- **Remaining limitations:** None known.

#### RV-12 · Medium · Abandoning an unstarted plan invents attempts

- **Resolution status:** Resolved
- **Root cause:** `buildPracticeSignals()` treated every item in any non-`Planned` session as attempted (`attemptedIds`), so abandoning an unstarted session or leaving untouched items in a partially worked session permanently excluded them from Fresh mode.
- **Implemented correction:**
  - Updated `buildPracticeSignals()` in [`server/workspace.ts`](../../server/workspace.ts) to distinguish session exposure (`recentExposure`) from affirmative attempt evidence (`attemptedIds`): only items with an actual attempt outcome (`solved_independent`, `solved_hint`, `solved_editorial`, `attempted_stuck`), legacy `done`/`method`, or recorded per-item feedback/mistake enter `attemptedIds`. Untouched or explicitly `skipped` items remain excluded from `attemptedIds` while open active/planned items stay in `openIds`.
- **Regression test reference:**
  - [`tests/learning.test.ts`](../../tests/learning.test.ts): `RV-12: distinguishes exposure from actual attempts on abandoned and skipped assignments`
- **Verification result:** Passed (Vitest covering abandoned-before-start, partial completion, explicit skip, and stuck outcomes with Fresh on and off, verifying `openIds` separation).
- **Remaining limitations:** None known.

#### RV-16 · Medium · At 500 notes some actions fail without a visible explanation

- **Resolution status:** Resolved
- **Root cause:** Pure helpers (`addBookmark`, `finishSessionWithWrapUp`) threw synchronous capacity errors (`WorkspaceLimitError`) when adding a 501st note *before* the async save error handler ran, producing uncaught page errors with no visible UI feedback and closing `WrapUpDialog`.
- **Implemented correction:**
  - Standardized `WorkspaceLimitError` in [`server/workspace.ts`](../../server/workspace.ts) / [`server/learning.ts`](../../server/learning.ts) for atomic pre-mutation quota checks on bookmarks and wrap-up queue additions.
  - Wrapped synchronous state-construction + async save paths in [`src/Training.tsx`](../../src/Training.tsx) and [`src/TrainingSession.tsx`](../../src/TrainingSession.tsx) so `WorkspaceLimitError` is caught cleanly, surfaced as an explicit actionable error message without uncaught page errors, keeps `WrapUpDialog` open for deselecting queue actions, and still permits updating existing notes at capacity (500/500).
- **Regression test reference:**
  - [`tests/learning.test.ts`](../../tests/learning.test.ts): `RV-16: rejects note quota overflow atomically in addBookmark and finishSessionWithWrapUp`
  - [`e2e/remediation-b.spec.ts`](../../e2e/remediation-b.spec.ts): `RV-16: handles 500-note capacity cleanly on bookmark and wrap-up without uncaught page errors`
- **Verification result:** Passed (Vitest + Chromium E2E asserting zero `pageerror` events at 499/500, existing note edit at 500, multi-item wrap-up overflow, and successful retry after deselecting).
- **Remaining limitations:** None known.

---

### Checkpoint C · Recommendation and synchronization correctness

#### RV-11 · Medium · A preview survives a change to its exclusions

- **Resolution status:** Resolved
- **Root cause:** Recommendation preview state in [`src/Training.tsx`](../../src/Training.tsx) was not bound to a fingerprint of relevant workspace exclusions/signals or the public snapshot timestamp, allowing stale previews (or delayed in-flight generation responses) to remain saveable after a guest import, workspace edit, or public refresh.
- **Implemented correction:**
  - Computed a deterministic input fingerprint (`previewInputsKey`) in [`src/Training.tsx`](../../src/Training.tsx) covering workspace exclusion/feedback signals, workspace version/revision, and public snapshot (`updated` + `progress`).
  - Bound generation requests with an abort controller + request sequence counter, discarding late responses whose fingerprint no longer matches current state, automatically invalidating any displayed preview when inputs change, and re-validating exclusions inside Save before persisting a new session.
- **Regression test reference:**
  - [`e2e/remediation-c.spec.ts`](../../e2e/remediation-c.spec.ts): `RV-11: invalidates recommendation preview on guest import, drops delayed responses after import, and invalidates on public snapshot refresh`
- **Verification result:** Passed (Chromium E2E covering import before Save, delayed generation response arriving after import, and same-handle public snapshot refresh).
- **Remaining limitations:** None known.

#### RV-13 · Medium · An interactive problem passes the ordinary format filter

- **Resolution status:** Resolved
- **Root cause:** Format filtering checked only the exact `interactive` tag and allowed untyped legacy catalog rows (`type` omitted) into ordinary sets, permitting interactive problems whose tag was missing — notably Codeforces `753/B` ("Interactive Bulls and Cows (Easy)") — as well as unresolved untyped rows.
- **Implemented correction:**
  - Hardened format classification (`classifyProblemFormat` / `isEligibleFormat`) in [`server/recommend.ts`](../../server/recommend.ts):
    - Detects explicit interactive cues in problem titles (e.g., `"interactive"` word/phrase cue covering `753/B`) alongside the `interactive` tag.
    - Merges metadata across catalog and observed submission sources preserving disqualifiers (an interactive/special/non-`PROGRAMMING` signal on either source disqualifies ordinary selection).
    - Conservatively quarantines `legacy_untyped` catalog rows (missing `type`) from ordinary recommendations rather than admitting them blindly, reporting a dedicated diagnostic bottleneck when quarantined.
    - Requires positive interactive opt-in (`topic="interactive"` or explicit `includeInteractive: true` in `POST /api/:h/practice` validated in [`server/api.ts`](../../server/api.ts) and exposed via opt-in control in [`src/Training.tsx`](../../src/Training.tsx)).
  - Updated [`server/worker.ts`](../../server/worker.ts) and [`server/api.ts`](../../server/api.ts) so any catalog containing rated untyped rows automatically triggers an on-demand catalog refresh (even within 24 hours of `catalog_sync.updated`) to self-heal legacy databases cleanly.
- **Regression test reference:**
  - [`tests/recommend.test.ts`](../../tests/recommend.test.ts): `RV-13: excludes Interactive Bulls and Cows (753/B & 753/C), conflicting metadata, unknown/missing types across modes, and requires positive interactive opt-in`
  - [`tests/sync-retry.test.ts`](../../tests/sync-retry.test.ts): `RV-13: automatically refreshes a legacy untyped catalog on demand even when catalog_sync is within 24 hours`
- **Verification result:** Passed (Vitest covering exact `753/B` and `753/C` records across Balanced and full-catalog Retry, conflicting submission vs catalog metadata, `QUESTION`/unknown/missing types, gym/special cases, positive opt-in, and PostgreSQL on-demand legacy catalog refresh).
- **Remaining limitations:** Codeforces public API metadata has no dedicated boolean `isInteractive` field; an interactive problem that omits *both* the `interactive` tag and any interactive cue in its title cannot be detected without HTML scraping (which remains strictly disallowed).

#### RV-14 · Medium · Catalog exhaustion skips the shared pause

- **Resolution status:** Resolved
- **Root cause:** Exhausted inline retries on HTTP `429`/`503` during catalog maintenance only set an in-memory local `check` delay without persisting a shared minimum 10-second `upstream_state.cooldown_until` pause, allowing immediately admitted profile jobs to hit a throttled upstream.
- **Implemented correction:**
  - Updated the catalog catch handler in [`server/worker.ts`](../../server/worker.ts) so exhausted `TransientUpstreamError` responses with status `429` or `503` compute a monotone `Math.max(deadline, await getCooldownUntil(db), Date.now() + 10_000)`, persist it to `upstream_state`, preserve any longer `Retry-After` deadline, emit structured `cooldown` and `catalog-failed` telemetry, and throw `CooldownError(pause)` so the worker releases its dedicated DB connection and parks on a single timer without charging profile retry budgets.
- **Regression test reference:**
  - [`tests/sync-retry.test.ts`](../../tests/sync-retry.test.ts): `RV-14: persists shared minimum 10s cooldown on exhausted catalog 503s, preserves longer deadlines, and defers fresh admission & restart without charging profile retries`
- **Verification result:** Passed (real PostgreSQL worker integration test verifying 3 inline catalog 503 retries, persisted `>= 10s` cooldown, preservation of longer existing deadlines, parked worker with released DB connection, deferred fresh profile admission across worker restart, and `retry_count === 0`).
- **Remaining limitations:** None known.

#### RV-15 · Medium · A valid workspace can block every generation request

- **Resolution status:** Resolved
- **Root cause:** `buildPracticeSignals()` emitted raw per-category `mistakeCounts` totals (which can reach 1,800+ on a valid 150×12 workspace), exceeding the `POST /api/:h/practice` Zod validator ceiling of `500` and causing HTTP `400` on every practice generation request.
- **Implemented correction:**
  - Saturated the ranking-wire `feedbackProfile.mistakeCounts` values at the validated wire maximum (`MAX_WIRE_MISTAKE_COUNT = 500`) inside `buildPracticeSignals()` in [`server/workspace.ts`](../../server/workspace.ts), while leaving real analytics counts in `computeMistakeIntelligence()` completely untouched and keeping complete private exclusion lists intact within the 48 KB byte budget.
- **Regression test reference:**
  - [`tests/recommend.test.ts`](../../tests/recommend.test.ts): `RV-15: accepts 500, 501, and full 150x12 + 500-note workspaces through POST /api/:h/practice while preserving real analytics counts and complete exclusions`
- **Verification result:** Passed (real Fastify HTTP + PostgreSQL test verifying 500, 501, and full 150×12 + 500-note workspaces return HTTP 200 with complete exclusions and exact un-clamped analytics totals).
- **Remaining limitations:** None known.

#### RV-17 · Low · Window diagnostics can count fewer candidates than were returned

- **Resolution status:** Resolved
- **Root cause:** `diagnostics.afterDifficultyWindow` tested candidates against a single global `target ± 500` window instead of the actual per-slot aim, primary topic shifts, and tier windows used during selection, allowing `afterDifficultyWindow < items.length`.
- **Implemented correction:**
  - Updated `recommendV2()` in [`server/recommend.ts`](../../server/recommend.ts) to compute `afterDifficultyWindow` as the count of distinct eligible candidates surviving the actual slot aims, topic-calibrated windows, and active fallback tiers used by the mode (guaranteeing `afterDifficultyWindow >= items.length` and covering every returned key).
- **Regression test reference:**
  - [`tests/recommend.test.ts`](../../tests/recommend.test.ts): `RV-17: afterDifficultyWindow matches actual slot, primary tag, and tier eligibility and covers all returned items`
- **Verification result:** Passed (Vitest covering the reproduced Balanced 1600/2200 ramp, Weak topics calibrated shifts, later fallback tiers, and partial results).
- **Remaining limitations:** None known.

#### RV-18 · Low · Fractional mass can miss an inclusive gate

- **Resolution status:** Resolved
- **Root cause:** Repeated IEEE-754 addition of fractional tag weights (e.g., 18 × 1/6 = `2.999999999999999`) caused inclusive mass gates (`>= 2`, `>= 3`, `>= 8`, and the `0.25` staleness threshold) in [`server/assessment.ts`](../../server/assessment.ts) to miss exact boundary values.
- **Implemented correction:**
  - Added Neumaier compensated summation (`kahanAdd` / compensated accumulators) and a small scale-aware epsilon tolerance (`MASS_EPS = 1e-9`) at inclusive mass thresholds (`2`, `3`, `8`, and `0.25` recency share) in [`server/assessment.ts`](../../server/assessment.ts) without rounding fitted difficulty estimates.
- **Regression test reference:**
  - [`tests/assessment.test.ts`](../../tests/assessment.test.ts): `RV-18: handles exact fractional mass thresholds (2, 3, 8) and 0.25 staleness boundary without IEEE-754 drift`
- **Verification result:** Passed (Vitest verifying exact, just-below, and just-above fractional splits at `2`, `3`, `8`, including the reproduced 18 × 1/6 = 3 case, and the `0.25` staleness boundary).
- **Remaining limitations:** None known.

---

## Fresh verification summary

Executed locally on Node `v24.24.0`, pnpm `11.25.0`, Docker PostgreSQL `16.16`, and Chromium against commit `877a9bd`:

| Verification check | Result |
|---|---|
| `pnpm migrate` (applied twice for idempotency) | Passed |
| `pnpm lint` (ESLint) | Passed |
| `pnpm typecheck` (`tsc` strict) | Passed |
| `pnpm build` (Vite production build) | Passed (`1.32s`) |
| `pnpm test` (Vitest `--no-file-parallelism`) | **108/108 passed** across **13/13** test files (`140.58s`) |
| `pnpm e2e` (Playwright Chromium) | **24/24 passed** (`1.3m`), zero leaked queued profiles |
| Two-bundle browser test (`9ed9261` main vs candidate `dist`, same origin) | **Passed** (`TWO_BUNDLE_WRITE_ORDER_1: PASS`, `TWO_BUNDLE_WRITE_ORDER_2: PASS`) |
| `pnpm audit` | Passed (`No known vulnerabilities found`) |
| `git diff --check` | Passed |
| Populated PostgreSQL 16 custom-format backup & isolated restore drill | **Passed**: 2 profiles, 3 submissions, 3 typed catalog problems, 2 accounts (`training_handle`/`training_version`), 2 identities, 2 mixed V1/V2 workspaces restored with matching row counts & MD5 JSONB checksums; restored `sessions`/`signins` truncated to `0`; idempotent `pnpm migrate` verified on restored DB |

## Remaining unverified production boundaries

- No live Codeforces production traffic, live OAuth provider exchanges (GitHub/Google), production credentials, Render Free sleep/wake overlap, or Neon Free quota/grant behavior were tested in this local environment.
- Follow the staged rollout procedure in [LAUNCH_CHECKLIST.md](../operations/LAUNCH_CHECKLIST.md#training-v2--workspace-v2-staged-rollout-and-rollback-m5) only after independent re-verification and explicit release approval.
