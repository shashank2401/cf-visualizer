import { calendar } from "../src/calendar.ts";
import { key, type Sub } from "./cf.ts";

export const ASSESSMENT_VERSION = 2 as const;

export const MIN_PROFICIENCY = 400;
export const MAX_PROFICIENCY = 3800;

export const NON_PERFORMANCE_VERDICTS = new Set([
  "TESTING",
  "SKIPPED",
  "REJECTED",
  "CRASHED",
  "INPUT_PREPARATION_CRASHED",
  "FAILED",
]);

export const BROAD_STRUCTURAL_TAGS = new Set([
  "implementation",
  "greedy",
  "math",
  "brute force",
  "constructive algorithms",
  "sortings",
]);

const BEGINNER_CURRICULUM = [
  "implementation",
  "math",
  "greedy",
  "brute force",
  "strings",
  "sortings",
] as const;

const SPECIALIST_CURRICULUM = [
  ...BEGINNER_CURRICULUM,
  "binary search",
  "two pointers",
  "constructive algorithms",
  "number theory",
  "dfs and similar",
  "dp",
  "data structures",
  "bitmasks",
] as const;

const EXPERT_CURRICULUM = [
  ...SPECIALIST_CURRICULUM,
  "graphs",
  "trees",
  "shortest paths",
  "dsu",
  "combinatorics",
  "divide and conquer",
  "probabilities",
  "games",
] as const;

// Reviewed §2.4: exclude "interactive" from the default curriculum.
const MASTER_CURRICULUM = [
  ...EXPERT_CURRICULUM,
  "geometry",
  "flows",
  "string suffix structures",
  "matrices",
  "fft",
] as const;

export type CurriculumTier = "beginner" | "specialist" | "expert" | "master";

export type ConfidenceTierV2 = "high" | "moderate" | "low" | "unseen";

export type TopicStatusV2 =
  | "priority_weakness"
  | "relative_weakness"
  | "stale"
  | "coverage_gap"
  | "low_evidence"
  | "on_track"
  | "strength"
  | "unseen";

export type TrendLabelV2 = "improving" | "declining" | "steady" | "insufficient";

export type ContextWeightMode = "neutral" | "weighted";
export type TagAttributionMode = "equal" | "specificity";

export type AssessmentConfig = {
  scale: number;
  halfLifeDays: number;
  recencyFloor: number;
  priorMass: number;
  zonePriorMass: number;
  contextWeights: ContextWeightMode;
  tagAttribution: TagAttributionMode;
};

export const DEFAULT_ASSESSMENT_CONFIG: AssessmentConfig = {
  scale: 400,
  halfLifeDays: 120,
  recencyFloor: 0.2,
  priorMass: 4,
  zonePriorMass: 2.5,
  contextWeights: "neutral",
  tagAttribution: "equal",
};

export type DifficultyBucket = {
  difficulty: number;
  sumW: number;
  sumWY: number;
};

export type ContextSplit = {
  n: number;
  wins: number;
  solveRate: number | null;
};

export type BandStat200 = {
  band: number;
  n: number;
  wins: number;
  firstTry: number;
  meanOutcome: number;
};

export type TopicAssessmentV2 = {
  tag: string;
  n: number;
  wins: number;
  firstTry: number;
  solveRate: number | null;
  evidenceMass: number;
  recentMass90d: number;
  recentCount90d: number;
  lastAttemptDays: number | null;
  meanAttemptedDifficulty: number | null;
  meanSolvedDifficulty: number | null;
  proficiency: number | null;
  curvatureScale: number | null;
  saturated: "low" | "high" | null;
  anchorGap: number | null;
  relativeGap: number | null;
  curvatureRatio: number | null;
  confidence: ConfidenceTierV2;
  status: TopicStatusV2;
  inCurriculum: boolean;
  stale: boolean;
  targetZone: {
    min: number;
    max: number;
    count: number;
    wins: number;
    mass: number;
    residual: number | null;
    bottleneck: boolean;
  };
  trend: {
    label: TrendLabelV2;
    recentMass: number;
    earlierMass: number;
    recentResidual: number | null;
    earlierResidual: number | null;
  };
  contestComparison: {
    supported: boolean;
    gap: boolean;
    officialResidual: number | null;
    practiceResidual: number | null;
    difference: number | null;
  };
  contexts: {
    official: ContextSplit;
    virtual: ContextSplit;
    outOfCompetition: ContextSplit;
    practice: ContextSplit;
  };
  bands200: BandStat200[];
};

