# Training Intelligence V2 review and implementation decisions

> Historical record. See the [current guides](../README.md) for setup and operations.

Reviewed against `9ed9261`. The [original proposal](TRAINING_V2_SPEC.md) from
`5cba462` remains unchanged. The following decisions supersede its conflicting
rules, examples and gates. Work on `training-v2`. Only checkpoint 1 ships here.

## Verified issues and limits of the evidence

- [Analytics](../../server/analytics.ts) filters Weak topics at −3, uses one aim and
  admits only implementation for Speed. With no qualifying tag, the entire
  pool disappears. Fresh plus Retry is impossible. Existing 400-point band
  counts do not inform that gate. High conversion alone does **not** imply
  positive residuals. At B−400, V1 expects 0.823, so even a later OK scores
  about −0.023 and a first-try OK +0.177. The proposal overstates masking.
- [Training](../../src/Training.tsx) takes its workspace and acceptance handle
  from the route. Opening training for another person can attach their public
  evidence to a private plan. Merely reading Overview does not write a row.
  Completion creates reviews even for trivial work. A zero due date also makes
  bookmarks appear overdue. [Workspace validation](../../server/workspace.ts)
  rejects unknown document and assignment fields.
- [Sync](../../server/sync.ts) previously discarded staged refreshes on exhausted
  inline retries. [The scheduler](../../server/worker.ts) ignored wakes during a
  timer. Reusing that behavior for local delays blocks unrelated arrivals.
  Saving the next offset before a terminal ratings fetch or while saving a
  bridge can skip work on recovery. These are source-level findings. There
  was no production inspection or measurement of incidence.

## 1 · Bounded synchronization (release gate)

Keep the existing states and the additive migration in §8.1. Use the existing
small partial queue index. Count **four reschedules per admission**, at 15,
45, 120 and 300 seconds. Serial execution already spaces requests. No page,
slice, head restart, status read, duplicate admission or worker restart refills
that budget. The fifth unsuccessful round ends it. Eight minutes is the sum
of scheduled delays alone. Request time, sleep, contention and upstream
deadlines may extend elapsed time.

- Two inline retries mean T15 needs **three** ordinary failures to enter
  backoff. Two failures then success should stay within the same round.
  Three 20-second timeouts already exceed the proposed 55-second estimate.
  Bound inline work and keep the PostgreSQL idle guard. Network/timeouts,
  gateway HTML, 429/5xx and temporary API failures are transient. Reject
  invalid handles, other permanent HTTP refusals and invalid success schemas
  promptly. Shutdown or lost ownership leaves recovery to the lock holder.
- Persist valid upstream deadlines monotonically. An actual long Retry-After
  response consumes a round, otherwise repeated headers allow infinite
  automatic attempts. Waiting for an existing global deadline consumes none.
  Apply a short shared pause to exhausted 429/503 responses. The later of
  local and shared deadlines governs eligibility. Delay only affected jobs
  unless globally blocked. Order by eligibility then request and handle.
- Preserve committed initial pages and staged refreshes during recovery.
  Re-read the terminal page until publication succeeds. Terminal refresh
  failure removes staging and restarts a future manual refresh at the head.
  Keep the last published snapshot. Initial partial progress remains resumable.
  Require explicit force after exhaustion, subject to cooldown and admission.
- Only the dedicated fourth connection may drain under 74362, with 120s
  server idle expiry. Close it in finally before parking. One cancellable
  timer, preemptible for profile waits, no idle polling. Recover interrupted
  rows on acquisition. Separate healthy profile backoff and global cooldown
  from lock contention, DB retries and stalls. Keep liveness SQL-free.
- Gate on real PostgreSQL restart, timeout fencing, loss, fairness, bounded
  progress, publication, exhaustion, manual recovery, sanitized diagnostics,
  idle and both dashboard paths. See [operations](../operations/LAUNCH_CHECKLIST.md) for
  upgrade and rollback. M1 never writes V2 workspace data.

## 2 · Assessment contract and numerical checks

