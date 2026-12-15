import { modes } from "../src/modes.ts";
import {
  assessSkills,
  curriculumForAnchor,
  isPerformanceVerdict,
  type AssessmentV2,
  type TopicAssessmentV2,
  type TopicStatusV2,
} from "./assessment.ts";
import {
  canonicalKeyFromId,
  key,
  problemId,
  type Problem,
  type Sub,
} from "./cf.ts";
import {
  assertExclusionBudget,
  type FeedbackProfile,
  type Options,
  type PracticeExclusions,
} from "./workspace.ts";

export { modes };
export type PracticeMode = (typeof modes)[number];

export const SPEED_TAGS = new Set([
  "implementation",
  "greedy",
  "math",
  "constructive algorithms",
  "brute force",
  "sortings",
  "strings",
  "two pointers",
  "binary search",
]);

export const HEAVY_TAGS = new Set([
  "flows",
  "geometry",
  "fft",
  "2-sat",
  "chinese remainder theorem",
  "matrices",
  "string suffix structures",
]);

export const EARLY_SPEED_INDICES = new Set([
  "A",
  "B",
  "C",
  "A1",
  "A2",
  "B1",
  "B2",
  "C1",
  "C2",
]);

const COMPLEXITY_TAGS = new Set([
  "data structures",
  "two pointers",
  "binary search",
  "dp",
]);

const MATH_MISTAKE_TAGS = new Set(["math", "number theory", "combinatorics"]);

export type ProblemFormatClass =
  | "programming"
  | "legacy_untyped"
  | "non_programming"
  | "interactive"
  | "special"
  | "unrated"
  | "unsafe_or_gym";

export type BottleneckCode =
  | "insufficient_time"
  | "conflict_fresh_retry"
  | "catalog_empty"
  | "no_official_misses"
  | "no_attempted_unsolved"
  | "explicit_topic_empty"
  | "explicit_range_empty"
  | "no_matching_candidates"
  | "partial_pool";

export type SuggestedAction = {
  label: string;
  patch: Partial<Options>;
};

export type RecommendationDiagnostics = {
  catalogSize: number;
  legacyUntypedCatalogCount: number;
  requestedCount: number;
  timeBudgetSlots: number;
  effectiveSlotCount: number;
  poolSize: number;
  afterFormatSafety: number;
  afterCompletionExclusion: number;
  afterFreshFilter: number;
  afterTopicFilter: number;
  afterRangeFilter: number;
  afterModeEligibility: number;
  afterDifficultyWindow: number;
  insufficientSkillEvidence: boolean;
  noConfirmedWeaknesses: boolean;
  bottleneck: BottleneckCode | null;
  explanation: string;
  suggestedActions: SuggestedAction[];
};

export type RecommendationItemV2 = {
  p: Problem;
  role: string;
  aim: number;
  score: number;
  publicSummary: string;
  selectionTier: number;
  tierLabel: string;
  spoiler: {
    tags: string[];
    primaryTag: string;
    topicStatus: TopicStatusV2 | null;
    topicProficiency: number | null;
    topicRelativeGap: number | null;
    rationale: string;
  };
  // Legacy compatibility fields
  summary: string;
  why: string;
};

export type RecommendResultV2 = {
  version: 2;
  catalog: number;
  target: number;
  effectiveRating: number | null;
  fallbackApplied: { tier: number; label: string; reason: string } | null;
  diagnostics: RecommendationDiagnostics;
  items: RecommendationItemV2[];
};

export type RecommendInputsV2 = {
  options?: Options;
  exposure?: string[];
  feedback?: number;
  feedbackProfile?: FeedbackProfile;
  exclusions?: PracticeExclusions;
  includeInteractive?: boolean;
};

type MergedProblem = {
  canonicalKey: string;
  id: string;
  p: Problem;
  format: ProblemFormatClass;
  hasDisqualifyingType: boolean;
  hasSpecialTag: boolean;
  hasInteractiveCue: boolean;
};

type Candidate = {
  canonicalKey: string;
  id: string;
  p: Problem;
  rating: number;
  tags: string[];
  format: ProblemFormatClass;
  history: Sub[];
  judgedHistory: Sub[];
  officialHistory: Sub[];
  virtualHistory: Sub[];
  stuckAtMs: number | null;
};