export type AssessmentV2 = {
  version: typeof ASSESSMENT_VERSION;
  asOf: number;
  anchorB: number;
  anchorSource: "blended" | "rating" | "solves" | "default";
  ratingLabel: "current_profile_rating" | "unrated";
  d65: number | null;
  userProficiency: number | null;
  userCurvatureScale: number | null;
  userSaturated: "low" | "high" | null;
  userEvidenceMass: number;
  userProblemCount: number;
  curriculumTier: CurriculumTier;
  parameters: AssessmentConfig;
  topics: TopicAssessmentV2[];
  coverageGaps: TopicAssessmentV2[];
};

export function isPerformanceVerdict(verdict?: string): boolean {
  return Boolean(verdict) && !NON_PERFORMANCE_VERDICTS.has(verdict!);
}

/**
 * Overflow-safe logistic probability 1 / (1 + 10^((difficulty - theta) / scale)).
 */
export function stableLogistic(diff: number, scale = 400): number {
  if (!Number.isFinite(diff) || !Number.isFinite(scale) || scale <= 0)
    return 0.5;
  const x = (diff * Math.LN10) / scale;
  if (x >= 0) {
    const z = Math.exp(-x);
    return z / (1 + z);
  }
  const z = Math.exp(x);
  return 1 / (1 + z);
}

/**
 * Smooth floored exponential recency weight.
 * Note: with floor = 0.20, five very old observations equal one fresh observation.
 */
export function recencyWeight(
  ageDays: number,
  halfLifeDays = 120,
  floor = 0.2,
): number {
  const clampedAge = Number.isFinite(ageDays) ? Math.max(0, ageDays) : 0;
  return floor + (1 - floor) * 2 ** (-clampedAge / halfLifeDays);
}

/**
 * Stable ascending weighted quantile: returns the first value whose cumulative
 * weight reaches at least q * totalWeight.
 */
export function weightedQuantile(
  items: ReadonlyArray<{ value: number; weight: number }>,
  q: number,
): number | null {
  const valid = items
    .filter(
      (item) =>
        Number.isFinite(item.value) &&
        Number.isFinite(item.weight) &&
        item.weight > 0,
    )
    .sort((a, b) => a.value - b.value);
  if (!valid.length) return null;
  let total = 0;
  for (const item of valid) total += item.weight;
  if (total <= 0) return null;
  const target = q * total;
  let cumulative = 0;
  for (const item of valid) {
    cumulative += item.weight;
    if (cumulative + 1e-12 >= target) return item.value;
  }
  return valid[valid.length - 1].value;
}

export function curriculumForAnchor(anchorB: number): {
  tier: CurriculumTier;
  topics: readonly string[];
} {
  if (anchorB < 1200) return { tier: "beginner", topics: BEGINNER_CURRICULUM };
  if (anchorB < 1600)
    return { tier: "specialist", topics: SPECIALIST_CURRICULUM };
  if (anchorB < 2000) return { tier: "expert", topics: EXPERT_CURRICULUM };
  return { tier: "master", topics: MASTER_CURRICULUM };
}

export function tagShares(
  rawTags: readonly string[],
  mode: TagAttributionMode = "equal",
): Array<{ tag: string; share: number }> {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawTags) {
    const tag = raw.trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    unique.push(tag);
  }
  if (!unique.length) return [];
  if (mode === "equal") {
    const share = 1 / unique.length;
    return unique.map((tag) => ({ tag, share }));
  }
  const hasSpecialized = unique.some((tag) => !BROAD_STRUCTURAL_TAGS.has(tag));
  let total = 0;
  const weights = unique.map((tag) => {
    const w = hasSpecialized && BROAD_STRUCTURAL_TAGS.has(tag) ? 0.55 : 1;
    total += w;
    return w;
  });
  return unique.map((tag, i) => ({ tag, share: weights[i] / total }));
}

export function contextWeight(
  participantType: string,
  mode: ContextWeightMode = "neutral",
): number {
  if (mode === "neutral") return 1;
  if (participantType === "CONTESTANT") return 1.25;
  if (participantType === "VIRTUAL") return 1.05;
  if (participantType === "OUT_OF_COMPETITION") return 1;
  return 0.85;
}

export function gradeOutcome(
  solved: boolean,
  attemptsThroughOk: number,
  timedMissThenPracticeOk: boolean,
): number {
  if (!solved) return 0;
  if (timedMissThenPracticeOk) return 0.55;
  if (attemptsThroughOk <= 1) return 1;
  if (attemptsThroughOk === 2) return 0.85;
  if (attemptsThroughOk <= 4) return 0.72;
  return 0.6;
}