**Risks.** Self-chosen attempts omit unseen tasks, thinking time, hints and
team contributions. Repeated debugging, practice after contests, selection by
difficulty and changing rating confound interpretation. A global fit cannot
remove selection effects. Contest status proves neither independence nor
1.47 times the information. This is a regularized descriptive index in
difficulty units. The slope, outcome grades, weights and thresholds are
hypotheses. Do not claim calibrated Codeforces ratings, solve probabilities,
posterior intervals or significance.

**Decisions overriding §§4, 9 and 11.**

1. Preserve V1 `score` exactly. Add versioned assessment fields. Deduplicate
   IDs, order by instant then ID, group by `key()`, determine lifetime firsts
   before inclusive zoned filters and ignore evidence after the cutoff.
   Use one rated judged outcome per identity, attempts through first OK,
   excluding pending and non-performance verdicts such as judging failures.
   Keep §4.3 grades, using 0.55 for a timed miss followed by practice OK,
   ordinary attempt grades for other cross-context solves. Record actual
   official results separately from later conversions. Keep out-of-competition
   separate from virtual. Use neutral context weights initially and report
   context splits. Normalize unique tag shares, starting with equal attribution.
   Compare proposed multipliers offline before adopting them.
2. Keep the 120-day curve and document that its 0.2 floor lets five very old
   observations outweigh one new one. Use a single explicit as-of instant,
   stable ascending weighted quantile (first cumulative mass ≥65%), §4.4
   fallbacks and a current-rating label even for historical windows.
   Group by actual difficulty with sums of w and wy. Start with scale 400,
   penalty mass 4 at anchor then global fit. These are pseudo-observations.
   The estimated center reuses topic evidence. Inverse square-root curvature
   measures model sensitivity only. Weight sum is evidence mass, not an
   independent sample count. Display counts, age and bands alongside it.
3. Score derivative is strictly negative for finite inputs but the root may
   fall outside [400,3800]. Check endpoint signs, clamp and flag saturation,
   otherwise bisect to <0.01 point. Use finite bounded inputs, stable logistic,
   unrounded comparisons, explicit absent ratios on empty partitions and
   deterministic ties. With no evidence show the anchor as a fallback only.
   Test nondecreasing outcomes holding weights and anchor fixed. Strict
   increase fails at clipping. Common outcome shifts need not preserve order
   under nonlinear slopes, unequal supports and shrinkage.
4. Use §4.6 mass/count gates, unseen first. Stale or sparse topics go to
   re-assessment, even with extreme gaps. Keep distinct anchor and relative
   gaps. Use −100 for priority anchor gap or relative gap (with curvature
   ratio ≤−1 for relative), −45 for relative focus. Drop bottom-quartile
   labeling of near ties. Use 200-point bins and a separate inclusive
   B−200 to B+300 residual sum divided by zone mass + 2.5. Require at least
   three distinct zone problems, mass ≥2 and residual ≤−0.12 for a bottleneck
   and priority. Suppress strength on a bottleneck. Apply §4.5 trend and
   contest comparisons only on supported splits, label as descriptive.
   Unseen core topics are diagnostic opportunities. Exclude interactive from
   default curriculum. Test just below, at and above each threshold.

**Worked examples.** A and B give ranges and aggregate grades (0.92 is
not a single prescribed outcome), omit recency inputs to D65 and assume B.
Their exact estimates cannot be reproduced. With A's fixed global 1791 the
flows equation does yield 1807.34. The reported dp zone arithmetic
−0.558 × 4/6.5 ≈ −0.343 is consistent conditional on that expectation.
For C, take five first-try practice OKs at 800,800,900,900,900 and a miss
at 1000, all fresh, single-tag, using the proposal's 0.85 weights. B=900.
Bisection of §4.4 gives **1029.95**, versus 988 quoted. Changing only mass
to 8 gives 987.23, changing only scale to 600 gives 1097.22. Attempt
grades matter too. Under §7 three fresh single-tag editorial outcomes give
−2.55/5 = −0.51, a −51 point shift before rounding. T13's 2.15 + 0.05
− 0.25 gives 1.95. Replace exact gates with fully specified timestamped
fixtures and independent reference calculations. Check sensitivity, rank
stability and held-out later judged outcomes by mode and support against
V1. No throughput or learning benefit assumed.

