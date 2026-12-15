# CF Intelligence — Professional UI Redesign Plan

> Historical record. See the [current guides](../README.md) for setup and operations.

- **Prepared:** 2026-12-14 | **Updated:** 2026-12-14 (All Phases 1–5 complete on branch `ui-redesign`)
- **Design direction:** High-density, calm, precision developer analytics inspired by **Linear**, **Vercel**, **GitHub**, and **Raycast** (crisp 1px hairlines, refined obsidian dark / neutral light surfaces, restrained emerald-teal accents, tabular numerals, keyboard-first navigation, zero gimmicky gradients or clutter).
- **Implementation status:**
  - **Completed on `ui-redesign` (Phases 1–5):**
    - **Foundation & Primitives:** Tailwind CSS v4 (`@tailwindcss/vite`), self-hosted Inter & JetBrains Mono variable fonts, selective Radix UI primitives (`Dialog`/`Sheet`, `Popover`, `Tooltip`, `Slot`), reusable `src/components/ui/*` library, shared `ProblemLink`/`VerdictBadge`/`RatingPill`, searchable `ZonePicker`, `⌘K` `HandleSwitcher`, and `Heatmap`.
    - **All surfaces migrated:** `Landing` (`src/views/Landing.tsx`), `Dashboard` application shell & `AccountMenu` Radix Dialog (`src/Dashboard.tsx`, `src/Account.tsx`), `Overview` & upgraded Recharts (`src/views/Overview.tsx`, `src/Charts.tsx`), `Skills` (`src/views/Skills.tsx`), `Contests` (`src/views/Contests.tsx`), `Submissions` (`src/views/Submissions.tsx`), `Compare` & `Peers` (`src/views/Compare.tsx`), and `Practice` & `Revision` (`src/Training.tsx`, with Radix confirmation dialog replacing `window.confirm()`).
    - **Cleanup:** Removed `src/styles/legacy.css`, unused `src/components/ui/dropdown-menu.tsx`, and unused `@radix-ui/react-dropdown-menu` dependency.
    - **Verification:** Light & dark themes verified across desktop (`1920×1080`, `1440×900`), tablet (`1024×768`), and mobile (`390×844`) with zero horizontal overflow and zero console errors; `41/41` Vitest tests, `6/6` Playwright E2E tests, lint, strict TypeScript, production build, and `pnpm audit` (`0` vulnerabilities).
- **Preservation guarantee:** 100% of existing API contracts, authentication/CSRF boundaries, guest & private workspace persistence, analytics formulas, and honest model disclosures are preserved without backend changes.

---

## 1. Current Frontend Audit

Inspecting `src/` (`3,715` total lines across 9 files) reveals a functionally rich app held back by three structural UI constraints:

1. **Layered, conflicting global CSS (`src/style.css`, 1,030 lines):** Iteration 2 rules (`lines 632–1030`) override Iteration 1 rules (`lines 1–631`) on bare HTML element selectors (`article`, `button`, `nav`, `table`, `form`, `input`, `select`, `details`, `dialog`). Adding polish safely is brittle because every element inherits global margins, padding, and flex rules.
2. **Raw native browser widgets in dense analytical workflows:**
   - `Zone` (`src/Account.tsx:28-43`) renders `400+` IANA timezones in an unsearchable native `<select>`.
   - `AccountMenu` (`src/Account.tsx:133`) uses a raw `<dialog>`, and `Training.tsx:292` uses blocking `window.confirm()` for session deletion.
   - `Skills` (`src/Dashboard.tsx:536`) and `Contests` (`src/Dashboard.tsx:766`) rely on unstyled `<details>/<summary>` and `<meter>` elements whose appearance varies dramatically across browsers.
   - `Profile` & `Dashboard` filters (`src/Dashboard.tsx:99-156`) stack raw `<input type="date">` and `<select>` controls without clear grouping, active filter pills, or quick date presets (`30d`, `90d`, `1y`, `All`).
3. **Visual hierarchy & navigation friction:**
   - Top-level handle navigation (`src/main.tsx:45, 940`) triggers full page reloads (`location.href = ...`) instead of client-side navigation, causing brief layout flashes.
   - Overview KPIs, the `NEXT PRACTICE` banner, 2-column bar lists (`<meter>`), and 3-row streak tables all have uniform visual weight without clear grouping or progressive disclosure.
   - Error, empty, and loading states are bare `<p>` tags or a single flat `.skeleton` box (`src/Dashboard.tsx:201-209`).