type TierSpec = {
  tier: number;
  label: string;
  reason: string;
  allowAutoWindow: boolean;
  accepts: (c: Candidate) => boolean;
  qualifyingTags?: (c: Candidate) => string[];
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function round100(v: number): number {
  return Math.round(v / 100) * 100;
}

const INTERACTIVE_NAME_RE = /\binteractive\b/i;

export function hasInteractiveCue(p: Problem): boolean {
  return (
    p.tags.includes("interactive") ||
    INTERACTIVE_NAME_RE.test(p.name ?? "")
  );
}

export function classifyProblemFormat(
  p: Problem,
  disqualifiers?: {
    hasDisqualifyingType?: boolean;
    hasSpecialTag?: boolean;
    hasInteractiveTag?: boolean;
    hasInteractiveCue?: boolean;
  },
): ProblemFormatClass {
  if (!problemId(p)) return "unsafe_or_gym";
  const hasSpecial =
    Boolean(disqualifiers?.hasSpecialTag) || p.tags.includes("*special");
  if (hasSpecial) return "special";
  const badType =
    Boolean(disqualifiers?.hasDisqualifyingType) ||
    (p.type !== undefined && p.type !== "PROGRAMMING");
  if (badType) return "non_programming";
  const hasInteractive =
    Boolean(disqualifiers?.hasInteractiveCue) ||
    Boolean(disqualifiers?.hasInteractiveTag) ||
    hasInteractiveCue(p);
  if (hasInteractive) return "interactive";
  if (
    p.rating == null ||
    !Number.isFinite(p.rating) ||
    p.rating < 800 ||
    p.rating > 5000
  )
    return "unrated";
  return p.type === "PROGRAMMING" ? "programming" : "legacy_untyped";
}

function mergeObservedAndCatalog(
  rows: readonly Sub[],
  catalog: readonly Problem[],
): { merged: Map<string, MergedProblem>; legacyUntypedCatalogCount: number } {
  const byKey = new Map<
    string,
    {
      p: Problem;
      fromCatalog: boolean;
      hasDisqualifyingType: boolean;
      hasSpecialTag: boolean;
      hasInteractiveCue: boolean;
    }
  >();

  let legacyUntypedCatalogCount = 0;

  const absorb = (p: Problem, fromCatalog: boolean) => {
    const k = key(p);
    const disqType = p.type !== undefined && p.type !== "PROGRAMMING";
    const special = p.tags.includes("*special");
    const interactive = hasInteractiveCue(p);
    const existing = byKey.get(k);
    if (!existing) {
      byKey.set(k, {
        p,
        fromCatalog,
        hasDisqualifyingType: disqType,
        hasSpecialTag: special,
        hasInteractiveCue: interactive,
      });
      return;
    }
    // Prefer catalog metadata over older observed snapshots, while retaining
    // any disqualifying evidence observed in either source.
    const preferred = fromCatalog || !existing.fromCatalog ? p : existing.p;
    const mergedTags =
      preferred.tags.length > 0 ? preferred.tags : existing.p.tags;
    byKey.set(k, {
      p: {
        ...preferred,
        rating: preferred.rating ?? existing.p.rating,
        type: preferred.type ?? existing.p.type,
        tags: mergedTags,
      },
      fromCatalog: existing.fromCatalog || fromCatalog,
      hasDisqualifyingType: existing.hasDisqualifyingType || disqType,
      hasSpecialTag: existing.hasSpecialTag || special,
      hasInteractiveCue: existing.hasInteractiveCue || interactive,
    });
  };

  for (const s of rows) absorb(s.problem, false);
  for (const p of catalog) {
    if (p.type === undefined) legacyUntypedCatalogCount++;
    absorb(p, true);
  }

  const merged = new Map<string, MergedProblem>();
  for (const [canonicalKey, rec] of byKey) {
    const pid = problemId(rec.p) ?? "";
    const format = classifyProblemFormat(rec.p, rec);
    merged.set(canonicalKey, {
      canonicalKey,
      id: pid,
      p: rec.p,
      format,
      hasDisqualifyingType: rec.hasDisqualifyingType,
      hasSpecialTag: rec.hasSpecialTag,
      hasInteractiveCue: rec.hasInteractiveCue,
    });
  }
  return { merged, legacyUntypedCatalogCount };
}

function slotSpec(
  mode: PracticeMode,
  index: number,
  count: number,
): { role: string; delta: number } {
  if (mode === "Balanced" || mode === "Progression") {
    const delta =
      count <= 1
        ? 0
        : count === 2
          ? index === 0
            ? 0
            : 100
          : count === 3
            ? [-100, 0, 200][index]
            : Math.round(-1 + (3 * index) / (count - 1)) * 100;
    if (mode === "Progression") {
      const role =
        delta < 0
          ? "Consolidate"
          : delta === 0
            ? "Stretch"
            : delta === 100
              ? "Challenge"
              : "Push";
      return { role, delta };
    }
    const role =
      delta < 0
        ? "Warm-up"
        : delta === 0
          ? "Consolidate"
          : delta === 100
            ? "Stretch"
            : "Challenge";
    return { role, delta };
  }
  if (mode === "Weak topics") {
    if (count < 3) return { role: "Weak topics", delta: 0 };
    const delta = Math.round(-1 + (2 * index) / (count - 1)) * 100;
    const role =
      delta < 0 ? "Foundation" : delta === 0 ? "Core" : "Stretch";
    return { role, delta };
  }
  if (mode === "Speed") {
    if (count >= 4) {
      if (index === 0) return { role: "Warm-up", delta: -100 };
      if (index === count - 1) return { role: "Sprint", delta: 100 };
    }
    return { role: "Speed", delta: 0 };
  }
  return { role: mode, delta: 0 };
}

function needBonusForTopic(topic: TopicAssessmentV2 | undefined): number {
  if (!topic) return 0;
  if (topic.status === "priority_weakness") {
    const gapTerm = Math.min(25, Math.max(0, -(topic.relativeGap ?? 0) / 10));
    const bottleneckTerm = topic.targetZone.bottleneck ? 15 : 0;
    return 35 + gapTerm + bottleneckTerm;
  }
  if (topic.status === "relative_weakness") {
    const gapTerm = Math.min(15, Math.max(0, -(topic.relativeGap ?? 0) / 10));
    return 20 + gapTerm;
  }
  if (topic.status === "coverage_gap" || topic.status === "stale") return 12;
  return 0;
}

function balancedNeedBonus(
  tags: readonly string[],
  topicMap: Map<string, TopicAssessmentV2>,
  coverageSet: Set<string>,
): number {
  let best = 0;
  for (const t of tags) {
    const info = topicMap.get(t);
    if (info?.status === "priority_weakness") best = Math.max(best, 18);
    else if (info?.status === "relative_weakness") best = Math.max(best, 10);
    else if (
      info?.status === "coverage_gap" ||
      info?.status === "stale" ||
      coverageSet.has(t)
    )
      best = Math.max(best, 6);
  }
  return best;
}

function mistakeBoost(
  c: Candidate,
  mode: PracticeMode,
  mistakeCounts: Record<string, number>,
): number {
  let boost = 0;
  const speedMistakes =
    (mistakeCounts["Implementation bug"] ?? 0) +
    (mistakeCounts["Edge case"] ?? 0) +
    (mistakeCounts["Time management"] ?? 0);
  if (
    speedMistakes >= 2 &&
    (mode === "Speed" || mode === "Balanced") &&
    (EARLY_SPEED_INDICES.has(c.p.index.toUpperCase()) ||
      c.tags.some((t) => SPEED_TAGS.has(t)))
  ) {
    boost = Math.max(boost, 5);
  }
  if (
    (mistakeCounts["Math"] ?? 0) >= 2 &&
    c.tags.some((t) => MATH_MISTAKE_TAGS.has(t))
  ) {
    boost = Math.max(boost, 4);
  }
  if (
    (mistakeCounts["Complexity"] ?? 0) >= 2 &&
    c.tags.some((t) => COMPLEXITY_TAGS.has(t))
  ) {
    boost = Math.max(boost, 4);
  }
  return boost;
}

function exposurePenalty(
  id: string,
  mode: PracticeMode,
  exposureMap: Map<string, { ageDays: number; open: boolean; stuck: boolean }>,
  legacyExposure: Set<string>,
): number {
  const exp = exposureMap.get(id);
  if (exp) {
    if (mode === "Retry" && !exp.open && exp.stuck) return 0;
    if (exp.ageDays < 7) return -70;
    if (exp.ageDays <= 30) return -40;
    if (exp.ageDays <= 90) return -15;
    return 0;
  }
  return legacyExposure.has(id) ? -65 : 0;
}

function buildDiagnostics(params: {
  catalogSize: number;
  legacyUntypedCatalogCount: number;
  requestedCount: number;
  timeBudgetSlots: number;
  effectiveSlotCount: number;
  funnel: {
    poolSize: number;
    afterFormatSafety: number;
    afterCompletionExclusion: number;
    afterFreshFilter: number;
    afterTopicFilter: number;
    afterRangeFilter: number;
    afterModeEligibility: number;
    afterDifficultyWindow: number;
  };
  returnedCount: number;
  mode: PracticeMode;
  options: Options;
  customRange: boolean;
  assessment: AssessmentV2;
  target: number;
}): RecommendationDiagnostics {
  const {
    catalogSize,
    legacyUntypedCatalogCount,
    requestedCount,
    timeBudgetSlots,
    effectiveSlotCount,
    funnel,
    returnedCount,
    mode,
    options,
    customRange,
    assessment,
    target,
  } = params;

  const supportedTopics = assessment.topics.filter(
    (t) => t.confidence === "high" || t.confidence === "moderate",
  );
  const insufficientSkillEvidence = supportedTopics.length === 0;
  const noConfirmedWeaknesses = !assessment.topics.some(
    (t) =>
      t.status === "priority_weakness" || t.status === "relative_weakness",
  );

  let bottleneck: BottleneckCode | null = null;
  let explanation = "";
  const suggestedActions: SuggestedAction[] = [];

  if (effectiveSlotCount === 0) {
    const needed = mode === "Speed" ? 10 : 20;
    bottleneck = "insufficient_time";
    explanation = `${options.minutes} minutes is below the ${needed}-minute minimum slot budget for ${mode} mode.`;
    suggestedActions.push({
      label: `Set budget to ${needed} min`,
      patch: { minutes: needed },
    });
    if (mode !== "Speed" && options.minutes >= 10) {
      suggestedActions.push({
        label: "Switch to Speed (10m/slot)",
        patch: { mode: "Speed" },
      });
    }
  } else if ((mode === "Retry" || mode === "Upsolve") && options.fresh) {
    bottleneck = "conflict_fresh_retry";
    explanation = `${mode} targets previously attempted problems, which conflicts with "Fresh only".`;
    suggestedActions.push(
      { label: "Turn off Fresh only", patch: { fresh: false } },
      { label: "Switch to Balanced", patch: { mode: "Balanced" } },
    );
  } else if (returnedCount === 0) {
    if (catalogSize === 0 && funnel.afterCompletionExclusion === 0) {
      bottleneck = "catalog_empty";
      explanation =
        "The problem catalog has not synced yet, and no unsolved observed attempts are available.";
      if (options.fresh) {
        suggestedActions.push({
          label: "Turn off Fresh only",
          patch: { fresh: false },
        });
      }
    } else if (catalogSize === 0 && options.fresh) {
      bottleneck = "catalog_empty";
      explanation =
        "The problem catalog is currently unavailable, so fresh unseen problems cannot be selected.";
      suggestedActions.push({
        label: "Allow prior attempts",
        patch: { fresh: false },
      });
    } else if (funnel.afterFormatSafety === 0 && legacyUntypedCatalogCount > 0) {
      bottleneck = "catalog_empty";
      explanation = `${legacyUntypedCatalogCount} catalog problem(s) lack verified PROGRAMMING format metadata and are quarantined pending catalog refresh. Retry shortly.`;
    } else if (options.topic && funnel.afterTopicFilter === 0) {
      bottleneck = "explicit_topic_empty";
      explanation = `No eligible unsolved problems match the topic "${options.topic}".`;
      suggestedActions.push({
        label: "Clear topic filter",
        patch: { topic: "" },
      });
    } else if (customRange && funnel.afterRangeFilter === 0) {
      bottleneck = "explicit_range_empty";
      explanation = `0 eligible unsolved problems fall within ${options.min}–${options.max}${options.topic ? ` for "${options.topic}"` : ""}.`;
      suggestedActions.push({
        label: "Reset range to Auto",
        patch: { min: 0, max: 5000 },
      });
      if (options.topic) {
        suggestedActions.push({
          label: "Clear topic filter",
          patch: { topic: "" },
        });
      }
    } else if (mode === "Upsolve" && funnel.afterModeEligibility === 0) {
      bottleneck = "no_official_misses";
      explanation =
        "No unresolved official or virtual contest attempts match your current filters.";
      suggestedActions.push(
        { label: "Try Retry mode", patch: { mode: "Retry", fresh: false } },
        { label: "Switch to Balanced", patch: { mode: "Balanced" } },
      );
    } else if (mode === "Retry" && funnel.afterModeEligibility === 0) {
      bottleneck = "no_attempted_unsolved";
      explanation =
        "No unresolved past attempts match your current filters.";
      suggestedActions.push({
        label: "Switch to Balanced",
        patch: { mode: "Balanced" },
      });
    } else {
      bottleneck = "no_matching_candidates";
      explanation = customRange
        ? `No ${mode} problems matched ${options.min}–${options.max}.`
        : `No eligible ${mode} problems were found near target ${target}.`;
      if (customRange) {
        suggestedActions.push({
          label: "Reset range to Auto",
          patch: { min: 0, max: 5000 },
        });
      }
      if (options.topic) {
        suggestedActions.push({
          label: "Clear topic filter",
          patch: { topic: "" },
        });
      }
      if (mode !== "Balanced") {
        suggestedActions.push({
          label: "Switch to Balanced",
          patch: { mode: "Balanced" },
        });
      }
    }
  } else if (returnedCount < requestedCount) {
    if (timeBudgetSlots < requestedCount && returnedCount === effectiveSlotCount) {
      const slotMin = mode === "Speed" ? 10 : 20;
      const needed = requestedCount * slotMin;
      bottleneck = "insufficient_time";
      explanation = `Time budget (${options.minutes} min) allows ${timeBudgetSlots} of ${requestedCount} requested problems (${slotMin} min/problem).`;
      suggestedActions.push({
        label: `Increase budget to ${needed} min`,
        patch: { minutes: needed },
      });
    } else {
      bottleneck = "partial_pool";
      explanation =
        catalogSize === 0
          ? `Catalog is unavailable; found ${returnedCount} of ${effectiveSlotCount} from previously observed attempts.`
          : `Found ${returnedCount} of ${effectiveSlotCount} matching problems under your active constraints.`;
      if (customRange) {
        suggestedActions.push({
          label: "Widen range to Auto",
          patch: { min: 0, max: 5000 },
        });
      }
      if (options.topic) {
        suggestedActions.push({
          label: "Clear topic filter",
          patch: { topic: "" },
        });
      }
      if (options.fresh && mode !== "Retry" && mode !== "Upsolve") {
        suggestedActions.push({
          label: "Allow prior attempts",
          patch: { fresh: false },
        });
      }
    }
  }

  return {
    catalogSize,
    legacyUntypedCatalogCount,
    requestedCount,
    timeBudgetSlots,
    effectiveSlotCount,
    ...funnel,
    insufficientSkillEvidence,
    noConfirmedWeaknesses,
    bottleneck,
    explanation,
    suggestedActions,
  };
}

export function recommendV2(
  rows: readonly Sub[],
  catalog: readonly Problem[],
  rating: number | undefined,
  mode: PracticeMode,
  now = Date.now() / 1000,
  inputs: RecommendInputsV2 = {},
): RecommendResultV2 {
  const defaultOpts: Options = {
    mode,
    min: 0,
    max: 5000,
    target: 0,
    count: 8,
    minutes: mode === "Speed" ? 80 : 160,
    topic: "",
    fresh: false,
  };
  const options: Options = inputs.options
    ? { ...inputs.options, mode }
    : defaultOpts;
  const customRange = options.min > 0 || options.max < 5000;
  const explicitTopic = options.topic.trim().toLowerCase();

  if (inputs.exclusions) assertExclusionBudget(inputs.exclusions);

  const assessment = assessSkills(rows, rating, now);
  const topicMap = new Map(assessment.topics.map((t) => [t.tag, t]));
  const coverageGapSet = new Set(assessment.coverageGaps.map((g) => g.tag));
  const { topics: curriculumTopics } = curriculumForAnchor(assessment.anchorB);
  const curriculumSet = new Set<string>(curriculumTopics);

  // Deduplicate and group submissions by canonical key
  const deduped = [...new Map(rows.map((s) => [s.id, s])).values()].sort(
    (a, b) => a.creationTimeSeconds - b.creationTimeSeconds || a.id - b.id,
  );
  const attemptsByKey = new Map<string, Sub[]>();
  for (const s of deduped) {
    const k = key(s.problem);
    const list = attemptsByKey.get(k);
    if (list) list.push(s);
    else attemptsByKey.set(k, [s]);
  }

  // Recent 90d conversion drift
  let recentStarts = 0;
  let recentSolved = 0;
  for (const list of attemptsByKey.values()) {
    const judged = list.filter((s) => isPerformanceVerdict(s.verdict));
    if (!judged.length) continue;
    if (judged[0].creationTimeSeconds < now - 90 * 86400) continue;
    if (!judged[0].problem.rating) continue;
    recentStarts++;
    if (judged.some((s) => s.verdict === "OK")) recentSolved++;
  }
  const drift =
    recentStarts >= 10 && recentSolved / recentStarts < 0.45 ? -100 : 0;

  // Anchor & core reference (§5.2)
  const rBase = assessment.anchorB;
  const rCore =
    assessment.userProficiency != null
      ? 0.65 * rBase +
        0.35 * clamp(assessment.userProficiency, rBase - 150, rBase + 150)
      : rBase;

  const goalPull =
    options.target > 0 ? clamp((options.target - rCore) * 0.25, -100, 100) : 0;
  const modeShift =
    mode === "Progression" ? 200 : mode === "Speed" ? -200 : 0;

  const fbProfile = inputs.feedbackProfile;
  const globalFb = fbProfile ? fbProfile.global : (inputs.feedback ?? 0);
  const byTagFb = fbProfile?.byTag ?? {};
  const byTagSupport = fbProfile?.byTagSupport ?? {};
  const mistakeCounts = fbProfile?.mistakeCounts ?? {};

  // Single feedback shift per aim — NEVER stack global + topic!
  const feedbackShiftFor = (tag?: string): number => {
    if (
      tag &&
      tag in byTagFb &&
      (byTagSupport[tag] ?? 2) >= 1.5
    ) {
      return clamp(byTagFb[tag], -1, 1) * 120;
    }
    return clamp(globalFb, -1, 1) * 120;
  };

  const rawTarget = Math.max(
    800,
    round100(rCore + goalPull + drift + feedbackShiftFor() + modeShift),
  );
  const target = customRange
    ? clamp(rawTarget, Math.max(800, options.min), options.max)
    : rawTarget;

  const slotMinutes = mode === "Speed" ? 10 : 20;
  const timeBudgetSlots = Math.floor(options.minutes / slotMinutes);
  const effectiveSlotCount = Math.min(options.count, 12, timeBudgetSlots);

  const { merged, legacyUntypedCatalogCount } = mergeObservedAndCatalog(
    deduped,
    catalog,
  );

  // Resolve private IDs -> canonical keys explicitly
  const completedKeys = new Set<string>();
  const openKeys = new Set<string>();
  const privateAttemptedKeys = new Set<string>();
  for (const pid of inputs.exclusions?.completedIds ?? []) {
    const ck = canonicalKeyFromId(pid);
    if (ck) completedKeys.add(ck);
  }
  for (const pid of inputs.exclusions?.openIds ?? []) {
    const ck = canonicalKeyFromId(pid);
    if (ck) openKeys.add(ck);
  }
  for (const pid of inputs.exclusions?.attemptedIds ?? []) {
    const ck = canonicalKeyFromId(pid);
    if (ck) privateAttemptedKeys.add(ck);
  }

  const stuckByKey = new Map<string, number>();
  for (const st of fbProfile?.stuckItems ?? []) {
    const ck = canonicalKeyFromId(st.id);
    if (ck) {
      const prev = stuckByKey.get(ck);
      if (prev == null || st.at > prev) stuckByKey.set(ck, st.at);
    }
  }

  const exposureMap = new Map<
    string,
    { ageDays: number; open: boolean; stuck: boolean }
  >();
  for (const ex of fbProfile?.recentExposure ?? []) {
    exposureMap.set(ex.id, {
      ageDays: ex.ageDays,
      open: ex.open,
      stuck: Boolean(ex.stuck),
    });
  }
  const legacyExposure = new Set(inputs.exposure ?? []);

  const funnel = {
    poolSize: merged.size,
    afterFormatSafety: 0,
    afterCompletionExclusion: 0,
    afterFreshFilter: 0,
    afterTopicFilter: 0,
    afterRangeFilter: 0,
    afterModeEligibility: 0,
    afterDifficultyWindow: 0,
  };

  // Validate budget/contradictions before ranking
  if (effectiveSlotCount === 0 || ((mode === "Retry" || mode === "Upsolve") && options.fresh)) {
    return {
      version: 2,
      catalog: catalog.length,
      target,
      effectiveRating: assessment.userProficiency,
      fallbackApplied: null,
      diagnostics: buildDiagnostics({
        catalogSize: catalog.length,
        legacyUntypedCatalogCount,
        requestedCount: options.count,
        timeBudgetSlots,
        effectiveSlotCount,
        funnel,
        returnedCount: 0,
        mode,
        options,
        customRange,
        assessment,
        target,
      }),
      items: [],
    };
  }

  // Hard filtering (NEVER relaxed)
  // RV-13: Conservatively quarantine legacy_untyped rows until refreshed with
  // verified PROGRAMMING metadata, and require positive opt-in for interactive.
  const allowInteractive =
    explicitTopic === "interactive" || Boolean(inputs.includeInteractive);
  const hardEligible: Candidate[] = [];

  for (const entry of merged.values()) {
    const formatOk =
      entry.format === "programming" ||
      (allowInteractive &&
        entry.format === "interactive" &&
        entry.p.type === "PROGRAMMING" &&
        !entry.hasDisqualifyingType &&
        !entry.hasSpecialTag &&
        entry.p.rating != null &&
        entry.p.rating >= 800 &&
        entry.p.rating <= 5000);
    if (!formatOk) continue;
    funnel.afterFormatSafety++;

    const hist = attemptsByKey.get(entry.canonicalKey) ?? [];
    const hasPublicOkOrPending = hist.some(
      (s) => !s.verdict || s.verdict === "OK" || s.verdict === "TESTING",
    );
    if (
      hasPublicOkOrPending ||
      completedKeys.has(entry.canonicalKey) ||
      openKeys.has(entry.canonicalKey)
    ) {
      continue;
    }
    funnel.afterCompletionExclusion++;

    const stuckAtMs = stuckByKey.get(entry.canonicalKey) ?? null;
    const anyAttempt =
      hist.length > 0 ||
      privateAttemptedKeys.has(entry.canonicalKey) ||
      stuckAtMs != null;
    if (options.fresh && anyAttempt) continue;
    funnel.afterFreshFilter++;

    const uniqueTags = [...new Set(entry.p.tags.filter(Boolean))];
    if (
      explicitTopic &&
      !uniqueTags.includes(explicitTopic) &&
      !(explicitTopic === "interactive" && entry.format === "interactive")
    ) {
      continue;
    }
    funnel.afterTopicFilter++;

    const ratingVal = entry.p.rating!;
    if (customRange && (ratingVal < options.min || ratingVal > options.max))
      continue;
    funnel.afterRangeFilter++;

    const judgedHistory = hist.filter((s) => isPerformanceVerdict(s.verdict));
    const officialHistory = judgedHistory.filter(
      (s) => s.author.participantType === "CONTESTANT",
    );
    const virtualHistory = judgedHistory.filter(
      (s) => s.author.participantType === "VIRTUAL",
    );

    hardEligible.push({
      canonicalKey: entry.canonicalKey,
      id: entry.id,
      p: entry.p,
      rating: ratingVal,
      tags: uniqueTags,
      format: entry.format,
      history: hist,
      judgedHistory,
      officialHistory,
      virtualHistory,
      stuckAtMs,
    });
  }

  // Define mode tiers
  const tiers: TierSpec[] = [];
  if (mode === "Balanced") {
    tiers.push({
      tier: 1,
      label: explicitTopic ? "Topic drill" : "Balanced",
      reason: "",
      allowAutoWindow: true,
      accepts: () => true,
    });
  } else if (mode === "Weak topics") {
    if (explicitTopic) {
      const info = topicMap.get(explicitTopic);
      const label =
        info?.status === "priority_weakness"
          ? "Priority weakness"
          : info?.status === "relative_weakness"
            ? "Relative growth area"
            : info?.status === "stale"
              ? "Stale re-assessment"
              : info?.status === "coverage_gap" ||
                  coverageGapSet.has(explicitTopic)
                ? "Coverage diagnostic"
                : "Topic drill";
      tiers.push({
        tier: 1,
        label,
        reason: "",
        allowAutoWindow: true,
        accepts: () => true,
        qualifyingTags: () => [explicitTopic],
      });
    } else {
      tiers.push(
        {
          tier: 1,
          label: "Priority weakness",
          reason: "",
          allowAutoWindow: true,
          accepts: (c) =>
            c.tags.some(
              (t) => topicMap.get(t)?.status === "priority_weakness",
            ),
          qualifyingTags: (c) =>
            c.tags.filter(
              (t) => topicMap.get(t)?.status === "priority_weakness",
            ),
        },
        {
          tier: 2,
          label: "Relative growth area",
          reason:
            "No priority weaknesses matched; targeting topics lagging behind your personal baseline.",
          allowAutoWindow: true,
          accepts: (c) =>
            c.tags.some(
              (t) => topicMap.get(t)?.status === "relative_weakness",
            ),
          qualifyingTags: (c) =>
            c.tags.filter(
              (t) => topicMap.get(t)?.status === "relative_weakness",
            ),
        },
        {
          tier: 3,
          label: "Diagnostic / re-assessment",
          reason:
            "No confirmed weaknesses matched; probing core coverage gaps or stale topics (not proven weaknesses).",
          allowAutoWindow: true,
          accepts: (c) =>
            c.tags.some(
              (t) =>
                topicMap.get(t)?.status === "coverage_gap" ||
                topicMap.get(t)?.status === "stale" ||
                coverageGapSet.has(t),
            ),
          qualifyingTags: (c) =>
            c.tags.filter(
              (t) =>
                topicMap.get(t)?.status === "coverage_gap" ||
                topicMap.get(t)?.status === "stale" ||
                coverageGapSet.has(t),
            ),
        },
        {
          tier: 4,
          label: "Baseline diagnostic",
          reason:
            "Using core curriculum diagnostic problems near your anchor to build balanced skill evidence.",
          allowAutoWindow: true,
          accepts: (c) => c.tags.some((t) => curriculumSet.has(t)),
          qualifyingTags: (c) => c.tags.filter((t) => curriculumSet.has(t)),
        },
      );
    }
  } else if (mode === "Progression") {
    if (explicitTopic) {
      tiers.push({
        tier: 1,
        label: "Topic progression",
        reason: "",
        allowAutoWindow: true,
        accepts: () => true,
      });
    } else {
      tiers.push(
        {
          tier: 1,
          label: "Strength / on-track stretch",
          reason: "",
          allowAutoWindow: true,
          accepts: (c) =>
            c.tags.some((t) => {
              const st = topicMap.get(t)?.status;
              return st === "on_track" || st === "strength";
            }),
        },
        {
          tier: 2,
          label: "Broader stretch pool",
          reason:
            "Expanded beyond established on-track topics to fill your progression set.",
          allowAutoWindow: true,
          accepts: () => true,
        },
      );
    }
  } else if (mode === "Speed") {
    if (explicitTopic && HEAVY_TAGS.has(explicitTopic)) {
      // Reviewed §3: no automatic heavy tier, but allow an explicitly requested heavy topic as a labeled drill.
      tiers.push({
        tier: 1,
        label: "Explicit heavy topic drill",
        reason: "",
        allowAutoWindow: true,
        accepts: () => true,
      });
    } else {
      tiers.push(
        {
          tier: 1,
          label: "Speed fluency",
          reason: "",
          allowAutoWindow: true,
          accepts: (c) =>
            c.tags.some((t) => SPEED_TAGS.has(t)) &&
            !c.tags.some((t) => HEAVY_TAGS.has(t)),
        },
        {
          tier: 2,
          label: "General non-heavy speed",
          reason:
            "Expanded to non-heavy problems outside core speed tags to fill your set.",
          allowAutoWindow: true,
          accepts: (c) => !c.tags.some((t) => HEAVY_TAGS.has(t)),
        },
      );
    }
  } else if (mode === "Retry") {
    tiers.push({
      tier: 1,
      label: "Unresolved retry",
      reason: "",
      allowAutoWindow: false,
      accepts: (c) => c.judgedHistory.length > 0 || c.stuckAtMs != null,
    });
  } else if (mode === "Upsolve") {
    tiers.push(
      {
        tier: 1,
        label: "Official contest upsolve",
        reason: "",
        allowAutoWindow: false,
        accepts: (c) => c.officialHistory.length > 0,
      },
      {
        tier: 2,
        label: "Virtual contest upsolve",
        reason:
          "No more unresolved official contest attempts; included unresolved virtual contest attempts.",
        allowAutoWindow: false,
        accepts: (c) => c.virtualHistory.length > 0,
      },
    );
  }

  // Topic aim calculation (one bounded feedback shift, never stacking global + topic)
  const computeAim = (
    primaryTag: string,
    slotDelta: number,
  ): number => {
    const useTopicBase =
      mode === "Weak topics" || (mode === "Balanced" && Boolean(explicitTopic));
    let base: number;
    if (useTopicBase) {
      const info = topicMap.get(primaryTag);
      if (
        info &&
        (info.confidence === "high" || info.confidence === "moderate") &&
        !info.stale &&
        info.proficiency != null
      ) {
        const topicBase = info.targetZone.bottleneck
          ? round100(rBase)
          : round100(clamp(info.proficiency + 50, rCore - 300, rCore + 100));
        base = round100(
          topicBase + goalPull + drift + feedbackShiftFor(primaryTag),
        );
      } else {
        base = round100(rCore + goalPull + drift + feedbackShiftFor(primaryTag));
      }
    } else if (mode === "Retry" || mode === "Upsolve") {
      base = round100(rCore + goalPull + drift + feedbackShiftFor(primaryTag));
    } else {
      base = round100(
        rCore + goalPull + drift + modeShift + feedbackShiftFor(primaryTag),
      );
    }
    const uncapped = Math.max(800, base + slotDelta);
    return customRange
      ? clamp(uncapped, Math.max(800, options.min), options.max)
      : uncapped;
  };

  // RV-17: Compute distinct mode- and window-eligible survivors across ALL tiers,
  // slot deltas, and candidate primary tags using the same rules as selection.
  const slotDeltas = [
    ...new Set(
      Array.from(
        { length: effectiveSlotCount },
        (_, slotIdx) => slotSpec(mode, slotIdx, effectiveSlotCount).delta,
      ),
    ),
  ];
  const modeEligibleAll = new Set<string>();
  const windowEligibleAll = new Set<string>();
  for (const tier of tiers) {
    for (const c of hardEligible) {
      if (!tier.accepts(c)) continue;
      modeEligibleAll.add(c.canonicalKey);
      if (customRange || !tier.allowAutoWindow) {
        windowEligibleAll.add(c.canonicalKey);
        continue;
      }
      const possiblePrimaries = explicitTopic
        ? [explicitTopic]
        : tier.qualifyingTags && tier.qualifyingTags(c).length > 0
          ? tier.qualifyingTags(c)
          : c.tags.length > 0
            ? c.tags
            : ["mixed"];
      let fitsAnySlot = false;
      for (const primaryTag of possiblePrimaries) {
        for (const delta of slotDeltas) {
          if (Math.abs(c.rating - computeAim(primaryTag, delta)) <= 500) {
            fitsAnySlot = true;
            break;
          }
        }
        if (fitsAnySlot) break;
      }
      if (fitsAnySlot) {
        windowEligibleAll.add(c.canonicalKey);
      }
    }
  }
  funnel.afterModeEligibility = modeEligibleAll.size;
  funnel.afterDifficultyWindow = windowEligibleAll.size;

  // Pick primary tag for a candidate in the active tier
  const choosePrimaryTag = (
    c: Candidate,
    tier: TierSpec,
    primaryUsed: Map<string, number>,
  ): string => {
    if (explicitTopic) return explicitTopic;
    const poolTags =
      tier.qualifyingTags && tier.qualifyingTags(c).length > 0
        ? tier.qualifyingTags(c)
        : c.tags;
    if (!poolTags.length) return "mixed";

    const sorted = [...poolTags].sort((a, b) => {
      if (mode === "Weak topics") {
        // Prefer unused qualifying primaries within the tier first
        const aUsed = (primaryUsed.get(a) ?? 0) > 0 ? 1 : 0;
        const bUsed = (primaryUsed.get(b) ?? 0) > 0 ? 1 : 0;
        if (aUsed !== bUsed) return aUsed - bUsed;
        const diff =
          needBonusForTopic(topicMap.get(b)) -
          needBonusForTopic(topicMap.get(a));
        if (diff !== 0) return diff;
      } else {
        const aGap = topicMap.get(a)?.relativeGap ?? 0;
        const bGap = topicMap.get(b)?.relativeGap ?? 0;
        if (aGap !== bGap) return aGap - bGap;
      }
      return a.localeCompare(b);
    });
    return sorted[0];
  };

  const scoreCandidate = (
    c: Candidate,
    primaryTag: string,
    aim: number,
    tier: TierSpec,
    primaryUsed: Map<string, number>,
    anyTagUsed: Map<string, number>,
  ): number => {
    const distDivisor = mode === "Retry" ? 15 : 10;
    let score = -Math.abs(c.rating - aim) / distDivisor;

    if (mode === "Balanced") {
      score += balancedNeedBonus(c.tags, topicMap, coverageGapSet);
    } else if (mode === "Weak topics") {
      const info = topicMap.get(primaryTag);
      score +=
        tier.tier <= 3 ? needBonusForTopic(info) || 12 : 6;
    } else if (mode === "Progression") {
      if (c.judgedHistory.length >= 4) score -= 8;
    } else if (mode === "Speed") {
      if (EARLY_SPEED_INDICES.has(c.p.index.toUpperCase())) score += 6;
    } else if (mode === "Retry") {
      const latestPublicSec = c.judgedHistory.length
        ? c.judgedHistory[c.judgedHistory.length - 1].creationTimeSeconds
        : null;
      const latestSec =
        latestPublicSec != null && c.stuckAtMs != null
          ? Math.max(latestPublicSec, c.stuckAtMs / 1000)
          : latestPublicSec ?? (c.stuckAtMs != null ? c.stuckAtMs / 1000 : now);
      const completedDays = Math.floor(Math.max(0, (now - latestSec) / 86400));
      if (completedDays === 0) score -= 12;
      else if (completedDays === 1) score += 0;
      else if (completedDays <= 45) score += 18;
      else if (completedDays <= 180) score += 8;

      const pubCount = c.judgedHistory.length;
      if (pubCount >= 1 && pubCount <= 3) score += 10;
      else if (pubCount >= 4 && pubCount <= 6) score += 4;
      else if (pubCount >= 7) score -= 6;

      if (c.stuckAtMs != null) score += 14;
    } else if (mode === "Upsolve") {
      const matchingSubs =
        tier.tier === 1 ? c.officialHistory : c.virtualHistory;
      const latestSec = matchingSubs.length
        ? matchingSubs[matchingSubs.length - 1].creationTimeSeconds
        : now;
      const completedDays = Math.floor(Math.max(0, (now - latestSec) / 86400));
      if (completedDays <= 14) score += 30;
      else if (completedDays <= 60) score += 18;
      else if (completedDays <= 180) score += 8;

      const gap = c.rating - rCore;
      if (gap >= 0 && gap <= 200) score += 15;
      else if (gap > 400) score -= 20;
      else if (gap < -300) score -= 10;
    }

    // At most one mistake boost
    score += mistakeBoost(c, mode, mistakeCounts);

    // Exposure penalty
    score += exposurePenalty(c.id, mode, exposureMap, legacyExposure);

    // Diversity penalty (excluding explicit topic from both penalties)
    if (!explicitTopic && primaryTag !== "mixed") {
      score -= 16 * (primaryUsed.get(primaryTag) ?? 0);
    }
    let secondaryHits = 0;
    for (const t of c.tags) {
      if (t === primaryTag || t === explicitTopic) continue;
      secondaryHits += anyTagUsed.get(t) ?? 0;
    }
    score -= 5 * secondaryHits;

    return score;
  };

  // Greedy selection across tiers (within each auto-windowed tier: ±300 then ±500)
  const items: RecommendationItemV2[] = [];
  const chosenKeys = new Set<string>();
  const primaryUsed = new Map<string, number>();
  const anyTagUsed = new Map<string, number>();
  let fallbackApplied: RecommendResultV2["fallbackApplied"] = null;

  for (const tier of tiers) {
    if (items.length >= effectiveSlotCount) break;
    const windows =
      customRange || !tier.allowAutoWindow ? [Infinity] : [300, 500];

    for (const windowRadius of windows) {
      while (items.length < effectiveSlotCount) {
        const slotIdx = items.length;
        const { role, delta } = slotSpec(mode, slotIdx, effectiveSlotCount);

        let best: {
          candidate: Candidate;
          primaryTag: string;
          aim: number;
          score: number;
        } | null = null;

        for (const c of hardEligible) {
          if (chosenKeys.has(c.canonicalKey)) continue;
          if (!tier.accepts(c)) continue;

          const primaryTag = choosePrimaryTag(c, tier, primaryUsed);
          const aim = computeAim(primaryTag, delta);
          if (windowRadius < Infinity && Math.abs(c.rating - aim) > windowRadius)
            continue;

          const score = scoreCandidate(
            c,
            primaryTag,
            aim,
            tier,
            primaryUsed,
            anyTagUsed,
          );
          if (
            !best ||
            score > best.score ||
            (score === best.score &&
              c.canonicalKey < best.candidate.canonicalKey)
          ) {
            best = { candidate: c, primaryTag, aim, score };
          }
        }

        if (!best) break;

        chosenKeys.add(best.candidate.canonicalKey);
        if (best.primaryTag !== "mixed") {
          primaryUsed.set(
            best.primaryTag,
            (primaryUsed.get(best.primaryTag) ?? 0) + 1,
          );
        }
        for (const t of best.candidate.tags) {
          anyTagUsed.set(t, (anyTagUsed.get(t) ?? 0) + 1);
        }

        if (tier.tier > 1 && (!fallbackApplied || tier.tier > fallbackApplied.tier)) {
          fallbackApplied = {
            tier: tier.tier,
            label: tier.label,
            reason: tier.reason,
          };
        }

        const c = best.candidate;
        const tInfo = topicMap.get(best.primaryTag);
        const attemptPhrase = c.history.length
          ? `${c.history.length} previous submissions${c.officialHistory.length ? " including official" : c.virtualHistory.length ? " including virtual" : ""}`
          : c.stuckAtMs != null
            ? "Marked stuck in practice"
            : "New to this profile";

        // Strictly tag-free unless user explicitly specified options.topic
        const publicSummary = `Target ${best.aim} · ${tier.label} · ${attemptPhrase}`;

        const topicDesc =
          tInfo &&
          (tInfo.confidence === "high" || tInfo.confidence === "moderate") &&
          tInfo.proficiency != null
            ? tInfo.targetZone.bottleneck
              ? `est. ~${Math.round(tInfo.proficiency)} (${Math.round(tInfo.relativeGap ?? 0)} vs base, target-band bottleneck ${tInfo.targetZone.wins}/${tInfo.targetZone.count})`
              : `est. ~${Math.round(tInfo.proficiency)} (${Math.round(tInfo.relativeGap ?? 0) >= 0 ? "+" : ""}${Math.round(tInfo.relativeGap ?? 0)} vs base)`
            : "limited evidence";

        const rationale = `${best.primaryTag} · ${topicDesc} / ${attemptPhrase}`;

        items.push({
          p: c.p,
          role,
          aim: best.aim,
          score: best.score,
          publicSummary,
          selectionTier: tier.tier,
          tierLabel: tier.label,
          spoiler: {
            tags: c.tags,
            primaryTag: best.primaryTag,
            topicStatus: tInfo?.status ?? null,
            topicProficiency: tInfo?.proficiency ?? null,
            topicRelativeGap: tInfo?.relativeGap ?? null,
            rationale,
          },
          summary: publicSummary,
          why: rationale,
        });
      }
    }
  }

  const diagnostics = buildDiagnostics({
    catalogSize: catalog.length,
    legacyUntypedCatalogCount,
    requestedCount: options.count,
    timeBudgetSlots,
    effectiveSlotCount,
    funnel,
    returnedCount: items.length,
    mode,
    options,
    customRange,
    assessment,
    target,
  });

  return {
    version: 2,
    catalog: catalog.length,
    target,
    effectiveRating: assessment.userProficiency,
    fallbackApplied,
    diagnostics,
    items,
  };
}