## 3 · Recommendation contract

**Verified incompatibilities.** Public keys are JSON arrays, private IDs are
`contestId/index`. Convert valid contest problems explicitly. The proposed
200 solved keys cannot cover 150 × 12 assignments. A truncated exclusion list
can recommend completed work. The current problem parser strips type.
A topic-only predicate cannot guarantee suitability.

**Decisions overriding §5.** Validate settings and contradictions before
ranking. Merge observed and catalog records once, prefer current metadata,
retain any disqualifying evidence. Require safe links, rated ordinary
programming problems and reliable classification. Exclude gyms, special,
interactive, unusual and unknown types by default. Preserve type at ingestion,
refresh legacy metadata and offer opt-in only for identifiable supported
formats. Document incomplete upstream tagging. Exclude any public OK,
pending/missing verdict, private completion and open assignment. Fresh also
excludes public attempts and private attempts. Exclusions require the full
validated set or fail closed with a size diagnostic. Budget compact IDs by
serialized bytes, validate limits server-side, never truncate silently.
Keep exposure and feedback summaries bounded separately.

Never relax explicit range, topic, freshness, format or slot/time limits.
Use floor(minutes / slot minutes) capped at requested count and 12, reporting
insufficient time at zero. Diagnose Fresh with Retry or Upsolve immediately.
Use §5.2 reference and topic aims, apply slot offsets then clamp. Use one
bounded feedback shift per aim (supported tag signal else global, never stack).
Evaluate each slot against its actual aim. Within each tier try ±300 then
±500 for auto ranges before moving down. Custom range replaces this window.
Break equal scores by ascending canonical key. Remove winners across tiers.

| Mode | Selection and fallback |
|---|---|
| Balanced | §5.3 ramp, fit plus highest applicable 18/10/6 need bonus. Explicit topic uses topic aim. |
| Weak topics | Priority, relative, coverage/stale, then near-anchor core diagnostic. Explicit topic stays fixed and can be labeled a drill. Choose best eligible tag by §5.3 need with negative bonuses floored at zero, ties by tag. Use −100 to +100 linear ramp for ≥3 slots, otherwise flat. Prefer unused qualifying primaries within the tier. Never label exploration a weakness. |
| Progression | On-track/strength then broader pool, +200 once, Balanced ramp, −8 for ≥4 misses. |
| Speed | Fast tags without heavy tags then non-heavy. No automatic heavy tier. Allow an explicitly requested heavy topic as a labeled drill. Flat except first/last ±100 for ≥4, +6 for listed early indices. |
| Retry | Require unresolved judged work or private stuck. §5.3 attempt and stuck bonuses, zero for no public attempts. Age in completed days, day 1 neutral. Private-only age uses outcome time. No automatic window. |
| Upsolve | Unresolved official then labeled virtual misses, never general practice. Use latest matching contest attempt for age, §5.3 recency and gap bonuses, zero in unspecified gaps. A missed submission cannot identify the next unseen contest problem. No automatic window. |

Use −absolute distance/10 (Retry /15, both recovery modes around core)
plus listed mode terms, §5.4 exposure by completed days and diversity
excluding explicit topic from both penalties. Retry waives closed stuck
exposure only. Apply at most one relevant §7.2 mistake boost, never a constant
across every candidate. Count distinct survivors at safety, completion,
each explicit filter, mode and slot window across **all** tiers. Return
partial sets with actual tier, binding reason and user-applied fixes.
Distinguish cold catalog from no matches. Keep defaults tag-free including
accessible labels. Reveal each rationale on request. Payloads can contain
spoilers. Test T1–T7 and T14 with sparse, uniform, mixed, duplicate,
over-limit and unsuitable pools. T3 may legitimately reach diagnostics.

## 4 · Identity and navigation

**Product choices.** Keep the existing visual language and four proposed
training views. Require explicit confirmation for guests and signed-in
accounts. Existing preferred handles and route parameters are suggestions
until confirmed. Persist confirmation separately from legacy preference.
OAuth authenticates an account only. Explore must never bind, load or write
a private workspace or subscribe to acceptance detection. Legacy URLs may
redirect on a confirmed match, otherwise guard and confirm any switch.
Allowlist mode/topic parameters. List all existing workspaces by session
owner only. Keep guest keys separate, never auto-import or merge handles.

