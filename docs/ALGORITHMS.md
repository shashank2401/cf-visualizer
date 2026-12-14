# Reading the numbers

## Units of observation

Start with server/analytics.ts and tests/core.test.ts. Earlier code loaded only 2,000 rows and mixed UTC and IST. The worker now fetches pages until exhaustion. The engine deduplicates submission IDs, sorts by time then ID and groups attempts by the key in server/cf.ts. Standard problems use contest ID and index. Without a contest ID the fallback uses problemset name, index and problem name. Missing metadata or renames can still cause ambiguity.

- Submission counts include repeats and pending rows. Accepted means verdict OK. Verdict, language and participation counts each count one submission. The separate solve-language chart attributes a problem to the language of its first OK.
- A solve is one distinct problem with at least one OK. Rated counts require a numeric difficulty. Each tag gets one whole count per solved problem so summed tags can exceed total solves.
- First-try rate divides problems whose earliest submission is OK by all distinct attempted problems, including unresolved ones. Attempts per solve averages attempts through the first OK over solved problems only. Zero denominators display a dash.
- Deduplicate and group the full public history first. A window counts distinct problems touched, distinct problems with an OK, problems started and first-ever OKs separately. Difficulty and inclusive date limits apply to the relevant events. First-try lifetime stays global. In a window the first-try numerator requires an initial OK in that window. Attempts through a new solve include earlier attempts. Monthly difficulty averages only rated new solves.
- Example with one problem and three dates. A miss on Monday, OK on Tuesday and another OK on Wednesday count as three active days, two acceptance days and one new-problem day. Selecting Wednesday yields one attempt, one accepted identity, zero starts and zero new solves.
- src/calendar.ts converts Unix instants into civil dates with Intl and canonicalizes legacy IANA aliases (such as `Asia/Calcutta` → `Asia/Kolkata` and `Europe/Kiev` → `Europe/Kyiv`) so Node, browsers and PostgreSQL 16 agree on every offered timezone. PostgreSQL stores timestamptz and filters history with AT TIME ZONE. Etc/GMT-3 means UTC+3. Asia/Kolkata means IST. Local uses the browser zone. Keep database and runtime timezone data current. A 22:30 UTC event falls on the next day at UTC+3. Calendar adjacency advances the date label by one, even across a 23-hour or 25-hour day.
- Each streak sorts distinct eligible dates and extends on adjacent dates. Longest retains the earliest tie. Endpoints are inclusive. Current extends through today (or ahead under slight clock skew: active) or yesterday (pending today), otherwise zero (broken or empty). A historical filter still compares with the actual present day. Activity includes any submission, acceptance includes repeated OKs and new-problem requires lifetime first OK.
- In the shashank2401 public snapshot, 2,209 submissions gave 1,054 OKs and 1,012 distinct solves. The longest activity, acceptance and new-problem runs were 24/19/19 in UTC, 32/28/28 at UTC+3 and 41/41/41 in IST. A complete API scan cannot establish the missing identities or reconstruct the reported 62-day official calendar. There is no counter correction.
- Rating points use rating update timestamps. Head-to-head wins require a lower rank in the same rated contest ID. Rating histories merge by timestamp in a map, then sort once. Unrated users can still compare activity.
- Forensics groups official and virtual submissions separately. Relative seconds are supplied by Codeforces. Failed counts include terminal non-OK verdicts before first acceptance. A later practice OK after official misses is an upsolve proxy. Virtual submissions cluster inferred starts (`creationTimeSeconds - relativeTimeSeconds`) within ±120 seconds so ±1 s upstream rounding jitter does not split one virtual run. Unknown starts can combine runs. Missing or sentinel times are excluded from intervals. Summary counts pool modes within a contest ID. These observations reveal neither thinking time nor editorial use.
- Peer means weight each profile equally, including zero solves for absent tags. At least three other complete rated profiles within ±150 are required. Up to 20 most recently synced qualify. Lifetime solved counts and solved tag maps are precomputed in `profiles.peer_stats` at sync completion; active days in the requested timezone come from one grouped SQL query. Different account ages, selection and freshness make global conclusions inappropriate.

## Difficulty-adjusted evidence

For each rated problem with a judged submission in the window—excluding problems whose lifetime first OK occurred strictly before `since`—use the lifetime first observation’s tags and time. Solved means an OK in the window. FirstTryOK requires the lifetime initial submission to be an OK in the window. Let B be current user rating, falling back to upper median rated solve then 1000. Let D be problem difficulty.

```text
expectation = 1 / (1 + 10^((D - B) / 600))
outcome     = 0.8 × solved + 0.2 × firstTryOK
weight      = (1 if first attempt within 90 days else 0.65) / numberOfTags
index       = round(100 × sum(weight × (outcome - expectation)) / (8 + sum(weight)))
```

