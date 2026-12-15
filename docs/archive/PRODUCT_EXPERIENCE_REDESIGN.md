# CF Intelligence — Product Experience Redesign Specification

> Historical record. See the [current guides](../README.md) for setup and operations.

**Authoritative Frontend Implementation Specification for Astra**

- **Base checkpoint:** `ad62187` (`main` / `training-v2`, post Training V2 Milestones 1–5 & RV-01–RV-18 remediation)
- **Scope:** Frontend-only product experience, information architecture, visual design system, copy, and interaction redesign (`src/`). Zero backend API changes, zero database migrations, zero new paid services (`₹0` hosting strictly preserved).
- **Preservation mandate:** Preserve 100% of existing API contracts (`server/api.ts`), authentication/CSRF/Origin security boundaries (`server/auth.ts`, `server/github.ts`), guest/cloud storage isolation & Web Locks (`src/guestStorage.ts`, `server/workspace.ts`), V1/V2 staged rollout compatibility (`WORKSPACE_V2_WRITES`), RV-01–RV-18 safety guards, analytical formulas (`server/analytics.ts`, `server/assessment.ts`, `server/recommend.ts`, `server/learning.ts`), and honest data/model disclosures.

> ### Creative Freedom & Craftsmanship Mandate for Astra
> - **Conceptual references, not pixel blueprints:** Treat the interactive prototype ([`docs/archive/design/cf_intelligence_prototype.html`](design/cf_intelligence_prototype.html)), generated mockups in `docs/archive/design/`, ASCII wireframes, and starter design tokens in this document as **conceptual UX and information-architecture references**, not rigid pixel-perfect implementation requirements.
> - **Significantly higher visual bar:** The final shipped application should achieve a **substantially higher level of visual polish, craftsmanship, and distinctive product identity** than the prototype. It must **not** feel like a generic SaaS/dashboard template or a collection of uniform stock cards.
> - **Full creative latitude on craft:** Astra is explicitly empowered—and expected—to improve layouts, visual hierarchy, typography, spacing, color harmony, surface depth, charts/data visualizations, microcopy, and micro-interactions wherever a sharper, more cohesive, more memorable, and more intuitive experience can be achieved.
> - **What stays firm vs. what stays fluid:**
>   - **Firm:** Core UX architecture (unified shell separating `My Training` and `Explore Public`), 3-layer progressive disclosure (Insight → Evidence → Model), plain-language communication, explicit Official vs. Estimated vs. Journal provenance, spoiler safety, responsive/WCAG AA rigor, and all backend/security/persistence/V1–V2 invariants.
>   - **Fluid:** Exact visual styling, component geometry, chart aesthetics, palette refinements, typographic cadence, layout proportions, and interaction polish—push these to genuine flagship-product quality.

---

## 1. Current Experience Audit

### Evaluation Scope & Evidence Basis
- **Source audit:** Complete review of all frontend shells, views, components, and state machines (`src/main.tsx`, `src/Dashboard.tsx`, `src/TrainingHub.tsx`, `src/Training.tsx`, `src/TrainingSession.tsx`, `src/TrainingRevision.tsx`, `src/TrainingPanels.tsx`, `src/Account.tsx`, `src/Charts.tsx`, `src/views/*`, `src/components/*`, `src/index.css`) and backend contracts (`server/api.ts`, `server/analytics.ts`, `server/assessment.ts`, `server/recommend.ts`, `server/learning.ts`, `server/workspace.ts`), plus all 27 Playwright E2E test specifications in `e2e/`.
- **Visual audit:** Inspection of rendered desktop & mobile screenshots checked into `docs/` (`release-home.webp`, `release-overview.webp`, `release-skills.webp`, `iter-contest.png`, `iter-practice.png`, `iter-mobile.png`, `mobile.png`).
- **Live environment note:** Browser navigation to `https://cf-intelligence.onrender.com` from this isolated VM sandbox returned `ERR_TUNNEL_CONNECTION_FAILED` at the proxy boundary (outbound hosts outside GitHub are blocked). Every finding below is verified directly against the exact deployed application source at `ad62187` and the rendered visual captures.

### Seven Structural UX Failures

| # | Failure Mode | Concrete Evidence in Current Product | User Impact |
|---|---|---|---|
| **1** | **Split-brain architecture ("two apps wearing one logo")** | `Dashboard.tsx` (`/u/:handle/*`) renders a `w-60` left sidebar, sticky header (`bg-bg/90`), `max-w-[1280px]` container, and persistent filter toolbar. `TrainingHub.tsx` (`/training/*`) strips the sidebar, switches to a centered `max-w-5xl` header (`bg-surface`), adds a 4-tab bar, and throws up an interstitial `ChooseHandle` form wall on first entry. | Crossing between public analytics and personal training feels like leaving the app. Users lose spatial orientation, and first-time visitors hit a bureaucratic setup wall before experiencing Training. |
| **2** | **Algorithmic & schema leakage on primary surfaces** | `Skills.tsx` surfaces `m=14.2` (evidence mass), `~1642 (-84)`, `Difficulty anchor`, `Anchor fallback`, `Target-band bottleneck`, `Band wall`, `clipped high`, `V1 index: -5 pts`, `OOC 0/0`. `TrainingRevision.tsx` prints `Streak 2 · EF 2.50 · 6d · 1 lapse`. `Training.tsx` prints `Max difficulty: 5000`, `Pool 9421 · Unsolved 8410`, `Tier 2`, and `never stacking global and topic shifts`. `Landing.tsx` opens with `"Codeforces Telemetry & Practice Engine"` and `"statistical shrinkage"`. | Even experienced CP users (and the developer) have to decode internal math and database sentinels (`5000`, `EF`, `m=`, `V1`) just to decide what to practice next. |
| **3** | **Wall-of-cards overload & flat hierarchy** | `Overview.tsx` stacks 11 vertical blocks in identical bordered cards, including a monospace `Selection Telemetry Strip` that repeats numbers already shown in the 5 KPI cards directly above it (`1,054 accepted` vs `1,012 accepted problems` vs `1,012 newly solved`). `Skills.tsx` renders 35+ topics in one flat undifferentiated table. `Compare.tsx` concatenates summary metrics, difficulty buckets, and 35 tags into a single 60-row table. | Everything shouts at the same volume. Users scan past genuine high-leverage insights because there is no clear focal point or visual rhythm. |
| **4** | **Form-first practice & 10-button active sessions** | `Training.tsx` opens Practice with 6 mode buttons + 7 raw inputs (`Rating goal`, `Min`, `Max=5000`, `Problems`, `Minutes`, `Preferred topic`, `Fresh only`) before showing any recommendation. In `TrainingSession.tsx`, each problem row displays up to 6 controls (`Mark solved`, `Hint`, `Used editorial`, `Stuck`, `Skip`, `Feedback` select) PLUS a 4-button Public AC banner = up to 10 interactive controls on one row. | High friction to start a 45-minute study block; active sessions feel visually stressful instead of calm and focused. |
| **5** | **Over-segmented, textarea-heavy revision queue** | `Training.tsx` splits Revision into 7 tabs (`All`, `Due now`, `Retry reminders`, `Upcoming`, `Bookmarks`, `Mistake patterns`, `Mastered`). Every item renders an always-open 3-row `<textarea>`, 2 metadata controls, 4 grade buttons, `+24h`, `Save note`, `Review history`, and `Remove` (~12 interactive controls per card). 8 due items = ~96 controls and 8 open textboxes at once. | Spaced repetition feels like filling out an enterprise form instead of a crisp 5-minute recall habit. |
| **6** | **Anxious disclaimer proliferation** | Honest caveats are repeated as visible banners/subtitles across almost every screen (`"Unverified public handle"`, `"Ownership is unverified"`, `"Public history can omit restricted activity"` ×3, `"Elapsed time includes breaks..."`, `"Intervals are interpretable heuristics..."`, `"Progress metrics summarize your self-logged..."`, `"Local convenience sample only..."`). | Makes the interface feel defensive and noisy, desensitizing users to genuinely important notices (like partial sync or V1 compatibility limits). |
| **7** | **Mobile chrome bloat pushing content below the fold** | At `390×844`, `Dashboard.tsx` stacks Header → Horizontal Training+Tabs bar → Mobile HandleSwitcher → Sync status text → Warning banner → Full Filter Toolbar (Timezone + presets + From + To + Difficulty). KPIs and charts are pushed off-screen. | First-time and returning mobile visitors see mostly form chrome instead of their analytics or next action. |

### Persona Friction Matrix

| Persona | Primary Goal | Biggest Friction Today |
|---|---|---|
| **First-time visitor / Beginner (800–1300)** | Enter handle, understand strengths/weaknesses, start practicing immediately. | Hit by jargon (`residual vs curve`, `m=3.1`, `statistical shrinkage`), overwhelmed by 11 Overview blocks, stopped by `Choose your training handle` wall. |
| **Experienced CP (1600–2400+)** | Spot exact rating-band walls, replay recent contests cleanly, run spoiler-safe targeted drills. | Must dig through 35 flat rows to find rating-band bottlenecks; contest replay hides contest list behind a toggle; Practice builder requires manual input tweaking. |
| **Returning daily user** | Resume active session or clear 5 due recalls in < 10 minutes. | Must navigate from `/` → `My Training` → scan 4 equal-weight Today cards → navigate into an 80-button Revision list. |
| **Scouting / Comparing peers** | Check a friend's or grandmaster's profile without polluting own training workspace. | Sidebar separation exists conceptually, but jumping back and forth changes the entire app layout and chrome. |

---

## 2. Proposed Product Vision & Design Principles