On switch, logout or cross-tab account change, resolve unsaved edits,
cancel requests, clear account-specific queries and remount by account
and normalized handle. Reject late responses and stale writes. Preserve
session-derived ownership, version checks, Origin, CSRF and no-store.
Test T8–T10 plus delayed responses, legacy links and shared devices.
Defer workspace deletion and multi-handle aggregation.

### Milestone 4 implementation decisions

- Confirmation records intent after syntax validation. Normal on-demand sync
  checks availability. A failed lookup keeps saved work accessible and offers
  retry or switch. Generation and public evidence require complete history.
- The account selection has its own version so returning to the same handle
  cannot revive an old client's versioned write. Legacy headerless access
  remains account-scoped and respects an existing selection. See
  [authentication](../AUTHENTICATION.md) for compatibility limits.
- An explicit Skills action can carry a topic into the named personal workspace.
  It transfers no other profile's rating, gaps, feedback or contest history.
- For M4, a public OK strictly after start prompts confirmation for that item
  only. Ignoring it records nothing. Assistance choices, dismissal persistence,
  adaptive scheduling, new measurements and the V2 document writer in section 5
  remain deferred to M5. V1 completion still means assistance is unknown unless
  explicitly recorded.

## 5 · Practice, compatibility and feedback

- Planned → Active → Completed, or abandon from either open state.
  Resume or close an active session before starting another. Finalize once.
  Keep recorded outcomes on abandonment. Public OK since start is a prompt
  only, with independent, hint, editorial or dismiss choices. Never infer
  independence from legacy Manual/Public AC. Preserve completion as unknown
  assistance unless explicitly editorial. Exclude unknowns from independence
  ratios. Latest observed OK may catch repeats but cannot prove authorship.
- Use one outcome per session/item, stable event IDs and recorded times.
  Edits replace contributions, repeats are separate attempts, deletion
  removes session signals while retaining independent journal/review records.
  Link reflections to the original attempt to avoid double counting.
  Keep distinct completion exclusions even after a later lapse. Recompute
  from surviving records. Count a mistake once per event, split tag mass,
  compare consecutive 30-day windows with denominators. Do not date legacy
  notes by due time. Use §7 decay and limits after filtering, shrink global
  too, cap per-problem influence and keep private signals out of public fits.
- Separate bookmarks, unresolved retry reminders (opt-out, two days) and
  successful-solve recall. Skip creates neither. Use §6.4 assisted and hard
  defaults, preserve existing note text/history. Use bounded §6.5 intervals
  as a heuristic. Forgot resets to one day, hinted Hard does not advance
  independent streaks. Explicit recoverable retirement only after qualifying
  independent recall. Test T11–T14 including edit, repeat, undo and reactivation.
- Deploy strict dual readers first. Distinguish schema version from optimistic
  write version. Normalize in memory, preserve ambiguous legacy due dates,
  write V2 on explicit save only. Merge both guest keys with cloud entries
  winning conflicts, preserve local originals, reject overflow atomically with
  counts. Test mixed exports, 409, 422, byte ceilings and old clients. Keep
  500 notes, 500 reviews per note, 150 sessions, 1 MB/document, 25 handles,
  5 MB/account and 6 MB export. Never evict history to make space.
- Old strict readers reject V2 and stale clients could overwrite fields.
  Fence V1 writers once upgraded. After V2 writes roll back only to a dual
  reader, or freeze writes and restore a verified compatible backup with
  reconciliation of newer records. Never silently strip fields.
- Benchmark large histories and mixed documents locally before enabling
  later milestones. Sorting, tag visits, per-topic distinct difficulty buckets
  and up to 12 catalog scans all cost CPU. Retain bounded public caches and
  concurrency/RSS guards. No private recommendation caching. The proposal's
  latency, storage savings and free-tier headroom are unverified.

Defer calibration claims, ML, ownership proofs, simulators, spoiler tokens,
standalone guest backup tooling and infrastructure changes. No later
checkpoint is authorized by this review.