/**
 * Solves the strictly monotone regularized 1PL score equation on [400, 3800].
 * Checks endpoint signs first, flags saturation when clipped, and bisects to < 0.01.
 */
export function solveProficiency(
  buckets: ReadonlyArray<DifficultyBucket>,
  priorCenter: number,
  priorMass: number,
  scale = 400,
): {
  theta: number;
  curvatureScale: number | null;
  saturated: "low" | "high" | null;
} {
  const scoreAt = (theta: number) => {
    let score = priorMass * (0.5 - stableLogistic(priorCenter - theta, scale));
    for (const b of buckets) {
      score += b.sumWY - b.sumW * stableLogistic(b.difficulty - theta, scale);
    }
    return score;
  };

  let theta: number;
  let saturated: "low" | "high" | null = null;
  const sLo = scoreAt(MIN_PROFICIENCY);
  const sHi = scoreAt(MAX_PROFICIENCY);

  if (sLo <= 0) {
    theta = MIN_PROFICIENCY;
    saturated = "low";
  } else if (sHi >= 0) {
    theta = MAX_PROFICIENCY;
    saturated = "high";
  } else {
    let lo = MIN_PROFICIENCY;
    let hi = MAX_PROFICIENCY;
    for (let i = 0; i < 30 && hi - lo > 0.005; i++) {
      const mid = (lo + hi) / 2;
      if (scoreAt(mid) > 0) lo = mid;
      else hi = mid;
    }
    theta = (lo + hi) / 2;
  }

  const gamma = Math.LN10 / scale;
  const e0 = stableLogistic(priorCenter - theta, scale);
  let weightedVar = priorMass * e0 * (1 - e0);
  for (const b of buckets) {
    const e = stableLogistic(b.difficulty - theta, scale);
    weightedVar += b.sumW * e * (1 - e);
  }
  const curvature = gamma * gamma * weightedVar;
  const curvatureScale =
    curvature > 0 && Number.isFinite(curvature)
      ? 1 / Math.sqrt(curvature)
      : null;

  return { theta, curvatureScale, saturated };
}

type RatedObservation = {
  difficulty: number;
  outcome: number;
  solved: boolean;
  firstTry: boolean;
  ageDays: number;
  recent90d: boolean;
  wRec: number;
  wProblem: number;
  tags: Array<{ tag: string; share: number }>;
  officialAttempted: boolean;
  officialSolved: boolean;
  virtualAttempted: boolean;
  virtualSolved: boolean;
  outOfCompAttempted: boolean;
  outOfCompSolved: boolean;
  practiceAttempted: boolean;
  practiceSolved: boolean;
  officialOutcome: number | null;
  practiceOutcome: number | null;
};

type CompSum = { sum: number; comp: number };

function newCompSum(): CompSum {
  return { sum: 0, comp: 0 };
}

function addComp(s: CompSum, x: number): void {
  const t = s.sum + x;
  if (Math.abs(s.sum) >= Math.abs(x)) {
    s.comp += s.sum - t + x;
  } else {
    s.comp += x - t + s.sum;
  }
  s.sum = t;
}

function valComp(s: CompSum): number {
  return s.sum + s.comp;
}

// RV-18: Scale-aware tolerance for inclusive mass gates (eliminates IEEE-754
// rounding drift on repeated 1/k tag shares without rounding proficiency).
const MASS_EPS = 1e-12;

function meetsMass(value: number, threshold: number): boolean {
  return value + MASS_EPS * Math.max(1, Math.abs(threshold)) >= threshold;
}

type TopicAccumulator = {
  n: number;
  wins: number;
  firstTry: number;
  evidenceMass: CompSum;
  recentMass90d: CompSum;
  recentCount90d: number;
  minAgeDays: number;
  sumDifficulty: number;
  sumSolvedDifficulty: number;
  buckets: Map<number, DifficultyBucket>;
  bands200: Map<
    number,
    { n: number; wins: number; firstTry: number; sumOutcome: number }
  >;
  zoneCount: number;
  zoneWins: number;
  zoneMass: CompSum;
  zoneEntries: Array<{ difficulty: number; weight: number; outcome: number }>;
  recentEntries: Array<{ difficulty: number; weight: number; outcome: number }>;
  earlierEntries: Array<{ difficulty: number; weight: number; outcome: number }>;
  officialEntries: Array<{
    difficulty: number;
    weight: number;
    outcome: number;
  }>;
  practiceEntries: Array<{
    difficulty: number;
    weight: number;
    outcome: number;
  }>;
  contexts: {
    official: { n: number; wins: number };
    virtual: { n: number; wins: number };
    outOfCompetition: { n: number; wins: number };
    practice: { n: number; wins: number };
  };
};