### Product Vision
> **Precision Coach, Calm Workbench.**
> CF Intelligence transforms raw Codeforces history into an effortless daily answer to three questions:
> 1. **Where do I stand?** — Clear snapshot of official rating, momentum, and estimated topic readiness.
> 2. **What is holding me back?** — Concrete rating-band bottlenecks, missed contest problems, and recurring mistake patterns.
> 3. **What should I do next?** — One-click, spoiler-safe practice sessions and calm, card-by-card spaced recall.

### Six Design Principles

1. **One Unified Workbench, Two Clear Lenses.**
   Public exploration (`Explore Public`) and private coaching (`My Training`) live inside **one persistent application shell**. Switching between inspecting `tourist` and resuming your own `shashank2401` session never rips away navigation or changes layout geometry.
2. **Three-Layer Progressive Disclosure (Insight → Evidence → Model).**
   - **Layer 1 (Always visible):** Plain-language conclusion and single clearest next action (*"Trees is your biggest bottleneck at 1600–1799"*).
   - **Layer 2 (Expand / Click):** Concrete supporting facts (*"3 of 9 solved in 1600–1799 · Official 4/8 vs Practice 14/21"*).
   - **Layer 3 (Drawer / Advanced toggle):** Statistical model details (`evidenceMass`, SM-2 `ease` factor, `V1 index`, logistic fit parameters, filter pool counts).
3. **Quiet Provenance Instead of Legal Walls.**
   Clearly separate three data types using subtle, consistent provenance labels (`Official CF`, `Estimated`, `Journal`) paired with a single accessible **"Data & model info"** modal/drawer. Honesty stays 100% intact without cluttering every card with defensive disclaimers.
4. **Intent-First Workflows Over Form-First Walls.**
   Default to smart, calibrated 1-click actions (Quick-Start session presets, single-card Focus Review, 1-click Upsolve). Keep deep customization (`Min/Max rating`, `Rating goal`, `Fresh only`, exact counts) cleanly accessible inside collapsible `Fine-tune` disclosures.
5. **Calm Density & Editorial Typography.**
   Reserve `JetBrains Mono` strictly for data (`1651`, `1980D`, `+60`, `24:18`, `18/29`, `⌘K`). Use sentence-case `Inter` for all headings, labels, and badges. Limit each screen to **one focal surface** and generous whitespace.
6. **Zero-Friction Guest Mode, Safe Upgrade Path.**
   Guests get the complete analytical and local training experience immediately. Explicit handle confirmation (`My Training`) happens seamlessly inline inside the unified shell—preserving the ownership boundary without feeling like a gatekeeping error page.

---

## 3. Redesigned Information Architecture & Navigation

### Route Compatibility Matrix (100% Preserved)
All existing URLs continue to work identically so bookmarks, shared links, OAuth redirects, and E2E navigation stay intact:

| Route | Lens | Screen | Notes |
|---|---|---|---|
| `/` | Marketing / Entry | **Landing** | Instant handle search, compare toggle, plain-English preview, direct `My Training` entry. |
| `/training` | My Training | **Today** | Daily coaching brief (replaces flat 4-card grid). |
| `/training/practice` | My Training | **Practice** | Active/planned session runner + Intent-first session builder. Accepts `?topic=`, `?mode=`, `?suggest=`, `?switch=1`. |
| `/training/revision` | My Training | **Revision & Journal** | Focus Review mode + Review Queue, Mistake Insights, Bookmarks, Mastered. |
| `/training/progress` | My Training | **Progress & History** | Honest learning trajectory + scannable session archive. |
| `/u/:handle` / `/u/:handle/overview` | Explore Public | **Overview** | 4-KPI executive snapshot, focal coaching callout, charts, streaks, tabbed breakdowns. |
| `/u/:handle/skills` | Explore Public | **Skill Map** | Grouped visual readiness map + expandable band/context diagnostics. |
| `/u/:handle/contests` | Explore Public | **Contests** | 2-pane master-detail contest replay & upsolve workflow. |
| `/u/:handle/submissions` | Explore Public | **Submissions** | Clean searchable submission ledger. |
| `/u/:handle/compare` & `/compare/:a/:b` | Explore Public | **Compare** | Head-to-head duel or similar-rating peer cohort. |
| `/u/:handle/practice` & `/u/:handle/revision` | Legacy Redirect | Redirects cleanly into `/training/*` via existing `TrainingHub` mismatch/suggestion flow. | Preserved verbatim. |
| `/privacy` | Static | **Privacy** | Clean editorial typography pass; content preserved. |

### Unified Application Shell (`src/components/AppShell.tsx`)

Replaces both the shell markup inside `Dashboard.tsx` and the separate shell inside `TrainingHub.tsx`.