The scale 600 softens the difficulty penalty. At equal difficulty the reference is 0.5. A later acceptance contributes a residual of +0.3 before weighting. A first-try success contributes +0.5. Each problem splits one observation across its tags. Eight neutral pseudo-observations shrink small samples toward zero. Below three effective observations the UI reports low evidence. Untagged problems contribute no topic evidence. Raw exposure, official starts and recent versus earlier outcomes remain visible separately.

These parameters are engineering choices. The index measures deviation from a heuristic reference, with no calibrated predictive interpretation. Solvers choose their attempts, current rating changes, contests differ from practice, and collaboration and editorial use are unobserved. A negative index is a reason to inspect attempts.

## Deterministic practice

Synthetic skill example. Four recent single-tag attempts at B have expected outcomes of 0.5. Two immediate successes, one later success and one miss give residuals 0.5, 0.5, 0.3 and −0.5. With weight four, the index is round(80 / 12) = +7.

The generator deduplicates submissions by ID, sorts by time then ID, and considers judged rated problems started in the last 90 days. With at least five solves, D is the sorted solved difficulty at zero-based floor(0.65 × count). Otherwise D is B. With a rating R use reference = 0.7R + 0.3D. Otherwise use D.

- Add a quarter of the goal gap capped at ±100 when supplied. Subtract 100 below 45% recent conversion with at least ten starts. Add `120 × mean feedback` (eliminating rounding dead zones at `±0.5`). Round to hundreds, shift +200 for progression or −200 for speed, floor at 800, and clamp inside explicit `[min, max]` when custom difficulty bounds are requested.
- `computeFeedback()` in `server/workspace.ts` filters saved session assignments to those with recorded outcomes (`Hard`/editorial `−1`, `Right` `0`, `Easy` `+1`) before taking the latest 12, so newer unmarked `Planned` sessions do not erase historical feedback. It includes up to five latest reviews at `+0.5` for success and `−1` for failure. Empty feedback gives zero.
- Deduplicate catalog and observed problems by key. Exclude missing or unsafe links, gym-range IDs, special problems, pending rows and any OK. Apply freshness, topic and rating limits. Speed requires implementation, weak topics require an evidence-supported index `<= −3` (matching the UI `"Below reference"` label), retry requires an attempt and upsolve requires an official attempt. Retry, upsolve, and explicit custom `[min, max]` ranges relax the default ±400 distance cutoff.
- Use up to 12 requested slots, limited to one per 20 minutes (10 for speed), with at least one if possible. Balanced and progression sets of three use `[−100, 0, +200]` (`Warm-up`, `Consolidate`, `Challenge`); sets of four or more space aims from target −100 to target +200 rounded in hundreds, floored at 800, and clamped to custom bounds. These are planning estimates. A small pool may yield fewer items.
- When `options.topic` is explicitly set, use it for scoring/explanation and diversify across secondary tags. Otherwise select the lowest-index tag with missing values treated as zero. At each slot maximize the score below, break ties by ascending problem key and remove the winner. Unseen/low-evidence tags use neutral `0` so confirmed weaknesses outrank exploration. Missing difficulty incurs 600 distance.

```text
score = −abs(difficulty − aim) / 10 − (index ?? 0) + 8 × attempted
        − 15 × triedInLastWeek − 65 × inFirst200SavedSlots − 12 × diversityTagAlreadyUsed
```

For example, a fresh 1400 problem at aim 1500 with index −8 scores −2. A fresh 1500 with index +5 scores −5. The former wins unless a diversity or exposure penalty changes the order. The ranking is a heuristic. Exposure penalties do not guarantee novelty. Tags are visually hidden until revealed, though the client receives them and titles can hint at techniques.

An open assignment detects a first public OK strictly after creation. Save detected progress to persist it; changing difficulty feedback does not silently commit unconfirmed detections. Browser clocks, missing history and unverified handle ownership limit attribution. Completion creates a review due after one day if no note exists. From stage zero, success schedules 1, 3, 7, 14 then 30 elapsed 24-hour periods. Later intervals stay at 30. Missing resets to stage zero and due now. Display dates and the seven-day summary use the selected zone.

## Cost

For n submissions and t tag occurrences, sorting and grouping use O(n log n + t) time and O(n + t) space with bounded tags per problem. Rating merge is O(r log r) for r points. Ranking scans c candidates for each of k slots in O(kc) time and O(c) extra space with bounded tags, after history analysis. Forensics currently scans the selected contest for practice follow-ups per problem, O(problems × submissions in that contest). SQL history uses indexed time ordering and bounded offset pagination (`page <= 2000`). Text searches scan matching profile rows. Public overview snapshots, peer cohort summaries, and the 24-hour problem catalog use bounded in-memory LRU caches keyed by sync metadata and filters.