function emptyContextSplit(n = 0, wins = 0): ContextSplit {
  return { n, wins, solveRate: n > 0 ? wins / n : null };
}

function makeUnseenTopic(tag: string, anchorB: number): TopicAssessmentV2 {
  return {
    tag,
    n: 0,
    wins: 0,
    firstTry: 0,
    solveRate: null,
    evidenceMass: 0,
    recentMass90d: 0,
    recentCount90d: 0,
    lastAttemptDays: null,
    meanAttemptedDifficulty: null,
    meanSolvedDifficulty: null,
    proficiency: null,
    curvatureScale: null,
    saturated: null,
    anchorGap: null,
    relativeGap: null,
    curvatureRatio: null,
    confidence: "unseen",
    status: "coverage_gap",
    inCurriculum: true,
    stale: false,
    targetZone: {
      min: anchorB - 200,
      max: anchorB + 300,
      count: 0,
      wins: 0,
      mass: 0,
      residual: null,
      bottleneck: false,
    },
    trend: {
      label: "insufficient",
      recentMass: 0,
      earlierMass: 0,
      recentResidual: null,
      earlierResidual: null,
    },
    contestComparison: {
      supported: false,
      gap: false,
      officialResidual: null,
      practiceResidual: null,
      difference: null,
    },
    contexts: {
      official: emptyContextSplit(),
      virtual: emptyContextSplit(),
      outOfCompetition: emptyContextSplit(),
      practice: emptyContextSplit(),
    },
    bands200: [],
  };
}

const STATUS_ORDER: Record<TopicStatusV2, number> = {
  priority_weakness: 0,
  relative_weakness: 1,
  stale: 2,
  coverage_gap: 3,
  low_evidence: 4,
  on_track: 5,
  strength: 6,
  unseen: 7,
};

function shrunkResidual(
  entries: ReadonlyArray<{ difficulty: number; weight: number; outcome: number }>,
  center: number,
  scale: number,
  priorMass: number,
): { mass: number; residual: number | null } {
  const massAcc = newCompSum();
  const sumAcc = newCompSum();
  for (const e of entries) {
    addComp(massAcc, e.weight);
    addComp(
      sumAcc,
      e.weight * (e.outcome - stableLogistic(e.difficulty - center, scale)),
    );
  }
  const mass = valComp(massAcc);
  if (mass <= 0) return { mass: 0, residual: null };
  return { mass, residual: valComp(sumAcc) / (mass + priorMass) };
}