#### Desktop Layout (`≥ 1024px`)
- **Persistent Left Rail (`w-[232px]`, `bg-surface/70`, `border-r border-border`):**
  1. **Brand Header (`h-[52px]`):** `BrandMark` + `CF Intelligence` linking to `/`.
  2. **Section 1 — `My Training`:**
     - Compact handle pill right under header: shows active training handle + subtle mode tag (`shashank2401 · Private` or `shashank2401 · Guest`, or `Set up handle` if unset) with quick switch icon (`→ /training?switch=1` or inline switcher modal).
     - Nav items:
       - `Today` (`/training`) — live indicator dot if active session exists.
       - `Practice` (`/training/practice`) — subtle `Live` pill when a session is `Active`.
       - `Revision & Journal` (`/training/revision`) — amber count badge showing `dueRevisions` when `> 0`.
       - `Progress` (`/training/progress`).
  3. **Divider (`border-border/80`)**
  4. **Section 2 — `Explore Public`:**
     - **Inspected Profile Card**: Shows the currently viewed public handle (or falls back to the user's training handle / most recent explored handle if currently inside `/training/*`), with avatar/initials, rank dot + label + rating, external CF link, and compact `Switch` button opening `⌘K`.
     - Nav items (always clickable using the explored handle, or opening `⌘K` if no handle has been explored yet):
       - `Overview` (`/u/:h/overview`)
       - `Skill Map` (`/u/:h/skills`)
       - `Contests` (`/u/:h/contests`)
       - `Submissions` (`/u/:h/submissions`)
       - `Compare` (`/u/:h/compare`)
  5. **Rail Footer:**
     - `Data & model info` button (opens unified **Provenance & Honesty Modal**).
     - `Privacy` link (`/privacy`).

- **Sticky Top Utility Bar (`h-[52px]`, `bg-bg/90 backdrop-blur-md border-b border-border`):**
  - **Left:** Contextual Breadcrumb (`My Training / Today` or `Explore / shashank2401 / Skill Map`).
  - **Right (max 5 compact controls, zero wrapping):**
    1. **Filter Popover Trigger** *(visible ONLY on `Overview`, `Skill Map`, `Submissions`)*: Compact button `[Filter icon] Filters` showing an active pill badge (e.g., `90D · 1400+ · IST`) whenever non-default filters or timezone are set. Replaces the permanent 56px horizontal Filter Toolbar!
    2. **`⌘K` Command Palette Trigger:** `Search handle or jump… ⌘K` — upgraded `HandleSwitcher` that can jump to any public handle, start a Compare duel, OR jump directly to `Today`, `Practice`, `Revision`, or `Progress`.
    3. **Sync Status Pill** *(visible on Explore views or when Training handle is syncing/failed)*: Dot + concise state (`Synced 2m ago`, `Syncing · 1,200`, `Retry scheduled`, `Sync failed`). Clicking opens a compact **Sync Details Popover** containing exact last sync time, partial/retry details, and the `Refresh public data` button (with cooldown countdown). On `failed` state, an inline `Retry` button remains directly clickable in the bar.
    4. **Account / Guest Button:** Opens upgraded `AccountMenu` Dialog.
    5. **Theme Toggle:** Sun / Moon icon button.

#### Mobile Layout (`< 1024px`)
- **Sticky Compact Top Bar (`h-13`):** Brand mark + current section title + `Search` icon button (`⌘K` dialog) + `Filters` icon (on Explore filterable views) + `Account` icon + `Menu` sheet trigger.
- **Explore Sub-Navigation Strip** *(shown only on `/u/:handle/*` below `lg:`)*: Sleek horizontally scrollable pill strip (`Overview`, `Skill Map`, `Contests`, `Submissions`, `Compare`) with no `My Training` button crammed beside it because `My Training` lives in the bottom bar.
- **Persistent Bottom Tab Bar (`h-14`, `fixed bottom-0`, safe-area inset padded):**
  1. `Today` (`/training`)
  2. `Practice` (`/training/practice`, with active dot if session live)
  3. `Review` (`/training/revision`, with due count badge)
  4. `Explore` (navigates to `/u/:exploredOrTraining/overview`)
  5. `More` (opens clean slide-over Sheet with `Progress`, `Compare`, `Handle Switcher`, `Theme Toggle`, `Data & model info`, `Privacy`).
- **Above-the-fold mobile guarantee (`375px`):** Zero permanent filter forms above main content. KPI strip (Explore) or "Your next move" hero card (Today) begins within the first `130px` of viewport height.

---

## 4. End-to-End User Journeys

### Journey 1: First-Time Visitor → Instant Value (< 15 seconds)
1. Arrives at `/` → reads clear headline: **"Know where you're stuck. Practice what actually raises your rating."**
2. Enters handle (or clicks sample chip `shashank2401` / `tourist` / `Petr`) → navigates to `/u/:handle/overview`.
3. If profile is syncing for the first time, sees a calm progressive progress bar (`"Loading public submissions… 850 synced so far — charts update automatically"`).
4. Sees **4 crisp KPIs**, **1 plain-English coaching spotlight** (*"Trees is your biggest bottleneck around 1600–1800"*), **Rating Progression** + **Solved by Difficulty** charts.
5. Clicks **"Start training with `handle`"** → lands inside unified `AppShell` on `/training/practice?suggest=:handle&topic=trees` with a clean, friendly **inline confirmation card** (*"Use `shashank2401` for My Training? Your personal sessions and notes stay private in this browser until you sign in."*) → 1 click `Confirm & continue` → immediately sees a calibrated, spoiler-safe `Trees` drill ready to start!

### Journey 2: Scouting Another Handle vs. Personal Training
1. User is actively training as `shashank2401` (shown under `MY TRAINING`).
2. Presses `⌘K`, types `tourist`, hits Enter → Explore lens updates to `tourist` (`EXPLORE PUBLIC` card shows `tourist · Legendary GM 3900`).
3. Browses `tourist`'s Overview, Skill Map, and Contests. Notice: zero private training requests fire for `tourist` (preserving the strict `e2e/workflows.spec.ts` isolation invariant).
4. Clicks `Today` or `Practice` in `MY TRAINING` → smoothly switches main pane back to `shashank2401`'s private workspace with zero layout jump and zero handle confusion.

### Journey 3: Returning User Daily Coaching Loop (5–60 min)
1. Opens `/training` (**Today**).
2. Sees **3 due recalls** in Review Queue → clicks `Start Focus Review (3)` → completes 3 cards in Focus Review mode (`Reveal notes` → `Recalled 6d`), sees satisfying completion state.
3. Clicks `Head to Practice →` → chooses **Weak Topics** + `60m · 3` preset → clicks `Generate Weak Topics Set`.
4. Reviews 3 spoiler-safe problems → clicks **`Save & Start`** (single click that saves the planned session and immediately starts it — with secondary `Save for later` option!).
5. Solves Problem 1 on Codeforces → returns to tab → sees crisp teal banner `"Accepted on Codeforces! How did you solve it?"` → clicks `Solo` → optionally taps `Right` difficulty pill.
6. Gets stuck on Problem 3 → clicks `Stuck` → clicks **`Wrap up & finish`** → Wrap-Up modal pre-selects `Add to Retry reminders` for Problem 3 and `Done` for Problem 1 → adds 1-line takeaway & mistake tag (`Edge case`) → `Finish session`.
7. Mistake Intelligence and Progress immediately reflect the completed session; the next generated session automatically adapts to the feedback!

### Journey 4: Contest Replay → Upsolve → Recall
1. Opens `/u/:handle/contests` → clicks latest contest in left master list.
2. Inspects visual `+minutes` solve timeline and problem scorecard → sees Problem `D` (`1700`) marked `Missed`.
3. Clicks **`Upsolve missed problems →`** → lands in `/training/practice?mode=Upsolve` with `Upsolve` pre-selected and 1 click away from generating a focused upsolve session.
4. Solves Problem `D` with editorial during the session → Wrap-Up automatically defaults Problem `D` to **Add to Revision** so the user recalls the trick 2–3 days later.

### Journey 5: Guest → Signed-In Cloud Migration (Preserving RV-01 / RV-05 / RV-07)
1. Guest has built 3 sessions and 8 notes locally in `localStorage`.
2. Clicks `Guest` in top bar → opens Account Dialog → clicks `Continue with GitHub` or `Continue with Google`.
3. Returns signed in → inside `My Training`, sees a calm, clear **Import Banner**: *"Found 3 local sessions and 8 notes on this device for `shashank2401`. Sync them to your cloud account?"* (with any legacy-key option cleanly tucked under an expandable `"Include older local data"` toggle).
4. If both cloud and guest have an active session (RV-05), a crisp two-option Conflict Resolution dialog lets the user choose which active session stays live while explicitly preserving all outcomes from both.

---

## 5. Screen-by-Screen Experience Specifications

### 5.1 Landing (`/`) — `src/views/Landing.tsx`
- **Goal:** Communicate clear competitive programming value in 3 seconds; get the user into a real profile or their training hub in 1 click.
- **Header:** Slim `h-14` bar: `BrandMark + CF Intelligence`, `Compare` button, `My Training` subtle link (if training handle exists), `AccountMenu`, Theme toggle.
- **Hero (2-column on desktop, stacked on mobile):**
  - Eyebrow (sentence case, subtle pill, NOT uppercase monospace): `Free · Public Codeforces API · No account required`
  - Headline (`text-4xl sm:text-5xl font-semibold tracking-[-0.03em]`):
    - Single mode: **"Know where you're stuck. Train what raises your rating."**
    - Compare mode: **"Compare two Codeforces profiles side by side."**
  - Subtitle (`max-w-lg text-base text-muted`): *"Turn your public Codeforces history into clear topic readiness maps, contest replays, spoiler-safe practice sets, and spaced revision."*
  - Primary Action Card: Segmented toggle (`Analyze a handle` | `Compare two`), crisp command-style input + primary CTA (`Analyze →` / `Compare →`), and clickable sample chips (`shashank2401`, `tourist`, `Petr`) with rank dots.
  - Secondary CTA row: `Open My Training` button (shows active handle badge if set) + quiet trust row (`Works immediately as guest · Optional GitHub/Google sync`).
- **Interactive Preview Card (Right Column):**
  - Keep the 3-tab interactive preview, updated to reflect the **new plain-English UI**:
    - Tab 1 `Overview`: 3 KPIs (`1651 Expert`, `1,012 Solved`, `14d Streak`) + smooth Rating Trajectory SVG.
    - Tab 2 `Skill Map`: 3 visual readiness rows (`trees ~1510 · -141 · Needs focus`, `dp ~1545 · -106`, `binary search ~1745 · +94 · Strength`) with centered gauge bars (ZERO `"residual vs expected curve"` or `"Base 1651"`!).
    - Tab 3 `Practice`: 3 spoiler-safe session slots (`Warm-up 1400`, `Target 1600`, `Stretch 1800`) + `"Tags hidden until solved"`.
- **3-Pillar Capability Strip Below Fold:**
  - Plain, outcome-oriented cards (replace technical implementation descriptions):
    1. **Honest profile analytics** — *"Track rating progress, difficulty curves, and timezone-accurate streaks without scraping."*
    2. **Clear topic readiness** — *"Spot exactly which topics and rating bands hold you back—separating low-data topics from real gaps."*
    3. **Structured practice & recall** — *"Run timed spoiler-safe sessions, tag recurring mistakes, and review key ideas before you forget them."*

### 5.2 My Training · Today (`/training`) — `src/TrainingPanels.tsx` (`TodayPanel`)
- **Goal:** Answer *"What should I do in the next 30–60 minutes?"* in one glance.
- **Layout:**
  1. **Workspace Status Strip (Subtle, 1 line — replaces heavy card):** Only shown prominently if Guest mode (`"Guest mode · Saved in this browser — Sign in to sync across devices"` with inline `Sign in` link) or if `v1Locked` / import available / sync incomplete. Signed-in users do NOT need a giant card reminding them `"Private workspace · Saved to your account"` on every page!
  2. **Hero Card — "Your next move"** (subtle radial/linear teal wash `hero-wash`, max 1 hero per page):
     - **State A (Active session exists):** `"Continue your {mode} session"` · progress dots (`2 of 4 solved`, subtle callout if public AC detected) · live monospace elapsed time (`24:18 / 90m`) · primary CTA **`Resume Session →`**.
     - **State B (Planned session exists, none active):** `"Ready to start: {mode} session"` · `{count} problems · {minutes} min budget` · primary CTA **`Start Session →`**.
     - **State C (No active/planned session, reviews due):** `"Clear {N} due reviews (~{N*2} min)"` · primary CTA **`Start Focus Review →`** + secondary CTA `Plan new practice`.
     - **State D (Fresh start / empty workspace):** `"Build your first calibrated practice set"` · 1-sentence explanation · primary CTA **`Generate Balanced Set →`**.
  3. **2-Column Actionable Row:**
     - **Left — Review Queue Card:** Clean count pill (`{dueRevisions} due today` or `All caught up`), concise line showing `Retry reminders ({dueRetries})` separately, and single CTA (`Start Focus Review` or `Open Journal`).
     - **Right — 7-Day Momentum Card:** Compact 7-day visual bar rhythm (computed from existing session/review timestamps in `doc`) + human-readable counts: **`{independent}` solved solo · `{assisted}` with help · `{reviews}` reviewed** *(with subtle tooltip/footnote if `unknownLegacy > 0`)*.
  4. **Bottom — Mistake Focus Strip:**
     - If `mistakes.sufficientEvidence`: Highlights top recurring mistake (`"{category} appeared {recentCount} times in 30 days"`, trend badge vs prior 30d) + `View patterns` + primary **`Drill this →`**.
     - Else: Compact calm progress bar (`"Log {minRequired} mistakes during session wrap-up to unlock pattern insights ({totalClassifiedAll}/{minRequired})"`).

### 5.3 My Training · Practice (`/training/practice`) — `src/Training.tsx` + `src/TrainingSession.tsx`
- **Goal:** Make starting a calibrated session take 2 clicks, and make running an active session calm and clutter-free.
- **Top Section — Active / Selected Session Runner** *(rendered when `plan` exists; collapsed/hidden when user has no sessions)*:
  - **Clean Header:** Session title (`Active Session` / `Planned Session` / `Completed Session`), Mode badge, **Session Switcher Popover** (replaces raw `<select>` of ugly timestamps with a clean popover listing mode, date, state badge, and completion ratio), `Delete` icon button (triggers existing Radix confirmation dialog), and primary lifecycle button (`Start practice` when Planned; **`Wrap up & finish`** when Active).
  - **Progress & Timer Strip:** Slim progress bar (`2 of 4 solved`) + monospace timer (`31:08 / 90m`) + quiet `Tags hidden` pill. *(Move the `"Elapsed time includes breaks..."` note into a tooltip on the clock icon!)*
  - **Clean Problem Rows (Fixing the 10-button clutter):**
    - Row left: Role badge (`Warm-up`, `Target`, `Stretch`, `Challenge`), `RatingPill`, `ProblemLink` (spoiler-safe), plus compact logged chips (`12m`, `Edge case`, `Right`) when present.
    - Row right (Active, unlogged, no Public AC banner):
      - Primary quick button: **`Solved Solo`**
      - Compact split/secondary pills: `Hint`, `Editorial`, `Stuck` (and `Skip` inside a subtle `⋯` menu or quiet ghost button) — clean visual hierarchy with 1 primary and 3 quiet options, NEVER 6 identical buttons + a floating `<select>`!
      - Difficulty feedback (`Easy` / `Right` / `Hard`) appears as a sleek 3-pill inline micro-bar **only after an outcome is logged** (or inside the inline `Edit` drawer), eliminating the unlabelled `Feedback ▾` dropdown on untouched problems!
    - **Public AC Banner** *(when `acCandidate` detected)*: Warm teal-tinted inset strip directly inside the problem row: *"Accepted on Codeforces! How did you solve it?"* → `[Solo]` `[With hint]` `[Editorial]` `[Dismiss]`. Preserves 100% explicit per-item confirmation!
    - **Inline Edit Drawer** *(on clicking `Edit` on a logged item)*: Clean 2-row form for Outcome, Difficulty feel (`Easy / Right / Hard`), Mistake category, Minutes spent, and 1-line Takeaway (preserving `MAX_REFLECTION_LENGTH` = 500 & blur/save behavior).
  - **Secondary Session Actions:** Quiet footer links: `Finish without wrap-up` and `Abandon session` (never competing visually with `Wrap up & finish`).
  - **Wrap-Up Dialog (`WrapUpDialog`):** Keep all RV-08 draft-preservation & error-handling logic intact; upgrade layout to clean item cards with segmented 3-way pill (`Skip queue` | `Add to Revision` | `Add to Retry`), clean mistake select, and takeaway input with live character counter (`0/500`).
- **Bottom Section — Intent-First Session Builder** *(when an Active session is open, keep Builder below in a clean card; when no Active session exists, Builder is primary)*:
  - **6 Visual Mode Cards (2×3 grid on desktop, 2-col on mobile)** with crisp plain-English descriptions:
    - `Balanced` — *"Warm-up, target difficulty, and one stretch problem"*
    - `Weak topics` — *"Focus on topics holding back your rating"*
    - `Progression` *(subtitle: "Level up +200")* — *"Push 200 points above your comfort zone"*
    - `Speed` *(subtitle: "Speed drill")* — *"Faster fluency problems to build rhythm"*
    - `Retry` *(subtitle: "Retry stuck")* — *"Return to unresolved problems after a break"*
    - `Upsolve` — *"Finish problems missed in recent contests"*
    - *(Note: Preserve underlying `modes` enum strings `"Balanced" | "Weak topics" | "Progression" | "Speed" | "Retry" | "Upsolve"` and button accessible names so API & E2E contracts stay 100% compatible!)*
  - **Quick Controls Row (2 inputs visible by default):**
    - **Session Length Presets:** `30m · 2`, `60m · 3`, `90m · 4`, `120m · 5` (updates `minutes` & `count` together cleanly).
    - **Focus Topic Input** (with quick clickable chips from the user's top 3 focus topics if overview assessment is loaded!).
    - Primary CTA: **`Generate session`**.
  - **Collapsible `"Fine-tune difficulty & filters"` Panel** *(collapsed by default unless non-default min/max/target/fresh values are set)*:
    - Contains `Rating goal` (`Auto`), `Min difficulty` (`Auto`), `Max difficulty` (displays empty / `"No limit"` when `5000`, storing `5000` on submit/state so backend contract is untouched!), exact `Problems`, exact `Minutes`, and `Fresh problems only` checkbox.
  - **Generated Session Preview:**
    - Header: `"Recommended set ({N} problems)"` + `Reveal all tags` toggle + **`Save & Start`** (primary when no active session conflicts) + **`Save for later`** (secondary; primary when an active session already exists!).
    - Problem rows: Role badge, RatingPill, ProblemLink, plain-English `publicSummary`, per-item Eye button to reveal tags & rationale, and clean Bookmark icon button.
    - Fallback / Partial / Empty states: Friendly plain-English message + prominent **1-click Recovery Action buttons** (`diag.suggestedActions`). Move raw pipeline counts (`Pool 9421 · Unsolved 8410...`) inside an optional `<details>` `"See filter counts"` toggle!

### 5.4 My Training · Revision & Journal (`/training/revision`) — `src/Training.tsx` + `src/TrainingRevision.tsx` + `src/TrainingPanels.tsx`
- **Goal:** Turn an overwhelming 80-button wall into a calm, rewarding 5-minute spaced-recall habit.
- **Consolidated 4-Tab Bar:**
  1. **`Review Queue`** *(default — shows Focus Review mode when due items exist, with a clean `Focus Mode | List View` toggle!)*
  2. **`Mistake Insights`** *(Mistake Intelligence 30d trends + Mistake × Topic intersections)*
  3. **`Bookmarks`** *(Saved for later — explicitly separate from overdue pressure)*
  4. **`Mastered`** *(Retired victories — clean list with `Reactivate` button)*
- **Focus Review Mode (Default when `dueRevisions.length > 0`):**
  - Centered single-card flow (`max-w-2xl`): shows `Card 1 of 5` (top-5 daily focus batch, with link `"View all {N} due"` when > 5).
  - Card top: Problem link (`showExternal`), `RatingPill`, overdue badge (`2d overdue` or `Due today`), mistake category chip.
  - Recall prompt: *"Before peeking, can you outline the key observation, invariant, or edge case?"*
  - Revealable personal notes box: Hidden behind **`Reveal my notes`** button (so the user genuinely tests recall first!). Once revealed, displays notes cleanly with a quiet `Edit note` inline toggle (NO always-open `<textarea>`!).
  - **4 Crisp Recall Buttons** (with live next-interval preview from `previewNextIntervalDays()`):
    - `Forgot` (`Tomorrow` / `{d}d`) — subtle rose border
    - `Needed Hint` (`{d}d`) — subtle amber border *(preserves `hard` grade)*
    - `Recalled` (`{d}d`) — primary teal button *(preserves `good` grade)*
    - `Effortless` (`{d}d`) — subtle emerald border *(preserves `easy` grade)*
  - Secondary row: `Snooze 1 day` (`+24h`), `Retire as Mastered` (shown prominently when `canGraduateMastered(n)` is true!), and `<details> Schedule details` containing `Independent streak · Ease factor (EF) · Interval · Lapses · Review history`.
  - When all focus cards are cleared → celebratory, calm **All Caught Up** state with button to `Practice` or `View Retry Reminders`.
- **List View (Review Queue & Retry Reminders):**
  - Cleanly grouped into collapsible sections: **Due for recall**, **Retry reminders (unresolved)**, and **Scheduled upcoming**.
  - Each item is a **compact 1-line scannable row** (Problem, Rating, Status badge, Mistake tag, 1-line note preview) that expands smoothly on click into the full editable `RevisionCard` (textarea, mistake select, `Used editorial` checkbox, grade buttons, review history, `Remove`).
  - *(Note: When `v1Locked` is true in Stage 1, cleanly render the lossless V1 review controls `Mark reviewed` / `Again` with a single calm top notice explaining that 4-grade recall activates once Workspace V2 writes are enabled.)*
- **Mistake Insights Tab (`MistakePatternsPanel`):**
  - Horizontal bar visualization of 30-day mistake categories with clean trend deltas (`+3 vs prior 30d` in amber, `-2` in emerald) and 1-click `Drill {mode}` button.
  - **Mistake × Topic Intersections:** Translate `"1.5 weighted (3 problems)"` into clean human phrasing: **`Appeared across 3 {topic} problems`** (keeping exact weighted score in a tooltip/subtext).

### 5.5 My Training · Progress & History (`/training/progress`) — `src/TrainingPanels.tsx` (`ProgressPanel`)
- **Goal:** Give an honest, motivating view of training growth without statistical jargon.
- **4 Clean Summary Cards:**
  1. **Solo Solve Rate** (`68%` · *"17 of 25 solves without hints"*; or calm *"Log 3 solves to unlock"* when `< 3`).
  2. **Assisted & Stuck** (`8 assisted · 4 stuck` · *"3 hint · 5 editorial · 2 skipped"*).
  3. **Difficulty Worked** (`1620` · *"Top 25% at 1800 · +40 vs prior 30d"*).
  4. **30-Day Recall** (`82%` · *"14 recalled solo · 3 mastered"*).
- **Compact Mistake Summary Strip** linking to `Mistake Insights`.
- **Visual Session History Archive:**
  - Each session row displays mode, date, completion fraction, AND **color-coded mini outcome dots** (emerald = solo, amber = hint/editorial, rose = stuck, slate = skipped/legacy) so the user can scan weeks of practice quality at a glance!
- **Quiet 1-Line Honesty Footer:** *"Summarizes your self-logged training workspace — separate from official Codeforces ratings."*

### 5.6 Explore · Overview (`/u/:handle/overview`) — `src/views/Overview.tsx` + `src/Charts.tsx`
- **Goal:** Cut the current 11-block wall down to **4 cohesive acts** while preserving every single data point.
- **Act 1 — 4-KPI Executive Strip** (replaces 5 KPIs + redundant monospace telemetry strip):
  1. **Rating** *(Official CF)*: Rank-colored rating (`1651`), inline latest delta pill (`+60`), subtitle `Expert · Peak 1710 · 114 contests`.
  2. **Problems Solved**: Unique solves (`1,012`), subtitle `995 rated · median 1200`.
  3. **First-Try Solve Rate**: Lifetime rate (`57%`), subtitle `604 of 1,060 attempted` + tooltip.
  4. **Solve Streak**: Current new-solve streak (`14 days`) + status pill (`Active` / `Pending today` / `Broken`), subtitle `Best 41 days · {zone}`.
  - *(When a date or min-difficulty filter is active, show a slim 1-line dismissible active-filter summary chip bar right above Act 1: `Filtered: 2026-09-16 → Today · 1400+ · 84 attempted · 71 solved [Clear]`.)*
- **Act 2 — Single Coaching Spotlight:**
  - Plain-English takeaway from `assessment.topics[0]`: e.g. **"Focus area: Trees — 3 of 9 solved in 1600–1799 (estimated ~1510)"** with primary CTA (`Inspect Skill Map →` or `Practice Trees →`).
- **Act 3 — Primary Charts (2-col grid):**
  - **Rating Progression** (`AreaChart`): Subtle CF rank bands, crisp crosshair tooltip showing contest name, rank, rating transition, and delta, plus provenance label `Official Codeforces`.
  - **Solved by Difficulty** (`BarChart`): Rank-colored rounded bars + subtle vertical reference line marking the user's current rating so they instantly see if they're solving too far below their level!
- **Act 4 — Consistency & Tabbed Breakdowns (2-row / 2-col clean close):**
  - **Activity Heatmap & Streaks Card:** Full 52-week contribution heatmap + clean 3-tab streak toggle (`New solves` | `Any AC` | `Any submission`) displaying Current, Status, Current span, Best, and Best span cleanly (replacing the dense 5-column table).
  - **Unified Breakdowns Card (5 Tabs):**
    - `Topics` (horizontal distribution bars)
    - `Verdicts` (color-coded bars)
    - `Languages & Modes` (side-by-side Languages [Submissions/First solves toggle] + Participation modes)
    - `Recent Contests` (last 5 rated contests + Contest Record summary: upsolved count, attempts/solve, best/worst rank)
    - `Monthly Pace` (monthly first-solves table with mean difficulty)
  - Cuts vertical scroll height by **~55%** with zero data lost!

### 5.7 Explore · Skill Map (`/u/:handle/skills`) — `src/views/Skills.tsx`
- **Goal:** Transform the most intimidating screen in the app into its crown jewel.
- **Page Header:** `"Skill Map"` + 1-line subtitle: *"Estimated topic readiness relative to your ~{Math.round(userProf ?? anchorB)} overall level."* + right-aligned `How estimates work` toggle (clean disclosure panel explaining graded outcomes, 120-day recency decay, target-band bottleneck rule, and honest heuristic caveat).
- **Spotlight Banner ("Highest-Leverage Focus"):**
  - Clean rose/amber/teal left-accent card highlighting the #1 actionable topic in plain English:
    - Bottleneck: *"Trees — Bottleneck in {min}–{max} ({wins} of {count} solved)"*
    - Stale: *"Combinatorics — No rated attempts in {age}. Run a quick refresh."*
    - Coverage gap: *"Flows — Core topic for this tier with no attempts yet (not a proven weakness)."*
  - Single clear CTA: **`Practice {tag} →`** / **`Diagnose {tag} →`**.
- **Compact Controls Row:** Search input (`Filter topics…`) + View toggle (`Grouped` [default] | `All sorted`) + Sort select (`Priority`, `Readiness level`, `Most practiced`, `Most unresolved`).
- **Grouped Readiness Sections (Default View):**
  1. **`Needs Focus`** (`priority_weakness` + `relative_weakness`) — expanded by default.
  2. **`Needs Refresh`** (`stale`) — expanded if non-empty.
  3. **`On Track & Strengths`** (`strength` + `on_track`) — expanded (or compact 2-col preview if > 10 items).
  4. **`Not Enough Data Yet`** (`low_evidence` + `coverage_gap` + `unseen` curriculum gaps) — **collapsed or compact chip shelf by default**, explicitly labeled *"Not proven weaknesses — try a few problems to measure"*.
- **Clean Topic Row (Surface Layer 1):**
  - Left: Topic name (`Inter` semibold, NOT monospace!) + at most 1 plain-English callout pill when triggered:
    - `targetZone.bottleneck` → **`Stuck at {min}–{max}`** (replaces `Band wall`)
    - `contestComparison.gap` → **`Harder in contests`** (replaces `Contest gap`)
  - Center: **Centered Readiness Gauge Bar** (horizontal bar with center baseline tick; extends left in rose/amber for negative gap, right in emerald for positive gap) + **`~1510 (-141)`** (or `Low data` in muted slate when unsupported). **NO `m=14.2` printed on the row!**
  - Right: Solve fraction `18/29 · 62%` + expand chevron.
- **Expanded Topic Detail (Layer 2 & Layer 3):**
  - **Rating Band Breakdown** (`bands200`): Color-tinted horizontal chips (`1200–1399: 6/6`, `1600–1799: 3/9` highlighted in rose when bottleneck!).
  - **Context & Recency Row:** `Official contests: 4/8` · `Practice: 14/21` · `First-try: 11` · `Last 90d: 6 attempts ({trend})`.
  - **Action Button:** `Practice {tag} →`.
  - **Collapsible `Model telemetry` micro-disclosure (Layer 3):** `Evidence mass: 14.2 (High) · Clipped: none · Legacy V1 index: -5 pts`.

### 5.8 Explore · Contests (`/u/:handle/contests`) — `src/views/Contests.tsx`
- **Goal:** Lichess-style instant contest inspection and upsolve launchpad.
- **Desktop 2-Pane Master-Detail Layout** (`grid-cols-[300px_1fr]`, stacks with a clean contest picker drawer on `< lg:`):
  - **Left Master List:** Search input + 3-way filter pills (`All` | `Official` | `Virtual`) + scrollable list of contests showing contest name, solve count (`4 solved`), rank (`#1149`), and colored rating delta badge (`+60`). Active item highlighted cleanly in `accent-soft`.
  - **Right Replay Pane:**
    1. **Contest Hero Header:** Contest name, date, Official/Virtual badge (never raw `CONTESTANT`), Rank `#1149`, Rating `1591 → 1651 (+60)`, First AC `+14m`, and primary **`Upsolve missed →`** CTA when missed problems exist.
    2. **Visual Solve Timeline:** Interactive horizontal track of submission chips (`A +14m ✓`, `B +25m ✓`, `C +44m ✗`, `C +51m ✓`); clicking any chip shows problem link, language, and verdict directly below.
    3. **Problem Scorecard Table:** `Problem`, `Difficulty`, `Failed tries`, `Result` (`Solved +14m` / `Upsolved later` / `Missed`), optional spoiler-guarded `Tags` column controlled by `Reveal tags` button.
    4. **Collapsible Submission Logs:** `Contest submissions ({N})` and `Practice submissions ({M})` tucked cleanly in expandable accordions below the scorecard.

### 5.9 Explore · Submissions (`/u/:handle/submissions`) — `src/views/Submissions.tsx`
- Clean single-row filter bar: Search input + `Verdict` / `Language` / `Mode` dropdowns (humanizing `CONTESTANT` → `Official`, `PRACTICE` → `Practice`, `VIRTUAL` → `Virtual`, `OUT_OF_COMPETITION` → `Out of contest` in display labels while sending exact API query values!).
- Clean sticky-header table with humanized verdict badges (`Accepted`, `Wrong Answer`, `TLE`, `MLE`, `Runtime Error`, `Compile Error`) and crisp pagination footer.

### 5.10 Explore · Compare (`/u/:handle/compare` & `/compare/:a/:b`) — `src/views/Compare.tsx`
- **Compact Dual-Handle Bar:** `[shashank2401]` `vs` `[Enter handle…]` + `Swap` icon button + `Compare` CTA.
- **Head-to-Head Scorecard (When 2 handles loaded):**
  - Shared rated contests visual tug-of-war bar (`shashank2401: 12 wins` · `Draws: 1` · `Peer: 8 wins`).
  - 4-card key metric comparison (`Rating`, `Unique Solves`, `First-Try Solves`, `Best Streak`) with clean delta pills.
  - Full-width overlaid `Rating Progression` chart.
  - **Tabbed Comparison Card** (`By Difficulty` | `By Topic` | `Shared Contests`) — replaces the giant concatenated 60-row table!
- **Similar-Rating Peers (When no opponent selected):** Clean card titled `"Compared with {N} peers near your rating (±150)"` with calm 1-line honesty subtitle (*"Sample of recently synced profiles on CF Intelligence — not global Codeforces percentiles"*).

### 5.11 Account Dialog & Special States (`src/Account.tsx`, `src/Dashboard.tsx`, `src/Training.tsx`)
- **Account Dialog:**
  - *Signed out:* Clear 3-bullet benefit list ("Sync sessions across devices", "Keep mistake journal & recall schedule", "Export JSON anytime") + clean GitHub & Google buttons + `Continue as guest`.
  - *Signed in:* Clean Preferences form (`Default handle`, `Default timezone`), compact `Sessions & Data` row (`Export JSON`, `Sign out`, `Sign out everywhere`), and collapsed `Danger Zone` (`Delete account` with `DELETE` confirmation).
- **Loading / Syncing / Partial / Error / Empty States:**
  - **Skeletons:** Layout-matched skeletons for KPI cards, charts, skill groups, and session rows (never generic empty boxes).
  - **Initial Sync / Partial Data:** Calm inline progress banner (`"Syncing shashank2401… 1,200 submissions loaded. Counts update automatically as history finishes."`).
  - **Failed Sync:** Clear rose alert with specific reason, cooldown timer if active, and prominent `Retry sync` button (preserving last good snapshot visibly underneath!).
  - **Empty States:** Always action-oriented (e.g., `"No sessions yet"` → 1-click `Generate Balanced Set`; `"No matching problems"` → 1-click `diag.suggestedActions` recovery buttons).
  - **Stage-1 `v1Locked` & RV-01 Legacy Divergence:** Calm, concise single-line banner with expandable `"Details"` disclosure so power/edge-case recovery works cleanly without walls of technical jargon.

---

## 6. Visual Design System & Interaction Language

> **Baseline, not ceiling:** The tokens, typography scale, and surface rules below define a disciplined starting baseline. Astra has full creative freedom to refine palette nuance, surface depth, typographic presence, data-visualization craft (charts, gauges, heatmaps, contest timelines), spacing rhythm, and tactile micro-interactions to build a **distinctive, cohesive, premium competitive-programming identity** rather than a generic dashboard template.

### 6.1 Starter Color Tokens (`src/index.css`)
Suggested upgrade to existing CSS custom properties (`[data-theme="light"]` & `[data-theme="dark"]`, zero new runtime dependencies):

| Token | Light ("Editorial Paper") | Dark ("Obsidian Studio") | Usage |
|---|---|---|---|
| `--bg` | `#F8F9FA` | `#0B0D12` | App canvas |
| `--surface` | `#F1F3F5` | `#11141C` | Left rail, inset wells, segmented control tracks |
| `--card` | `#FFFFFF` | `#151923` | Primary cards & containers |
| `--card-elevated` | `#FFFFFF` | `#1B202D` | Popovers, dialogs, inputs, hover surfaces |
| `--fg` | `#0F172A` | `#F1F5F9` | Primary headings & ink |
| `--fg-secondary` | `#334155` | `#CBD5E1` | Secondary body & table values |
| `--muted` | `#64748B` | `#94A3B8` | Subtitles, metadata, inactive nav |
| `--subtle` | `#94A3B8` | `#64748B` | Icons, dividers, placeholders |
| `--border` | `#E2E8F0` | `rgba(255,255,255,0.08)` | 1px hairlines |
| `--border-strong` | `#CBD5E1` | `rgba(255,255,255,0.16)` | Interactive hover borders |
| `--accent` / `--accent-solid` | `#0D9488` / `#0F766E` | `#2DD4BF` / `#14B8A6` | Signature primary CTA, active nav, live indicators |
| `--coaching` / `--coaching-soft` | `#4F46E5` / `rgba(79,70,229,0.09)` | `#818CF8` / `rgba(129,140,248,0.12)` | Subtle distinction for model-estimated coaching cues |
| `--positive` / `--positive-soft` | `#059669` / `rgba(5,150,105,0.10)` | `#34D399` / `rgba(52,211,153,0.12)` | Strengths, Solo solves, positive deltas |
| `--warning` / `--warning-soft` | `#D97706` / `rgba(217,119,6,0.11)` | `#FBBF24` / `rgba(251,191,36,0.12)` | Refresh/Stale, Hints, Pending today, Due reviews |
| `--negative` / `--negative-soft` | `#E11D48` / `rgba(225,29,72,0.10)` | `#FB7185` / `rgba(251,113,133,0.12)` | Priority focus, Bottlenecks, Stuck, Destructive |

*Codeforces official rank colors in `src/lib/utils.ts` (`rankInfo`, `difficultyHex`) are preserved faithfully.*

### 6.2 Typography Scale & Monospace Rule
- **Fonts:** Already self-hosted `@fontsource-variable/inter` + `@fontsource-variable/jetbrains-mono`.
- **Scale:**
  - Page / Hero title: `20px–24px` (`text-xl sm:text-2xl font-semibold tracking-[-0.025em]`)
  - Landing headline: `36px–48px` (`text-4xl sm:text-5xl font-semibold tracking-[-0.035em] leading-[1.08]`)
  - Section title: `15px` (`text-[15px] font-semibold tracking-[-0.015em]`)
  - Card title: `14px` (`text-sm font-semibold tracking-[-0.01em]`)
  - Body / Descriptions: `13px–14px` (`text-[13px]` / `text-sm`, `leading-relaxed`)
  - Metadata / Labels: `12px` (`text-xs font-medium`, **sentence case**) — eliminate unreadable `9px–10px` uppercase monospace badges!
- **Strict Monospace Rule:** Use `font-mono tabular-nums` **ONLY** for ratings (`1651`), problem codes (`1980D`), counts/fractions (`18/29`), deltas (`+60`, `-141`), timers (`31:08`), dates (`2026-07-16`), and keyboard shortcuts (`⌘K`). Never use `font-mono uppercase` for prose labels or navigation headers.

### 6.3 Surface Elevation, Spacing & Motion
- **Radius:** `rounded-xl` (`12px`) for primary cards, `rounded-2xl` (`16px`) for hero cards & dialogs, `rounded-lg` (`8px`) for buttons, inputs, and inset wells, `rounded-md` (`6px`) for badges/pills.
- **Spacing:** `gap-5` (`20px`) between page sections, `p-5` (`20px`) inside primary cards (`p-4` on mobile), max content width `max-w-[1160px]` inside the unified shell for comfortable scanning without ultra-wide tables.
- **Motion:** Crisp `150ms cubic-bezier(0.16, 1, 0.3, 1)` transitions on accordions, card focus reveals, and progress bars. Global `@media (prefers-reduced-motion: reduce)` rule in `src/index.css` remains strictly enforced.

---

## 7. Terminology, Microcopy & Analytical Communication Guide

### Complete Before → After Terminology Dictionary

| Current Copy (Internal / Jargon) | Redesigned Copy (Clear / Human) | Layer / Disclosure Rule |
|---|---|---|
| `Codeforces Telemetry & Practice Engine` | `Free · Public Codeforces API · No account required` | Landing eyebrow |
| `m=14.2` (on every skill row) | *(Removed from Layer 1)* → `Evidence mass: 14.2 (High)` | Layer 3 (`Model telemetry` disclosure) |
| `Difficulty anchor` / `Personal baseline ~1651` | `Estimated readiness relative to your ~1651 level` | Skill Map subtitle |
| `Band wall` | `Stuck at 1600–1799` | Layer 1 pill (uses exact `targetZone.min–max`) |
| `Contest gap` | `Harder in contests` | Layer 1 pill |
| `Target-band bottleneck (3/9 in 1400–1900)` | `Bottleneck in 1400–1900 (3 of 9 solved)` | Layer 1 spotlight |
| `Relative lag` / `Priority focus` | Grouped under `Needs Focus` | Group header replaces micro-jargon |
| `Coverage gap` / `Low evidence` / `Unseen core topics` | Grouped under `Not Enough Data Yet` (*"Not proven weaknesses"*) | Clearly separated at bottom |
| `V1 index: -5 pts` / `clipped high` | `Legacy V1 index: -5 pts · Clipped: high` | Layer 3 (`Model telemetry`) |
| `CONTESTANT` / `OUT_OF_COMPETITION` | `Official` / `Out of contest` | Display label only (API value unchanged) |
| `WRONG_ANSWER` / `TIME_LIMIT_EXCEEDED` | `Wrong Answer` / `TLE` | VerdictBadge display formatting |
| `Max difficulty: 5000` | Placeholder `No limit` (maps to `5000` internally) | Practice Builder `Fine-tune` panel |
| `0 indep · 0 assisted · 0 rev / 7d` | `6 solved solo · 2 with hints · 9 reviewed` | Today Momentum card |
| `Streak 2 · EF 2.50 · 6d · 1 lapse` | *(Hidden from card header)* → `Schedule details` disclosure | Layer 3 on Revision card |
| `Forgot (1d)` / `Hard (3d)` / `Good (6d)` / `Easy (10d)` | `Forgot (Tomorrow)` / `Needed Hint (3d)` / `Recalled (6d)` / `Effortless (12d)` | Focus Review grade buttons |
| `1.5 weighted (3 problems)` | `Appeared in 3 {topic} problems` *(weighted score in tooltip)* | Mistake Insights |
| `Pool 9421 · Unsolved 8410 · Topic 312...` | Human explanation + 1-click recovery buttons (`See filter counts` in `<details>`) | Practice empty/partial diagnostics |
| `Unverified public handle` (banner on every Training screen) | Quiet handle pill + clear 1-line note inside Handle Switcher & `Data & model info` | Preserves honesty without constant alarm |

### Non-Negotiable Analytical Honesty Rules (Preserved 100%)
1. **Official vs. Estimated vs. Journal** must never be blurred:
   - Official CF ratings/counts carry `Official CF` provenance (never imply skill estimates are official ratings).
   - Skill Map levels always carry the `~` prefix (`~1510`) and explicit subtitle *"Estimated topic readiness"*.
   - Training Progress explicitly states it reflects self-logged sessions & reviews.
2. **Low-data topics are NEVER labeled weak:** Topics with `confidence === "low" || "unseen"` or `status === "coverage_gap"` stay strictly in `Not Enough Data Yet`.
3. **Public AC is NEVER auto-confirmed:** Explicit per-item user confirmation (`Solo` / `With hint` / `Editorial` / `Dismiss`) remains mandatory.
4. **Calendar & Streak honesty:** Keep all three streak definitions (`New solves`, `Any AC`, `Any submission`), timezone selector, and `"pending today"` semantics intact.
5. **Spoiler safety:** Tags stay hidden by default across Practice recommendations, Active Sessions, and Contest Scorecards until explicitly revealed.

---

## 8. Responsive & Accessibility Requirements

### Breakpoint Contracts
- **`375px–639px` (Mobile):** Single-column cards, 2-col KPI strip (2×2), compact top bar (`52px`), bottom tab bar (`56px`, `pb-20` on `<main>`), filter controls inside Popover/Sheet, master-detail Contests uses a clean top contest selector + full-width replay pane, zero horizontal page overflow (`overflow-x-clip`).
- **`640px–1023px` (Tablet):** 2-column grids for Today cards & charts; slide-over drawer for left rail or bottom nav bar.
- **`1024px–1440px+` (Desktop):** Persistent `232px` left rail + fluid centered main pane (`max-w-[1160px]`); 2-pane master-detail on Contests; 4-column KPI strip on Overview & Progress.

### Accessibility (WCAG 2.1 AA)
- **Contrast:** ≥ 4.5:1 for all body/label text and badges in both Light and Dark modes; ≥ 3:1 for chart strokes, gauge bars, and UI borders.
- **Touch targets:** Minimum `36px–40px` height (`h-9` / `h-10`) for all primary mobile controls and bottom nav tabs; no dense clusters of `24px` buttons.
- **Keyboard & Focus:**
  - Global `⌘K` / `Ctrl+K` opens the unified Command Palette.
  - Inside Focus Review mode: `Space` reveals notes, `1`/`2`/`3`/`4` grades `Forgot` / `Needed Hint` / `Recalled` / `Effortless` (only when focus is not inside an input/textarea!).
  - Visible `2px` focus rings (`:focus-visible`) on every interactive element.
  - Proper semantic landmarks (`<aside>`, `<header>`, `<nav aria-label="...">`, `<main>`), `aria-expanded`, `aria-current="page"`, `role="status"` / `role="alert"` for sync/error/save feedback.
  - All Radix `Dialog` / `Popover` / `Tooltip` focus trapping and Escape dismissal preserved.

---

## 9. Visual Mockups & Interactive Prototype Reference

### Accompanying Design Artifacts (Conceptual References Only)
Alongside this specification, three visual design mockups and a clickable multi-screen interactive HTML prototype are checked into `docs/archive/design/` to validate information architecture and interaction flow:
- **Interactive Prototype:** [`docs/archive/design/cf_intelligence_prototype.html`](design/cf_intelligence_prototype.html) — standalone clickable conceptual UX reference demonstrating the unified `AppShell`, `Today`, `Overview`, grouped `Skill Map` with expandable bands + `How estimates work`, `Practice` active runner + quick-start builder, `Focus Review` card grading, `Filters` popover, `⌘K` palette, and `Data & model info` modal.
- **Visual Mockups:**
  - [`docs/archive/design/redesign_today_hub.jpg`](design/redesign_today_hub.jpg) — Dark Obsidian **My Training · Today** hub reference.
  - [`docs/archive/design/redesign_skill_map.jpg`](design/redesign_skill_map.jpg) — Light Editorial **Explore · Skill Map** grouped readiness reference.
  - [`docs/archive/design/redesign_practice_review.jpg`](design/redesign_practice_review.jpg) — Dark Obsidian **Active Practice Session** reference.
  - *(Ignore incidental generative-image artifacts such as a "PRO" badge—CF Intelligence is strictly free / ₹0).*
- **Implementation expectation:** Do **not** copy the prototype or mockups pixel-for-pixel. Use them to align on hierarchy and user flow, then push the real React/Tailwind/Recharts implementation substantially further in visual refinement, typographic craft, chart elegance, color nuance, and distinctive product identity.

### Embedded Structural Wireframes (Directional Layout Reference)

#### A. Unified AppShell (`≥ 1024px`)
```text
┌─────────────────────┬───────────────────────────────────────────────────────────────┐
│ [CF] CF Intelligence│ Explore / shashank2401 / Skill Map   [Filters] [⌘K] [● 2m] [G]│
├─────────────────────┼───────────────────────────────────────────────────────────────┤
│ MY TRAINING         │                                                               │
│ [shashank2401·Guest]│  Skill Map                                 How estimates work │
│  ● Today            │  Estimated topic readiness relative to your ~1651 level       │
│  ○ Practice   [Live]│                                                               │
│  ○ Revision     [5] │  ┌─────────────────────────────────────────────────────────┐  │
│  ○ Progress         │  │ Highest-leverage focus                                  │  │
│ ─────────────────── │  │ Trees — Bottleneck in 1600–1799 (3 of 9 solved) [Drill] │  │
│ EXPLORE PUBLIC      │  └─────────────────────────────────────────────────────────┘  │
│ ┌─────────────────┐ │                                                               │
│ │ shashank2401    │ │  Needs Focus (3)                              [Grouped|Table] │
│ │ ● Expert 1651   │ │  ┌─────────────────────────────────────────────────────────┐  │
│ └─────────────────┘ │  │ trees  [Stuck at 1600-1799]  [███|    ] ~1510 (-141) 62%│  │
│  ○ Overview         │  │   Bands: [1200: 6/6] [1400: 8/10] [1600: 3/9] [1800:1/4]│  │
│  ● Skill Map    [3] │  │   Official 4/8 · Practice 14/21 · 90d: 6   [Practice →] │  │
│  ○ Contests         │  │   ▸ Model telemetry (mass 14.2 · V1 -5 pts)             │  │
│  ○ Submissions      │  ├─────────────────────────────────────────────────────────┤  │
│  ○ Compare          │  │ dp     [Harder in contests]  [██ |    ] ~1545 (-106) 71%│  │
│                     │  └─────────────────────────────────────────────────────────┘  │
│ ─────────────────── │                                                               │
│ Data & model · Priv │  ▸ On Track & Strengths (14)     ▸ Not Enough Data Yet (8)    │
└─────────────────────┴───────────────────────────────────────────────────────────────┘
```

#### B. Focus Review Card (`/training/revision`)
```text
┌────────────────────────────────────────────────────────────────────┐
│  [Focus Review (3)]  [Mistake Insights]  [Bookmarks]  [Mastered]   │
├────────────────────────────────────────────────────────────────────┤
│                 ┌──────────────────────────────────────┐           │
│                 │ Card 1 of 3     [2d overdue] [Edge]  │           │
│                 │                                      │           │
│                 │ [1600] 1923/D · Slimes ↗             │           │
│                 │ Can you recall the key observation?  │           │
│                 │                                      │           │
│                 │ [    Reveal my notes & grade    ]    │           │
│                 │                                      │           │
│                 │ [Forgot] [Needed Hint] [Recalled] [Effortless]   │
│                 │  Tmrw        3d           6d          12d        │
│                 │                                      │           │
│                 │ ▸ Schedule details · [Snooze 1d]     │           │
│                 └──────────────────────────────────────┘           │
└────────────────────────────────────────────────────────────────────┘
```

---

## 10. Frontend Implementation Strategy Mapped to Existing Codebase

### Exact File-by-File Plan (Frontend-Only — Zero `server/` Changes Required)

| Target File | Action | Responsibilities & Key Changes |
|---|---|---|
| `src/index.css` | **Update** | Adopt refined Light/Dark color tokens (`--bg`, `--surface`, `--card`, `--fg`, `--accent`, `--coaching`), `hero-wash` utility, refined focus & subtle card shadow tokens. Keep `[data-theme="dark"]` selector intact. |
| `src/components/AppShell.tsx` | **Create** | Unified shell wrapping BOTH Explore and My Training: `232px` desktop left rail (`MY TRAINING` + `EXPLORE PUBLIC`), `52px` sticky top bar (breadcrumb, contextual `filterSlot`, `syncSlot`, `HandleSwitcher`, `AccountMenu`, Theme toggle), mobile bottom tab bar, and unified `ProvenanceModal` (`Data & model info`). |
| `src/components/FilterPopover.tsx` | **Create** | Compact Radix `Popover` consolidating `ZonePicker`, `30D`/`90D`/`1Y`/`All` presets, `From`/`To` dates, and `Min difficulty` select — plus active-filter badge summary. Replaces the permanent toolbar in `Dashboard.tsx`. |
| `src/components/ProvenanceModal.tsx` | **Create** | Single clean dialog explaining `Official CF`, `Estimated`, and `Journal` data sources + honest boundaries (replaces repetitive disclaimers across 7 files). |
| `src/components/HandleSwitcher.tsx` | **Upgrade** | Upgrade `⌘K` dialog to jump to public handles, initiate `Compare`, OR navigate directly to `Today` / `Practice` / `Revision` / `Progress`. |
| `src/components/ProblemLink.tsx` | **Upgrade** | Humanize `VerdictBadge` labels (`OK` → `Accepted`, `WRONG_ANSWER` → `Wrong Answer`, `TIME_LIMIT_EXCEEDED` → `TLE`, etc.) while keeping tooltip/aria clarity. Add helper `formatModeLabel()` (`CONTESTANT` → `Official`, etc.). |
| `src/components/ui/card.tsx`, `badge.tsx`, `state.tsx` | **Refine** | Soften card radius to `rounded-xl`, remove forced `font-mono uppercase` from `MetricCard` labels (use crisp sentence-case `Inter`), add `coaching` badge variant. |
| `src/main.tsx` | **Update** | Track last explored handle (`getRecentHandles()[0]`) so `AppShell` always knows which Explore profile to show in the sidebar even while inside `/training/*`. Keep all route matching identical. |
| `src/Dashboard.tsx` | **Simplify** | Replace bespoke sidebar/header/filter-bar chrome with `<AppShell>` + `<FilterPopover>` + compact sync status popover. Keep `useProfile`, `useData`, `Clock.Provider`, and all URL param logic intact. |
| `src/TrainingHub.tsx` | **Simplify** | Render inside the exact same `<AppShell>`! Keep `ChooseHandle` as a crisp inline card inside `AppShell` (preserving explicit handle confirmation, owned workspace list, guest handle list, and mismatch alert). |
| `src/views/Landing.tsx` | **Redesign** | Rewrite hero copy & interactive `WorkspacePreview` into plain CP language; clean capability strip & trust row. |
| `src/views/Overview.tsx` + `src/Charts.tsx` | **Redesign** | 4-KPI strip (with Streak promoted & latest rating delta integrated), remove duplicate monospace telemetry strip, single coaching spotlight, add current-rating reference line to Difficulty chart, replace 7 stacked cards with Heatmap+Streak switcher + 5-tab Breakdowns card. |
| `src/views/Skills.tsx` | **Redesign** | Grouped visual readiness sections (`Needs Focus`, `Needs Refresh`, `On Track & Strengths`, `Not Enough Data Yet`), spotlight banner, centered baseline gauge without `m=` clutter, expanded 200-band chips + Official/Practice split + Layer-3 `Model telemetry` disclosure. |
| `src/views/Contests.tsx` | **Redesign** | Desktop 2-pane master-detail layout (searchable contest list left, replay right), humanized mode labels, visual submission timeline, spoiler-guarded scorecard, collapsible raw submission tables. |
| `src/views/Submissions.tsx` | **Refine** | Humanized mode/verdict display labels (exact API query values preserved), cleaner filter toolbar & table spacing. |
| `src/views/Compare.tsx` | **Redesign** | Dual-handle bar with swap button, head-to-head W-L-D bar + 4 KPI cards, overlaid chart, tabbed breakdown (`Difficulty` | `Topics` | `Shared Contests`), clean Similar-Rating Peers card. |
| `src/Training.tsx` | **Redesign** | Intent-first Practice Builder (6 visual mode cards + duration presets + collapsible `Fine-tune` panel, hiding `5000` sentinel behind `"No limit"`), `Save & Start` 1-click flow, consolidated 4-tab Revision container with Focus Mode / List toggle. **Preserve ALL state/safety logic (`write`, `mutate`, `v1Locked`, `importPreview`, `importConflict`, `legacyDivergence`, RV-01–RV-18 guards) verbatim!** |
| `src/TrainingSession.tsx` | **Redesign** | Clean Active Session runner (session switcher popover, streamlined outcome buttons, post-outcome inline difficulty feedback bar, crisp Public AC banner, polished WrapUpDialog). Preserve all `eventId`, RV-08 draft retention, and `v1Locked` guards. |
| `src/TrainingRevision.tsx` | **Redesign** | Add `FocusReviewCard` (one-card-at-a-time recall flow with `Reveal my notes`, 4 human-labeled grade buttons + keyboard shortcuts, collapsible `Schedule details`) alongside compact collapsible list-view `RevisionCard`. Preserve `MAX_REVIEWS` (500) guard and `v1Locked` V1 buttons. |
| `src/TrainingPanels.tsx` | **Redesign** | Upgrade `TodayPanel` ("Your next move" hero + Review Queue + 7-Day Momentum bars + Mistake Focus), `MistakePatternsPanel` (visual bars + human phrasing), and `ProgressPanel` (4 clean cards + color-coded outcome dots on session history). |
| `src/Account.tsx` | **Refine** | Cleaner signed-out value card & signed-in settings dialog; preserve `BroadcastChannel`, `cf-before-account-change` draft guard, CSRF header, `x-training-version`, export, revoke, and `DELETE` confirmation. |

### Zero-Touch Backend & Safety Boundary Checklist
Astra MUST NOT modify:
- `server/db.ts`, `server/migrate.ts`, `server/*.sql` (zero DB changes).
- `server/cf.ts`, `server/sync.ts`, `server/worker.ts` (rate limiting, 2,150 ms spacing, advisory lock 74362 untouched).
- `server/auth.ts`, `server/github.ts`, `server/workspace.ts`, `server/learning.ts`, `server/assessment.ts`, `server/recommend.ts`, `server/analytics.ts`, `server/peers.ts` (all analytical, security, and V1/V2 schema invariants untouched).
- `src/guestStorage.ts` (Web Locks, `cf-work-v2:<handle>`, legacy divergence, and import builders untouched).

### E2E Test Compatibility Note (`e2e/*.spec.ts`)
Before editing any view, Astra should review selector expectations across `e2e/workflows.spec.ts`, `e2e/account.spec.ts`, and `e2e/remediation-{a,b,c}.spec.ts`:
- Keep accessible button/control names or add explicit `aria-label` / `data-testid` continuity where E2E tests click specific controls (e.g., `Timezone` combobox, `Refresh`, `Generate session`, `Save session`, `Start practice`, `Wrap up & finish`, `Confirm training handle`, `Switch handle`, `Reveal tags`).
- Where a control intentionally moves behind a disclosure (e.g., `Filters` popover or `Fine-tune difficulty & filters` or `Focus Mode / List View`), update the corresponding E2E step cleanly in the same milestone commit so all 27 Playwright workflows pass green!

---

## 11. Acceptance Criteria

### Usability & Clarity
- [ ] A first-time user can explain within 5 seconds on **Overview** what their rating, streak, and #1 focus topic are—without hovering any tooltip.
- [ ] **Skill Map** contains zero unlabelled internal notation (`m=`, `EF`, `clipped`, `V1 index`) on Layer-1 rows; low-evidence and unseen topics are visually separated from confirmed weaknesses.
- [ ] **Practice** allows generating a calibrated session in ≤ 2 clicks without touching raw numeric min/max/target fields (`5000` never appears as a visible default value).
- [ ] **Active Session** displays ≤ 4 clean outcome actions per unlogged problem (no 10-button rows), and Public AC confirmation stays explicit per item.
- [ ] **Revision** defaults to a calm single-card **Focus Review** when due items exist, with `Reveal my notes` before grading and a 1-click switch to scannable List View.
- [ ] Switching between `My Training` and `Explore Public` keeps the exact same `AppShell` frame with unmistakable visual distinction between personal workspace handle and inspected public handle.

### Visual Quality & Responsiveness
- [ ] Delivers a distinctive, cohesive, flagship-grade product identity with refined visual hierarchy, surface craft, custom chart polish, and micro-interactions—never reading as a generic dashboard template or literal copy of the wireframe prototype.
- [ ] Both Light (`Editorial Paper`) and Dark (`Obsidian Studio`) themes pass WCAG 2.1 AA contrast (`≥ 4.5:1` text, `≥ 3:1` UI/charts).
- [ ] Verified visually at `1440×900`, `1024×768`, `768×1024`, and `390×844` with zero horizontal page overflow.
- [ ] At `390×844` mobile, KPI strip (Overview) and "Your next move" hero (Today) render cleanly above the fold without filter forms pushing them off-screen.
- [ ] `JetBrains Mono` is used exclusively for numerical/code telemetry—never for prose labels or section headings.

### Functional & Engineering Correctness
- [ ] Zero backend or SQL schema changes; zero new paid dependencies (`pnpm audit` = 0 vulnerabilities).
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm build` pass cleanly.
- [ ] Full sequential verification passes against disposable PostgreSQL: `pnpm test` (all 108+ Vitest tests) and `pnpm e2e` (all 27 Playwright workflows including RV-01–RV-18, V1 Stage-1 lock mode, guest Web Locks, and OAuth account flows).
- [ ] `git diff --check` is clean; zero console errors or uncaught page exceptions across all routes.

---

## 12. Prioritized Execution Plan for Astra

Execute in **6 small, focused, verifiable checkpoints** on a dedicated feature branch (never on `main`). Run `pnpm lint && pnpm typecheck && pnpm build` after every phase, and run the full `pnpm test` + `pnpm e2e` suite at Phase 1, Phase 4, and Phase 5.

| Phase | Milestone | Files Touched | Concrete Deliverable & Verification |
|---|---|---|---|
| **Phase 0** | **Design Tokens & Core Primitives** | `src/index.css`, `src/components/ui/card.tsx`, `badge.tsx`, `state.tsx`, `src/components/ProblemLink.tsx`, `src/components/ProvenanceModal.tsx` | Light/Dark palette upgrade, typography discipline (remove uppercase mono labels from `MetricCard`), humanized verdicts & mode labels, `ProvenanceModal`. Verify build + visual smoke check. |
| **Phase 1** | **Unified `AppShell`, `FilterPopover` & Command `⌘K`** | `src/components/AppShell.tsx`, `src/components/FilterPopover.tsx`, `src/components/HandleSwitcher.tsx`, `src/main.tsx`, `src/Dashboard.tsx`, `src/TrainingHub.tsx`, `src/Account.tsx` | Unify Explore and My Training into one persistent desktop rail + mobile bottom tab bar. Move filter toolbar into `FilterPopover` + active chip strip. Keep inline `ChooseHandle` inside shell. Run `pnpm test` + E2E shell/account tests. |
| **Phase 2** | **Landing & Explore Analytics (`Overview` + `Skill Map`)** | `src/views/Landing.tsx`, `src/views/Overview.tsx`, `src/Charts.tsx`, `src/views/Skills.tsx` | Plain-English Landing + preview; 4-KPI Overview + tabbed breakdowns + difficulty reference marker; Grouped Skill Map with baseline gauges, 200-band chips, and Layer-3 model telemetry disclosure. |
| **Phase 3** | **Explore Deep-Dives (`Contests`, `Submissions`, `Compare`)** | `src/views/Contests.tsx`, `src/views/Submissions.tsx`, `src/views/Compare.tsx`, `src/views/Privacy.tsx` | 2-pane master-detail Contests replay; humanized Submissions ledger; scorecard + tabbed Compare & Peers view. |
| **Phase 4** | **My Training Core (`Today`, `Practice`, Active Session & Wrap-Up)** | `src/Training.tsx`, `src/TrainingSession.tsx`, `src/TrainingPanels.tsx` (`TodayPanel`) | Hero "Your next move" Today dashboard; Intent-first Practice builder (6 mode cards + presets + collapsible `Fine-tune`); streamlined Active Session runner & polished WrapUpDialog. Preserve ALL V1/V2/RV safety invariants. Run full `pnpm test` + `pnpm e2e`. |
| **Phase 5** | **Focus Review, Mistake Insights, Progress & Final QA** | `src/TrainingRevision.tsx`, `src/TrainingPanels.tsx` (`MistakePatternsPanel`, `ProgressPanel`), `e2e/*.spec.ts` | Single-card Focus Review mode with keyboard shortcuts + scannable list view; visual Mistake Insights; outcome-dot Session History. Update any moved E2E selectors; run full `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm e2e`, `pnpm audit`, responsive screenshot verification (`1440×900` & `390×844`, Light & Dark), and update `docs/HANDOFF.md` & `docs/PROGRESS.md`. |
