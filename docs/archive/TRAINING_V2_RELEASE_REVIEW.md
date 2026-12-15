# CF Intelligence · Training Intelligence V2 release review

> Historical record. See the [current guides](../README.md) for setup and operations.

15 December 2026 · Independent pre-production review · `training-v2`

## Executive assessment

**Hold the first deployment.** The proposed dual-reader stage can acknowledge a save after deleting the learning information it was meant to store. A production guest tab can replace a newer guest document outright. A successful review at the history limit silently removes an older review. These are separate failure paths. Turning the flag off does not close them.

The database ownership, selection and optimistic write checks held in the exercised paths. The assessment fit and most ranking constraints have good foundations. The 18 findings include two Critical and three High issues. RV-01 through RV-05 block Stage 1. No application changes, migration changes, production access, merge or deployment were made.

## Checkpoint and scope

Fetched origin and verified the clean starting tree, remote review tip [d2c7c2cd25867b86eec6994d3d8d492e32851824](https://github.com/shashank2401/cf-visualizer/commit/d2c7c2cd25867b86eec6994d3d8d492e32851824), and production reference and merge base `9ed926121425450d021a7b96da72b3048e8ee892`. Reviewed the 54-file integrated delta and its existing callers, persistence, worker and deployment boundaries. GitHub reported success for [run 49371732736](https://github.com/shashank2401/cf-visualizer/actions/runs/49371732736) at that SHA.

Applied [reviewed decisions](TRAINING_V2_REVIEW.md) and later documented choices in [algorithms](../ALGORITHMS.md), [architecture](../ARCHITECTURE.md), [authentication](../AUTHENTICATION.md), [progress](../PROGRESS.md) and [handoff](../HANDOFF.md) over the [proposal](TRAINING_V2_SPEC.md). Checked [security](../SECURITY.md), [deployment assumptions](../operations/DEPLOYMENT_PLAN.md) and the [launch procedure](../operations/LAUNCH_CHECKLIST.md). Line numbers below refer to the review tip unless marked main. All review accounts, submission histories and fault responses were local fixtures. The one live data request used the shared client for the public problem catalog.

## Confirmed findings

### Critical · RV-01 · An open production guest tab can erase a V2 workspace

`src/Training.tsx:131–139,210–221,292–332,880–895` and **main** `src/Training.tsx:165–178,220–227`. Both builds write the only copy at `cf-work:<handle>`. The new snapshot comparison protects a new writer from a preceding change. The old writer checks only its in-memory document. The cloud gate has no effect on guest upgrades.

**Reproduced in two Chromium tabs** with the same origin and separate built bundles. Load a V1 guest note in main's Revision page. In V2, grade it Good. Storage contained schema 2, stage 1, a review, ease 2.15 and a two-day interval. Edit the old tab's note and save. Storage reverted to an unversioned stage-0 note, due 0, with no reviews. Reload cannot recover that guest's history. Even a fresh old reader rejects a V2 document. A database backup cannot protect this data.

**Correction and regression.** Keep first-stage guest writes V1-compatible. Before enabling V2, isolate upgraded local data under a versioned key that old bundles cannot overwrite. Prefer it on read, preserve the old copy and surface divergent legacy edits for explicit reconciliation. Repeat the two-bundle test in both write orders, reload both and test import. Two current tabs also need a conflict check at commit.

### Critical · RV-02 · Review 501 deletes review 1

`server/learning.ts:29,782–842`, `server/workspace.ts:73–100`, `src/Training.tsx:615–621`. Prepending then slicing to 500 silently evicts persisted history before validation. This continues a main behavior that conflicts with the explicit preservation rule in `docs/TRAINING_V2_REVIEW.md:246–252`.

**Reproduced** by importing one note with 500 distinct successful reviews and pressing Hard three times with writes enabled. All three PUTs returned 200. After reload the export contained 500 reviews with the three oldest timestamps gone. This is permanent loss from the active record, including for guests with no backup.

**Correction and regression.** Refuse the additional review before mutating anything, explain the limit and keep the draft. Test 499→500 and a refused 501st for both document versions, including unchanged due date, history, optimistic version and export on refusal. Do not silently rotate the list.

### High · RV-03 · Stage 1 saves a lossy projection

`src/Training.tsx:156–192,284–310,590–630,696–728`, `src/TrainingSession.tsx:243–300,443–455`. V2 controls remain active for a signed-in V1 document. The client projects the edited document into V1 *before* PUT. The server receives a valid V1 overwrite, so its upgrade fence cannot detect the loss.

**Reproduced** with the signed fixture login and flag 0. Import an active V1 session and a second note. Stuck returned 200 at version 2 with only problem and role. Hint returned 200 at version 3 as Manual with a completion time. Wrap up with a takeaway and no queue. Version 4 completed without the takeaway. Three Hard grades returned 200 at versions 5–7. Reload and export retained only time and success per review. Progress showed **3 independent, 0 hard**. The projection also omits event IDs, dismissal timestamps, minutes, item mistakes, queue kind, mastery, interval, ease, lapses, linkage and historical completion flags. A bookmark can become a due legacy note. Text copied separately into a queued note can survive.

**Correction and regression.** Remove lossy projection. For V1 in Stage 1 expose only losslessly representable edits or make affected controls read-only with a reason. Refuse incompatible edits before changing UI state. Exercise every control with writer 1, including a stale tab across activation, and verify reload and export field by field. Repeat under writer 2 and on existing V2 with upgrades disabled.

### High · RV-04 · Missing or mistyped configuration activates upgrades

`server/workspace.ts:224–236`, `server/auth.ts:139–145,490–496`, `src/Training.tsx:289–295`, `render.yaml:10–21`, `docs/operations/LAUNCH_CHECKLIST.md:211–234`. Only trimmed 0 and false disable upgrades. Direct evaluation returned enabled for unset, empty, off, no and 1. The deployment template omits the flag and the client defaults unknown capability to 2. The checklist explicitly allows unset. A missed environment setting can cross the strict-reader rollback boundary on the first save.

**Correction and regression.** Require explicit 1 for activation, default missing to disabled, reject invalid configured values at startup and treat missing capabilities conservatively. Pin 0 in deployment instructions and templates. Test the value matrix with actual session responses and first PUTs, including an older server without capability metadata.

### High · RV-05 · Import bypasses the single-active-session guard

`server/workspace.ts:151–181,349–379`, `server/auth.ts:479–490,518–524`, `server/learning.ts:143–182,497–510,600–614`. The guard only runs on Start. Merge unions distinct session IDs, and validation checks uniqueness and size without counting active sessions. A V1 cloud Active plus a V2 guest Active with different UUIDs returned 200 and persisted **two Active** sessions. The first-match helper masks the second. Direct helper calls also permit restarting a completed session or wrapping it again, although normal controls hide those actions.

**Correction and regression.** Check the combined state before committing an import or new write. Give the user a conflict and let them close a session explicitly. Keep already ambiguous legacy documents readable and allow corrective edits. Guard terminal transitions in the helpers. Test both version orders, same-ID cloud wins, two active UUIDs, repeat finish and resolution without losing outcomes.

### Medium · RV-06 · Unknown recall becomes independent recall and qualifies for mastery

`server/learning.ts:854–863,1459–1472,1494–1500`, `src/TrainingPanels.tsx:517–528`, `src/TrainingSession.tsx:389–397`. A V1 success has no per-review assistance flag. Absence is treated as independent. A stage-5 assisted V1 note with successful binary reviews qualified for retirement and reported 100% independent recall. RV-03 reproduced the same error using known assisted grades. The legacy assignment editor also initially selects independent for an unknown Manual or Public AC, even though the summary correctly leaves it unknown.

**Correction and regression.** Keep binary successes unknown, report their count separately and require affirmative independent grades for mastery. Avoid carrying unverified legacy stages into an independent streak. Show an unknown choice until explicitly classified. Test binary-only, mixed and all-Hard histories, including the minimum denominator and graduation after upgrade.

### Medium · RV-07 · Guest import misses legacy-only notes when both keys exist

`src/Training.tsx:131–139,212–218,445–461`. The current key short-circuits the legacy lookup. In Chromium, place note 1/B in `cf-work:sample` and 1/C in `cf-plan:sample`. Import into an empty account. Only 1/B appeared in the 200 response and export. The original remains on the device, so this is incomplete transfer. The implementation matches the architecture's fallback description but misses the explicit two-key import case.

**Correction and regression.** On explicit import combine missing legacy records with modern guest data first, then apply cloud precedence. Preserve originals, account for possible deleted legacy items in the confirmation, and validate the combined limits. Test disjoint keys, conflicts, malformed data and overflow in both stages.

### Medium · RV-08 · Wrap-up discards the draft on a rejected save

`src/TrainingSession.tsx:447–453,505–511,644–656`, `server/learning.ts:314–317,520–524`, `server/workspace.ts:132`, `src/Training.tsx:284–340`. Both inputs allow 600 characters. Validation permits 500. With writer 2, enter 501 characters and confirm. The real PUT returned 400, the dialog had closed, and the exported session stayed active without the text. The dialog unmounts before success and the write helper consumes errors. A conflict or network failure has the same draft-lifetime problem.

**Correction and regression.** Share one length limit and keep the dialog and edits until a confirmed save. Test 500/501/600 characters, transient failure and 409, including retry without retyping.

### Medium · RV-09 · A solved Retry still has an unresolved reminder

`server/learning.ts:479–494,526–532,589–595,962–970`, `server/workspace.ts:682–687`. A comfortable independent solve defaults to no queue. The early return skips reconciliation of an existing retry note. In the signed-in loop below, Retry correctly stopped returning 1/B, but the export still contained an active retry with `everCompleted=false`. Advancing the pure queue clock three days yielded one due retry.

**Correction and regression.** Resolve a prior reminder on completion independently of scheduling a new revision. Preserve text, prior reviews and historical completion. Test stuck → Retry → independent finish, assisted opt-out, subsequent lapse and session deletion. Check Today, Revision, export and next generation together.

### Medium · RV-10 · Linking a note can suppress a distinct mistake

`server/learning.ts:566–594,1108–1132`, `server/workspace.ts:521,625–626,656–671`, `src/Training.tsx:590–613`. Both aggregators skip a note whenever its source event survives, regardless of whether the event carries its category. Finish an unclassified stuck attempt, then set Math on the linked note. With a current mistake timestamp, the pure functions returned zero classified mistakes and empty feedback counts. An existing independent note can also be relinked during wrap-up.

**Correction and regression.** Associate the link with the duplicated contribution only. Update the authoritative event when correcting it or detach an independently classified note. Test an unclassified source, category correction, existing mistakes, identical copies and source deletion. Require one contribution per actual event in both outputs.

### Medium · RV-11 · A preview survives a change to its exclusions

`src/Training.tsx:445–461,782–789,821–838,849–866,880–895,1059–1062`. Generation captures the document, but neither the result nor Save is tied to its version. In Chromium, generate on an empty account, import a guest revision marking the first candidate 10/B completed, then Save session. The PUT returned 200 with both the historical completion and 10/B in the new plan. The server had ranked correctly for the earlier inputs.

**Correction and regression.** Invalidate previews and cancel or ignore late responses when relevant workspace inputs or the public snapshot change. Recheck exclusions on Save. Test import before and after a delayed generation response, including open assignments and same-handle refreshes.

### Medium · RV-12 · Abandoning an unstarted plan invents attempts

`server/learning.ts:190–207`, `server/workspace.ts:512–537`, `server/recommend.ts:853–864`. Abandon a never-started Planned session with untouched 1/A. The builder returned no open IDs but included 1/A in attempted IDs because the state is no longer Planned. Fresh permanently filters it while that history remains. The same inference catches untouched items when another item was attempted.

**Correction and regression.** Separate exposure from evidence of an attempt. Use outcomes, actual feedback or other recorded attempt evidence. Check abandoned-before-start, partial completion, explicit skip and stuck with Fresh on and off. Keep open exclusions separate.

### Medium · RV-13 · An interactive problem passes the ordinary format filter

`server/cf.ts:24–32,61–84`, `server/recommend.ts:195–221,239–290,828–846`, `tests/recommend.test.ts:248–275`. The guard checks the exact interactive tag but ignores an explicit format cue in the title. The public catalog returned [753/B](https://codeforces.com/contest/753/problem/B), “Interactive Bulls and Cows (Easy)”, rating 1600, PROGRAMMING, tagged brute force, constructive algorithms and implementation. Its hard counterpart 753/C does carry the interactive tag. The classifier called B ordinary. It was returned by Balanced with that single catalog row and by **full-catalog Retry** with a synthetic sole WA on B and no opt-in.

Legacy untyped rows are deliberately allowed by the later algorithm guide and tests. The same exception applies to observed-only metadata. Removing type from a rated fixture admitted it, whereas explicit QUESTION was blocked. Main's parser omitted type, so this cannot establish format safety. All 11,591 rows in the fetched snapshot had PROGRAMMING type. There is no evidence here of a live QUESTION entering the pool.

**Correction and regression.** Exclude explicit interactive name cues from ordinary sets, preserve disqualifiers across sources, and refresh or quarantine unresolved legacy types before ordinary use. Test the exact B/C records, conflicting metadata, unknown and missing types, special and gym cases across modes. Require a positive opt-in for supported interactive work. Do not claim complete detection from tags alone.

### Medium · RV-14 · Catalog exhaustion skips the shared pause

`server/cf.ts:177–189,221–238`, `server/sync.ts:225–235,257`, `server/worker.ts:215–236`. Only profile processing converts exhausted 429/503 responses without a sufficient header into a ten-second global pause. Catalog maintenance sets a local next-check delay instead.

**Reproduced** on PostgreSQL with expired catalog metadata and a mocked transport returning three headerless 503s. The last catalog start was at 8,988 ms, persisted cooldown was zero, and immediately admitted work started user.info at 11,245 ms. Basic spacing held, but the shared ten seconds did not. Other jobs can continue against a throttled service.

**Correction and regression.** Apply the same monotone persisted minimum to exhausted catalog 429/503, retain any longer upstream deadline and park without holding the connection. Test a fresh admission and restart during that pause without charging a profile retry.

### Medium · RV-15 · A valid workspace can block every generation request

`server/workspace.ts:413–416,592–601,656–671,746–761`, `server/api.ts:454–474`. Category count keys are bounded, but each total can exceed the wire limit of 500. A valid 150 × 12 synthetic workspace with one recent Math mistake per item and 500 notes passed PUT (664,959 JSONB text bytes). The builder emitted Math = 1,800. A 55,386-byte practice POST returned 400 despite only 43,832 exclusion bytes. Changing only the count to 500 returned 200. This fixture tests the upper bound. Its frequency in real usage is unknown.

**Correction and regression.** Align the bounded ranking summary with its validator, for example saturate the ranking count at the accepted maximum while retaining real analytics counts. Check 500/501 and full combinations of sessions and notes through the HTTP endpoint. Keep exclusions complete.

### Medium · RV-16 · At 500 notes some actions fail without a visible explanation

`server/learning.ts:531–537,643–655`, `src/Training.tsx:284–339,719–728,1232–1238`, `src/TrainingSession.tsx:508–511`. The helper can throw before the write error handler runs. With 500 imported notes, clicking Bookmark on a new candidate emitted a Chromium page error about the 500-problem limit. No visible limit message appeared. Wrap-up evaluates the same kind of throwing operation after closing the dialog.

**Correction and regression.** Catch failures around construction as well as persistence and keep wrap-up open so the user can deselect a queue action. Test 499/500, an existing note at capacity, a multi-item overflow and retry with no uncaught error or partial write.

### Low · RV-17 · Window diagnostics can count fewer candidates than were returned

`server/recommend.ts:1080–1096,1099–1134,1254–1278`. The funnel uses one target ±500, while selection uses the actual slot aim. With no history, rating 1600, Balanced count 2, Auto and ordinary candidates 1600 and 2200, aims were 1600 and 1700. Both were selected, but `afterDifficultyWindow` was 1. The items themselves were valid.

**Correction and regression.** Count distinct survivors using the same slot, primary and tier rules as selection. Test this ramp, topic-specific shifts, later tiers and partial results. The count must cover all returned keys.

### Low · RV-18 · Fractional mass can miss an inclusive gate

`server/assessment.ts:285–289,805,906–914,931–935`, `tests/assessment.test.ts:299–314`. Give 18 distinct rated misses the exact as-of timestamp and the same six unique tags. Each should receive 18 × 1/6 = 3. Repeated addition produced 2.999999999999999 and low confidence instead of moderate. This is a narrow numerical boundary. The test labeled mass 3 uses three one-day-old observations, below 3 and below the count gate.

**Correction and regression.** Use compensated accumulation or a small scale-aware tolerance at mass thresholds, without rounding estimates for decisions. Exercise fractional splits at, just below and above 2, 3 and 8 while independently satisfying count and curvature conditions.

## Verified invariants and reproduction evidence

### Persistence, privacy and navigation

- The union enforces strict outer shapes, session UUID uniqueness, matching note keys, bounded arrays and nested assignment/review fields. V1 reads and in-memory normalization preserve ambiguous dates. The nested saved problem uses ordinary Zod object parsing (`server/workspace.ts:4–10`), so extra problem metadata such as type is stripped. GET returns stored JSON directly (`server/auth.ts:423–440`). Reads do not repair historical documents. Shape checks alone do not establish lifecycle consistency.
- The session supplies the owner. Private writes check Origin and CSRF. A supplied stale CSRF on GET is rejected. Cookie rotation, expiry, revocation, provider separation, account isolation and deletion were exercised using fixture identities. Discovery and exports span only that account. The account lock protects selection, version and stored-byte checks together (`server/auth.ts:262–318,398–524`). Headerless legacy access remains possible before confirmation and cannot detect A→B→A. With the current header, stale reads and writes conflict. A matching document version alone cannot downgrade a V2 cloud row.
- Quota tests covered 25 handles, 1,000,000 bytes per workspace, 5,000,000 aggregate and a repeatable-read cursor export bounded at 6,000,000 bytes. Storage accounting uses PostgreSQL JSONB text. Valid mixed imports preserve cloud settings, notes and same-ID sessions. Count overflow throws a 422 merge error, byte overflow returns 413. Export includes selected handle and document contents. Account deletion cascades through identities, sessions and workspaces, leaving public and guest data separate.
- Explore and legacy routing resolve before mounting training. Confirmation is separate from preferred handle. The session token keys the provider, selection version and handle key the training tree, and cleanup aborts requests. Browser tests covered mismatched links, guest switching, delayed same-handle responses across accounts, draft and logout guards, sign-out and deletion. External session replacement deliberately clears unsaved state. Public evidence uses the selected handle's first/latest OK timestamps, requires an active session and complete status in the UI, and prompts only for eligible post-start observations. Repeat, dismissal, edit and undo tests passed. Neither identity nor independent work is verified by Codeforces activity.
- Public cache inputs contain public data. Workspace state stays outside the public query cache. Personalized practice POSTs returned `private, no-store`. The builder sends identifiers, exposure and feedback summaries. Journal prose stays out of practice requests. The older description of 200 keys and one number in `docs/SECURITY.md:7` understates the current payload. Default item display and reveal controls hide tags and rationale until requested. Response bodies still contain them.

### Writer matrix

Used real Fastify PUTs with a signed test session and a confirmed selection. Versions below are document formats, separate from the optimistic counter.

| Gate | Existing | Operation | Observed |
|---|---|---|---|
| 0 | Empty | V1 save | 200, V1 |
| 0 | V1 | V2 import | 409, no upgrade |
| 1 | V1 | Same V2 import | 200, V2, both Active in RV-05 |
| 0 again | V2 | Current-version V1 replacement | 409 |
| 0 again | V2 | V2 save, then V1 import | Both 200, schema 2 and writer 1 |

Existing V2 documents bypass projection even under gate 0. **Writer 1 disables upgrades while allowing existing V2 writes.** V1 plus V1 remains V1 on import. During Stage 1 a V2 guest cannot import into an empty or V1 cloud workspace. Preserve the local copy. Reloading alone cannot make that document a lossless V1 import.

### Signed-in learning loop

Built Chromium client, fixture OIDC, real PostgreSQL, a synthetic complete 1600 profile and locally seeded public catalog. Generated Balanced, saved and started, marked Editorial, Stuck, Hint and Skip, added a takeaway, completed wrap-up and graded an upcoming revision Good. The next private-input POST excluded both completed items and returned only stuck 1/B in Retry. Saved and started it, marked it independently solved and finished. After 12 successful workspace writes the next Retry was empty, the three completed IDs were present and Good remained in the export. The stale reminder is RV-09. In a separate pass grading the retry itself Good correctly removed it from Retry.

The pure tests also exercised preserving outcomes on abandonment, stable event IDs, selective assisted/hard scheduling, bookmarks outside the due queue, Forgot at +1 day, non-advancing Hard, Good/Easy intervals, explicit retirement/reactivation and historical completion after lapse. Review and session contributions decay with a 21-day half-life and share a 1.5 per-problem weight budget after separate 24/12 event limits. Tag shares split unique tags. Mistake comparisons use adjacent 30-day windows and dated evidence. Known-method solve rates exclude legacy Manual/Public AC and require three observations. The UI labels difficulty as all rated solves. Recall and linked edits have the exceptions above.

### Assessment and test quality

Inspection of `server/analytics.ts:64–79,174–249` and `server/assessment.ts:201–260,311–376,532–726,730–767,891–1015` confirmed ID deduplication, time/ID ordering, canonical grouping, inclusive zoned dates and exclusion of earlier lifetime solves and later evidence. Attempts count judged rows through first success. Timed miss then practice OK scores 0.55. Official conversion is tracked separately, out-of-competition is distinct from virtual, and production context weights are neutral. Recency is measured at the supplied as-of instant, with a 120-day decay toward 0.2. Current rating remains an explicit input to historical displays.

The ascending weighted D65 needs three solves. Its blend with rating and the rating-only, solves-only and 1000 fallbacks agree with the reviewed contract. Empty evidence returns no fitted proficiency. The stable logistic and negative score slope with positive prior mass support endpoint clipping and bisection. Four pseudo-observations center the user at the anchor and each topic at the user estimate. Equal unique-tag shares conserve tagged mass up to floating-point precision. The inclusive target zone uses a separate residual divided by mass plus 2.5, three distinct problems and mass ≥2. Sparse and stale statuses precede weakness and strength. The UI describes selection-limited estimates and model sensitivity. These measurements cannot establish independent solving or learning gains.

- Compared ordered V1 tag/score pairs directly with main on 2,209 and 22,090 synthetic distinct problems, both unrestricted and with an Asia/Kolkata date and minimum-rating filter. All four comparisons matched.
- `tests/assessment.test.ts:53–125,127–226,466–518` provides a useful alternative Newton solver, worked parameter variants, clipping, monotonicity, attribution and historical checks. The Newton check starts with supplied buckets and cannot validate extraction by itself. RV-18 illustrates why exact-boundary fixtures still matter.
- The chronological test at `tests/assessment.test.ts:520–607` generates outcomes with the same logistic family, compares Brier loss to a global V1 baseline, and checks top and bottom ranks. It does not calculate the log loss named in its title. Single-tag observations cannot test a specificity reweighting. This is a synthetic consistency check. It does not demonstrate superior real-world ranking by mode or support level. No calibration or redesign gate follows from that limitation.

### Recommendation coverage

Ran the integrated ranker twice at fixed time with the 11,591-row catalog for each profile/mode pair. All 30 pairs were deterministic. The table shows returned counts for four requested slots and 90 minutes. Synthetic histories cycled four tags and official, virtual and practice contexts. Every third attempt missed except for the all-OK profile.

| Rating and history | Balanced | Weak topics | Progression | Speed | Retry | Upsolve |
|---|---:|---:|---:|---:|---:|---:|
| 900, 6 attempts | 4 | 4 | 4 | 4 | 2 | 1 |
| Unrated, 1 attempt | 4 | 4 | 4 | 4 | 1 | 1 |
| 1700, 160 attempts | 4 | 4 | 4 | 4 | 4 | 4 |
| 1900, 120 successes | 4 | 4 | 4 | 4 | 0 | 0 |
| 3000, 200 attempts | 4 | 4 | 4 | 4 | 4 | 4 |

An additional 60 cases combined all five profiles, six modes and Fresh on/off with math, 1000–1800, 40 minutes and supplied private IDs. Returned items passed range, topic, time, supplied exclusion and public OK checks. Weak topics reached tier 3 in the table. Sparse Progression used tier 2. The suite also covers masked weaknesses, heavy Speed drills, recovery-mode conflicts, diagnostic and cold-catalog paths, pending submissions and spoiler reveal.

Hard filters run before tiers. Private contest/index IDs convert to canonical JSON keys. Complete exclusion lists are byte-checked at 48,000 bytes, distinct from capped exposure (200) and stuck ranking inputs (100). Time floors at 20 minutes per slot or 10 for Speed, capped at 12. Balanced uses a ramp and need bonus, Weak uses topic-supported aims and diagnostic tiers, Progression shifts once, Speed avoids automatic heavy fallback, Retry accepts judged or private stuck work, and Upsolve prefers official then virtual. The ranking uses one supported tag shift or the global shift, a maximum applicable mistake boost, diversity penalties and canonical tie breaks. Actual selection uses slot aims. The relative sizes of bonuses and exact choice among eligible neighbors are tuning choices. RV-11 through RV-13, RV-15 and RV-17 concern observable behavior.

### Synchronization and operations

`server/db.ts:76–99`, `server/worker.ts:21–85,120–251`, `server/sync.ts:39–67,86–109,140–258`, `server/cf.ts:148–239,272–332`. One disposable worker session owns lock 74362 outside the three API slots. Separately exercised the actual worker-session factory, set the same 120-second server timeout, acquired the lock and left it idle. PostgreSQL reported two minutes, disconnected after **120,009 ms**, and a separate query found zero owners. Later idle inspection found zero other database connections. No periodic idle SQL loop was found. Liveness is SQL-free. Readiness and status expose different contention, retry, cooldown and failure states.

The real PostgreSQL suite exercised contention, backend termination, owner recovery, parked timers, restart, delayed-job fairness, page replay, ratings failure, staged publication and final cleanup. A retry budget survives page commits and yields. Two bounded inline retries precede up to four persisted reschedules at 15/45/120/300 seconds. Waiting for a stored deadline costs no retry. Terminal failure preserves the last published refresh and requires manual readmission. New demand can interrupt local waiting. The 500-row page with 50 overlap advances 450 rows. A stable 2,209-row initial scan needs five pages, one head recheck, profile and rating calls, or eight starts before any stale-catalog fetch. A ten-page slice yields. Starts remain spaced by at least 2,150 ms in the design. Catalog maintenance follows demand and queue drain. RV-14 is a separate missing shared pause.

## Verification and capacity

Local Node 24.22.3, pnpm 11.25.0, disposable Docker PostgreSQL 16.16 and Chromium 156. Used the preinstalled project dependencies. For the two-bundle check, built a temporary archive of main directly with the installed Vite binary after pnpm could not open its store index there. No dependency or lockfile change. Temporary probes ran outside the repository.

| Check | Fresh result |
|---|---|
| `pnpm migrate` twice, plus populated 006 upgrade and reapplication | Passed. Cursor 451 and workspace version 7 survived. First upgrade left selection null/version zero. Reapply retained retry count 3 and selection version 2. |
| Local custom-format dump and isolated restore of fixture schema | Five workspaces, matching ordered document checksums. Removed restored sessions and pending sign-ins. |
| `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm audit` | Passed. Build 788 ms. Audit reported no known vulnerabilities. |
| `pnpm test` followed by `pnpm e2e` | 87/87 across 12 files in 120.87 s, then 14/14 in 49.7 s. |
| Independent probes | Browser, SQL, fault, numeric and ranking counterexamples above were outside the passing suite. |

**Cold local API measurements.** Fresh Node processes with `--max-old-space-size=320`, Fastify injection, real SQL and response serialization, starting RSS 91–92 MiB. Two submissions per catalog identity except the odd final row, roughly half the identities solved. Concurrent burst submitted overview, practice, skills, practice and another overview together. Four served, fifth rejected with 503 in 14/35 ms. Durations are single observations, including database time. Peak RSS is process-wide.

| Rows / distinct | Overview ms / peak MiB | Balanced GET ms / peak MiB | Burst last success ms / peak MiB |
|---|---:|---:|---:|
| 2,209 / 1,105 | 129 / 115 | 191 / 167 | 438 / 193 |
| 22,090 / 11,045 | 455 / 185 | 404 / 198 | 3,327 / 307 |

The large history alone was 6,956,484 bytes as JSONB text. Its overview response was about 378 KB and practice about 6.5 KB. Repeated full reads matter for Neon transfer. Separate direct two-tag, all-distinct runs at those row counts measured assessment 46/121 ms and ranking Balanced 221/464 ms, Weak 202/319 ms, Speed 123/201 ms. The larger direct run reached 303 MiB cumulative peak. Earlier deployment measurements reported 172 MiB with repeated identities and M2/M3 reported about 296 MiB for distinct identities and 139–222 ms ranking. These workloads differ in cardinality, catalog and process reuse. The differences alone do not establish a regression.

RV-15's locally accepted 150-session, 500-note, 3,000-review document took 47.9 ms to parse, 12.1 ms to build signals, 16.0 ms for progress and 3.2 ms for mistakes. The earlier 25,000-review stress fixture exceeds the cloud document ceiling. It measures algorithm cost only.

The 8 MB overview and 2 MB peer cache budgets account for serialized sizes. The catalog holds a shared snapshot. Four expensive handlers can start before the production-only 400 MiB RSS check trips (`server/api.ts:83–121,247–268`). A 320 MiB old-space cap leaves native and other memory outside the limit. The local API runs exercised the four-request guard in test conditions, without the production-only RSS cutoff. No local OOM occurred. Retain the guards, direct 3+1 split, response pagination and one worker. Measure a cold concurrent read during a real refresh before broadening access. If actual peaks approach the guard, reduce concurrent full-history work first. No paid infrastructure or continuous probes are justified.

## Unverified risks and optional follow-up

- No production credentials, application, workspaces, database or live OAuth exchanges were used. Hosted proxy isolation, restart overlap, sleep/wake, actual CPU, peak memory, quota consumption, restore grants and free-plan hard stops remain unverified. Local results cannot certify Render or Neon capacity or ₹0 at arbitrary traffic.
- A public snapshot cannot prove personal activity. Extreme offset movement, late rejudges, removed submissions, missing format tags and independent reads straddling publication remain limitations. A synthetic OK with missing difficulty followed by a rated WA changed from a win to a miss with a minimum-rating filter (`server/assessment.ts:574–597`). The filter is event-based today. Whether mixed metadata should select an identity once is unresolved. No live incidence established.
- The current guest read/compare/write is not atomic across simultaneously executing tabs. Browser storage availability and quota differ by device. Cloud byte limits do not guarantee that every locally valid guest document is importable. No statistical efficacy or browser-wide compatibility claim follows from this review.
- Optional documentation cleanup can align the privacy summary and the sensitivity test title with the behavior measured here. No new product surface is required.

## Remediation, deployment and rollback gates

1. **Before any staged traffic**, close RV-01 through RV-05. Run both production and candidate bundles against the same local origin. Prove that an older save cannot erase newer guest or cloud fields, the 501st review cannot evict history, and Stage 1 cannot acknowledge incompatible edits. Require explicit activation and coherent active-session imports. Verify the writer matrix above on the corrected builds.
2. **Before enabling the affected learning and ranking paths**, resolve RV-06 through RV-16 with the specified regressions. Repeat the signed-in and guest loops, stale responses, failed saves, two-key imports, format controls and catalog fault injection. Track RV-17 and RV-18 as bounded accuracy corrections. Rerun the complete suite and verify CI on the exact corrected SHA.
3. **Before deployment approval**, verify a protected backup and isolated restore, document counts and contents, invalidate restored credentials, check account isolation and reconcile deletions. Drain pending sync work before changing worker versions. Keep migrations 007/008, one direct worker, host probe `/api/live`, manual readiness checks and Free plans with billing disabled. Check available storage, transfer, compute and proxy behavior under normal demand. Stop if the ₹0 boundary cannot be maintained.
4. **Stage 1** should explicitly deploy a matched dual reader with upgrades off, including guests. Verify session and workspace capabilities, V1 edit/export round trips and rejected upgrades without data loss. A strict-reader rollback requires proof that no incompatible cloud **or guest** writes occurred. Counting database rows alone is insufficient. Prefer a known-good dual reader.
5. **Stage 2** requires separate approval and explicit enablement. Verify a disposable first upgrade, mixed import, old-client 409, stale-selection 409, complete export and deletion. On anomalies, stop upgrades and stay on a compatible dual reader. Flag 0 still permits existing V2 writes. If writes themselves are unsafe, freeze mutations separately, preserve the latest data and fix forward. A pre-V2 restore requires reconciliation of all later writes and deletions before service resumes. Never replace the live dataset with an older dump as a routine rollback.

## Readiness verdict

RELEASE BLOCKED.