---

## 2. Frontend Design System Evaluation & Stack Recommendation

Current stack in `package.json`: **React 19**, **Vite 8**, **TypeScript 6**, **TanStack Query 5**, **Recharts 3**, **Lucide React 0.577**.

| Candidate | Evaluation for CF Intelligence | Recommendation |
|---|---|---|
| **Tailwind CSS v4** (`tailwindcss` + `@tailwindcss/vite`) | First-class Vite plugin, CSS-first `@theme` tokens, zero runtime CSS-in-JS cost, native `[data-theme="dark"]` support via `@custom-variant dark`, clean incremental migration away from bare global selectors in `style.css`. | **ADOPT** (Styling foundation) |
| **shadcn/ui** (Radix UI primitives copied into `src/components/ui/`) | React 19 & Tailwind v4 compatible; source-owned in-repo (zero library lock-in, full strict TS); solves our exact native-widget weaknesses (`Command` combobox for 400+ timezones & `⌘K` handle search, `Dialog`/`AlertDialog`, `Tabs`, `Select`, `Popover`, `Sheet`, `Badge`, `Tooltip`, `Skeleton`, `Table`). | **ADOPT SELECTIVELY** (Only the ~15 primitives actually used) |
| **Lucide React** (`lucide-react` `^0.577`) | Already installed and used across `main.tsx`, `Dashboard.tsx`, and `Account.tsx`. Crisp 1.5–1.75px strokes fit Linear/Vercel/GitHub aesthetics natively and pair directly with shadcn/ui. | **KEEP** (Already installed) |
| **Recharts** (`recharts` `^3`) | Already installed and lazy-loaded in `src/Charts.tsx`. Wrapping existing `AreaChart`/`BarChart` in shadcn/ui's lightweight `ChartContainer` / custom tooltip pattern delivers Linear/Vercel-quality charts without adding another charting engine. | **KEEP & ELEVATE** (Already installed) |
| **Tremor** (`@tremor/react` / Tremor Raw) | `@tremor/react` v3 carries Tailwind v3 config assumptions and HeadlessUI/Recharts wrappers that clash with Tailwind v4 + React 19 + shadcn/ui. Tremor Raw duplicates the exact primitives (`Card`, `Table`, `Tabs`, `BarList`, `AreaChart`) already cleanly owned by `shadcn/ui` + Recharts. Adopting both creates two competing component grammars and duplicate tokens. | **DO NOT ADOPT** (Avoid overlapping component systems) |

### Recommended Coherent Stack
**Tailwind CSS v4 + selective shadcn/ui (Radix UI) + Lucide React (existing) + Recharts v3 (existing) + self-hosted `Inter` & `JetBrains Mono` (`@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono` — avoids external font CDN/CSP dependencies).**

*(Note: Preserve `[data-theme="light"|"dark"]` on the root wrapper and semantic ARIA labels/roles so existing `e2e/account.spec.ts` and `e2e/workflows.spec.ts` selectors stay green, updating only selectors intentionally upgraded such as the searchable timezone combobox.)*

---

## 3. Visual Language & Design Tokens

- **Typography:**
  - UI sans: `Inter` (`font-feature-settings: "cv02", "cv03", "cv04", "cv11"` for Linear-style crisp digits and punctuation).
  - Data / ratings / verdicts / timestamps / problem IDs: `JetBrains Mono` + `tabular-nums` everywhere numbers align in KPIs, tables, and charts.
- **Surface & Color Architecture (Neutral-first, Semantic-accent):**
  - **Light theme (Vercel / GitHub crisp):** Canvas `#FAFAFA`, elevated card `#FFFFFF`, subtle surface `#F4F4F5`, 1px border `#E4E4E7`, primary ink `#09090B`, muted ink `#71717A`.
  - **Dark theme (Linear obsidian):** Canvas `#09090B`, elevated card `#111114`, subtle surface `#18181B`, 1px hairline border `rgba(255,255,255,0.08)` (`#27272A`), primary ink `#FAFAFA`, muted ink `#A1A1AA`.
  - **Brand & Semantic Accents:** Restrained emerald/teal primary (`#0D9488` light / `#2DD4BF` dark) for positive deltas, active streaks, and primary CTAs; semantic amber (`#D97706` / `#FBBF24`) for pending/stale/below-reference warnings; rose (`#E11D48` / `#FB7185`) for destructive actions and losses.
  - **Codeforces Rank Colors:** Standardized badge/dot palette calibrated for WCAG AA contrast in both light and dark modes (Newbie gray, Pupil green, Specialist cyan, Expert blue, CM violet, Master/IM orange, GM/IGM/LGM red).