export function assessSkills(
  rows: readonly Sub[],
  rating?: number,
  asOf = Date.now() / 1000,
  filter: { zone?: string; since?: string; until?: string; min?: number } = {},
  overrides: Partial<AssessmentConfig> = {},
): AssessmentV2 {
  const cfg: AssessmentConfig = { ...DEFAULT_ASSESSMENT_CONFIG, ...overrides };
  const { zone = "UTC", since = "", until = "9999-12-31", min = 0 } = filter;
  const hasDateBounds = Boolean(since) || until !== "9999-12-31";
  const day = hasDateBounds ? calendar(zone) : null;

  const deduped = [...new Map(rows.map((s) => [s.id, s])).values()]
    .filter(
      (s) =>
        Number.isFinite(s.creationTimeSeconds) && s.creationTimeSeconds <= asOf,
    )
    .sort((a, b) => a.creationTimeSeconds - b.creationTimeSeconds || a.id - b.id);

  const groups = new Map<string, Sub[]>();
  for (const s of deduped) {
    const k = key(s.problem);
    const list = groups.get(k);
    if (list) list.push(s);
    else groups.set(k, [s]);
  }

  const observations: RatedObservation[] = [];
  for (const list of groups.values()) {
    // Ignore submissions after the inclusive until date so historical windows
    // never leak post-cutoff solves into attemptsThroughOk or cross-context flags.
    const judgedUpToCutoff: Sub[] = [];
    const cohort: Sub[] = [];
    let firstOkLifeDate: string | null = null;
    for (const s of list) {
      if (!isPerformanceVerdict(s.verdict)) continue;
      const d = day ? day(s.creationTimeSeconds) : "";
      if (hasDateBounds && d > until) continue;
      judgedUpToCutoff.push(s);
      if (s.verdict === "OK" && firstOkLifeDate === null) {
        firstOkLifeDate = d;
      }
      if ((!since || d >= since) && (s.problem.rating ?? 0) >= min) {
        cohort.push(s);
      }
    }
    if (!judgedUpToCutoff.length) continue;
    if (since && firstOkLifeDate !== null && firstOkLifeDate < since) continue;
    if (!cohort.length) continue;

    // Prefer the most recent metadata for rating/tags when problems are enriched later.
    const latestMeta = cohort[cohort.length - 1].problem;
    const ratingVal = latestMeta.rating ?? list[0].problem.rating;
    if (
      ratingVal == null ||
      !Number.isFinite(ratingVal) ||
      ratingVal < 100 ||
      ratingVal > 5000
    )
      continue;

    const firstOkWindow = cohort.find((s) => s.verdict === "OK");
    const solved = Boolean(firstOkWindow);
    const okIdx = firstOkWindow ? judgedUpToCutoff.indexOf(firstOkWindow) : -1;
    const attemptsThroughOk = solved ? okIdx + 1 : 0;
    const firstTry = solved && okIdx === 0;

    const timedMissThenPracticeOk =
      solved &&
      firstOkWindow!.author.participantType === "PRACTICE" &&
      judgedUpToCutoff
        .slice(0, okIdx)
        .some(
          (s) =>
            s.author.participantType === "CONTESTANT" ||
            s.author.participantType === "VIRTUAL",
        );

    const outcome = gradeOutcome(
      solved,
      attemptsThroughOk,
      timedMissThenPracticeOk,
    );
    const refTime = solved
      ? firstOkWindow!.creationTimeSeconds
      : cohort[cohort.length - 1].creationTimeSeconds;
    const ageDays = Math.max(0, (asOf - refTime) / 86400);
    const wRec = recencyWeight(ageDays, cfg.halfLifeDays, cfg.recencyFloor);
    const wCtx = contextWeight(
      judgedUpToCutoff[0].author.participantType,
      cfg.contextWeights,
    );
    const wProblem = wRec * wCtx;

    const rawTags =
      latestMeta.tags.length > 0 ? latestMeta.tags : list[0].problem.tags;
    const tags = tagShares(rawTags, cfg.tagAttribution);

    const officialSubs = cohort.filter(
      (s) => s.author.participantType === "CONTESTANT",
    );
    const virtualSubs = cohort.filter(
      (s) => s.author.participantType === "VIRTUAL",
    );
    const outOfCompSubs = cohort.filter(
      (s) => s.author.participantType === "OUT_OF_COMPETITION",
    );
    const practiceSubs = cohort.filter(
      (s) => s.author.participantType === "PRACTICE",
    );

    const officialOkIdx = officialSubs.findIndex((s) => s.verdict === "OK");
    const practiceOkIdx = practiceSubs.findIndex((s) => s.verdict === "OK");

    observations.push({
      difficulty: ratingVal,
      outcome,
      solved,
      firstTry,
      ageDays,
      recent90d: ageDays <= 90,
      wRec,
      wProblem,
      tags,
      officialAttempted: officialSubs.length > 0,
      officialSolved: officialOkIdx >= 0,
      virtualAttempted: virtualSubs.length > 0,
      virtualSolved: virtualSubs.some((s) => s.verdict === "OK"),
      outOfCompAttempted: outOfCompSubs.length > 0,
      outOfCompSolved: outOfCompSubs.some((s) => s.verdict === "OK"),
      practiceAttempted: practiceSubs.length > 0,
      practiceSolved: practiceOkIdx >= 0,
      officialOutcome:
        officialSubs.length > 0
          ? gradeOutcome(officialOkIdx >= 0, officialOkIdx + 1, false)
          : null,
      practiceOutcome:
        practiceSubs.length > 0
          ? gradeOutcome(practiceOkIdx >= 0, practiceOkIdx + 1, false)
          : null,
    });
  }

  const solvedObs = observations.filter((o) => o.solved);
  const d65 =
    solvedObs.length >= 3
      ? weightedQuantile(
          solvedObs.map((o) => ({ value: o.difficulty, weight: o.wRec })),
          0.65,
        )
      : null;

  const hasRating = rating != null && Number.isFinite(rating);
  let anchorB: number;
  let anchorSource: AssessmentV2["anchorSource"];
  if (hasRating && d65 != null) {
    anchorB = Math.round(0.65 * rating! + 0.35 * d65);
    anchorSource = "blended";
  } else if (hasRating) {
    anchorB = Math.round(rating!);
    anchorSource = "rating";
  } else if (d65 != null) {
    anchorB = Math.round(d65);
    anchorSource = "solves";
  } else {
    anchorB = 1000;
    anchorSource = "default";
  }

  const { tier: curriculumTier, topics: curriculumList } =
    curriculumForAnchor(anchorB);
  const curriculumSet = new Set<string>(curriculumList);

  const ratingLabel: AssessmentV2["ratingLabel"] = hasRating
    ? "current_profile_rating"
    : "unrated";

  if (!observations.length) {
    return {
      version: ASSESSMENT_VERSION,
      asOf,
      anchorB,
      anchorSource,
      ratingLabel,
      d65,
      userProficiency: null,
      userCurvatureScale: null,
      userSaturated: null,
      userEvidenceMass: 0,
      userProblemCount: 0,
      curriculumTier,
      parameters: cfg,
      topics: [],
      coverageGaps: curriculumList.map((tag) => makeUnseenTopic(tag, anchorB)),
    };
  }

  // Global user proficiency fit (grouped by exact difficulty)
  const globalBuckets = new Map<number, DifficultyBucket>();
  const userEvidenceMassAcc = newCompSum();
  for (const o of observations) {
    addComp(userEvidenceMassAcc, o.wProblem);
    const b = globalBuckets.get(o.difficulty);
    if (b) {
      b.sumW += o.wProblem;
      b.sumWY += o.wProblem * o.outcome;
    } else {
      globalBuckets.set(o.difficulty, {
        difficulty: o.difficulty,
        sumW: o.wProblem,
        sumWY: o.wProblem * o.outcome,
      });
    }
  }
  const userEvidenceMass = valComp(userEvidenceMassAcc);

  const globalFit = solveProficiency(
    [...globalBuckets.values()],
    anchorB,
    cfg.priorMass,
    cfg.scale,
  );
  const userProficiency = globalFit.theta;

  // Per-topic accumulation
  const zoneMin = anchorB - 200;
  const zoneMax = anchorB + 300;
  const accMap = new Map<string, TopicAccumulator>();

  for (const o of observations) {
    if (!o.tags.length) continue;
    const inZone = o.difficulty >= zoneMin && o.difficulty <= zoneMax;
    const band200 = Math.floor(o.difficulty / 200) * 200;

    for (const { tag, share } of o.tags) {
      const w = o.wProblem * share;
      let acc = accMap.get(tag);
      if (!acc) {
        acc = {
          n: 0,
          wins: 0,
          firstTry: 0,
          evidenceMass: newCompSum(),
          recentMass90d: newCompSum(),
          recentCount90d: 0,
          minAgeDays: Infinity,
          sumDifficulty: 0,
          sumSolvedDifficulty: 0,
          buckets: new Map(),
          bands200: new Map(),
          zoneCount: 0,
          zoneWins: 0,
          zoneMass: newCompSum(),
          zoneEntries: [],
          recentEntries: [],
          earlierEntries: [],
          officialEntries: [],
          practiceEntries: [],
          contexts: {
            official: { n: 0, wins: 0 },
            virtual: { n: 0, wins: 0 },
            outOfCompetition: { n: 0, wins: 0 },
            practice: { n: 0, wins: 0 },
          },
        };
        accMap.set(tag, acc);
      }

      acc.n++;
      if (o.solved) {
        acc.wins++;
        acc.sumSolvedDifficulty += o.difficulty;
      }
      if (o.firstTry) acc.firstTry++;
      addComp(acc.evidenceMass, w);
      if (o.recent90d) {
        addComp(acc.recentMass90d, w);
        acc.recentCount90d++;
        acc.recentEntries.push({
          difficulty: o.difficulty,
          weight: w,
          outcome: o.outcome,
        });
      } else {
        acc.earlierEntries.push({
          difficulty: o.difficulty,
          weight: w,
          outcome: o.outcome,
        });
      }
      if (o.ageDays < acc.minAgeDays) acc.minAgeDays = o.ageDays;
      acc.sumDifficulty += o.difficulty;

      const bucket = acc.buckets.get(o.difficulty);
      if (bucket) {
        bucket.sumW += w;
        bucket.sumWY += w * o.outcome;
      } else {
        acc.buckets.set(o.difficulty, {
          difficulty: o.difficulty,
          sumW: w,
          sumWY: w * o.outcome,
        });
      }

      const b200 = acc.bands200.get(band200);
      if (b200) {
        b200.n++;
        if (o.solved) b200.wins++;
        if (o.firstTry) b200.firstTry++;
        b200.sumOutcome += o.outcome;
      } else {
        acc.bands200.set(band200, {
          n: 1,
          wins: o.solved ? 1 : 0,
          firstTry: o.firstTry ? 1 : 0,
          sumOutcome: o.outcome,
        });
      }

      if (inZone) {
        acc.zoneCount++;
        if (o.solved) acc.zoneWins++;
        addComp(acc.zoneMass, w);
        acc.zoneEntries.push({
          difficulty: o.difficulty,
          weight: w,
          outcome: o.outcome,
        });
      }

      if (o.officialAttempted) {
        acc.contexts.official.n++;
        if (o.officialSolved) acc.contexts.official.wins++;
        acc.officialEntries.push({
          difficulty: o.difficulty,
          weight: w,
          outcome: o.officialOutcome!,
        });
      }
      if (o.virtualAttempted) {
        acc.contexts.virtual.n++;
        if (o.virtualSolved) acc.contexts.virtual.wins++;
      }
      if (o.outOfCompAttempted) {
        acc.contexts.outOfCompetition.n++;
        if (o.outOfCompSolved) acc.contexts.outOfCompetition.wins++;
      }
      if (o.practiceAttempted) {
        acc.contexts.practice.n++;
        if (o.practiceSolved) acc.contexts.practice.wins++;
        acc.practiceEntries.push({
          difficulty: o.difficulty,
          weight: w,
          outcome: o.practiceOutcome!,
        });
      }
    }
  }

  const topics: TopicAssessmentV2[] = [];
  for (const [tag, acc] of accMap) {
    const evidenceMass = valComp(acc.evidenceMass);
    const recentMass90d = valComp(acc.recentMass90d);
    const zoneMass = valComp(acc.zoneMass);

    const fit = solveProficiency(
      [...acc.buckets.values()],
      userProficiency,
      cfg.priorMass,
      cfg.scale,
    );
    const anchorGap = fit.theta - anchorB;
    const relativeGap = fit.theta - userProficiency;
    const curvatureRatio =
      fit.curvatureScale != null && fit.curvatureScale > 0
        ? relativeGap / fit.curvatureScale
        : null;

    const confidence: ConfidenceTierV2 =
      meetsMass(evidenceMass, 8) &&
      acc.n >= 10 &&
      fit.curvatureScale != null &&
      fit.curvatureScale <= 115
        ? "high"
        : meetsMass(evidenceMass, 3) && acc.n >= 4
          ? "moderate"
          : "low";

    const supported = confidence === "high" || confidence === "moderate";
    const lastAttemptDays = Number.isFinite(acc.minAgeDays)
      ? acc.minAgeDays
      : null;
    const stale =
      supported &&
      ((lastAttemptDays != null && lastAttemptDays > 90) ||
        recentMass90d + MASS_EPS * Math.max(1, evidenceMass) <
          0.25 * evidenceMass);

    const zoneRes = shrunkResidual(
      acc.zoneEntries,
      userProficiency,
      cfg.scale,
      cfg.zonePriorMass,
    );
    const zoneSupported = acc.zoneCount >= 3 && meetsMass(zoneMass, 2);
    const bottleneck =
      zoneSupported && zoneRes.residual != null && zoneRes.residual <= -0.12;
    const mildZoneLag =
      zoneSupported && zoneRes.residual != null && zoneRes.residual <= -0.08;

    const inCurriculum = curriculumSet.has(tag);

    // Reviewed §2.4: unseen/sparse first, then stale goes to re-assessment even
    // with extreme gaps, then priority/relative/strength/on_track with unrounded checks.
    let status: TopicStatusV2;
    if (!supported) {
      status = inCurriculum ? "coverage_gap" : "low_evidence";
    } else if (stale) {
      status = "stale";
    } else if (
      anchorGap <= -100 ||
      (relativeGap <= -100 &&
        curvatureRatio != null &&
        curvatureRatio <= -1) ||
      bottleneck
    ) {
      status = "priority_weakness";
    } else if (relativeGap <= -45 || mildZoneLag) {
      status = "relative_weakness";
    } else if (
      !bottleneck &&
      !mildZoneLag &&
      relativeGap >= 75 &&
      curvatureRatio != null &&
      curvatureRatio >= 0.8
    ) {
      status = "strength";
    } else {
      status = "on_track";
    }

    const recentSplit = shrunkResidual(
      acc.recentEntries,
      userProficiency,
      cfg.scale,
      cfg.zonePriorMass,
    );
    const earlierSplit = shrunkResidual(
      acc.earlierEntries,
      userProficiency,
      cfg.scale,
      cfg.zonePriorMass,
    );
    let trendLabel: TrendLabelV2 = "insufficient";
    if (
      acc.recentEntries.length >= 2 &&
      acc.earlierEntries.length >= 2 &&
      meetsMass(recentSplit.mass, 2) &&
      meetsMass(earlierSplit.mass, 2) &&
      recentSplit.residual != null &&
      earlierSplit.residual != null
    ) {
      const diff = recentSplit.residual - earlierSplit.residual;
      trendLabel =
        diff >= 0.1 ? "improving" : diff <= -0.1 ? "declining" : "steady";
    }

    const officialSplit = shrunkResidual(
      acc.officialEntries,
      userProficiency,
      cfg.scale,
      cfg.zonePriorMass,
    );
    const practiceSplit = shrunkResidual(
      acc.practiceEntries,
      userProficiency,
      cfg.scale,
      cfg.zonePriorMass,
    );
    const contestSupported =
      acc.contexts.official.n >= 3 &&
      acc.contexts.practice.n >= 3 &&
      meetsMass(officialSplit.mass, 2) &&
      meetsMass(practiceSplit.mass, 2) &&
      officialSplit.residual != null &&
      practiceSplit.residual != null;
    const contestDiff = contestSupported
      ? officialSplit.residual! - practiceSplit.residual!
      : null;

    const bands200: BandStat200[] = [...acc.bands200.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([band, stat]) => ({
        band,
        n: stat.n,
        wins: stat.wins,
        firstTry: stat.firstTry,
        meanOutcome: stat.sumOutcome / stat.n,
      }));

    topics.push({
      tag,
      n: acc.n,
      wins: acc.wins,
      firstTry: acc.firstTry,
      solveRate: acc.wins / acc.n,
      evidenceMass,
      recentMass90d,
      recentCount90d: acc.recentCount90d,
      lastAttemptDays,
      meanAttemptedDifficulty: acc.sumDifficulty / acc.n,
      meanSolvedDifficulty:
        acc.wins > 0 ? acc.sumSolvedDifficulty / acc.wins : null,
      proficiency: fit.theta,
      curvatureScale: fit.curvatureScale,
      saturated: fit.saturated,
      anchorGap,
      relativeGap,
      curvatureRatio,
      confidence,
      status,
      inCurriculum,
      stale,
      targetZone: {
        min: zoneMin,
        max: zoneMax,
        count: acc.zoneCount,
        wins: acc.zoneWins,
        mass: zoneMass,
        residual: zoneRes.residual,
        bottleneck,
      },
      trend: {
        label: trendLabel,
        recentMass: recentSplit.mass,
        earlierMass: earlierSplit.mass,
        recentResidual: recentSplit.residual,
        earlierResidual: earlierSplit.residual,
      },
      contestComparison: {
        supported: contestSupported,
        gap: contestSupported && contestDiff! <= -0.18,
        officialResidual: contestSupported ? officialSplit.residual : null,
        practiceResidual: contestSupported ? practiceSplit.residual : null,
        difference: contestDiff,
      },
      contexts: {
        official: emptyContextSplit(
          acc.contexts.official.n,
          acc.contexts.official.wins,
        ),
        virtual: emptyContextSplit(
          acc.contexts.virtual.n,
          acc.contexts.virtual.wins,
        ),
        outOfCompetition: emptyContextSplit(
          acc.contexts.outOfCompetition.n,
          acc.contexts.outOfCompetition.wins,
        ),
        practice: emptyContextSplit(
          acc.contexts.practice.n,
          acc.contexts.practice.wins,
        ),
      },
      bands200,
    });
  }

  topics.sort(
    (a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      (a.relativeGap ?? Infinity) - (b.relativeGap ?? Infinity) ||
      (a.anchorGap ?? Infinity) - (b.anchorGap ?? Infinity) ||
      a.tag.localeCompare(b.tag),
  );

  const topicMap = new Map(topics.map((t) => [t.tag, t]));
  const coverageGaps: TopicAssessmentV2[] = [];
  for (const tag of curriculumList) {
    const existing = topicMap.get(tag);
    if (!existing) {
      coverageGaps.push(makeUnseenTopic(tag, anchorB));
    } else if (existing.status === "coverage_gap") {
      coverageGaps.push(existing);
    }
  }
  coverageGaps.sort(
    (a, b) => a.n - b.n || a.evidenceMass - b.evidenceMass || a.tag.localeCompare(b.tag),
  );

  return {
    version: ASSESSMENT_VERSION,
    asOf,
    anchorB,
    anchorSource,
    ratingLabel,
    d65,
    userProficiency,
    userCurvatureScale: globalFit.curvatureScale,
    userSaturated: globalFit.saturated,
    userEvidenceMass,
    userProblemCount: observations.length,
    curriculumTier,
    parameters: cfg,
    topics,
    coverageGaps,
  };
}
