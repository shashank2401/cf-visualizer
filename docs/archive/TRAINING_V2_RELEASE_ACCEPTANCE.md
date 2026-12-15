# Training Intelligence V2 release acceptance

> Historical record. See the [current guides](../README.md) for setup and operations.

15 December 2026 · `training-v2` · Independent verification

## Release assessment

Use the corrected candidate for the staged release process. Six findings still had reproducible failure paths at the supplied tip. The fixes below close those paths. All 18 original findings are verified on the corrected build. No production access, merge, deployment or activation took place. A separate operator decision is required for each stage.

**Verified application commit** [6b85891417bd07aaea3005454dc6969f36ac4e69](https://github.com/shashank2401/cf-visualizer/commit/6b85891417bd07aaea3005454dc6969f36ac4e69). The final test checkpoint [4354ebfbf03152f0751087c665bb737651dbc9ad](https://github.com/shashank2401/cf-visualizer/commit/4354ebfbf03152f0751087c665bb737651dbc9ad) changes only browser tests. Require green Actions on the report tip and on any subsequently approved main SHA.

Fetched origin and verified a clean checkout at `a04609478b48c303851bb55f64a8395529ca876a` and [its passing CI](https://github.com/shashank2401/cf-visualizer/actions/runs/49576059975). Compared the [original review](TRAINING_V2_RELEASE_REVIEW.md) of `d2c7c2c` with the actual changes from `9747676` through `0df2bf7`, `d7d83dc`, `20d0f09`, `877a9bd` and `a046094`. The [remediation record](TRAINING_V2_REMEDIATION.md) and original review remain historical evidence. Production reference and merge base were `9ed926121425450d021a7b96da72b3048e8ee892`.

## Verification matrix

The classifications apply after the corrections. In the test column, A, B and C refer to the [A](../../e2e/remediation-a.spec.ts), [B](../../e2e/remediation-b.spec.ts) and [C](../../e2e/remediation-c.spec.ts) Chromium files. Named unit and integration tests live in [tests](../../tests).

| Finding | Classification | Implemented behavior and regression evidence |
|---|---|---|
| RV-01 | VERIFIED RESOLVED | `guestStorage.ts` prefers isolated V2, tracks divergent legacy copies and compares the source inside the handle lock. A tests stale tabs, reconciliation, V1 and missing locks. The new two-bundle test exercises the actual legacy writer. |
| RV-02 | VERIFIED RESOLVED | `applyV1Review` and `applyReview` reject before scheduling. Learning and A cross 499 to 500 and refuse 501 with the draft, due date and oldest review intact. Workspace compatibility now also sends a legacy rotated array to the API. |
| RV-03 | VERIFIED RESOLVED | Training branches on stored schema and capability. V1 helpers validate strict documents. A checks binary review, Manual, Editorial, finish and export with incompatible controls disabled. No downward projection remains. |
| RV-04 | VERIFIED RESOLVED | Startup parses the flag in `db.ts`. Workspace compatibility checks unset, 0, 1, versions and stale PUTs. A covers missing capabilities, stale guest and cloud activation, and continuing existing V2. Render pins 0. |
| RV-05 | VERIFIED RESOLVED | Merge and persistence count active UUIDs and fence terminal transitions. Workspace compatibility tests mixed orders, same-ID precedence and corrective closes. Learning rejects duplicate finalization. A verifies both outcomes and an atomic over-limit rejection. |
| RV-06 | VERIFIED RESOLVED | Binary successes stay unknown. Only known reviews enter the rate, with at least three required. Mastery needs four affirmative independent recalls in addition to the schedule gates. Learning and B check binary, Hard, mixed evidence, later graduation and an unclassified legacy editor. |
| RV-07 | VERIFIED RESOLVED | Guest storage tests combine missing records in V2, work, plan priority, check conflicts, malformed siblings and quotas. B checks the opt-out and byte-identical originals. The server retains cloud precedence. |
| RV-08 | VERIFIED RESOLVED | Shared 500-character bound and awaited save keep wrap-up open. Learning exercises overflow. B retains 500 characters through 400, 500 and 409 then saves without retyping. A real version conflict still requires reconciliation before retry. |
| RV-09 | VERIFIED RESOLVED | Wrap-up reconciles a solved retry even without scheduling. Learning and B check independent completion, assisted opt-out, later lapse, history, note text, deletion and the queue. The resolved note becomes a bookmark with historical completion. |
| RV-10 | VERIFIED RESOLVED | Category and event identity govern deduplication. Learning covers classification after an unclassified attempt, linked correction, independent notes, repeat events, time windows and deletion in analytics and ranking. |
| RV-11 | VERIFIED RESOLVED | Generator binds results to public status and derived private signals, aborts outdated requests and rechecks exclusions before Save. C tests completion import, a delayed response across an open-plan import and a same-handle refresh. |
| RV-12 | VERIFIED RESOLVED | `buildPracticeSignals` separates exposure, open exclusions and recorded attempts. Learning abandons untouched and partially worked plans and actually ranks an untouched item under Fresh. Skip alone supplies no attempt. |
| RV-13 | VERIFIED RESOLVED | Ranker rejects title or tag cues, conflicting disqualifiers and unverifiable types. Recommendation tests use 753/B and C, observed conflicts, all six modes, gym, special and opt-in. Sync retry and the demand probe below cover migration. |
| RV-14 | VERIFIED RESOLVED | Worker persists a monotone shared pause after exhausted 429 or 503. Sync retry exercises three 503 starts, released worker session, restart and zero retry charge. Independent 429 and longer-deadline checks supplement it. |
| RV-15 | VERIFIED RESOLVED | Ranking counts saturate at 500. Recommendation tests check 500 and 501 in the builder, 2,300 analytic events and full-scale HTTP generation. A second dense HTTP case now covers the total request envelope. |
| RV-16 | VERIFIED RESOLVED | Training catches construction and write failures. Learning checks 499 plus two, 500 plus one and existing-note edits. B checks visible errors, no page error, preserved wrap-up and successful deselection. |
| RV-17 | VERIFIED RESOLVED | Diagnostics count distinct candidates over applicable tiers, possible primaries and slot aims. Recommendation tests cover the 1600/2200 ramp, topic calibration and partial virtual Upsolve. This measures possible eligibility before final selection. |
| RV-18 | VERIFIED RESOLVED | Compensated sums and scale-aware tolerance of 1e-12 protect inclusive gates. Assessment exercises exact and below 2, 3 and 8, above 8 and the original 18 sixths. Independent recent-share checks are below. |

## Independent reproductions and corrections

Each application correction was committed and pushed separately. The supplied green build missed the following cases.

- **RV-01 · `fc43190`.** In two Chromium pages without Web Locks, a test barrier immediately before the shared write let both pages finish their snapshot checks. Both reported successful saves. Only one edit survived. Repeating after the fix produced two visible refusals, two retained drafts and unchanged storage. With locks available, simultaneous saves gave one winner and one visible conflict. The fallback deliberately permits guest reads but refuses guest saves. Users must copy drafts before leaving. Cloud saving is independent.
- **RV-02 · `8dd450d`.** Replayed main's prepend-and-slice PUT against a full V1 cloud note without a selection header. The API accepted the replacement with 200. It now returns 422, retaining the document and version. Ordinary edits that preserve the full history and explicit note deletion remain possible.
- **RV-05 · `922dddf`.** Choosing the guest Active session with 150 incoming sessions and one cloud session originally abandoned the cloud session at version 4 before rejecting the merge. The corrected action builds the cloud-precedence merge against version 3, then uses a single versioned PUT. Overflow leaves the entire Active snapshot at version 3. Choosing to keep cloud Active preserves the guest's stuck outcome on the imported Abandoned session and the cloud solve.
- **RV-04 · `6e63e5b`.** A guest tab open under 1 could still create its first V2 bookmark after switching to 0. A signed-in page with no session capability also enabled upgrades from the workspace response alone. First guest upgrade now rechecks the same-origin session once and fails closed if it cannot confirm permission. Signed-in upgrades need both writer signals. Existing V2 stayed editable under 0. Separate startup processes rejected empty, whitespace, off, false, true, yes, no and 2. The parser trims surrounding whitespace on 0 and 1.
- **RV-10 · `17919ea`.** Finishing a newly classified Edge case attempt over a Math journal event reduced two contributions to one. Requeue now keeps the original journal category and the new session category. A linked correction 35 days later also entered recent feedback despite the event being in the prior window. Corrections retain the event date and both calculations now agree. The older learning test expected the independent note to be relinked. Its replacement checks both exact categories and counts, and still checks linkage for a genuine copy.
- **RV-15 · `6b85891`.** A validated 150 × 12 session and 500-note fixture with 2,200 completions and 100 stuck items used 47,988 exclusion bytes. The 66,318-byte POST returned 413. The identical probe now returns 200. Serialization removes the oldest optional exposure hints as needed, then optional topic summaries only if necessary. It keeps exclusions and stuck items intact. The API still limits requests to 65,536 bytes and rejects exclusions over 48,000 bytes.

### Legacy and current bundles

From the repository root with installed dependencies, Chromium and the exact main object available, run `pnpm build` then `node tests/two-bundles.ts`. The [standalone check](../../tests/two-bundles.ts) builds an archive of the pinned production commit and serves each page its own assets on one loopback origin using Playwright routing. Only public and capability responses are simulated. No production site or separate service is needed.

Both orders passed before and after the corrections. Candidate first recorded Good, stage 1, ease 2.15 and two days. Main saved a different journal value. Both bundles reloaded their own values, V2 bytes were identical and the conflict was visible. Main first caused a stale candidate refusal. Reload incorporated the main edit before grading. A also merges a disjoint legacy note. Conflicting records stay in their original keys for manual recovery. Stage 1 still shares the legacy V1 key with old tabs. No new bundle can impose locks or review limits on an already-running old local writer. Refresh those tabs and preserve local originals. Server backups do not cover guest storage.

### Catalog, cooldown and numeric probes

Seeded a fresh catalog timestamp with 14 untyped rated rows in isolated PostgreSQL. Practice initially explained the quarantine. Six rapid GETs caused one mocked catalog fetch through the real worker. After publication, the next GET returned all eight default recommendations. Users may need to generate again after the initial empty result. Explicit type and title checks cannot detect an interactive problem with no metadata cue.

Maintenance follows demand and queue drain under lock 74362. Repeated wakes coalesce. The local successful check delay is one hour, typed catalogs use 24-hour freshness, and failed checks back off from 30 seconds to 15 minutes. A restart resets local check timing. The shared client still caps inline retries at two and spaces starts by at least 2,150 ms. No repeating catalog job was introduced. A separate 429 transport with a one-second Retry-After produced three starts spaced 2,475 and 4,540 ms apart and a persisted deadline 10,010 ms after the last start. Writing a shorter deadline after a 100-second deadline preserved the longer one.

For the recent-share boundary, one current observation and five aged 119, 120 or 121 days produced moderate confidence throughout. Ratios 0.249278, 0.25 and 0.250722 yielded stale, current and current respectively. The checked-in RV-18 test title mentions this split but the test body focuses on 2, 3 and 8.

## Test integrity and fresh verification

Node 24.22.3, pnpm 11.25.0, PostgreSQL 16.16 and Chromium 156. The application changes justified a full run. Lint, strict types, build and all 108 Vitest tests across 13 files passed. Both bundle orders passed. The expanded browser run initially passed 25 of 27. Two fixtures failed late in the shared loopback run. Intermediate Actions runs also exposed an assertion that could read storage while Save was temporarily disabled by a pending write.

The test-only checkpoint `4354ebf` waits for actual stored values, obtains remediation fixture cookies without loading the settings page, and serves the built SPA shell and icon locally for the account test. All 27 workflows passed on rerun. Test instrumentation observed fewer than 160 general-limit requests across the run. No production limit or assertion was relaxed. A 409 draft check was added alongside the actual 400 and 500 simulations. A version conflict that persists still requires copying the draft and reloading the current version.

- The test entry point requires test mode, VITEST and the loopback origin. Production startup imports no fixture routes. Local injection into the normal static app found no fixture registration. GET of the fixture login path returned only SPA HTML without a cookie. The flag POST returned 404. General requests remain at 180/minute and OAuth at 12/minute.
- The account workflow still exercises the actual authorization and callback handlers, signed fixture claims, PKCE, cookies, switching, isolation and deletion. Provider regression tests remain separate. Positive ranking fixtures gained PROGRAMMING type and V2 controls gained explicit capability metadata. Dedicated negative cases verify quarantine and missing metadata.
- Repeated tests shared disposable `cf_test`. After the browser run there were zero queued or syncing profiles, live cooldowns or owners of lock 74362. Randomized accounts and workspaces persist in that schema across runs. No cross-run interference was observed. The sibling tab closes before the handle switch to avoid an unintended sync.

## Product acceptance

Ran the built client against local Fastify, PostgreSQL, synthetic profiles and typed catalog, with real practice ranking and persistence. The signed-in path used the signed local provider. At 375 × 812 as guest and 1366 × 820 signed in, explored a different profile, confirmed a personal handle, generated and started a saved four-item plan, recorded Editorial, Stuck, Hint and Skip, added a takeaway, completed wrap-up and graded an upcoming revision Good.

Progress showed two assisted completions and one review. Mistake patterns showed two Math and one Edge case. The next Retry request excluded both completed problems, carried three attempted IDs and returned only the stuck problem. Switching handles showed a separate workspace. Grading the retry itself Good in a separate pass correctly removed it from Retry. Both layouts allowed completion, including the scrollable mobile dialog. No horizontal page overflow, uncaught browser error or blocking layout issue appeared in the sampled views.

## Production gates and deployment sequence

Follow the [launch checklist](../operations/LAUNCH_CHECKLIST.md) and [backup procedure](../SECURITY.md#backup-and-restore-exercise). The earlier populated restore evidence covers mixed formats and identity selection. A fresh local custom-format dump of the isolated fixture schema restored into a new database with matching counts for three profiles, 14 problems, one account, one identity and two mixed-version workspaces. Ordered JSONB checksums matched. One restored session and one sign-in were cleared to zero, and migrations reapplied successfully. Hosted grants, backup custody and production recovery remain operator-owned.

1. Obtain separate merge and Stage 1 approvals. Verify green CI on the exact approved main SHA and choose a known-good compatible dual-reader fallback. Keep auto-deploy off. Confirm Render and Neon Free hard stops, billing disabled, storage, transfer, compute and backup headroom. Stop if ₹0 cannot be maintained.
2. Stop new admissions, drain queued and syncing work, stop the prior worker and check the lock. Protect a fresh direct PostgreSQL backup outside Git. Prove an isolated restore, counts, ordered document checksums, selection data, grants, credential invalidation and account isolation. Account for changes since the backup. Refresh old tabs and preserve guest data separately.
3. Manually deploy the matched client and API at **Stage 1** with `WORKSPACE_V2_WRITES=0`. Run normal migrations 007 and 008 through startup. Keep one instance, three API connections and one direct worker session, the 320 MiB heap setting, `TRUST_PROXY=false` until verified, and only `/api/live` for automated health checks.
4. Verify deployed SHA, manual readiness, queue recovery, cold wake, overlap, idle release, catalog migration, concurrent memory and provider quotas under normal demand. Check proxy handling and client isolation, enabled OAuth callbacks, cancellation, revocation, two disposable accounts, export and deletion. Confirm reader 2 and writer 1, strict V1 guest and cloud round trips, blocked upgrades, stale selection conflicts and lossless editing of any existing V2. Hold if any gate fails.
5. After separate approval and a renewed verified backup, explicitly set **Stage 2** `WORKSPACE_V2_WRITES=1` and restart without overlapping workers. Confirm reader 2 and writer 2. Exercise disposable first upgrades, preserved guest keys, mixed import, stale V1 and selection 409s, quota refusal, learning history, export and deletion before widening access.
6. On an incident return to 0 to halt new upgrades. Existing V2 writes remain enabled. If mutations are unsafe, suspend service or use a compatible read-only hotfix, preserve current state and fix forward. A server pause cannot freeze already-open local guest editors. Ask users to stop editing and preserve browser copies. Keep the additive columns and use only a compatible dual-reader rollback after any V2 write. Never infer guest safety from cloud counts. If restoration is unavoidable, reconcile all later writes and deletions, invalidate restored sessions and sign-ins, recheck ownership and verify integrity before reopening.

## Verdict

APPROVED FOR STAGED RELEASE SUBJECT TO PRODUCTION GATES.