- **Spacing & Elevation:** Strict 4px/8px grid, `rounded-lg` (`8px`) cards with `1px` borders and minimal shadow (dark mode uses hairline borders and subtle surface stepping instead of heavy drop shadows).

---

## 4. Screen-by-Screen Redesign Plan

### 4.1 Landing Page (`src/main.tsx`)
- Replace the large teal isometric SVG with a **focused, high-craft developer hero**: crisp headline, subtle radial dot-grid backdrop (Linear/Vercel style), centered command-bar style handle search (`Enter Codeforces handle...` + `⌘K` hint + quick Compare toggle), and clickable sample profile chips (`tourist`, `shashank2401`, `Petr`) with rank color dots.
- Below the fold: a compact **3-column capability bento** (live-style miniature visual previews of Rating/Streaks, Difficulty-Adjusted Skill Matrix, and Spaced-Repetition Practice Queue) plus a transparent "Public API only · Optional private sync" trust strip and Privacy Policy link (supporting Google OAuth verification).

### 4.2 Application Shell & Navigation (`src/main.tsx`, `src/Dashboard.tsx`)
- **Sticky top bar (`56px`, subtle backdrop blur):** Brand mark left, compact `⌘K` handle search trigger center-left, Compare link, Account status pill (`Guest` / `Account` avatar trigger), and crisp 3-state or 2-state Theme toggle (`Light` / `Dark` / optional `System`, preserving `localStorage.theme` and `data-theme`).
- **Profile Sub-Header:** Compact horizontal identity strip showing avatar/initials, handle + Codeforces external link, colored rank pill, affiliation metadata, and a structured **Sync Status Pill** (pulsing dot during `queued`/`syncing` with progress counter, relative timestamp when `complete`, cooldown countdown on `Refresh`).
- **Section Navigation:** Clean horizontal pill/underline tab bar (GitHub repository-tab style) for `Overview`, `Skills`, `Contests`, `Practice`, `Revision`, `Submissions`, and `Compare` with subtle active indicator, counts where helpful (e.g., due revision badge), and horizontal snap scrolling on mobile.
- **Unified Filter Bar (`Overview`, `Skills`, `Submissions`):** Single compact toolbar containing a **searchable Timezone Combobox** (pinned `Local`, `UTC`, `CF · UTC+3`, `IST · Kolkata` at top, instant search over all 400+ zones), quick date range presets (`30D`, `90D`, `1Y`, `All`) + custom `From`/`To` dates, Minimum Difficulty select, and dismissible active-filter badges with a `Reset` button.

### 4.3 Analytics Dashboard — Overview (`src/Dashboard.tsx`, `src/Charts.tsx`)
- **KPI Strip (5 responsive cards):** Current Rating (with rank-colored pill & peak subtext), Unique Solves (rated vs unrated split), Submissions (acceptance ratio), Lifetime First-Try Rate, and Latest Rating Change (green/rose delta badge + contest count).
- **Actionable Coaching Callout (`Next Practice`):** Subtle elevated left-accent card (replacing the heavy dark-teal block) linking directly into targeted Practice with clear evidence summary.
- **Primary Charts Row (2-column Recharts v3 upgrade):**
  - *Rating Progression:* Refined `AreaChart` with subtle translucent Codeforces tier reference bands, clean hover crosshair, rich glassmorphic `ChartTooltip` showing contest date, rating, and delta.
  - *Solved by Difficulty:* Clean `BarChart` with rank-tier-colored bars (optional subtle tint by CF difficulty band), crisp hover highlight, and clear axis formatting.
- **52-Week Contribution Heatmap & Streaks Card:** GitHub-style 52-week calendar grid with month labels, weekday ticks (`Mon`, `Wed`, `Fri`), 5-step intensity legend (`Less ... More`), hover tooltip showing exact date + submissions + first solves, paired cleanly with a compact 3-row Streak summary (`Activity`, `Acceptance`, `New problem`) featuring status badges (`Active`, `Pending today`, `Broken`).
- **Secondary Breakdown Grid:** Replace native `<meter>` bars with crisp custom horizontal distribution bars (Topics, Languages, Verdicts, Participation), Recent Rating Changes list with colored delta pills, Contest Record summary card, and Monthly First Solves table.

