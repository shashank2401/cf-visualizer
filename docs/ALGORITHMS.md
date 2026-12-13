# Reading the numbers

## Units of observation

Start with server/analytics.ts and tests/core.test.ts. Earlier code loaded only 2,000 rows and mixed UTC and IST. The worker now fetches pages until exhaustion. The engine deduplicates submission IDs, sorts by time then ID and groups attempts by the key in server/cf.ts. Standard problems use contest ID and index. Without a contest ID the fallback uses problemset name, index and problem name. Missing metadata or renames can still cause ambiguity.

- Submission counts include repeats and pending rows. Accepted means verdict OK. Verdict, language and participation counts each count one submission. The separate solve-language chart attributes a problem to the language of its first OK.
- A solve is one distinct problem with at least one OK. Rated counts require a numeric difficulty. Each tag gets one whole count per solved problem so summed tags can exceed total solves.
- First-try rate divides problems whose earliest submission is OK by all distinct attempted problems, including unresolved ones. Attempts per solve averages attempts through the first OK over solved problems only. Zero denominators display a dash.
- Date and minimum difficulty filters apply before grouping. Firsts and streaks are relative to that selected history. Activity is any submission on a UTC date. Solving days use first OK dates. Current streak requires activity today. Monthly difficulty averages only rated first solves.
- Rating points use rating update timestamps. Head-to-head wins require a lower rank in the same rated contest ID. Rating histories merge by timestamp in a map, then sort once. Unrated users can still compare activity.
- Forensics groups official and virtual submissions separately. Relative seconds are supplied by Codeforces. Failed counts include terminal non-OK verdicts before first acceptance. A later practice OK after official misses is an upsolve proxy. Virtual runs in one contest can be combined. These observations reveal neither thinking time nor editorial use.
- Peer means weight each profile equally, including zero solves for absent tags. At least three other complete rated profiles within ±150 are required. Up to 20 most recently synced qualify. Different account ages, selection and freshness make global conclusions inappropriate.

## Difficulty-adjusted evidence

For each attempted rated problem with a judged submission use the first observation's tags and time. Let B be current user rating, falling back to upper median rated solve then 1000. Let D be problem difficulty.

```text
expectation = 1 / (1 + 10^((D - B) / 600))
outcome     = 0.8 × solved + 0.2 × firstTryOK
weight      = (1 if first attempt within 90 days else 0.65) / numberOfTags
index       = round(100 × sum(weight × (outcome - expectation)) / (8 + sum(weight)))
```

The scale 600 softens the difficulty penalty. At equal difficulty the reference is 0.5. A later acceptance contributes a residual of +0.3 before weighting. A first-try success contributes +0.5. Each problem splits one observation across its tags. Eight neutral pseudo-observations shrink small samples toward zero. Below three effective observations the UI reports low evidence. Untagged problems contribute no topic evidence. Raw exposure, official starts and recent versus earlier outcomes remain visible separately.

These parameters are engineering choices. The index measures deviation from a heuristic reference, with no calibrated predictive interpretation. Solvers choose their attempts, current rating changes, contests differ from practice, and collaboration and editorial use are unobserved. A negative index is a reason to inspect attempts.

## Deterministic practice

The target is the average of B and the upper median rated solve (or B), rounded to the nearest 100, then adjusted by +200 for progression or −200 for speed and floored at 800. Speed requires implementation. Weak topics require a negative supported index. Retry requires a prior attempt. Upsolve requires an official attempt.

Candidates come from the catalog and prior attempts, deduplicated by identity. Skip missing contest IDs, gym-range IDs, special problems, pending submissions and any recorded OK. Normally reject distances above 400. Retry and Upsolve allow wider distances and treat absent difficulty as distance 600.

```text
score = -distance / 10 - topicIndex + 8 × previouslyTried - 15 × attemptedWithin7Days
```

Select the lowest-index tag, treating unknown evidence as zero when choosing the tag. An unknown selected tag gets a three-point exploration bonus in scoring. Tie-break by problem key. Reserve up to four slots for distinct primary topics in score order, then fill to eight from remaining candidates. Recent attempts are a proxy for training history. Catalog absence restricts selection to seen problems.

In src/Training.tsx the daily queue contains saved items due now. Completion is manual. Each successful review advances by 1, 3, 7, 14 then 30 days, staying at 30. A miss can reset the item to due now. Clearing the browser removes this schedule.

## Cost

For n submissions and t tag occurrences, sorting and grouping use O(n log n + t) time and O(n + t) space with bounded tags per problem. Rating merge is O(r log r) for r points. Ranking sorts c candidates in O(c log c) with bounded tags. Forensics currently scans the selected contest for practice follow-ups per problem, O(problems × submissions in that contest). SQL history uses indexed time ordering and offset pagination. Text searches scan matching profile rows.
