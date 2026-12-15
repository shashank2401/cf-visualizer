# CF Intelligence — Training Intelligence V2 Specification

> Historical record. See the [current guides](../README.md) for setup and operations.

- **Status:** Design Specification (Design-Only Phase)
- **Baseline Commit:** `9ed9261` (`main`)
- **Target Branch:** `training-v2-design`
- **Hosting & Budget Invariant:** ₹0/month (Render Free + Neon Free direct PostgreSQL + GitHub OAuth / optional Google OIDC, zero paid APIs or background pollers)

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Evidence-Based Findings from the Existing Code](#2-evidence-based-findings-from-the-existing-code)
3. [Product Architecture and Navigation](#3-product-architecture-and-navigation)
4. [Mathematical Skill Assessment Model](#4-mathematical-skill-assessment-model)
5. [Detailed Recommendation Algorithms and Pseudocode](#5-detailed-recommendation-algorithms-and-pseudocode)
6. [Practice and Revision Lifecycle](#6-practice-and-revision-lifecycle)
7. [Integrated Learning Feedback Loop](#7-integrated-learning-feedback-loop)
8. [Data Model and Backward Compatibility](#8-data-model-and-backward-compatibility)
9. [Required API and Frontend Changes](#9-required-api-and-frontend-changes)
10. [Reliability Improvements](#10-reliability-improvements)
11. [Edge Cases and Acceptance Tests](#11-edge-cases-and-acceptance-tests)
12. [Performance, Security, and Hosting Constraints](#12-performance-security-and-hosting-constraints)
13. [Prioritized Implementation Milestones](#13-prioritized-implementation-milestones)
14. [Trade-Offs and Rejected Alternatives](#14-trade-offs-and-rejected-alternatives)
15. [Decisions Requiring Further Review](#15-decisions-requiring-further-review)

---

## 1. Executive Summary

CF Intelligence already has a strong foundation: deterministic submission deduplication, timezone-consistent streaks, contest forensics, strict OAuth/CSRF/quota security, and a demand-driven single-worker synchronization engine hardened in commit `9ed9261`. However, live production usage exposed five systemic gaps that keep the platform from functioning as a coherent adaptive training system:

1. **Weakness Detection Blind Spots:** The V1 skill index compares raw practice-heavy outcomes against a fixed global logistic baseline (`scale = 600`) anchored only at profile rating. Experienced users with 85–95% overall solve rates earn positive scores across every topic, causing **Weak topics** mode (hard-gated on `score <= -3`) to return zero recommendations. Topic-level aggregation also hides difficulty-specific ceilings.
2. **Opaque, Rigid Recommendations:** `recommend()` applies one global difficulty target to all topics, restricts **Speed** exclusively to `"implementation"`, lacks a fallback hierarchy, collapses all feedback into a single global scalar, and returns empty arrays without diagnosing which filter or evidence constraint failed.
3. **Training Identity Conflation:** Practice and Revision are nested inside `/u/:h/...`. Exploring another user's public profile silently binds the signed-in user's private workspace to that handle (`workspaces(account, h)`), allows saving sessions against another person's history, and lets that person's future Codeforces acceptances trigger session completion prompts.
4. **Fragmented Practice & Cluttered Revision:** Completing any session item auto-enqueues a 24-hour review (even effortless warm-ups), saving from the generator creates an immediately overdue note, failed/hinted attempts have no outcome model, spaced repetition uses a rigid binary `[1, 3, 7, 14, 30]` staircase, and mistake categories are stored passively without analysis or feedback.
5. **Brittle Transient Sync Failures:** After only two inline retries (~6.6s), transient Codeforces 5xx/timeout/limit errors throw `RemoteError`, causing `runJob()` to mark the profile `failed`, delete staged `refresh_rows`, reset `cursor_page` on refreshes, and force manual user retries.

**Training Intelligence V2** resolves all five issues cohesively without new infrastructure, external AI services, or breaking migrations:

- **Product Split:** Cleanly separates **Explore** (`/u/:h/...`, public read-only scouting) from **My Training** (`/training/...`, personal learning hub explicitly bound to one **Active Training Handle**, with zero-loss access to all existing per-handle workspaces).
- **Statistically Calibrated Skill Model:** Introduces an Empirical-Bayes 1-parameter logistic (1PL IRT / Rasch) proficiency model in Codeforces rating units ($\hat{\theta}_t \pm \text{SE}_t$), self-calibrated against the user's own effective proficiency $\hat{\theta}_{\text{user}}$, augmented with continuous recency decay, contest/practice weighting, specificity-weighted multi-tag attribution, graded attempt outcomes, explicit target-band bottleneck detection, and curriculum coverage gaps.
- **Adaptive, Explainable Recommendations:** Redesigns all six modes with topic-calibrated difficulty targets, a transparent 4-tier fallback hierarchy for Weak topics, broadened Speed eligibility, recency/incumbency curves for Retry and Upsolve, structured spoiler-safe payloads, and funnel diagnostics with one-click recovery actions.
- **Closed Learning Loop:** Integrates `Assessment → Recommendation → Practice → Outcome → Reflection → Revision → Adaptation` with selective revision enqueueing, a 4-grade CP-calibrated SM-2 scheduler, recurring mistake analytics, and topic-aware feedback adaptation.
- **Checkpoint-Preserving Sync Recovery:** Distinguishes transient vs permanent upstream errors, preserves `cursor_page` and `refresh_rows`, and performs bounded automatic exponential backoff outside the dedicated database drain session—fully preserving commit `9ed9261`'s advisory lock and zero-idle-polling guarantees.

---

## 2. Evidence-Based Findings from the Existing Code

### 2.1 What Is Already Implemented Well (Preserve Intact)

| Subsystem | Source Evidence | Why to Preserve |
|---|---|---|
| Submission hygiene & calendar accuracy | [`server/analytics.ts`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/analytics.ts#L10-L148), [`src/calendar.ts`](../../src/calendar.ts), [`server/cf.ts`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/cf.ts#L53-L59) | Deduplication by submission ID, canonical problem `key()`, lifetime-first computation before inclusive window filters (`AUD-12`), legacy IANA alias normalization, and strict separation of activity/acceptance/new-solve streaks. |
| Contest forensics | [`server/analytics.ts`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/analytics.ts#L469-L556) | Separates official and virtual runs, clusters ±120s virtual start jitter (`AUD-14`), ignores sentinel `2147483647` timestamps, and tracks practice upsolves transparently. |
| Demand-driven worker & lock fencing | [`server/worker.ts`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/worker.ts#L15-L238), [`server/db.ts`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/db.ts#L84-L99) (commit `9ed9261`) | Dedicated single-connection drain session with `idle_session_timeout = '120s'`, advisory lock `74362` released on drain/cooldown, `loss.abort()` on dropped session, zero idle SQL polling, and single cancellable timer. |
| Rate-limit compliance & admission control | [`server/cf.ts`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/cf.ts#L116-L217), [`server/sync.ts`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/sync.ts#L18-L65) | 2,150 ms serialized request starts, in-flight URL coalescing, strict `Retry-After` preservation (`CooldownError`), persistent `upstream_state.cooldown_until`, 24-job global / 3-job per-IP queue caps. |
| Authentication & workspace security | [`server/auth.ts`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/auth.ts#L52-L431), [`server/github.ts`](../../server/github.ts), [`server/workspace.ts`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/workspace.ts#L1-L125) | PKCE + state/nonce, provider-isolated `identities(issuer, subject)`, session rotation, `Origin` + `x-csrf` checks, `SELECT ... FOR UPDATE` account row lock, optimistic `version` locking, strict Zod schemas, 5 MB account / 1 MB workspace caps, and 6 MB streaming exports. |
| Visual design language | [`src/index.css`](../../src/index.css), [`src/Dashboard.tsx`](../../src/Dashboard.tsx), [`src/components/ui/`](../../src/components/ui) | Crisp technical typography (`Inter Variable` + `JetBrains Mono Variable`), semantic CSS tokens, accessible Radix dialogs/popovers/tooltips, responsive desktop sidebar + mobile sheet. |

### 2.2 Fundamental Flaws Discovered in Source Code

| Area | Code Evidence | Root Cause & Production Impact |
|---|---|---|
| **Skill assessment & Weak topics zero-result bug** | [`server/analytics.ts`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/analytics.ts#L177-L239) & [`L368`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/analytics.ts#L368) | `expected = 1 / (1 + 10 ** ((p.rating - base) / 600))` gives `0.5` at `D = base`, while any practice solve yields `outcome = 0.8` or `1.0` (`+0.3` to `+0.5` residual). Experienced users who solve ~85–95% of practice attempts obtain positive scores on every topic. Line 368 (`if (mode === "Weak topics" && (adjustment ?? 0) > -3) continue;`) then eliminates **100%** of candidates. |
| **Difficulty-band masking** | [`server/analytics.ts`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/analytics.ts#L180-L229) | Residuals are summed flatly across all difficulties. Because the `600` scale gives easy solves (e.g. `D = B - 400`) a residual of `+0.18` to `+0.38`, 12 easy solves completely overwhelm 4 failures at `D = B`, making a bottleneck topic appear `"Above reference"`. |
| **Binary 90-day recency cliff & static baseline** | [`server/analytics.ts`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/analytics.ts#L179-L181) | Weight drops abruptly from `1.0` to `0.65` at 90 days; a 91-day-old solve weighs identically to a 4-year-old solve from a much lower rating. Official (`CONTESTANT`) and untimed `PRACTICE` rows receive identical weights and expected curves. |
| **Uniform multi-tag dilution & single-tag scoring** | [`server/analytics.ts`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/analytics.ts#L181), [`L360-L367`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/analytics.ts#L360-L367) | Dividing weight by `p.tags.length` lets ubiquitous meta-tags (`implementation`, `greedy`, `math`) dilute specialized tags (`dp`, `trees`). In `recommend()`, `sortedTags[0]` scores a problem solely on its single lowest-index tag, ignoring topic-specific difficulty fit. |
| **Rigid Speed mode & contradictory filter silence** | [`server/analytics.ts`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/analytics.ts#L345-L377), [`src/Training.tsx`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/src/Training.tsx#L1005-L1023) | Speed requires `p.tags.includes("implementation")`, excluding classic fast `math`/`greedy`/`constructive`/`binary search` problems. `Retry` + `fresh: true` silently returns `[]`. Empty states show one generic message without funnel counts or mode-specific causes. |
| **Global scalar feedback & stale exposure** | [`server/workspace.ts`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/workspace.ts#L84-L103), [`server/analytics.ts`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/analytics.ts#L379-L383) | `computeFeedback()` outputs one scalar `∈ [-1, 1]` across all topics/modes—struggling on `dp` lowers difficulty for `greedy` and `Speed`. Exposure applies a flat `-65` penalty regardless of age or outcome, and privately marked solves (`Manual`/`Editorial`) are not excluded before CF sync. |
| **Training identity conflation** | [`src/Dashboard.tsx`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/src/Dashboard.tsx#L48-L56), [`L640-L645`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/src/Dashboard.tsx#L640-L645), [`src/Training.tsx`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/src/Training.tsx#L165-L192), [`src/views/Overview.tsx`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/src/views/Overview.tsx#L145-L146), [`src/views/Skills.tsx`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/src/views/Skills.tsx#L185) | `practice` and `revision` are tabs on `/u/:h`. Browsing `/u/tourist` sets `endpoint = "workspace/tourist"`, polls `/api/tourist/acceptances`, generates practice from `tourist`'s submissions, writes a workspace under `(account, "tourist")`, and treats `tourist`'s future ACs as session progress. `accounts.preferred` is only a passive link in [`src/Account.tsx`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/src/Account.tsx#L279-L287). |
| **Revision queue clutter & coarse outcomes** | [`src/Training.tsx`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/src/Training.tsx#L275-L293), [`L655-L706`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/src/Training.tsx#L655-L706), [`L1059-L1063`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/src/Training.tsx#L1059-L1063), [`L1109-L1118`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/src/Training.tsx#L1109-L1118) | `update()` auto-creates a 24h revision note for *every* completed session item (even trivial warm-ups). `+ Save` in `Generator` creates a note with `due: 0` (immediately overdue before any attempt). Session items cannot record `hint`, `stuck`, `skipped`, or editorial use after a Public AC. Spaced repetition resets any lapse to `stage: 0, due: 0` immediately. |
| **Transient upstream failures abort multi-batch syncs** | [`server/cf.ts`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/cf.ts#L176-L194), [`server/sync.ts`](https://github.com/shashank2401/cf-visualizer/blob/9ed926121425450d021a7b96da72b3048e8ee892/server/sync.ts#L213-L228) | After 2 inline retries (~6.6s), transient 5xx/timeouts/CF rate comments throw `RemoteError`. `runJob()` treats all `RemoteError` as terminal: it marks `state='failed'`, runs `DELETE FROM refresh_rows`, resets `cursor_page = 1` on refreshes, clears `queued_by`, and requires manual retry after the 1-minute cooldown. |

### 2.3 Incremental vs Structural Classification

- **Structural changes (essential for coherence):**
  1. Separating **Explore** (`/u/:h/...`) from **My Training** (`/training/...`) with explicit **Active Training Handle** binding.
  2. Replacing the fixed-baseline skill index with the self-calibrated 1PL IRT + target-band skill model.
  3. Adding structured diagnostics, topic-calibrated targets, and fallback tiers to `recommend()`.
  4. Upgrading session outcomes, selective revision enqueueing, CP-calibrated SM-2, and topic-aware feedback.
  5. Adding checkpoint-preserving transient retry state to `cf.ts`, `sync.ts`, and `worker.ts`.
- **Incremental improvements (reuse existing code):**
  - Keep existing `profiles`, `submissions`, `problems`, `ratings`, `accounts`, `identities`, `sessions`, and `workspaces(account, handle)` tables with strictly additive columns/fields.
  - Keep existing visual components (`Card`, `Badge`, `Dialog`, `MetricCard`, `ProblemLink`, `HandleSwitcher`, `ZonePicker`).
  - Keep `analyze()`'s public overview/streak/heatmap/forensic contracts intact while enriching `stats.skills` and adding a dedicated skill-profile summary.

---

## 3. Product Architecture and Navigation

### 3.1 Core Architectural Separation: Explore vs. My Training

The application is split into two distinct, clearly labeled top-level domains sharing one shell, theme, timezone, and account session:

```mermaid
flowchart TB
  Shell["App Shell (Header: Mode Switcher + Handle Search ⌘K + Account + Theme)"]
  Shell --> Explore["Explore (Public · Read-Only · Any CF Handle)"]
  Shell --> Training["My Training (Personal · Bound to Active Training Handle)"]

  Explore --> E1["Overview (/u/:h/overview)"]
  Explore --> E2["Skills (/u/:h/skills)"]
  Explore --> E3["Contests (/u/:h/contests)"]
  Explore --> E4["Submissions (/u/:h/submissions)"]
  Explore --> E5["Compare (/compare/:h/:other)"]

  Training --> T1["Today (/training)"]
  Training --> T2["Practice (/training/practice)"]
  Training --> T3["Revision & Journal (/training/revision)"]
  Training --> T4["Progress & History (/training/progress)"]
```

#### Critical Design Challenge & Resolution

The prompt proposed six conceptual surfaces under **My Training** (personalized practice, active sessions, session history, revision, mistake journal, learning progress). Putting six flat tabs under My Training alongside five under Explore creates 11 sidebar links and crowds mobile navigation. Instead, V2 organizes **My Training** into **4 focused views** covering all six capabilities cleanly:

| View & Route | Responsibilities |
|---|---|
| **Today** (`/training`) | Calm entry dashboard answering *"What should I do right now?"*: Active Training Handle card (with sync status & intentional switcher), **Resume Active Session** card (if any), **Due Revisions** batch card (`N due today`), **Recommended Next Session** quick-launch CTA (with 1-line rationale), and compact 7-day/30-day momentum strip. |
| **Practice** (`/training/practice`) | **Active / Planned Session Runner** (takes primary focus when an open session exists, with per-item outcomes, inline reflection, public AC confirmation banner, and session wrap-up summary) + **Session Builder** (all 6 modes, explicit vs auto constraints, spoiler-safe preview, diagnostics & 1-click empty-state fixes). |
| **Revision & Journal** (`/training/revision`) | Unified spaced-repetition queue and mistake journal (since every revision card *is* a journaled problem). Sub-tabs: `Due now`, `Upcoming`, `Mistake patterns` (recurring mistake × tag analysis with drill CTAs), `Mastered & All`. |
| **Progress & History** (`/training/progress`) | Completed/Abandoned session archive, independent vs editorial solve trend, difficulty progression over time, mistake-category decay, revision retention rate, and topic proficiency deltas. |

### 3.2 Explicit Training Identity Model

CF Intelligence explicitly distinguishes **three independent concepts** everywhere in the UI and data model:

1. **Account Identity (Authenticated via GitHub OAuth or Google OIDC):**
   - Proves ownership of private cloud workspaces (`accounts.id`).
   - Completely independent of Codeforces handles; no Codeforces handle is ever treated as verified proof of identity.
2. **Active Training Handle (`trainingHandle`):**
   - The single, explicitly chosen public Codeforces handle used as the telemetry source for **My Training** (skill diagnostics, solved-problem exclusion, recommendation calibration, and *optional* public AC detection).
   - **Signed-in users:** Persisted in `accounts.preferred` (exposed as `preferred` and `trainingHandle` for compatibility).
   - **Guest users:** Persisted in `localStorage["cf-training-handle"]` (normalized lowercase). Never silently overwritten by browsing `/u/:other`.
   - Always displayed in the My Training header as an explicit identity pill: `Training as: shashank2401 (unverified public handle) · [Switch]`.
3. **Explored Profile Handle (`/u/:h`):**
   - Ephemeral navigation state for scouting any public Codeforces user (`tourist`, a friend, or yourself).
   - Switching handles via `⌘K` (`HandleSwitcher`) **only** changes the explored profile in **Explore**. It never switches `trainingHandle` and never creates a private workspace row.

### 3.3 Intentional Identity Switching & Existing Per-Handle Workspaces

Existing users may already have multiple rows in `workspaces(account, handle)` (e.g., an alt handle or an accidentally created workspace on another handle). V2 preserves **100% of existing data**:

- **Training Identity Switcher Dialog** (opened via `[Switch]` in My Training or Account Settings):
  1. Lists all existing workspaces owned by the account (via new `GET /api/private/workspaces` — handle, last updated, session count, active session badge, due review count, storage size).
  2. Lets the user **Switch Active Training Handle** to any existing workspace in 1 click, or enter a new Codeforces handle (explicit confirmation: *"Your training plans and public AC detection will use `<newHandle>`'s public history. Your previous workspace for `<oldHandle>` stays saved."*).
  3. Allows **deleting an unused workspace** (e.g., cleaning up an accidental workspace created on `tourist` in V1) with explicit confirmation, freeing quota under the 25-handle / 5 MB account cap.
- **Cross-Domain Bridges (Explore → My Training):**
  - On `/u/:h/overview`, `/u/:h/skills`, and `/u/:h/contests`:
    - If `h.toLowerCase() === trainingHandle`: action buttons read `"Practice dp in My Training"` / `"Upsolve in My Training"` and route directly to `/training/practice?topic=dp` or `/training/practice?mode=Upsolve`.
    - If `trainingHandle` is **unset**: action buttons route to `/training/practice?suggest=:h&topic=dp`, where an inline onboarding card asks *"Use `:h` as your training handle?"* with `[Confirm & start]` or `[Enter my own handle]`.
    - If `h.toLowerCase() !== trainingHandle`: action buttons on Skills/Overview read `"Train dp (on myHandle)"` (routing to `/training/practice?topic=dp`, using the user's *own* training handle, never silently copying `:h`'s workspace!). Contest-specific upsolve links on someone else's profile are omitted or clearly labeled `"Compare / scout only"`.
- **Legacy URL Compatibility (`/u/:h/practice`, `/u/:h/revision`):**
  - If `h` matches `trainingHandle`: redirect (`history.replaceState`) to `/training/practice` or `/training/revision` preserving query params (`?topic=`, `?mode=`).
  - If `trainingHandle` is unset: redirect to `/training/practice?suggest=:h&...` (or `/training/revision?suggest=:h`).
  - If `trainingHandle` differs from `h`: render a non-destructive route guard banner on `/training/...`: *"You opened a link for `:h`, while your active training workspace is `myHandle`."* with `[Continue with myHandle]` (primary) and `[Switch training handle to :h]` (secondary).
  - Guest localStorage migration: Keep reading `cf-work:<h>` and legacy `cf-plan:<h>`. On sign-in, the import banner offers importing local guest data for `trainingHandle`, plus an expandable disclosure if local `cf-work:*` data exists for other handles.

### 3.4 First-Time User & Guest UX Flows

- **Landing page (`/`):** Keeps the clean handle search bar (`Explore a profile`) and adds a secondary quick entry:
  - If `trainingHandle` is set (guest or signed-in): a prominent `"Open My Training (handle)"` pill button in the top bar and hero footer.
  - If signed-in without `trainingHandle`: post-login onboarding modal prompts once for `"Your Codeforces handle (for My Training)"` + timezone, clarifying `"Optional and unverified — used only to personalize your private practice."`
- **Desktop & Mobile Navigation:**
  - **Desktop sidebar (`240px`, unchanged width/tokens):** Two cleanly separated sections with subtle `10px` uppercase mono headers:
    - `EXPLORE` (shows compact explored-profile card + 5 links: Overview, Skills, Contests, Submissions, Compare).
    - `MY TRAINING` (shows compact active-training-handle badge + 4 links: Today, Practice, Revision [with due-count badge], Progress).
  - **Mobile header:** Compact top segmented toggle `[Explore | My Training]` above the existing single-row horizontal section tab bar (4–5 items max, zero crowding).

---

## 4. Mathematical Skill Assessment Model

### 4.1 Design Goals & Honest Epistemic Boundaries

Public Codeforces submission data (`user.status` + `user.info`) observes problem identity, difficulty $D_p$, tags $T_p$, participant type (`CONTESTANT`, `VIRTUAL`, `PRACTICE`, `OUT_OF_COMPETITION`), timestamps, and verdicts. It does **not** observe thinking time, editorial usage, external collaboration, or hidden gym/private submissions. Therefore, the model MUST:

1. Produce **interpretable rating-scale estimates with explicit uncertainty** ($\hat{\theta}_t \pm \text{SE}_t$) rather than falsely precise percentages or opaque arbitrary points.
2. Separate **relative weaknesses** (topics lagging behind *this user's* own proficiency $\hat{\theta}_{\text{user}}$) from **absolute weaknesses** (topics below profile anchor $B$) and **target-band bottlenecks** (failures concentrated near $B$).
3. Never treat unattempted or sparse topics as proven weaknesses—classify them explicitly as **Low evidence** or **Coverage gap**.
4. Run deterministically in $O(n \log n + m)$ time and $O(n)$ memory (under 15 ms for 20,000 submissions on Render Free).

### 4.2 Observation Extraction & Data Hygiene

Given deduplicated submissions sorted by `(creationTimeSeconds ASC, id ASC)`, grouped by `key(problem)` (preserving all `AUD-12` lifetime-first window rules):

- Let $\mathcal{P}$ be the set of distinct **rated** problems ($D_p \in [800, 3500]$) with at least one judged submission (`verdict && verdict !== "TESTING"`) inside the active window whose lifetime first `OK` did not occur strictly before `since`.
- Exclude problems with $|T_p| = 0$ from topic-specific estimates (they still contribute to global proficiency $\hat{\theta}_{\text{user}}$).
- For each $p \in \mathcal{P}$, define:
  - **Reference timestamp** $t_p$: timestamp of the first `OK` in the window if solved, otherwise timestamp of the latest judged submission in the window.
  - **Age in days:** $\Delta_p = \max(0, (t_{\text{now}} - t_p) / 86400)$.
  - **Attempt count through first OK:** $a_p$ = number of judged lifetime submissions on $p$ up to and including its first `OK` (undefined if unsolved).
  - **Context $c_p$:** `"official"` if the earliest judged lifetime submission on $p$ has `participantType === "CONTESTANT"`; `"virtual"` if `"VIRTUAL"` or `"OUT_OF_COMPETITION"`; otherwise `"practice"`.
  - **Upsolved flag:** $u_p = 1$ iff $c_p = \text{"official"}$, no `CONTESTANT` submission on $p$ is `OK`, and a later `PRACTICE` submission in the window is `OK`.

### 4.3 Graded Outcome, Recency Decay, Context Weight, and Multi-Tag Attribution

#### A. Graded Outcome $y_p \in [0, 1]$

$$
y_p = \begin{cases}
0.00 & \text{if } p \text{ has no OK in window (unsolved)} \\
0.55 & \text{if } u_p = 1 \text{ (failed in official contest, upsolved in practice)} \\
1.00 & \text{if solved in-context and } a_p = 1 \text{ (first-try AC)} \\
0.85 & \text{if solved in-context and } a_p = 2 \\
0.72 & \text{if solved in-context and } a_p \in \{3, 4\} \\
0.60 & \text{if solved in-context and } a_p \ge 5
\end{cases}
$$

*Justification:* Captures first-attempt precision vs multi-attempt debugging friction and distinguishes timed contest failure + later upsolve (`0.55`) from a clean contest solve (`0.85–1.00`) or clean practice solve, using strictly observable verdict history.

#### B. Smooth Exponential Recency Weight $w_{\text{rec}}(p)$

$$
w_{\text{rec}}(p) = w_{\min} + (1 - w_{\min}) \cdot 2^{-\Delta_p / H}, \quad w_{\min} = 0.20, \; H = 120\text{ days}
$$

| Age $\Delta_p$ | 0 d | 30 d | 90 d | 120 d | 180 d | 365 d | 730 d |
|---|---|---|---|---|---|---|---|
| $w_{\text{rec}}(p)$ | `1.00` | `0.87` | `0.68` | `0.60` | `0.48` | `0.30` | `0.21` |

*Justification:* Eliminates V1's arbitrary cliff at day 90, gives recent 4-month performance primary influence, and retains a 0.20 long-term floor so users with older or seasonal histories keep usable signal rather than collapsing to empty diagnostics.

#### C. Context Weight $w_{\text{ctx}}(p)$

$$
w_{\text{ctx}}(p) = \begin{cases}
1.25 & c_p = \text{"official"} \\
1.05 & c_p = \text{"virtual"} \\
0.85 & c_p = \text{"practice"}
\end{cases}
$$

*Justification:* Official contests are timed, unassisted, and spoiler-free (~1.47× higher diagnostic fidelity than practice), while keeping practice evidence substantial (`0.85`) for users who primarily practice.

#### D. Specificity-Weighted Multi-Tag Attribution $w_{\text{tag}}(p, t)$

Define the set of broad structural tags that frequently co-occur with specialized techniques:
$$G = \{\text{"implementation"}, \text{"greedy"}, \text{"math"}, \text{"brute force"}, \text{"constructive algorithms"}, \text{"sortings"}\}$$

For problem $p$ with tag set $T_p$ ($|T_p| \ge 1$) and tag $t \in T_p$:
$$
\alpha(t, T_p) = \begin{cases}
0.55 & \text{if } t \in G \text{ and } T_p \not\subseteq G \\
1.00 & \text{otherwise}
\end{cases}, \qquad
w_{\text{tag}}(p, t) = \frac{\alpha(t, T_p)}{\sum_{u \in T_p} \alpha(u, T_p)}
$$

*Properties:* Strictly conserves total mass ($\sum_{t \in T_p} w_{\text{tag}}(p, t) = 1.0$), preventing artificial sample-size inflation on 5-tag problems, while giving a specialized tag like `dp` in `["dp", "greedy", "implementation"]` `47.6%` of the weight instead of uniform `33.3%`. When all tags are broad (e.g., `["greedy", "math"]`), each receives equal weight `50%`.

#### E. Combined Observation Weights

- Problem weight (for global user proficiency): $w_p = w_{\text{rec}}(p) \cdot w_{\text{ctx}}(p)$.
- Topic-problem weight: $w_{p,t} = w_p \cdot w_{\text{tag}}(p, t)$.
- Total effective evidence for topic $t$: $W_t = \sum_{p: t \in T_p} w_{p,t}$.

### 4.4 Anchor Rating $B$ and Empirical-Bayes 1PL IRT Proficiency Model

#### Step 1: Anchor Rating $B$

Let $D_{65}$ be the recency-weighted 65th percentile of solved problem difficulties (using $w_{\text{rec}}(p)$ over solved rated problems in $\mathcal{P}$; fallback to `1000` if fewer than 3 rated solves exist). Let $R_{\text{cf}}$ be the user's current official Codeforces rating (`info.rating`).
$$
B = \begin{cases}
\text{round}(0.65 \cdot R_{\text{cf}} + 0.35 \cdot D_{65}) & \text{if } R_{\text{cf}} \text{ exists and rated solves} \ge 3 \\
R_{\text{cf}} & \text{if } R_{\text{cf}} \text{ exists and rated solves} < 3 \\
D_{65} & \text{if unrated and rated solves} \ge 3 \\
1000 & \text{otherwise}
\end{cases}
$$

#### Step 2: Logistic Probability Curve (Standard Elo/CF Scale $s = 400$)

$$
E(D; \theta) = \frac{1}{1 + 10^{(D - \theta) / 400}}, \qquad \gamma = \frac{\ln 10}{400} \approx 0.00575646
$$

*Why $s = 400$ instead of V1's $s = 600$?* Codeforces problem ratings are calibrated on an Elo 400-point logistic scale (a 400-point gap corresponds to ~91% vs ~9% expected solve rate). Using $s = 400$ sharply reduces difficulty-band masking: an easy solve 500 points below $\theta$ has $E = 0.947$ (residual $+0.053$), whereas a failure at $\theta$ has residual $-0.500$ (~9.4× stronger signal per problem).

#### Step 3: Self-Calibrated User Proficiency $\hat{\theta}_{\text{user}}$

Solve for the unique root $\hat{\theta}_{\text{user}} \in [400, 3800]$ of the regularized score equation (MAP estimate under a 4-pseudo-observation conjugate logistic prior centered at $B$, i.e. $k_0 = 4.0$):
$$
S_{\text{user}}(\theta) = \sum_{p \in \mathcal{P}} w_p \left( y_p - E(D_p; \theta) \right) + k_0 \left( 0.5 - E(B; \theta) \right) = 0
$$
Because $S_{\text{user}}'(\theta) < 0$ strictly everywhere, 50 iterations of bisection on $[400, 3800]$ converge deterministically to $< 10^{-11}$ rating points (zero risk of Newton divergence, $< 0.2\text{ ms}$ for 2,000 problems).

*Interpretation:* $\hat{\theta}_{\text{user}}$ is the difficulty rating at which *this user* achieves an expected graded outcome of `0.50`. It automatically absorbs individual practice-vs-contest self-selection bias.

#### Step 4: Topic-Specific Proficiency $\hat{\theta}_t$ and Uncertainty $\text{SE}_t$

For each observed topic $t$, solve the Empirical-Bayes regularized score equation shrunk toward the user's own global proficiency $\hat{\theta}_{\text{user}}$ with prior strength $k_t = 4.0$:
$$
S_t(\theta_t) = \sum_{p: t \in T_p} w_{p,t} \left( y_p - E(D_p; \theta_t) \right) + k_t \left( 0.5 - E(\hat{\theta}_{\text{user}}; \theta_t) \right) = 0
$$

Compute observed Fisher information $I_t$ and posterior standard error $\text{SE}_t$ (in rating points):
$$
I_t = \gamma^2 \left[ \sum_{p: t \in T_p} w_{p,t} \, E(D_p; \hat{\theta}_t)\bigl(1 - E(D_p; \hat{\theta}_t)\bigr) + k_t \, E(\hat{\theta}_{\text{user}}; \hat{\theta}_t)\bigl(1 - E(\hat{\theta}_{\text{user}}; \hat{\theta}_t)\bigr) \right]
$$
$$
\text{SE}_t = \frac{1}{\sqrt{I_t}}
$$

Derived diagnostic quantities per topic $t$:
- **Relative proficiency gap:** $\Delta_t = \hat{\theta}_t - \hat{\theta}_{\text{user}}$ (rating points above/below *this user's own baseline*).
- **Absolute rating gap:** $\Delta_t^{\text{abs}} = \hat{\theta}_t - B$ (rating points above/below profile anchor $B$).
- **Standardized relative effect size:** $z_t = \Delta_t / \text{SE}_t$.

### 4.5 Explicit Target-Band Bottleneck, Trend, Contest Gap, and Coverage Gaps

To guarantee that difficulty-specific blind spots are surfaced explicitly even when lower-band solves exist:

1. **200-Point Difficulty Bands:** Partition each topic's rated attempts into bands `[800–999], [1000–1199], ..., [3400+]` recording `{ n, wins, firstTry, meanOutcome }`.
2. **Target-Zone Residual ($g_t^{\text{zone}}$):** Restrict to problems in $Z = [B - 200, B + 300]$:
   $$
   W_t^{\text{zone}} = \sum_{p \in Z, \, t \in T_p} w_{p,t}, \qquad
   g_t^{\text{zone}} = \frac{W_t^{\text{zone}}}{W_t^{\text{zone}} + 2.5} \cdot \left( \frac{\sum_{p \in Z} w_{p,t} y_p}{W_t^{\text{zone}}} - \frac{\sum_{p \in Z} w_{p,t} E(D_p; \hat{\theta}_{\text{user}})}{W_t^{\text{zone}}} \right)
   $$
   Flag **`Target-band bottleneck`** when $W_t^{\text{zone}} \ge 2.0$ and $g_t^{\text{zone}} \le -0.12$.
3. **Recency & Staleness:** Track `lastAttemptDays` and $W_{t,90\text{d}}$. Flag **`Stale`** if $W_t \ge 3.0$ and (`lastAttemptDays > 90` or $W_{t,90\text{d}} / W_t < 0.25$).
4. **Progress Over Time (Trend):** When both recent ($\Delta_p \le 90\text{d}$) and earlier ($\Delta_p > 90\text{d}$) subsets for topic $t$ have $W \ge 2.0$, compute shrunk mean residual against $\hat{\theta}_{\text{user}}$ in each window. Flag **`Improving`** if $\text{recent} - \text{earlier} \ge +0.10$, **`Declining`** if $\le -0.10$, else **`Steady`**.
5. **Contest vs Practice Gap:** When $n_{t,\text{official}} \ge 3$ and $n_{t,\text{practice}} \ge 3$, compare official vs practice mean difficulty-adjusted residuals; flag **`Contest gap`** if $\bar{r}_{t,\text{official}} - \bar{r}_{t,\text{practice}} \le -0.18$.
6. **Curriculum Coverage Gaps (Never Mislabeled as Weaknesses):**
   Define a transparent, static core-topic relevance map by anchor tier $B$:
   - **$B < 1200$ (Beginner):** `implementation`, `math`, `greedy`, `brute force`, `strings`, `sortings`
   - **$1200 \le B < 1600$ (Pupil / Specialist):** Beginner + `binary search`, `two pointers`, `constructive algorithms`, `number theory`, `dfs and similar`, `dp`, `data structures`, `bitmasks`
   - **$1600 \le B < 2000$ (Expert / CM):** Specialist + `graphs`, `trees`, `shortest paths`, `dsu`, `combinatorics`, `divide and conquer`, `probabilities`, `games`
   - **$B \ge 2000$ (Master+):** CM + `geometry`, `flows`, `string suffix structures`, `matrices`, `fft`, `interactive`

   Any curriculum topic for the user's tier with $W_t < 3.0$ (or $n_t < 4$) is surfaced in a dedicated **Coverage gaps (insufficient evidence)** category—**never** claimed to be a proven weakness.

### 4.6 Topic Confidence & Classification Rules

| Confidence Tier | Condition |
|---|---|
| `High` | $W_t \ge 8.0$ and $n_t \ge 10$ and $\text{SE}_t \le 115$ |
| `Moderate` | $W_t \ge 3.0$ and $n_t \ge 4$ (and not High) |
| `Low` | $0 < W_t < 3.0$ or $n_t < 4$ |
| `Unseen` | $n_t = 0$ |

Mutually exclusive topic status (evaluated top-to-bottom):

| Status | Exact Condition | Meaning to User |
|---|---|---|
| **`Priority weakness`** | Confidence $\ge$ `Moderate` AND ($\Delta_t^{\text{abs}} \le -100$ OR ($\Delta_t \le -100$ AND $z_t \le -1.0$) OR ($W_t^{\text{zone}} \ge 2.0$ AND $g_t^{\text{zone}} \le -0.15$)) | Clear deficit below official rating, strong relative deficit, or bottleneck in target difficulty band. |
| **`Relative weakness`** | Confidence $\ge$ `Moderate` AND not Priority AND ($\Delta_t \le -45$ OR ($W_t^{\text{zone}} \ge 2.0$ AND $g_t^{\text{zone}} \le -0.08$) OR topic is in bottom 25% of user's $\ge$Moderate topics with $\Delta_t < 0$) | Lags behind your strongest topics even if solve rate is solid overall. |
| **`Strength`** | Confidence $\ge$ `Moderate` AND $\Delta_t \ge +75$ AND $z_t \ge +0.8$ AND (no target-zone gap $g_t^{\text{zone}} \le -0.08$) | Consistently outperforms your baseline across relevant difficulties. |
| **`On track`** | Confidence $\ge$ `Moderate` AND none of the above | Balanced performance near your personal curve. |
| **`Coverage gap`** | Confidence $\in \{\text{Low}, \text{Unseen}\}$ AND topic is in the user's rating-band curriculum | Insufficient evidence for a core topic at your level—diagnostic target, **not** a proven weakness. |
| **`Low evidence`** | Confidence $=$ `Low` AND not in current rating-band curriculum | Too few weighted attempts to estimate reliably. |

### 4.7 Worked Numerical Examples (Verified Arithmetically)

#### Example A: Experienced 1700 Expert with Difficulty-Band Masking in `dp`
- Profile: `rating = 1700`, `B = 1700`.
- Observations:
  - `greedy`: 12 solves at 1500–1800 ($y=0.92, w=0.85$), 6 solves at 1700–1900 ($y=0.85, w=1.0$), 1 official miss at 1900 ($y=0, w=1.25$).
  - `dp`: 12 older/easy solves at 1300–1400 ($y=1.0, w=0.50$) + 4 recent failures at 1700–1800 ($y=0.0, w=1.0$).
  - `trees`: 6 solves at 1400–1600 ($y=0.85, w=0.85$) + 3 misses at 1600–1700 ($y=0.0, w=1.0$).
  - `flows`: 2 attempts at 1900 (1 solve $y=0.85$, 1 miss $y=0.0$, $w=0.85$ each; $W = 1.70$).
- **V1 Result:** `dp` scores **`+3` ("Above reference")**—easy 1300–1400 solves completely mask the 0/4 wall at 1700–1800!
- **V2 Result:**
  - Global self-calibrated proficiency: $\hat{\theta}_{\text{user}} = 1791 \pm 62$.
  - `greedy`: $\hat{\theta} = 1963 \pm 92$, $\Delta = +172$, $z = +1.87$ → **`Strength`**.
  - `dp`: $\hat{\theta} = 1667 \pm 109$, $\Delta = -124$, $z = -1.14$, target-zone `[1500, 2000]` observed `0.00` vs expected `0.558` ($W^{\text{zone}} = 4.0$, $g^{\text{zone}} = -0.343$) → **`Priority weakness` + `Target-band bottleneck`**.
  - `trees`: $\hat{\theta} = 1649 \pm 107$, $\Delta = -142$, $z = -1.33$ → **`Priority weakness`**.
  - `flows`: $W = 1.70 < 3.0$, $\hat{\theta} = 1807 \pm 147$ → **`Low evidence`** (honestly withheld from weakness/strength claims).

#### Example B: 1900 Candidate Master with Zero Absolute Weaknesses (Reproducing Production Bug 2.A)
- Profile: `rating = 1900`, `B = 1900`, high practice conversion across 3 topics:
  - `data structures`: 19/20 solved at 1800–2100 ($y=0.92$, 1 miss; $w=0.85$).
  - `graphs`: 13/15 solved at 1800–2000 ($y=0.85$, 2 misses; $w=0.85$).
  - `combinatorics`: 9/12 solved at 1700–1900 ($y=0.72$, 3 misses; $w=0.85$).
- **V1 Result:** `data structures = +35`, `graphs = +13`, `combinatorics = 0`. Zero topics meet `score <= -3` → **Weak topics returns 0 problems**.
- **V2 Result:**
  - $\hat{\theta}_{\text{user}} = 2076 \pm 61$.
  - `data structures`: $\hat{\theta} = 2239 \pm 98$, $\Delta = +163$, $z = +1.66$ → **`Strength`**.
  - `graphs`: $\hat{\theta} = 2084 \pm 94$, $\Delta = +8$, $z = +0.09$ → **`On track`**.
  - `combinatorics`: $\hat{\theta} = 1899 \pm 100$, $\Delta = -177$, $\Delta^{\text{abs}} = -1$, $z = -1.77$ → **`Priority weakness`** (strong relative deficit!). Weak topics immediately recommends `combinatorics` around `1900–2000`.

#### Example C: Unrated Beginner with Sparse History (6 Attempts)
- Profile: Unrated, 5 solves at 800–900, 1 miss at 1000 (`implementation`: 4 attempts, $W = 3.40$; `math`: 2 attempts, $W = 1.70$).
- Anchor: $D_{65} = 900 \implies B = 900$.
- **V2 Result:**
  - $\hat{\theta}_{\text{user}} = 988 \pm 122$.
  - `implementation`: $\hat{\theta} = 996 \pm 132$, $\Delta = +8$ → **`On track`** (Moderate confidence).
  - `math`: $W = 1.70 < 3.0$ → **`Coverage gap`** (insufficient evidence).
  - `greedy`, `strings`, `sortings`, `brute force`: $n = 0$ → **`Coverage gap`**.
  - Weak topics enters Tier 3 (`Coverage gap` diagnostic) and builds an 800–1000 diagnostic set—never falsely claiming the user is "weak" in `greedy`.

---

## 5. Detailed Recommendation Algorithms and Pseudocode

### 5.1 Explicit Constraints vs. Automatic Preferences

Every recommendation request separates **Hard User Constraints** from **Automatic Preferences**:

- **Hard User Constraints (NEVER silently violated):**
  1. `customRange`: When `options.min > 0` or `options.max < 5000`, every recommended problem MUST have numeric `p.rating` satisfying `options.min <= p.rating <= options.max`.
  2. `options.topic`: When non-empty, every recommended problem MUST include `options.topic` in `p.tags`.
  3. `options.fresh === true`: Exclude any problem with $\ge 1$ public submission OR in `feedbackProfile.solvedKeys` OR in `feedbackProfile.stuckKeys`.
  4. **Global safety & validity exclusions:** Require valid `contestId ∈ [1, 99999]`, `index` matching `/^[A-Za-z0-9]{1,10}$/`, no `*special` tag, no public `OK` or `TESTING`/pending submission, and not in `feedbackProfile.solvedKeys` (unless explicitly revisiting in Revision, which is separate from Practice generation).
  5. **Time & slot budget:** `slotCount = Math.min(options.count, Math.max(1, Math.floor(options.minutes / slotMinutes)))`, where `slotMinutes = mode === "Speed" ? 10 : 20`.
- **Automatic Preferences (gracefully relaxable through documented fallback tiers):**
  - Mode-specific topic targeting (e.g., Weak topics Tier 1 → Tier 2 → Tier 3 → Tier 4).
  - Default difficulty distance window (`±300` expanding to `±500` when pool is sparse and `!customRange`).
  - Speed tag preference (clean speed tags → general non-heavy tags).
  - Upsolve official-only preference (official misses → virtual misses).
  - Exposure avoidance and tag diversity penalties.

### 5.2 Calibration of Base Reference Difficulty $R_{\text{ref}}$ and Topic Aim $\text{aim}_t$

```text
// 1. Anchor & Effective Reference
R_base = skillModel.anchorB
// Blend anchor with self-calibrated proficiency (capped ±150 from B so high practice solve rate doesn't overshoot unfairly)
theta_clamped = clamp(skillModel.userTheta, R_base - 150, R_base + 150)
R_core = 0.65 * R_base + 0.35 * theta_clamped

// 2. Recent conversion drift (last 90d judged rated starts >= 10, solve rate < 45%)
drift = (recentStarts >= 10 && recentSolveRate < 0.45) ? -100 : 0

// 3. Explicit goal pull (optional options.target > 0)
goalPull = options.target > 0 ? clamp((options.target - R_core) * 0.25, -100, 100) : 0

// 4. Global feedback adjustment (from feedbackProfile.global ∈ [-1, 1])
fbGlobal = roundToNearest(feedbackProfile.global * 120, 10)

// 5. Mode base shift
modeShift = (mode == "Progression") ? +200 : (mode == "Speed") ? -200 : 0

R_ref = max(800, round100(R_core + goalPull + drift + fbGlobal + modeShift))
if (customRange) R_ref = clamp(R_ref, max(800, options.min), options.max)
```

For **topic-calibrated difficulty** (used in **Weak topics** and explicit `options.topic` drills):
```text
function topicAim(tag, R_ref, skill, fbByTag, customRange, options):
  // If we have Moderate+ evidence on `tag`, anchor around topic proficiency + 50 (productive challenge)
  if (skill && skill.confidence in ["High", "Moderate"]):
    baseTopic = skill.targetBandBottleneck
      ? round100(skillModel.anchorB)                 // hit the exact bottleneck band
      : round100(clamp(skill.theta + 50, R_ref - 300, R_ref + 100))
  else:
    baseTopic = R_ref                                // insufficient evidence -> probe at user's reference
  tagFb = clamp(fbByTag[tag] ?? 0, -1, 1) * 100      // topic-specific feedback shift (±100)
  aim = max(800, round100(baseTopic + tagFb))
  return customRange ? clamp(aim, max(800, options.min), options.max) : aim
```

### 5.3 Mode-by-Mode Specification (All Six Modes)

| Mode | Learning Objective | Candidate Eligibility | Difficulty Selection | Ranking Highlights | Fallback Hierarchy |
|---|---|---|---|---|---|
| **1. Balanced** | Well-rounded set combining warm-up, targeted growth, consolidation, and stretch. | All globally eligible unsolved problems. | Staged around $R_{\text{ref}}$: $k=1 \to [0]$; $k=2 \to [0, +100]$; $k=3 \to [-100, 0, +200]$; $k \ge 4 \to \text{linspace}(-100, +200, k)$ rounded to 100s (`Warm-up`, `Consolidate`, `Stretch`, `Challenge`). | Difficulty fit + moderate weakness bonus (Priority `+18`, Relative `+10`, Coverage gap `+6`) + mistake-tag relevance (`+5`) + exposure decay + primary & secondary tag diversity. | Window `±300` → `±500` (if `!customRange`). |
| **2. Weak topics** | Strengthen highest-leverage gaps at topic-appropriate difficulty; diagnose blind spots when no absolute weakness exists. | Must contain at least one tag in the active fallback tier (or `options.topic` if explicitly set). | **Topic-calibrated** via `topicAim(primaryWeakTag)`! For $k \ge 3$, gentle progression `[-100, 0, +100]` around each chosen topic's `topicAim` (clamped to `[min, max]`). | Strongest topic-need score (`Priority`: `35 + min(25, -Δ/10) + (bottleneck ? 15 : 0)`, `Relative`: `20 + min(15, -Δ/10)`, `Coverage/Stale`: `12`) + topic-difficulty fit + diversity across distinct weak tags (avoid picking 4 of the exact same tag when ≥2 weak topics exist). | **Tier 1:** `Priority weakness` tags.<br>**Tier 2:** `Relative weakness` tags (bottom rated topics of user).<br>**Tier 3:** `Coverage gap` + `Stale` tags.<br>**Tier 4:** Core curriculum diagnostic near $B$.<br>Each slot records its exact tier and honest label. |
| **3. Progression** | Push problem-solving ceiling above comfort zone without compounding unfamiliar prerequisite topics. | Globally eligible unsolved problems; prefers `On track` or `Strength` topics (Tier 1) so difficulty is the primary stretch variable. | Anchored at $R_{\text{ref}}$ (already `+200`), staged `Consolidate (-100) → Stretch (0) → Challenge (+100) → Push (+200)` for $k \ge 3$. | Difficulty fit + preference for fresh/low-failure problems (`-8` if $\ge 4$ prior failed attempts) + tag diversity + exposure decay. | **Tier 1:** `On track` / `Strength` topics.<br>**Tier 2:** All eligible topics (if Tier 1 insufficient).<br>Window `±300` → `±500`. |
| **4. Speed** | Build fast, bug-free Div2 A/B/C execution and implementation fluency (10 min/slot). | **Tier 1:** Contains ≥1 Speed-eligible tag (`implementation`, `greedy`, `math`, `constructive algorithms`, `brute force`, `sortings`, `strings`, `two pointers`, `binary search`) AND contains **no** Heavy tag (`flows`, `geometry`, `fft`, `2-sat`, `chinese remainder theorem`, `matrices`, `string suffix structures`) unless explicitly requested in `options.topic`. | Flat or gentle ramp around $R_{\text{ref}}$ (`R_core - 200`, floored at 800): `[−100, 0, 0, +100]` for $k \ge 4$, `0` otherwise. | Difficulty fit + clean-index bonus (`+6` for `A/B/C/A1/B1/C1`) + bonus (`+5`) if user has recent `Implementation bug` / `Edge case` / `Time management` mistakes + tag diversity. | **Tier 1:** Speed-eligible & non-heavy.<br>**Tier 2:** Any non-heavy tag within window.<br>**Tier 3:** All eligible tags within window. |
| **5. Retry** | Convert unresolved attempts into solves after productive incubation. | Publicly attempted (`history.length > 0`) with no OK, **OR** key present in `feedbackProfile.stuckKeys` (private session stuck items). Contradicts `options.fresh === true` (returns immediate structured diagnostic). | Relaxes `±300` cutoff (when `!customRange`), still prefers items near `[R_core - 200, R_core + 250]`. | **Incubation recency curve:** tried `< 1d`: `-12` (too fresh); `2–45d`: `+18` (sweet spot); `46–180d`: `+8`; `> 180d`: `0`. Attempt sweet spot: `1–3` tries `+10`, `4–6` tries `+4`, `7+` tries `-6`. `stuckKeys` bonus `+14`. Difficulty proximity penalty `-abs(D - R_core) / 15`. | No silent drop of `attempted` requirement; if 0 items, returns `bottleneck: "no_attempted_unsolved"` + 1-click `"Switch to Balanced"`. |
| **6. Upsolve** | Close missed contest problems using the "+1 upsolve" principle. | **Tier 1:** Unsolved problems with ≥1 `CONTESTANT` submission.<br>**Tier 2 (fallback):** Unsolved problems with ≥1 `VIRTUAL` submission (clearly labeled `"Virtual contest upsolve"`). | Relaxes `±300` cutoff (when `!customRange`). Prefers smallest positive gap $D_p \in [R_{\text{core}} - 100, R_{\text{core}} + 300]$ (the exact next problem missed in a contest). | **Contest recency:** `≤ 14d`: `+30`, `15–60d`: `+18`, `61–180d`: `+8`, `> 180d`: `0`. **"+1 solvability" score:** peaks when `D - R_core ∈ [0, +200]` (`+15`), decays gently for far-above (`D > R_core + 400`: `-20`) or far-below (`D < R_core - 300`: `-10`). | **Tier 1:** Official contest misses.<br>**Tier 2:** Virtual contest misses.<br>If still 0: `bottleneck: "no_official_misses"` + 1-click `"Try Retry"` / `"Switch to Balanced"`. |

### 5.4 Exposure Decay, Multi-Tag Diversity, and Complete Pseudocode

#### Exposure Decay Penalty
Instead of V1's flat `-65` across the first 200 session slots, compute a smooth age-aware exposure penalty from `feedbackProfile.recentExposure` (fallback to flat `-65` for legacy `exposure: string[]` callers):
$$
\text{pen}_{\text{exp}}(p) = \begin{cases}
-90 & \text{if } p \text{ is in an Active or Planned session right now} \\
-70 & \text{if seen } < 7\text{ days ago (not stuck)} \\
-40 & \text{if seen } 7\text{–}30\text{ days ago} \\
-15 & \text{if seen } 31\text{–}90\text{ days ago} \\
0 & \text{otherwise (or if mode is Retry and outcome was attempted\_stuck)}
\end{cases}
$$

#### Multi-Tag Diversity Penalty
Track counts `primaryUsed[tag]` and `anyTagUsed[tag]` across already-selected slots in the current session:
$$
\text{pen}_{\text{div}}(p) = -16 \cdot \text{primaryUsed}[\text{primaryTag}(p)] - 5 \cdot \sum_{t \in T_p \setminus \{\text{primaryTag}(p), \text{options.topic}\}} \text{anyTagUsed}[t]
$$
*(When `options.topic` is explicitly set, `options.topic` is excluded from diversity penalties so pure single-tag problems in that topic are never penalized, preserving `AUD-10`.)*

#### Core Generator Pseudocode (`recommendV2`)

```ts
function recommendV2(rows, catalog, rating, mode, now, options, feedbackProfile): RecommendResponse {
  const skillModel = assessSkills(rows, rating, now);
  const attempts = groupDeduplicated(rows);
  const solvedPrivate = new Set(feedbackProfile.solvedKeys ?? []);
  const stuckPrivate = new Set(feedbackProfile.stuckKeys ?? []);

  // 0. Contradiction check (explicit user constraints)
  if ((mode === "Retry" || mode === "Upsolve") && options.fresh) {
    return emptyResponse(catalog.length, R_ref, "conflict_fresh_retry", [
      { label: "Turn off Fresh only", patch: { fresh: false } },
      { label: "Switch to Balanced", patch: { mode: "Balanced" } },
    ]);
  }

  // 1. Build deduplicated pool (observed + catalog) with funnel counters
  const pool = mergeUniqueProblems(rows, catalog);
  const funnel = {
    poolSize: pool.size,
    afterSolvedExclusion: 0,
    afterExplicitConstraints: 0,
    afterModeEligibility: 0,
    afterDifficultyWindow: 0,
  };

  const baseEligible = [];
  for (const [id, p] of pool) {
    if (!isValidPublicProblem(p)) continue; // contestId 1..99999, safe index, no *special
    const hist = attempts.get(id) ?? [];
    if (hasPublicOkOrTesting(hist) || solvedPrivate.has(id)) continue;
    funnel.afterSolvedExclusion++;

    // Explicit user hard constraints — NEVER relaxed
    const everAttempted = hist.length > 0 || stuckPrivate.has(id);
    if (options.fresh && everAttempted) continue;
    if (options.topic && !p.tags.includes(options.topic)) continue;
    if (customRange && (!p.rating || p.rating < options.min || p.rating > options.max)) continue;
    funnel.afterExplicitConstraints++;

    baseEligible.push({ id, p, hist, stuck: stuckPrivate.has(id) });
  }

  // 2. Mode-specific tiering & fallback selection
  const slotCount = computeSlotCount(options, mode);
  const selected = [];
  const selectedIds = new Set<string>();
  const primaryUsed = new Map<string, number>();
  const anyTagUsed = new Map<string, number>();
  let highestFallbackTierUsed = 1;
  let fallbackReason: string | null = null;

  const tiers = buildModeTiers(mode, skillModel, options, customRange);
  for (const tier of tiers) {
    if (selected.length >= slotCount) break;
    const tierCandidates = baseEligible.filter(c => !selectedIds.has(c.id) && tier.accepts(c));
    if (tier.tier === 1) funnel.afterModeEligibility = tierCandidates.length;

    const windowed = tierCandidates.filter(c => tier.inDifficultyWindow(c, R_ref, customRange));
    if (tier.tier === 1) funnel.afterDifficultyWindow = windowed.length;

    while (selected.length < slotCount && windowed.length > 0) {
      const slotIndex = selected.length;
      const { role, slotDelta } = slotSpec(mode, slotIndex, slotCount);
      let bestIdx = -1, bestScore = -Infinity, bestAim = R_ref, bestMeta = null;

      for (let j = 0; j < windowed.length; j++) {
        const c = windowed[j];
        const primaryTag = choosePrimaryTag(c.p, mode, options.topic, skillModel, tier);
        const aim = computeSlotAim(mode, primaryTag, R_ref, slotDelta, skillModel, feedbackProfile, customRange, options);
        const score = scoreCandidate(c, primaryTag, aim, mode, tier, skillModel, feedbackProfile, primaryUsed, anyTagUsed, now);
        if (score > bestScore || (score === bestScore && c.id < windowed[bestIdx].id)) {
          bestIdx = j; bestScore = score; bestAim = aim; bestMeta = { primaryTag };
        }
      }

      if (bestIdx < 0) break;
      const [winner] = windowed.splice(bestIdx, 1);
      selectedIds.add(winner.id);
      incrementMap(primaryUsed, bestMeta.primaryTag);
      for (const t of winner.p.tags) incrementMap(anyTagUsed, t);
      if (tier.tier > highestFallbackTierUsed) {
        highestFallbackTierUsed = tier.tier;
        fallbackReason = tier.reason;
      }
      selected.push(formatSpoilerSafeItem(winner, role, bestAim, bestScore, bestMeta.primaryTag, tier, skillModel));
    }
  }

  // 3. Diagnose exact bottleneck if empty or partial
  const diagnostics = buildDiagnostics(funnel, selected.length, slotCount, catalog.length, mode, options, R_ref);
  return {
    catalog: catalog.length,
    target: R_ref,
    effectiveRating: skillModel.userTheta,
    fallbackApplied: highestFallbackTierUsed > 1 ? { tier: highestFallbackTierUsed, reason: fallbackReason! } : null,
    diagnostics,
    items: selected,
  };
}
```

### 5.5 Spoiler-Safe Explainability & Actionable Empty States

Every item in `items[]` separates **default spoiler-safe metadata** from **opt-in revealed metadata**:

```ts
type RecommendationItemV2 = {
  p: Problem;                     // kept for ProblemLink & workspace snapshot
  role: string;                   // "Warm-up" | "Consolidate" | "Stretch" | "Challenge" | "Push" | mode
  aim: number;
  score: number;
  publicSummary: string;          // STRICTLY tag-free, e.g. "Target 1600 · Priority growth area · New to your profile"
  selectionTier: number;          // 1 = primary, 2..4 = fallback tier
  tierLabel: string;              // e.g. "Priority weakness" | "Relative growth area" | "Coverage diagnostic" | "Virtual upsolve"
  spoiler: {
    tags: string[];
    primaryTag: string;
    topicStatus: TopicStatus | null;
    topicTheta: number | null;
    topicDelta: number | null;
    rationale: string;            // e.g. "dp · proficiency ~1667 (-124 vs baseline, 0/4 in 1500–2000)"
  };
  // Legacy compatibility aliases:
  summary: string;                // equals publicSummary
  why: string;                    // equals spoiler.rationale
};
```

- **Per-problem reveal:** Users can reveal tags/rationale for a single problem (`Show hint / tags`) without spoiling the rest of the session, plus keep the session-wide `Reveal all` toggle.
- **Empty & Partial Diagnostics:** Instead of V1's generic error text, the UI renders the exact bottleneck and 1-click fixes:
  - `catalog_empty`: *"Problem catalog has not synced yet. Only your previously attempted unsolved problems are available."* → `[Switch to Retry]` / `[Refresh profile]`.
  - `conflict_fresh_retry`: *"Retry/Upsolve targets previously attempted problems, which conflicts with Fresh only."* → `[Turn off Fresh only]`.
  - `explicit_topic_empty`: *"No unsolved `<topic>` problems found in your difficulty range (`min–max`)."* → `[Widen range to Auto]` / `[Clear topic filter]`.
  - `explicit_range_empty`: *"0 unsolved problems match `<min>–<max>` (catalog had `<afterSolvedExclusion>` unsolved problems outside this range)."* → `[Reset range to Auto]`.
  - `no_official_misses`: *"No unresolved official or virtual contest attempts found."* → `[Switch to Balanced]` / `[Try Retry]`.
  - `no_attempted_unsolved`: *"You have no unresolved past attempts to retry."* → `[Switch to Balanced]`.

---

## 6. Practice and Revision Lifecycle

### 6.1 End-to-End Learning Loop

```mermaid
flowchart LR
  A["1. Skill Assessment (theta_t, gaps, bottlenecks)"] --> B["2. Recommendation (6 modes + feedback)"]
  B --> C["3. Active Practice (Session runner + timer)"]
  C --> D["4. Outcome Capture (Independent / Hint / Editorial / Stuck / Skip)"]
  D --> E["5. Reflection (Mistake tag + key takeaway)"]
  E --> F["6. Selective Revision (Adaptive SM-2 queue)"]
  F --> G["7. Feedback Adaptation (Topic & global signals)"]
  G --> B
```

### 6.2 Session Lifecycle & State Machine

Retain the four existing session states (`Planned`, `Active`, `Completed`, `Abandoned`) for full schema compatibility:

- **`Planned` → `Active`:** User clicks `Start session` (records `started = Date.now()`). If another session is already `Active`, display a non-blocking banner offering to resume or finish the existing active session first so the user always knows which session is live.
- **`Active` → `Completed`:** User clicks `Finish session` (records `ended = Date.now()`). Opens a lightweight **Session Wrap-Up Drawer/Card** summarizing:
  1. Unconfirmed public Codeforces ACs detected since `session.created` (for `trainingHandle` only).
  2. Outcomes for each item + which items will be added to the Revision Queue (pre-checked according to the smart enqueue rules below, toggleable with 1 click).
  3. Optional quick mistake tag & 1-line takeaway for struggled/editorial/stuck items.
- **`Planned` | `Active` → `Abandoned`:** Records `ended = Date.now()`, preserves any already-recorded item outcomes/feedback without discarding reflections.
- **Per-Item Outcome Model:**
  - `solved_independent`: Solved without hints or editorial (can be confirmed from Public AC or Manual).
  - `solved_hint`: Solved after revealing tags or reading a partial hint.
  - `solved_editorial`: Needed the editorial/solution to solve (even if later submitted for a Public AC on Codeforces!).
  - `attempted_stuck`: Spent time attempting but remained unsolved at session end.
  - `skipped`: Did not attempt during the session.
  - Each item can also record `feedback: "Hard" | "Right" | "Easy"`, `mistake?: MistakeCategory`, `solveMinutes?: number`, and `publicAcAt?: number` (separating public observation from personal honesty about editorial use!).

### 6.3 Manual Progress vs. Public Acceptance Evidence

1. Public AC detection fetches `GET /api/:trainingHandle/acceptances` **exclusively** for the user's explicit `trainingHandle`.
2. An item shows a **"Codeforces AC detected"** chip when `evidence[key][0] > session.created` and `item.publicAcAt == null`.
3. Confirming a detected AC offers two explicit one-click choices rather than assuming independent work:
   - **`Confirm independent`** → sets `outcome = "solved_independent"`, `method = "Public AC"`, `done = acMs`, `publicAcAt = acMs`.
   - **`Confirm (used editorial)`** → sets `outcome = "solved_editorial"`, `method = "Editorial"`, `done = acMs`, `publicAcAt = acMs`, and pre-checks Revision enqueue.
4. Manual changes never silently commit unconfirmed public detections on other items (preserving existing explicit-persistence invariant).

### 6.4 Selective Revision Enqueue Rules (Preventing Queue Clutter)

V1 auto-enqueued *every* completed problem into the 24-hour revision queue. V2 replaces this with selective, high-signal rules:

| Item Outcome | Auto-Enqueue Default | Initial Interval | Initial Ease (`EF`) | Rationale |
|---|---|---|---|---|
| `solved_editorial` | **Yes (default ON)** | **1 day** | `1.70` | Highest forgetting risk; must test independent recall quickly. |
| `solved_hint` | **Yes (default ON)** | **2 days** | `1.90` | Needed scaffold; needs unassisted recall confirmation. |
| `attempted_stuck` | **Yes (default ON)** | **2 days** | `1.70` | Unresolved problem; also surfaces in `Retry` mode. |
| `solved_independent` + `Hard` | **Yes (default ON)** | **3 days** | `2.00` | Solved, but fragile understanding; reinforce once. |
| `solved_independent` + `Right`/`Easy`/unset | **No (opt-in 1-click)** | — | — | Already comfortable; keeps revision queue lean and high-value. |
| `skipped` | **No** | — | — | Untouched; stays in candidate pool instead of cluttering revision. |
| Direct `+ Bookmark` from Generator | **Saved as `origin: "bookmark"`** | `due = now` (labeled `"Ready to attempt"`, excluded from `"Overdue review"` alerts until first attempt/review) | `2.10` | Eliminates false overdue warnings on unattempted bookmarks. |

### 6.5 Adaptive Spaced Repetition (CP-Calibrated SM-2 Variant)

Competitive programming problems require 10–30 minutes to re-derive or re-implement, so scheduling must avoid daily spam while penalizing repeated lapses.

Each revision note tracks (with defaults for legacy notes):
- `stage`: consecutive successful reviews (`int >= 0`)
- `due`: Unix ms timestamp
- `ease`: ease factor $EF \in [1.30, 2.80]$ (default `assisted ? 1.70 : 2.10`)
- `intervalDays`: last scheduled interval in days (default inferred from `stage`: `[0, 1, 3, 7, 14, 30][min(stage, 5)]`)
- `lapses`: count of failed recalls (`int >= 0`, default `0`)
- `state`: `"active" | "mastered" | "paused"` (default `"active"`)

#### 4-Grade Review Transition Table

When the user completes a review at time `at = Date.now()` with grade $q \in \{\text{forgot}, \text{hard}, \text{good}, \text{easy}\}$:

| Grade $q$ | `ok` (legacy) | New `stage'` | New `ease'` | New Interval $I'$ (days) | New `lapses'` |
|---|---|---|---|---|---|
| **`forgot`** (could not recall / needed editorial) | `false` | `0` | $\max(1.30, EF - 0.25)$ | `1` *(scheduled +24h, not 0ms!)* | `lapses + 1` |
| **`hard`** (recalled with hint or heavy struggle) | `true` | $\max(1, \text{stage})$ | $\max(1.30, EF - 0.12)$ | $\text{clamp}(\text{round}(\max(1, I \cdot 1.2)), 1, 21)$ | `lapses` |
| **`good`** (clean independent recall of core idea) | `true` | `stage + 1` | $\min(2.80, EF + 0.05)$ | $\text{stage}=0 \Rightarrow (\text{assisted} ? 1 : 2)$; $\text{stage}=1 \Rightarrow 5$; $\text{stage}\ge 2 \Rightarrow \text{clamp}(\text{round}(I \cdot EF'), 1, 90)$ | `lapses` |
| **`easy`** (instant cold recognition & solution) | `true` | `stage + 1` | $\min(2.80, EF + 0.15)$ | $\text{stage}=0 \Rightarrow 4$; $\text{stage}=1 \Rightarrow 10$; $\text{stage}\ge 2 \Rightarrow \text{clamp}(\text{round}(I \cdot EF' \cdot 1.3), 1, 120)$ | `lapses` |

- `due' = at + I' * 86_400_000`.
- **Graduation (`Mastered`):** Once `stage' >= 4` and `I' >= 30` and $q \in \{\text{good}, \text{easy}\}$, display a prominent **"Retire as Mastered"** action (setting `state = "mastered"`). Mastered notes stay searchable in the Mistake Journal and count toward progress metrics, but leave the active review queue permanently (and can be reactivated anytime).
- **Daily Focus Cap & Priority Sorting:** Order active due items (`state === "active" && due <= now`) by descending **Overdue Urgency**:
  $$\text{urgency}(n) = \frac{\max(0, \text{now} - n.\text{due})}{\max(1, I_n) \cdot 86400000} + 0.35 \cdot \min(3, n.\text{lapses}) + (n.\text{assisted} ? 0.25 : 0)$$
  Highlight the top **5** as `"Today's focus batch"` with a `"Show all N due"` expansion so returning after a break feels manageable rather than punitive.

### 6.6 Mistake Classification & Recurring Mistake Analysis

Preserve the 9 existing mistake categories (`Missed observation`, `Incorrect algorithm`, `Implementation bug`, `Edge case`, `Complexity`, `Math`, `Misread statement`, `Time management`, `Other`, plus `Unclassified`) and aggregate them client-side across `doc.notes` and `doc.sessions`:

- **Recurring Mistake Summary (30-day rolling vs prior 30 days):** Ranks top 3 failure modes with count, share, and trend delta (e.g., `Missed observation: 7 (−2 vs prior 30d)`).
- **Mistake × Topic Cross-Tab:** Surfaces co-occurring pairs with ≥2 instances (e.g., `Implementation bug` × `data structures` (4) → 1-click `[Drill Speed · data structures]`; `Missed observation` × `dp` (5) → 1-click `[Drill Weak topics · dp]`).
- **Pre-Submit Checklist Reminder:** When `Misread statement` or `Edge case` appears in the user's top 2 mistakes over the last 30 days, show a subtle 1-line reminder banner inside the Active Session Runner (*"Recent pattern: Edge cases — check N=1, 0, overflow, and bounds before submitting."*).

---

## 7. Integrated Learning Feedback Loop

### 7.1 Replacing Scalar Feedback with `FeedbackProfile`

`computeFeedbackProfile(doc, now)` in `server/workspace.ts` (shared by client and server) computes a compact, bounded summary from the user's workspace (without ever persisting private data in public server caches):

```ts
export type FeedbackProfile = {
  global: number;                                 // [-1, 1], recency-decayed mean perception
  byTag: Record<string, number>;                  // max 40 tags, [-1, 1] per-tag difficulty signal
  mistakeCounts: Record<string, number>;          // max 12 categories, last 30d counts
  solvedKeys: string[];                           // max 200 keys with private solved outcome
  stuckKeys: string[];                            // max 100 keys with outcome === "attempted_stuck"
  recentExposure: Array<{                         // max 200 most recent session appearances
    key: string;
    ageDays: number;
    open: boolean;                                // true if in an Active or Planned session
    stuck: boolean;
  }>;
};
```

#### Signal Weighting & Exponential Decay

- **Session item signal $s_i \in [-1, +1]$:**
  - `attempted_stuck` → `-1.0`
  - `solved_editorial` → `-0.85`
  - `solved_hint` or (`solved_independent` + `Hard`) → `-0.60`
  - `solved_independent` + `Right` → `0.00`
  - `solved_independent` + `Easy` → `+0.85`
  - Unmarked / `skipped` → ignored (never dilutes prior feedback, preserving `AUD-11`).
- **Review signal $s_r \in [-1, +1]$:**
  - `forgot` → `-1.0`, `hard` → `-0.4`, `good` → `+0.35`, `easy` → `+0.75`.
- **Recency decay:** Weight each signal by $2^{-\text{ageDays} / 21}$ (21-day half-life), using the latest 24 scored session items and latest 12 reviews.
- **Per-tag signal `byTag[t]`:** Shrunk weighted mean of signals on problems carrying tag `t`:
  $$\text{byTag}[t] = \frac{\sum_{i: t \in T_i} w_i s_i}{\sum_{i: t \in T_i} w_i + 2.0}$$
  Shrinkage denominator `+ 2.0` prevents a single `Hard` rating from swinging a topic by `-100` immediately, while 3 consecutive editorial-assisted `dp` problems shift `dp` cleanly by ~`-70` to `-100` rating points!

### 7.2 How Signals Influence Subsequent Recommendations

| Signal Source | Effect in `recommendV2()` |
|---|---|
| `feedbackProfile.global` | Adjusts overall $R_{\text{ref}}$ by up to `±120` rating points (rounded to 100s). |
| `feedbackProfile.byTag[t]` | Adjusts `topicAim(t)` by up to `±100` rating points specifically for tag `t`, without distorting unrelated topics. |
| `feedbackProfile.mistakeCounts` | Boosts `Speed` / clean-index candidates (+5) when `Implementation bug` / `Edge case` / `Time management` dominate; boosts `math`/`number theory` (+4) when `Math` dominates; boosts `data structures`/`two pointers`/`binary search` (+4) when `Complexity` dominates. |
| `feedbackProfile.solvedKeys` | Immediately excludes privately completed problems even before Codeforces sync catches up. |
| `feedbackProfile.stuckKeys` | Makes privately stuck problems eligible in `Retry` mode with a `+14` priority bonus even if no public WA was submitted. |
| `feedbackProfile.recentExposure` | Applies age-decayed repetition penalty (`-90` open session, `-70` <7d, `-40` 7–30d, `-15` 31–90d, `0` >90d). |

### 7.3 Training Progress Measurements (`/training/progress`)

Computed cleanly from the user's private workspace + public skill snapshot (zero extra DB tables):
1. **Weekly / 30-Day Training Volume:** Problems completed, split by **Independent** vs **Hinted** vs **Editorial** vs **Stuck**.
2. **Independence Rate Trend:** 4-week rolling share of `solved_independent / (solved_independent + solved_hint + solved_editorial)`.
3. **Difficulty Progression:** Mean & 75th-percentile rating of independently solved session problems over time.
4. **Revision Retention Rate:** Share of reviews graded `good` or `easy` over last 30 days + count of `Mastered` problems retired.
5. **Mistake Decay:** Top mistake categories in last 30 days vs prior 30 days.
6. **Session Completion Discipline:** Ratio of `Completed` vs `Abandoned` sessions and average problems completed per session.

---

## 8. Data Model and Backward Compatibility

### 8.1 PostgreSQL Additive Migration (`server/007-sync-retry.sql`)

**No destructive DDL. No changes to `accounts`, `identities`, `sessions`, or `workspaces` table schemas.** All workspace V2 enhancements fit cleanly inside the existing versioned `workspaces.document` JSONB column (keeping 1 MB document / 5 MB account / 6 MB streaming export caps intact!).

```sql
-- server/007-sync-retry.sql (idempotent, registered in server/migrate.ts)
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS retry_count int NOT NULL DEFAULT 0;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS next_retry_at timestamptz;
CREATE INDEX IF NOT EXISTS queue_ready
  ON profiles (coalesce(next_retry_at, requested), requested)
  WHERE state = 'queued';
```

**Rollback procedure:** `DROP INDEX IF EXISTS queue_ready; ALTER TABLE profiles DROP COLUMN IF EXISTS next_retry_at, DROP COLUMN IF EXISTS retry_count;` — safe without touching any submissions, ratings, accounts, or private workspaces.

### 8.2 Workspace JSONB Document V2 Evolution (`server/workspace.ts`)

Every new field is **optional** with deterministic read-time defaults, so **all V1 workspace documents pass Zod validation without migration scripts** and older exports remain readable:

```ts
// Additive optional fields on existing strict schemas:
const reviewEntry = z.object({
  at: time,
  ok: z.boolean(),
  grade: z.enum(["forgot", "hard", "good", "easy"]).optional(),
}).strict();

const noteV2 = z.object({
  p: saved,
  note: z.string().max(4000),
  mistake: z.string().max(80),
  assisted: z.boolean(),
  stage: z.int().min(0),
  due: time,
  reviews: z.array(reviewEntry).max(500).optional(),
  // V2 additive optional fields:
  ease: z.number().min(1.3).max(2.8).optional(),
  intervalDays: z.int().min(0).max(365).optional(),
  lapses: z.int().min(0).max(500).optional(),
  state: z.enum(["active", "mastered", "paused"]).optional(),
  origin: z.enum(["session", "bookmark", "manual"]).optional(),
  created: time.optional(),
}).strict();

const assignmentV2 = z.object({
  p: saved,
  role: z.string().max(40),
  done: time.optional(),
  method: z.enum(["Manual", "Public AC", "Editorial"]).optional(),
  feedback: z.enum(["Hard", "Right", "Easy"]).optional(),
  // V2 additive optional fields:
  outcome: z.enum([
    "solved_independent",
    "solved_hint",
    "solved_editorial",
    "attempted_stuck",
    "skipped",
  ]).optional(),
  mistake: z.string().max(80).optional(),
  solveMinutes: z.int().min(0).max(600).optional(),
  publicAcAt: time.optional(),
  addedToRevision: z.boolean().optional(),
  aim: z.int().min(800).max(5000).optional(),
  tierLabel: z.string().max(60).optional(),
}).strict();

const workspaceV2 = z.object({
  schemaVersion: z.literal(2).optional(), // absent on V1 docs, written as 2 on V2 saves
  notes: /* existing record(id, noteV2) max 500 */,
  sessions: /* existing array(sessionV2) max 150 */,
  settings: settings.optional(),
}).strict();
```

### 8.3 Legacy Read Normalization & Guest Merge Rules

- **Legacy assignment normalization helper (`normalizeOutcome(item)`):**
  - If `item.outcome` is present → use it.
  - Else if `item.method === "Editorial"` → `"solved_editorial"`.
  - Else if `item.done` → `"solved_independent"`.
  - Else → `undefined` (pending).
- **Legacy note normalization helper (`normalizeNote(note)`):**
  - `ease ?? (note.assisted ? 1.7 : 2.1)`
  - `intervalDays ?? [0, 1, 3, 7, 14, 30][Math.min(note.stage, 5)]`
  - `lapses ?? (note.reviews?.filter(r => !r.ok).length ?? 0)`
  - `state ?? "active"`
  - `origin ?? (note.due === 0 && note.stage === 0 && !(note.reviews?.length) ? "bookmark" : "session")`
- **Guest import (`mergeGuest()`):** Preserves existing cloud-wins semantics, exact 422 `MergeLimitError` counts, and works transparently across V1 and V2 documents (including legacy `cf-plan:<h>` notes).
- **Account export (`GET /api/private/export`):** Continues streaming all `workspaces` rows under the 6 MB ceiling; automatically includes V2 fields.

---

## 9. Required API and Frontend Changes

### 9.1 Backend API Contract Changes

All endpoints remain same-origin under `/api`, validated with Zod, with generic error envelopes and existing rate limits.

| Endpoint | Change Type | Contract Details |
|---|---|---|
| `GET /api/auth/session` | Additive | Keep `{ enabled, google, github, user: { preferred, zone, csrf } }` and add `user.trainingHandle` (alias of `preferred`) + `user.workspaceCount` (integer count of saved workspaces for onboarding UX). |
| `GET /api/private/workspaces` | **New (Private)** | Requires valid session (`401` if unauthenticated). Returns `{ workspaces: Array<{ handle, updated, sessionCount, activeSessionCount, noteCount, dueCount, bytes }> }` derived in one parameterized SQL query (`jsonb_array_length`, `jsonb_object_keys` / lightweight JS projection over ≤25 rows). |
| `DELETE /api/private/workspace/:h` | **New (Private)** | Requires valid session + `Origin` + `x-csrf` + `strictPolicy` rate limit. Deletes `workspaces WHERE account = $owner AND handle = $h`. If `accounts.preferred = $h`, clears `preferred = NULL` in the same transaction. Enables users to remove accidental workspaces created on someone else's handle. |
| `GET /api/:h/overview` & `GET /api/:h/skills` | Additive | Preserve all existing `stats` fields (`base`, `skills[]` with `tag, n, wins, first, official, officialWins, practice, practiceWins, sum, winSum, bands, recent, recentWins, weight, residual, score`) AND add V2 skill assessment fields: `stats.skillProfile: { anchorB, userTheta, userSe, curriculumTier, coverageGaps[] }` and per-skill additive fields `{ theta, se, delta, absDelta, z, confidence, status, targetZoneWeight, targetZoneGap, targetBandBottleneck, trend, stale, contestGap, bands200 }`. Note: retain `score` as `confidence in ["High","Moderate"] ? Math.round(delta / 10) : null` (or V2 mapped index) so existing consumers don't break—see Section 15 for review on `score` deprecation. |
| `POST /api/:h/practice` | Additive (Backward-Compatible) | Increase `bodyLimit` from `16384` to `32768` (32 KB, strictly bounded). Accept `{ options, exposure?, feedback?, feedbackProfile? }` where `feedbackProfile` is optional Zod-validated (`byTag` max 40 entries, `solvedKeys` max 200, `stuckKeys` max 100, `recentExposure` max 200, `mistakeCounts` max 12). Response adds `{ target, effectiveRating, fallbackApplied, diagnostics }` and enriches each item with `{ publicSummary, selectionTier, tierLabel, spoiler }` while retaining `{ p, role, aim, score, summary, why }`. |
| `GET /api/:h/practice` | Additive | Calls `recommendV2` with empty `feedbackProfile` and returns the enriched response shape. |
| `GET /api/:h/status` | Additive | Adds `nextRetryAt: string | null` and `retryCount: number` so the UI displays transparent transient-retry countdowns and pauses polling until `nextRetryAt`. |

### 9.2 Frontend Architecture & File Map

Preserve existing Tailwind v4 tokens (`src/index.css`), Radix primitives (`src/components/ui/`), and TanStack Query (`src/data.ts`).

| File / Module | Scope of Changes |
|---|---|
| `src/main.tsx` | Add route matching for `/training`, `/training/practice`, `/training/revision`, `/training/progress`; add graceful redirect/guard for legacy `/u/:h/practice` and `/u/:h/revision`; wrap app in `TrainingIdentityProvider` (exposing `trainingHandle`, `setTrainingHandle`, `workspaces`, and `switchDialogOpen`). |
| `src/Shell.tsx` (extracted from `src/Dashboard.tsx`) | Shared responsive layout shell (persistent desktop sidebar with `EXPLORE` + `MY TRAINING` sections, mobile `[Explore | My Training]` domain toggle, top bar with `HandleSwitcher`, sync pill, `AccountMenu`, theme toggle). |
| `src/views/Skills.tsx` | Upgrade to display $\hat{\theta}_t \pm \text{SE}_t$, relative vs absolute gap bar, 5 status filters (`Priority`, `Relative`, `Coverage gaps`, `On track`, `Strengths`), diagnostic badges (`Target-band bottleneck`, `Stale`, `Contest gap`, `Improving`), 200-point difficulty band breakdown, and updated "Read the model" explanation. Update "Practice `<tag>`" CTA to route safely into `/training/practice`. |
| `src/views/Overview.tsx` & `src/views/Contests.tsx` | Update "Next practice" / "Upsolve" CTAs to respect the Explore-vs-Training boundary (never silently mutating another handle's workspace). |
| `src/training/TrainingShell.tsx` | Wraps all `/training/*` views: enforces explicit `trainingHandle` selection (with 1-click onboarding if unset), loads active workspace (cloud or `cf-work:<trainingHandle>`), manages profile sync status for `trainingHandle`, shows guest import banner, and mounts the **Training Identity Switcher** dialog. |
| `src/training/TodayView.tsx` | Focused home dashboard (`/training`): active session resume card, due revisions batch preview, recommended next session launcher, 7d/30d momentum summary. |
| `src/training/PracticeView.tsx` | Replaces monolithic practice section of `src/Training.tsx`: clean **Active Session Runner** (5-state item outcomes, per-item tag reveal, editorial-vs-independent Public AC confirmation, wrap-up drawer with smart revision checkboxes) + **Session Builder** (6 modes, explicit vs auto indicators, per-problem spoiler-safe preview, funnel diagnostics & 1-click empty-state fixes). |
| `src/training/RevisionView.tsx` | Replaces revision section of `src/Training.tsx`: 4-grade SM-2 review buttons (`Forgot`, `Hard`, `Good`, `Easy`) with next-interval preview (`1d`, `5d`, `12d`), `Today's focus batch (5)`, `Mastered` graduation button, and `Mistake patterns` sub-tab with recurring mistake × tag analytics. |
| `src/training/ProgressView.tsx` | New `/training/progress` view: Completed/Abandoned session history list, Recharts independent-vs-assisted trend chart, difficulty progression chart, mistake decay table, and retention KPIs. |
| `src/Account.tsx` | Relabel `Preferred handle` → `Active training handle (unverified public CF handle)`, link `"Manage training workspaces"` to the switcher, and route `"Open My Training"` to `/training`. |

---

## 10. Reliability Improvements

### 10.1 Preserving Commit `9ed9261` Guarantees

Every reliability change strictly obeys the invariants established in commit `9ed9261`:
- **Single dedicated drain session (`workerSession()`):** Session advisory lock `74362` is acquired only during active drain and **always released** (connection closed via `db.end()`) whenever the worker parks—whether idle, in global cooldown, or waiting for a job's `next_retry_at`.
- **`idle_session_timeout = '120s'` respected:** Inline retries inside `server/cf.ts` remain short (at most 2 quick retries, worst-case < 55s including 20s fetch timeouts), so an open worker session never approaches the 120s database idle timeout. All longer backoffs (15s–300s) happen **outside** the database session via `scheduler()`'s single cancellable timer.
- **Zero idle SQL polling:** When no `queued` or `syncing` jobs exist, the worker closes its session, arms zero timers, and holds zero connections. Neon scales to zero normally.
- **Strict upstream rate limiting:** Shared 2,150 ms start spacing across all endpoints and retries; `Retry-After` headers are never shortened; `upstream_state.cooldown_until` persists across restarts.

### 10.2 Typed Upstream Error Classification (`server/cf.ts`)

Split `RemoteError` into three explicit error classes:

| Class | Trigger Conditions | Handling |
|---|---|---|
| **`CooldownError(untilMs)`** | HTTP `429` or `503` with valid `Retry-After > 15s`, or persisted `upstream_state.cooldown_until > now + 15s`. | Persist `upstream_state.cooldown_until`, requeue job cleanly without incrementing `retry_count`, close worker DB session, arm single timer until `untilMs`. |
| **`TransientUpstreamError(message, meta)`** | Exhausted 2 short inline retries on: HTTP `429` (no long `Retry-After`), HTTP `500/502/503/504`, network error (`fetch failed`, `ECONNRESET`, `ETIMEDOUT`), `TimeoutError` (20s abort), non-JSON/HTML upstream gateway error page, or CF `FAILED` comment matching `/limit\|temporar\|try again\|internal error\|unavailable/i`. | Preserve `cursor_page` and `refresh_rows`; schedule bounded job-level retry with exponential backoff (`retry_count < 4`); close worker DB session during wait. |
| **`RemoteError` (Permanent)** | HTTP `400/403/404`, CF `Handle not found` / `Invalid handle`, handle rename mismatch, or malformed non-transient payload. | Do not retry; immediately mark `state = 'failed'`, clean up `refresh_rows`, surface clear error message. |

### 10.3 Checkpoint-Preserving Bounded Auto-Recovery (`server/sync.ts` & `server/worker.ts`)

```mermaid
stateDiagram-v2
  [*] --> queued: POST /sync
  queued --> syncing: claim (next_retry_at IS NULL OR <= now)
  syncing --> syncing: page committed (update cursor_page, retry_count = 0)
  syncing --> queued: 10-page slice yield (cursor_page saved)
  syncing --> queued: CooldownError (persist cooldown_until, keep cursor & refresh_rows)
  syncing --> queued: TransientUpstreamError & retry_count < 4 (increment retry_count, set next_retry_at, keep cursor & refresh_rows)
  syncing --> complete: final batch + user.rating committed (merge refresh_rows, retry_count = 0)
  syncing --> failed: Permanent RemoteError OR retry_count >= 4 (cleanup refresh_rows on refresh)
  failed --> queued: manual retry (resets retry_count = 0)
```

#### Exact Backoff & Progress-Reset Rules

1. **Backoff schedule:** `TRANSIENT_BACKOFF_MS = [15_000, 45_000, 120_000, 300_000]` + uniform jitter `0..3_000 ms` (`MAX_TRANSIENT_RETRIES = 4`, total auto-recovery span ~8 minutes).
2. **Progress resets retry budget:** Inside `persist()`'s atomic page-commit transaction, set `retry_count = 0, next_retry_at = null`. Thus, a large profile that completes batches 1–5, encounters a 502 on batch 6 (auto-recovers after 15s), and completes batches 6–10 gets a clean retry budget if batch 11 later hits a brief CF hiccup—while a persistently broken batch terminates cleanly after 4 failed attempts on that batch.
3. **Preserving `refresh_rows` and `cursor_page`:** On `TransientUpstreamError` with `retry_count < 4`:
   - `refresh_rows` is **retained** intact.
   - `cursor_page` is **retained** intact.
   - `state` returns to `'queued'`, `next_retry_at = now + backoff`, `retry_count = retry_count + 1`, `error = "Codeforces briefly unavailable. Retrying automatically."`.
   - If the error was HTTP `429` or `503`, also persist `setCooldownUntil(Date.now() + 10_000, db)` so other queued jobs pause briefly instead of piling onto an overloaded upstream.
4. **Worker drain loop (`server/worker.ts`):**
   - Claim query: `WHERE state = 'queued' AND (next_retry_at IS NULL OR next_retry_at <= now()) ORDER BY coalesce(next_retry_at, requested), requested LIMIT 1 FOR UPDATE SKIP LOCKED`.
   - When no job is immediately claimable, check `SELECT min(next_retry_at) AS next FROM profiles WHERE state = 'queued' AND next_retry_at > now()`:
     - If `next` exists: close the dedicated DB session (releasing lock `74362`), call `setPhase("cooldown")` / `setCooldown(nextMs)` (or dedicated `nextBackoffUntil`), and return `nextMs - Date.now()` to `scheduler()` to arm its single cancellable timer.
     - If `next` is null: run on-demand maintenance (expired auth rows, stale `refresh_rows` cleanup for `complete`/`failed` profiles, 24h catalog check), close the session, and `setPhase("idle")`.
5. **Process restart / Render sleep recovery:** Because `retry_count`, `next_retry_at`, `cursor_page`, and `refresh_rows` are all persisted in PostgreSQL, a Render restart or sleep during backoff wakes cleanly on the next startup or HTTP request and resumes from the exact saved batch without restarting from page 1.
6. **Health & Client Polling Alignment:**
   - `/api/health`: Waiting on `next_retry_at` reports `worker: "cooldown"` (or `"backoff"` with `ready: true`, HTTP `200`, `nextRetryAt`), never falsely returning `503` during healthy upstream backoff.
   - `src/data.ts` (`useProfile`): If `status.nextRetryAt` is in the future, pause React Query polling until `Date.parse(status.nextRetryAt)` (identical to `deferredUntil`), avoiding pointless polling requests during backoff.

---

## 11. Edge Cases and Acceptance Tests

### 11.1 Algorithmic Invariants (Unit-Testable Properties)

1. **Monotonicity of IRT Score:** For any topic $t$, replacing an unresolved attempt (`y=0`) with a solved attempt (`y>0`) at the same difficulty MUST strictly increase $\hat{\theta}_t$ (before rounding).
2. **Self-Calibration Invariance:** Adding a constant positive solve-rate bias across *all* topics increases $\hat{\theta}_{\text{user}}$ proportionally while preserving relative ordering of $\Delta_t = \hat{\theta}_t - \hat{\theta}_{\text{user}}$.
3. **Tag Weight Conservation:** For every rated tagged problem $p$, $\sum_{t \in T_p} w_{\text{tag}}(p, t) = 1.000 \pm 10^{-9}$.
4. **Hard Constraint Respect:** For every call to `recommendV2()`, 100% of returned items satisfy explicit `[min, max]`, explicit `topic`, `fresh === true`, valid contestId/index, non-`*special`, and unsolved exclusion—even across all fallback tiers.
5. **Determinism:** Given identical `(rows, catalog, rating, mode, now, options, feedbackProfile)`, `assessSkills()` and `recommendV2()` return byte-identical output (ties broken by ascending `key(p)`).
6. **Spoiler Separation:** `item.publicSummary` NEVER contains any string from `item.p.tags` (unless the user explicitly filtered by `options.topic`).
7. **SM-2 Bounds:** For all grades and repeated transitions, $EF \in [1.30, 2.80]$, $I' \in [1, 120]$, `due' > at` (never `due = 0` after review).

### 11.2 Concrete Acceptance Test Matrix

| # | Scenario | Setup / Input | Expected Behavior & Assertion |
|---|---|---|---|
| **T1** | **Beginners & unrated users** | 0–6 submissions, unrated, solves at 800–900 (`implementation`, `math`). | `anchorB = 900` (or `1000` if <3 solves); `< 3.0` weight topics classified `Coverage gap` / `Low evidence` (never `Priority weakness`); `Weak topics` enters Tier 3/4 diagnostic and returns valid 800–1000 problems with `tierLabel` `"Coverage diagnostic"` or `"Baseline diagnostic"`. |
| **T2** | **Experienced / highly rated users (no absolute weaknesses)** | Rating 1900–2400, 88–95% practice solve rate, all V1 scores `>= 0`, `combinatorics` lagging by ~180 pts relative to `data structures`. | `combinatorics` has $\Delta \le -100, z \le -1.0 \implies$ `Priority weakness` (or `Relative weakness`); `Weak topics` returns valid `combinatorics` problems calibrated to `topicAim` (~1900–2000), NOT 0 items. |
| **T3** | **Uniformly strong user (no Priority weakness)** | Rating 1800, 5 topics all within `[-60, +40]` of $\hat{\theta}_{\text{user}}$, zero `Priority weakness`. | `Weak topics` falls back cleanly to Tier 2 (`Relative weakness`), sets `fallbackApplied.tier = 2`, labels items `"Relative growth area"`, and recommends the lowest-$\Delta_t$ topics. |
| **T4** | **Sparse or old submission history** | 12 solves all >400 days old; 1 topic with 2 attempts. | Recency weights floor at `>= 0.20` (non-zero evidence); 2-attempt topic stays `Low evidence`; older active topics display `Stale` flag; `Weak topics` can surface `Stale` topics in Tier 3. |
| **T5** | **Topic-specific difficulty gap (masking)** | 1700 user with 12 `dp` solves at 1300–1400 + 4 `dp` failures at 1700–1800. | `dp` flagged `targetBandBottleneck: true` ($g^{\text{zone}} \le -0.15$) and classified `Priority weakness`; `topicAim("dp")` targets `1700` (the bottleneck band) rather than 1300. |
| **T6** | **Explicitly restrictive filters** | `options = { mode: "Weak topics", topic: "geometry", min: 2800, max: 2900 }` on catalog with 0 matching items. | Returns `items: []` (NEVER violates `topic` or `[min, max]`), `diagnostics.bottleneck === "explicit_topic_empty"` (or `"explicit_range_empty"`), and actionable `suggestedActions` patches. Also verify `Retry` + `fresh: true` returns `bottleneck: "conflict_fresh_retry"`. |
| **T7** | **Unavailable problem catalog** | `catalog = []`, user has 3 unresolved attempts. | `Balanced` / `Retry` still surface eligible observed unsolved problems; `diagnostics` notes `catalog === 0`; `Fresh only` returns `bottleneck: "catalog_empty"` with clear explanation. |
| **T8** | **Identity switching & Explore isolation** | Signed-in user has `trainingHandle = "alice"`. Navigates to `/u/tourist/overview` and `/u/tourist/skills`. | No `workspaces` row created for `"tourist"`; `/api/tourist/acceptances` is NOT polled by Training; clicking `"Train dp"` routes to `/training/practice?topic=dp` using `"alice"`. Switching intentionally to `"alice_alt"` via Switcher preserves `"alice"` workspace and lists both in `GET /api/private/workspaces`. |
| **T9** | **Guest import** | Guest has local `cf-work:alice` (and legacy `cf-plan:alice`) data, signs in via GitHub/Google, sets `trainingHandle = "alice"`, imports. | Cloud entries win conflicts; combined notes/sessions > caps return `422` with exact counts (`MergeLimitError`); localStorage copy remains untouched; V1 and V2 note shapes merge cleanly. |
| **T10** | **Cross-account isolation** | Account A and Account B both set `trainingHandle = "sample"`. | `GET/PUT/DELETE /api/private/workspace/sample` and `GET /api/private/workspaces` strictly scope by `sessions → account`; Account B never sees Account A's sessions, notes, or workspace list; CSRF/Origin enforced on all writes. |
| **T11** | **Existing workspace compatibility** | Existing V1 JSONB document in DB (no `schemaVersion`, no `ease`/`lapses`/`outcome`/`state`). | Loads cleanly in `GET /api/private/workspace/:h`, validates under `workspaceV2`, normalizes defaults in UI/feedback, and saves back cleanly with optimistic `version + 1`. |
| **T12** | **Independent vs editorial-assisted solves** | Active session with 3 problems: Item 1 `solved_independent` (`Right`), Item 2 `solved_editorial` (after Public AC!), Item 3 `attempted_stuck`. | On finish: Item 1 is NOT auto-enqueued to revision (opt-in); Item 2 IS auto-enqueued (`due = +1d, ease = 1.70, assisted = true, publicAcAt` recorded); Item 3 IS auto-enqueued (`due = +2d`) and appears in `stuckKeys` for `Retry`. |
| **T13** | **Revision failures & successes** | Review a stage-2 note (`I=5d, EF=2.15`) with `good` → `I'=11d, stage=3`; then `forgot` → `stage=0, lapses=1, EF=1.90, I'=1d (due > at)`; then `easy` → `stage=1, I'=4d`; reach stage 4 + `I >= 30d` → graduate to `mastered`. | Mastered note leaves `Due now` count, stays visible in `Mastered & All` and mistake history. |
| **T14** | **Feedback-driven adaptation** | Record 3 `solved_editorial` outcomes on `dp` and 3 `Easy` independent solves on `greedy`. | `feedbackProfile.byTag["dp"] < -0.5` lowers `topicAim("dp")` by `-100` on next Weak topics/Balanced generation, while `topicAim("greedy")` rises or stays unaffected. Privately solved keys are excluded immediately. |
| **T15** | **Transient upstream failures (multi-batch)** | Mock CF returns batch 1 (500 rows) OK, then HTTP 502 on batch 2 (twice), then OK on batch 2 + `user.rating`. | Batch 1 persists to `refresh_rows`/`submissions` with `cursor_page = 451`; transient failure preserves `refresh_rows` and `cursor_page`, sets `retry_count = 1`, `next_retry_at > now`, releases advisory lock `74362`, wakes via single timer, completes batch 2, resets `retry_count = 0`, and publishes complete snapshot. After 4 consecutive transient failures on the same batch, transitions cleanly to `failed`. Permanent `"Handle not found"` fails immediately on attempt 1 (zero retries). |
| **T16** | **Worker restart & recovery during backoff** | Job hits transient 503 after batch 1 (`cursor_page = 451, retry_count = 1, next_retry_at = now + 15s`); worker stops and new worker starts (simulating Render restart/sleep). | New worker acquires lock `74362`, sees `next_retry_at`, releases lock until deadline (zero idle polling), resumes from `cursor_page = 451` preserving `refresh_rows`, and completes without duplicate submissions or abandoned advisory locks. |

---

## 12. Performance, Security, and Hosting Constraints

### 12.1 Render Free (512 MiB RAM, 0.1 CPU) & Neon Free (1 GB Storage, 100 CU-hours)

| Resource | Budget & V2 Impact | Safeguard |
|---|---|---|
| **CPU per analysis (`assessSkills`)** | Bisection takes 50 iterations × $n$ observations for $\hat{\theta}_{\text{user}}$ + 50 × $\sum |T_p|$ across ~35 CF tags (~2.5× single pass). Measured overhead for 2,200 submissions (~1,000 unique rated problems): **< 5 ms**; for 22,000 submissions: **< 25 ms** (well within current 119–378 ms analysis time). | Pre-aggregate unique `(D_p, y_p, w_p)` buckets per topic (since CF ratings take only ~28 discrete values `800, 900, ..., 3500`!). **Crucial optimization:** Grouping observations by discrete difficulty `D ∈ {800..3500}` reduces every bisection iteration from $O(n)$ to **$O(28)$ constant time** (< 0.05 ms for ALL 35 topics combined, even for a 50,000-submission Grandmaster!). |
| **CPU per recommendation (`recommendV2`)** | Scanning ~11,500 catalog problems × ≤12 slots remains $O(k \cdot c)$ with simple arithmetic (~20–40 ms). | Retain `expensive` concurrency gate (`max 4` concurrent heavy requests, `400 MiB` RSS circuit breaker) and existing public `overviewCache` (8 MB) + `catalogSnapshot` (in-memory 24h cache). |
| **Memory** | No new unbounded caches. `feedbackProfile` is ephemeral per `POST /api/:h/practice` request (max 32 KB body) and NEVER stored in public caches. | `overviewCache` size stays ~8 MB (additive skill fields add ~4–6 KB per cached profile). |
| **Neon Compute (100 CU-hr/mo)** | Zero new background queries. Worker opens a DB connection strictly on demand and closes it during `next_retry_at` backoff, cooldown, and idle. | `GET /api/private/workspaces` runs only when user opens My Training or Switcher (1 lightweight query on `workspaces WHERE account = $1`, max 25 rows). |
| **Neon Storage (1 GB)** | `profiles` gains 2 nullable/int columns (~12 bytes/row). Workspace JSONB stays capped at `1 MB/workspace`, `5 MB/account`, `25 handles/account`. Selective revision enqueueing **reduces** workspace bloat compared to V1. | Maintenance pass cleans orphaned `refresh_rows` on `complete`/`failed` profiles. |

### 12.2 Security & Privacy Invariants

- **Strict Public/Private Cache Isolation:** `overviewCache`, `peersCache`, and `catalogSnapshot` contain ONLY public Codeforces data. `POST /api/:h/practice` never caches personalized responses.
- **Session Ownership & CSRF:** New `GET /api/private/workspaces` and `DELETE /api/private/workspace/:h` live inside the `/api/private` Fastify plugin inheriting `session()`, `Origin === APP_ORIGIN`, `x-csrf`, `Cache-Control: private, no-store`, and `Referrer-Policy: no-referrer`.
- **Input Validation:** `feedbackProfile` keys are regex-validated (`^\d{1,5}/[a-zA-Z0-9]{1,10}$`), array lengths strictly bounded, numeric values checked finite and ranged via Zod `.strict()`.
- **No Unverified Ownership Claims:** Every UI surface referencing `trainingHandle` clearly notes that the Codeforces handle is public and unverified, and never grants elevated rights over public profiles.
- **No Sensitive Logging:** Keep Fastify request logging disabled; never log workspace notes, mistake journals, OAuth codes, or cookies.

---

## 13. Prioritized Implementation Milestones

Execute in focused, independently verifiable PRs/commits on `v2-development` (each passing `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`, and `pnpm e2e`):

### Milestone 1 — Reliability: Checkpoint-Preserving Transient Sync Recovery (P0 · Essential)
- **Files:** `server/007-sync-retry.sql`, `server/migrate.ts`, `server/cf.ts`, `server/sync.ts`, `server/worker.ts`, `server/api.ts`, `src/data.ts`, `tests/reliability.test.ts`, `tests/release.test.ts`.
- **Scope:** Add `TransientUpstreamError`, `retry_count`/`next_retry_at`, preserve `cursor_page` + `refresh_rows` across up to 4 automatic backoffs, release advisory lock during backoff wait, clean orphaned `refresh_rows`, update status/polling UX.
- **Exit Gate:** Tests T15 & T16 pass; existing `9ed9261` lock-fencing and idle-pool tests remain green.

### Milestone 2 — Mathematical Skill Assessment Model (P0 · Essential)
- **Files:** `server/analytics.ts`, `server/api.ts`, `src/views/Skills.tsx`, `src/views/Overview.tsx`, `tests/core.test.ts`, `tests/correctness.test.ts`.
- **Scope:** Implement discrete-bucketed 1PL IRT solver ($\hat{\theta}_{\text{user}}$, $\hat{\theta}_t$, $\text{SE}_t$), continuous recency decay, context weights, specificity-weighted multi-tag attribution, target-zone bottleneck detection, trend/staleness/contest-gap flags, and curriculum coverage gaps. Upgrade `SkillsView` to present ratings, intervals, statuses, and 200-pt bands cleanly.
- **Exit Gate:** Worked Examples A–C and tests T1–T5 verified against exact numerical assertions.

### Milestone 3 — Recommendation Engine V2 & Diagnostics (P0 · Essential)
- **Files:** `server/analytics.ts`, `server/workspace.ts`, `server/api.ts`, `tests/core.test.ts`, `tests/correctness.test.ts`.
- **Scope:** Implement `recommendV2()` across all 6 modes (4-tier Weak topics fallback, topic-calibrated aims, broadened Speed tags, Retry incubation curve, Upsolve +1/virtual fallback), `computeFeedbackProfile()`, spoiler-safe payload separation, and funnel diagnostics with `suggestedActions`.
- **Exit Gate:** All invariants (Section 11.1) and tests T1–T7, T14 pass.

### Milestone 4 — Product Split: Explore vs. My Training & Explicit Identity (P0 · Essential)
- **Files:** `server/auth.ts`, `src/main.tsx`, `src/Shell.tsx`, `src/Dashboard.tsx`, `src/Account.tsx`, `src/training/TrainingShell.tsx`, `src/views/Overview.tsx`, `src/views/Skills.tsx`, `src/views/Contests.tsx`, `e2e/account.spec.ts`, `e2e/workflows.spec.ts`.
- **Scope:** Add `GET /api/private/workspaces` and `DELETE /api/private/workspace/:h`; implement `/training/*` routes, `TrainingIdentityProvider`, Training Identity Switcher dialog, Explore → Training safe bridges, and legacy `/u/:h/practice|revision` route guards.
- **Exit Gate:** Tests T8–T10 pass; browsing another handle never mutates or polls training workspace.

### Milestone 5 — Integrated Practice, Selective Revision (SM-2), Mistake Analytics & Progress (P1 · Essential)
- **Files:** `server/workspace.ts`, `src/training/TodayView.tsx`, `src/training/PracticeView.tsx`, `src/training/RevisionView.tsx`, `src/training/ProgressView.tsx`, `tests/correctness.test.ts`, `e2e/workflows.spec.ts`.
- **Scope:** Upgrade workspace Zod schema (V2 optional fields), 5-outcome active session runner with editorial-vs-independent Public AC confirmation and session wrap-up drawer, selective revision enqueue rules, 4-grade CP-calibrated SM-2 with graduation, recurring mistake × tag analytics, and `/training/progress` charts/history.
- **Exit Gate:** Tests T11–T14 pass; V1 workspaces load and upgrade cleanly.

### Optional Future Improvements (Explicitly Deferred — Do NOT Block V2)
- Optional Codeforces handle ownership verification via temporary bio/submission token (adds friction; unnecessary while public handle remains clearly labeled unverified).
- Multi-handle combined training profile (merging submissions from an alt handle into one telemetry stream).
- Server-side spoiler reveal tokens (hiding tags even from browser DevTools network payloads).
- Contest simulator / virtual contest pacing recommendations based on `forensic()` solve-time distributions.
- Export/import of single-workspace JSON backups for guest users without signing in.

---

## 14. Trade-Offs and Rejected Alternatives

| Decision | Chosen Design | Rejected Alternative | Why Rejected |
|---|---|---|---|
| **Skill Model** | 1PL IRT / Rasch with discrete difficulty bucketing ($O(28)$ per topic) + explicit target-zone residual. | 2PL/3PL IRT, Elo rating simulation over chronological submissions, or ML/embeddings. | 2PL/3PL overfits small per-topic samples ($n=4..10$) and loses unique concavity; chronological Elo is sensitive to problem ordering and lacks simple closed-form SE; ML/embeddings violate zero-cost/explainability boundaries. |
| **Weakness Thresholds** | Combined relative ($\Delta_t, z_t$), absolute ($\Delta_t^{\text{abs}}$), and target-zone ($g_t^{\text{zone}}$) criteria + 4-tier fallback. | Lowering V1's static cutoff from `-3` to `+2` or percentile-only ranking. | Static cutoffs still break across users with different practice solve rates; percentile-only ranking falsely labels a 98%-solve-rate topic "weak" without indicating magnitude or confidence. |
| **Private Workspace Storage** | Keep per-handle JSONB documents in `workspaces(account, handle)` with additive V2 fields + explicit `trainingHandle` selector. | Normalizing into `training_sessions`, `session_items`, `revision_notes` SQL tables OR collapsing all handles into one account-wide workspace. | Normalizing breaks atomic optimistic locking (`version`), complicates streaming exports/quotas, and requires risky data migrations. Collapsing handles loses clean separation for users who legitimately switch or maintain alt handles. |
| **Feedback Passing to `/practice`** | Client computes bounded `feedbackProfile` from its active workspace and sends in `POST /api/:h/practice` (works identically for guests & signed-in users). | Making `/practice` a private authenticated endpoint that reads `workspaces` directly from DB. | Would break guest-mode adaptive practice or duplicate code paths between guest and signed-in flows, and would increase DB round-trips per generation. |
| **Spaced Repetition** | CP-calibrated 4-grade SM-2 variant with 1–120d bounds and `Mastered` retirement. | Full FSRS (Free Spaced Repetition Scheduler) with per-user parameter optimization. | FSRS requires hundreds/thousands of review logs to optimize weights; competitive programming users accumulate tens of revision cards, not thousands of vocabulary flashcards. SM-2 is transparent, predictable, and well-behaved from review #1. |
| **Transient Sync Retries** | Persistent `retry_count` + `next_retry_at` on `profiles` + single cancellable timer outside DB session. | Increasing inline retries in `cf.ts` to 10+ attempts, or adding a 30s `setInterval` poller. | Long inline retries hold advisory lock `74362` and breach `idle_session_timeout = '120s'`; `setInterval` polling prevents Neon Free scale-to-zero and burns 100 CU-hours/month. |
| **Spoiler Protection** | Separate `publicSummary` vs `spoiler` object in response; tags hidden in DOM until per-item or global reveal. | Stripping tags server-side and issuing a signed reveal API call per click. | Extra latency and complexity for minor threat model (users rarely inspect DevTools JSON to spoil their own practice). Marked as an optional future enhancement. |

---

## 15. Decisions Requiring Further Review

1. **Legacy `score` field on `GET /api/:h/skills`:** Should `score` be kept as a derived integer (`Math.round(delta / 10)` for Moderate+ confidence, `null` for Low) for strict API backward compatibility, or replaced cleanly by `theta` + `delta` once `Skills.tsx` and `Overview.tsx` are updated in Milestone 2? *(Recommendation: keep `score` mapped to `Math.round(delta / 10)` during Milestone 2 to avoid breaking any external callers or tests, then evaluate removal in a follow-up cleanup.)*
2. **Legacy `/u/:h/practice` redirect behavior when `trainingHandle` is unset:** Should visiting `/u/shashank2401/practice` (e.g., from an old bookmark) auto-suggest `shashank2401` with a 1-click confirmation card (recommended, prevents accidental binding) or auto-bind immediately for guests only? *(Recommendation: always require explicit 1-click confirmation so guest and signed-in mental models match.)*
3. **Default revision auto-enqueue for `attempted_stuck`:** Should `attempted_stuck` items auto-enqueue into the **Revision** queue (so the user gets a 2-day reminder to retry/read editorial) OR stay exclusively in **Retry** mode without appearing in Revision until solved? *(Recommendation: auto-enqueue with `origin: "session"` and a clear `"Unresolved — retry"` badge, default-checked in the wrap-up drawer so the user can uncheck if they prefer Retry mode only.)*
4. **Mastered graduation UX:** Should reaching `stage >= 4 && intervalDays >= 30` prompt the user with a 1-click `"Retire as Mastered"` button (recommended, preserves user agency) or auto-retire silently?
5. **Maximum transient auto-retries (`MAX_TRANSIENT_RETRIES = 4`, ~8 min total):** Confirm whether 4 retries (`15s, 45s, 120s, 300s`) strikes the right balance between recovering from 2–5 minute Codeforces maintenance/Cloudflare hiccups and failing fast enough for users actively watching a loading screen (recall Render Free sleeps after 15 minutes of HTTP inactivity, so ~8 minutes stays well inside a single active session).