### 4.4 Skills & Contest Analysis (`src/Dashboard.tsx`)
- **Skills View:**
  - Replace raw `<details>` with a clean **sortable interactive table / expandable accordion rows** (shadcn `Collapsible` + `Table`).
  - Each topic row shows: topic name, status badge (`Below reference` amber/rose, `Near reference` neutral, `Above reference` emerald, `Low evidence` muted), numeric index pill (`+6`, `-4`, `—`), solved/attempted fraction, and a clean inline proportion bar.
  - Expanding a row reveals Official vs Practice splits, Last 90 Days vs Earlier comparison, 400-point rating band chips, and a direct `Practice <topic> →` button.
  - Collapsible "How the index works" methodology callout keeps the honest model disclosure prominent yet unobtrusive.
- **Contests View:**
  - Split/stacked master-detail layout: searchable contest picker + filterable participation table (`Official` / `Virtual`), with selected contest header showing rank, rating delta pill, inferred start time, and verdict summary badges.
  - **Interactive Submission Timeline:** Horizontal visual track plotting submissions by `+minutes` with green check / red miss markers; clicking a marker highlights problem metadata, language, and verdict.
  - **Problem Outcome Matrix:** Clean table of observed problems (`Solved`, `Upsolved in practice`, `Missed`), failed-attempt count, time to AC, spoiler-guarded "Reveal tags" toggle, and an `Upsolve missed problems →` CTA.

### 4.5 Practice & Revision (`src/Training.tsx`)
- **Workspace Status Banner:** Clean subtle banner distinguishing `Private workspace (synced)` vs `Guest workspace (browser-only)` with 7-day completion counter and inline one-click Guest Import banner when local data is detected.
- **Practice Session Builder:**
  - Segmented mode selector (`Balanced`, `Weak topics`, `Progression`, `Speed`, `Retry`, `Upsolve`) with concise 1-line mode description.
  - Clean 2-row form grid (Rating Goal, Min/Max Difficulty, Problem Count, Time Budget, Topic filter, `Fresh only` switch) with inline validation and `Generate session` primary button.
  - Generated preview cards: clear role badge (`Warm-up`, `Consolidate`, `Stretch`, `Challenge`), difficulty pill, problem link, summary line, `+ Save` bookmark button, and global `Reveal tags & evidence` spoiler toggle.
- **Active Session Tracker:**
  - Clean session switcher dropdown, live tabular-nums elapsed timer, sleek progress bar, prominent `Save detected acceptances` banner when `Public AC` is detected, per-problem status/action pills (`Mark solved`, `Used editorial`, `Hard / Right / Easy` segmented selector), and shadcn `AlertDialog` for `Delete session` (replacing `window.confirm`).
- **Revision Queue & Mistake Journal:**
  - Summary header (`Due today` count + spaced repetition schedule hint `1d · 3d · 7d · 14d · 30d`).
  - Clean journal cards with due-status badge (`Due now` amber vs scheduled date), consecutive-success dots, mistake-category select, `Used editorial` toggle, spacious monospace/sans notes textarea with explicit dirty-state `Save note` button, clear action row (`Complete/Reviewed`, `Missed · reset`, `Snooze 24h`, `Remove`), and expandable review history timeline.

### 4.6 Submissions & Comparisons (`src/Dashboard.tsx`)
- **Submissions View:** Compact filter toolbar (search input, verdict/language/mode selects), sticky-header data table with color-coded verdict badges (`OK` emerald, `WRONG_ANSWER` rose, `TIME_LIMIT_EXCEEDED` amber, `PENDING` muted), tabular timestamps, difficulty badges, and clean pagination footer (`Previous`, `Page N`, `Next`).
- **Compare & Peer Cohort View:**
  - Head-to-head handle bar (`Handle A vs Handle B`) with synced-date disclosure.
  - Overlaid Recharts dual-line `Rating progression` chart, summary head-to-head record (`Wins / Losses / Draws` across shared rated contests), and a clean two-column comparison table with subtle numeric delta highlights.
  - When no opponent is chosen, cleanly styled **Similar-Rating Peer Cohort** card preserving the transparent "local convenience sample, no global percentiles" disclaimer.

### 4.7 Account Settings (`src/Account.tsx`)
- Upgrade raw `<dialog>` to a polished **shadcn `Dialog`** (or right-side `Sheet`) organized into clear sections:
  1. **Signed-out state:** Value proposition of cloud sync, clean Google Sign-In button (or honest "unavailable on this server" notice), inline sign-in failure alert, and `Continue as guest`.
  2. **Signed-in state:** Preferences form (Preferred Codeforces handle + searchable Timezone combobox + quick link to training), Session & Data controls (`Sign out`, `Sign out everywhere`, `Export my data`), and a clearly isolated **Danger Zone** accordion/panel requiring typed `DELETE` confirmation for permanent account deletion.

### 4.8 Cross-Cutting Quality Standards
- **Themes:** Zero flash on initial paint (inline 3-line `<script>` in `index.html` or early theme sync respecting `localStorage.theme` + `prefers-color-scheme`), WCAG AA (`>= 4.5:1` text, `>= 3:1` UI controls) verified in both light and dark modes.
- **Responsive Layouts:** Tested at `375px` (mobile), `768px` (tablet), and `1280px+` (desktop). Mobile collapses filter bar cleanly into a collapsible panel or `Sheet`, stacks KPI grid `2×2+1`, and keeps tables horizontally scrollable with sticky first column where appropriate.
- **Accessibility:** Keyboard navigation (`Tab`, `Esc`, arrow keys in Combobox/Tabs/Dialogs via Radix UI), visible `focus-visible` rings, `aria-live="polite"` sync status announcements, `role="alert"` error banners, and full `prefers-reduced-motion` compliance.
- **Loading, Empty & Error States:** Domain-matched skeleton layouts (KPI card skeletons, chart skeleton, table row skeletons) instead of a single generic rectangle; structured empty states with clear recovery actions (`Reset filters`, `Plan first session`); calm inline error cards with `Retry` buttons.

---

## 5. Phased Implementation Roadmap (Zero-Regression Rollout)

Each phase ships as an isolated, reviewable commit verified by `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`, and `pnpm e2e`:

| Phase | Scope | Files Touched | Verification |
|---|---|---|---|
| **Phase 1: Foundation & Primitives** | Install `tailwindcss`, `@tailwindcss/vite`, Radix primitives for ~15 `shadcn/ui` components, `class-variance-authority`, `clsx`, `tailwind-merge`, and `@fontsource-variable/inter` + `jetbrains-mono`. Define light/dark CSS tokens (`[data-theme]`), migrate base reset without breaking existing classes yet. | `package.json`, `vite.config.js`, `tsconfig.json`, `src/index.css`, `src/lib/utils.ts`, `src/components/ui/*` | `pnpm build`, `pnpm typecheck`, `pnpm e2e` (`5/5` unchanged) |
| **Phase 2: App Shell, Landing & Account Dialog** | Redesign sticky header, `⌘K` handle search, Landing page, Profile header + sync pill, Privacy Policy view, and `AccountMenu` shadcn `Dialog` + searchable `Zone` combobox. | `src/main.tsx`, `src/Account.tsx`, `src/components/ZonePicker.tsx`, `e2e/workflows.spec.ts` (if timezone combobox selector updated) | `pnpm e2e`, mobile (`375px`) + desktop visual review in light & dark modes |
| **Phase 3: Overview Dashboard & Charts** | Redesign KPI strip, `Next Practice` card, Recharts `Charts.tsx` tooltips/styling, GitHub-style 52-week heatmap + streaks table, and breakdown bar cards. | `src/Dashboard.tsx` (Summary), `src/Charts.tsx`, `src/components/Heatmap.tsx` | `pnpm build`, `pnpm e2e`, visual check on `shashank2401` |
| **Phase 4: Skills, Contests, Submissions & Compare** | Upgrade Skills expandable table, Contests interactive timeline + problem matrix, Submissions table/badges, and Compare/Peers layout. | `src/Dashboard.tsx` (split into `src/views/{Overview,Skills,Contests,Submissions,Compare}.tsx`) | `pnpm typecheck`, `pnpm lint`, `pnpm e2e` |
| **Phase 5: Practice, Revision & Final Polish** | Redesign Practice builder, active Session tracker + `AlertDialog` delete confirmation, and Revision Mistake Journal cards. Remove legacy `src/style.css`, run full accessibility + responsive + bundle-size audit. | `src/Training.tsx`, delete legacy `src/style.css` | Full `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm e2e`, `pnpm audit` |
