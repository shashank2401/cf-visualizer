import { describe, expect, it } from "vitest";
import { analyze } from "../server/analytics.ts";
import {
  assessSkills,
  curriculumForAnchor,
  gradeOutcome,
  isPerformanceVerdict,
  recencyWeight,
  solveProficiency,
  stableLogistic,
  tagShares,
  weightedQuantile,
  type DifficultyBucket,
} from "../server/assessment.ts";
import type { Sub } from "../server/cf.ts";

const AS_OF = Date.parse("2026-12-14T00:00:00Z") / 1000;
const DAY = 86400;

function makeSub(
  id: number,
  overrides: {
    contestId?: number;
    index?: string;
    rating?: number;
    tags?: string[];
    verdict?: string;
    participantType?: string;
    ageDays?: number;
    creationTimeSeconds?: number;
  } = {},
): Sub {
  const contestId = overrides.contestId ?? 1000 + id;
  const index = overrides.index ?? "A";
  const creationTimeSeconds =
    overrides.creationTimeSeconds ?? AS_OF - (overrides.ageDays ?? 0) * DAY;
  return {
    id,
    creationTimeSeconds,
    problem: {
      contestId,
      index,
      name: `Problem ${contestId}${index}`,
      rating: overrides.rating === undefined ? 1400 : overrides.rating,
      tags: overrides.tags ?? ["dp"],
    },
    author: { participantType: overrides.participantType ?? "PRACTICE" },
    programmingLanguage: "C++20",
    verdict: "verdict" in overrides ? overrides.verdict : "OK",
  };
}

/** Independent Newton-Raphson reference solver for cross-checking bisection. */
function referenceSolve(
  buckets: DifficultyBucket[],
  priorCenter: number,
  priorMass: number,
  scale = 400,
) {
  const gamma = Math.LN10 / scale;
  let theta = priorCenter;
  for (let i = 0; i < 60; i++) {
    const e0 = 1 / (1 + 10 ** ((priorCenter - theta) / scale));
    let f = priorMass * (0.5 - e0);
    let df = -priorMass * gamma * e0 * (1 - e0);
    for (const b of buckets) {
      const e = 1 / (1 + 10 ** ((b.difficulty - theta) / scale));
      f += b.sumWY - b.sumW * e;
      df -= b.sumW * gamma * e * (1 - e);
    }
    const step = f / df;
    theta -= step;
    if (Math.abs(step) < 1e-10) break;
  }
  return theta;
}

describe("Milestone 2 — Mathematical skill assessment (V2)", () => {
  it("matches independent reference calculations including reviewed Example C parameterizations", () => {
    // Reviewed Example C: 5 fresh first-try practice OKs at 800,800,900,900,900 + 1 miss at 1000
    const rows: Sub[] = [
      makeSub(1, { rating: 800, tags: ["implementation"], ageDays: 0 }),
      makeSub(2, { rating: 800, tags: ["implementation"], ageDays: 0 }),
      makeSub(3, { rating: 900, tags: ["implementation"], ageDays: 0 }),
      makeSub(4, { rating: 900, tags: ["math"], ageDays: 0 }),
      makeSub(5, { rating: 900, tags: ["math"], ageDays: 0 }),
      makeSub(6, {
        rating: 1000,
        tags: ["implementation"],
        verdict: "WRONG_ANSWER",
        ageDays: 0,
      }),
    ];

    // Check Astra's exact reviewed numbers under weighted practice (w = 0.85)
    const weighted = assessSkills(rows, undefined, AS_OF, {}, {
      contextWeights: "weighted",
    });
    expect(weighted.anchorB).toBe(900);
    expect(weighted.userProficiency!).toBeCloseTo(1029.95, 1);

    const prior8 = assessSkills(rows, undefined, AS_OF, {}, {
      contextWeights: "weighted",
      priorMass: 8,
    });
    expect(prior8.userProficiency!).toBeCloseTo(987.23, 1);

    const scale600 = assessSkills(rows, undefined, AS_OF, {}, {
      contextWeights: "weighted",
      scale: 600,
    });
    expect(scale600.userProficiency!).toBeCloseTo(1097.22, 1);

    // Default neutral context weights (w = 1.0) vs independent Newton solver
    const neutral = assessSkills(rows, undefined, AS_OF);
    const refBuckets: DifficultyBucket[] = [
      { difficulty: 800, sumW: 2, sumWY: 2 },
      { difficulty: 900, sumW: 3, sumWY: 3 },
      { difficulty: 1000, sumW: 1, sumWY: 0 },
    ];
    const refTheta = referenceSolve(refBuckets, 900, 4, 400);
    expect(neutral.userProficiency!).toBeCloseTo(refTheta, 2);
    expect(neutral.parameters.contextWeights).toBe("neutral");
    expect(neutral.parameters.tagAttribution).toBe("equal");
  });

  it("handles numerical stability, saturation bounds, and empty/low-evidence inputs", () => {
    expect(stableLogistic(50000, 400)).toBeGreaterThanOrEqual(0);
    expect(stableLogistic(50000, 400)).toBeLessThan(1e-100);
    expect(stableLogistic(500000, 400)).toBe(0);
    expect(stableLogistic(-500000, 400)).toBe(1);
    expect(Number.isFinite(stableLogistic(0, 400))).toBe(true);

    const lowSat = solveProficiency(
      [{ difficulty: 400, sumW: 200, sumWY: 0 }],
      450,
      4,
      400,
    );
    expect(lowSat.theta).toBe(400);
    expect(lowSat.saturated).toBe("low");

    const highSat = solveProficiency(
      [{ difficulty: 3800, sumW: 200, sumWY: 200 }],
      3750,
      4,
      400,
    );
    expect(highSat.theta).toBe(3800);
    expect(highSat.saturated).toBe("high");

    // Empty history: anchor fallback only, null proficiency, curriculum coverage gaps without interactive
    const empty = assessSkills([], undefined, AS_OF);
    expect(empty.anchorB).toBe(1000);
    expect(empty.anchorSource).toBe("default");
    expect(empty.userProficiency).toBeNull();
    expect(empty.userCurvatureScale).toBeNull();
    expect(empty.topics).toEqual([]);
    expect(empty.coverageGaps.length).toBeGreaterThanOrEqual(6);
    expect(empty.coverageGaps.every((g) => g.confidence === "unseen")).toBe(
      true,
    );
    expect(curriculumForAnchor(2200).topics).not.toContain("interactive");

    // Non-performance verdicts ignored completely
    const nonPerf: Sub[] = [
      makeSub(1, { verdict: "TESTING" }),
      makeSub(2, { verdict: "SKIPPED" }),
      makeSub(3, { verdict: "CRASHED" }),
      makeSub(4, { verdict: "REJECTED" }),
      makeSub(5, { verdict: "INPUT_PREPARATION_CRASHED" }),
      makeSub(6, { verdict: "FAILED" }),
      makeSub(7, { verdict: undefined }),
    ];
    for (const s of nonPerf) expect(isPerformanceVerdict(s.verdict)).toBe(false);
    expect(assessSkills(nonPerf, 1500, AS_OF).userProblemCount).toBe(0);
    expect(assessSkills(nonPerf, 1500, AS_OF).anchorB).toBe(1500);
  });

  it("enforces outcome monotonicity, multi-tag weight conservation, and determinism", () => {
    // Monotonicity holding weights and anchor fixed
    const baseBuckets = (y: number): DifficultyBucket[] => [
      { difficulty: 1500, sumW: 5, sumWY: 5 * y },
    ];
    let prev = -Infinity;
    for (const y of [0, 0.25, 0.55, 0.72, 0.85, 1.0]) {
      const { theta } = solveProficiency(baseBuckets(y), 1500, 4, 400);
      expect(theta).toBeGreaterThan(prev);
      prev = theta;
    }

    // Tag share conservation (equal default and specificity option, duplicate tags deduped)
    for (const mode of ["equal", "specificity"] as const) {
      const shares = tagShares(["dp", "greedy", "dp", "implementation", ""], mode);
      expect(shares).toHaveLength(3);
      const sum = shares.reduce((s, x) => s + x.share, 0);
      expect(sum).toBeCloseTo(1.0, 10);
    }

    // Determinism under shuffled order and duplicate submission IDs
    const rows: Sub[] = Array.from({ length: 16 }, (_, i) =>
      makeSub(i + 1, {
        rating: 1200 + (i % 5) * 100,
        tags: i % 2 === 0 ? ["dp", "math"] : ["trees"],
        verdict: i % 4 === 0 ? "WRONG_ANSWER" : "OK",
        ageDays: i * 5,
      }),
    );
    const a = assessSkills(rows, 1500, AS_OF);
    const b = assessSkills([...rows].reverse().concat(rows.slice(0, 4)), 1500, AS_OF);
    expect(b).toEqual(a);

    // Stable ascending weighted quantile
    expect(
      weightedQuantile(
        [
          { value: 1400, weight: 0.4 },
          { value: 1200, weight: 0.4 },
          { value: 1600, weight: 0.2 },
        ],
        0.65,
      ),
    ).toBe(1400);
    expect(weightedQuantile([], 0.65)).toBeNull();
  });

  it("grades timed misses + practice OK as 0.55 and keeps OUT_OF_COMPETITION separate from VIRTUAL", () => {
    expect(gradeOutcome(false, 0, false)).toBe(0);
    expect(gradeOutcome(true, 3, true)).toBe(0.55);
    expect(gradeOutcome(true, 1, false)).toBe(1.0);
    expect(gradeOutcome(true, 2, false)).toBe(0.85);
    expect(gradeOutcome(true, 4, false)).toBe(0.72);
    expect(gradeOutcome(true, 5, false)).toBe(0.6);

    const rows: Sub[] = [
      // Official miss then practice OK -> 0.55 overall, official split shows 0/1!
      makeSub(1, {
        contestId: 500,
        index: "C",
        rating: 1600,
        tags: ["dp"],
        participantType: "CONTESTANT",
        verdict: "WRONG_ANSWER",
        ageDays: 10,
      }),
      makeSub(2, {
        contestId: 500,
        index: "C",
        rating: 1600,
        tags: ["dp"],
        participantType: "PRACTICE",
        verdict: "OK",
        ageDays: 9,
      }),
      // Virtual solve
      makeSub(3, {
        contestId: 501,
        index: "C",
        rating: 1600,
        tags: ["dp"],
        participantType: "VIRTUAL",
        verdict: "OK",
        ageDays: 8,
      }),
      // Out of competition solve (must remain separate from virtual)
      makeSub(4, {
        contestId: 502,
        index: "C",
        rating: 1600,
        tags: ["dp"],
        participantType: "OUT_OF_COMPETITION",
        verdict: "OK",
        ageDays: 7,
      }),
      makeSub(5, {
        contestId: 503,
        index: "C",
        rating: 1600,
        tags: ["dp"],
        participantType: "PRACTICE",
        verdict: "OK",
        ageDays: 6,
      }),
    ];

    const res = assessSkills(rows, 1600, AS_OF);
    const dp = res.topics.find((t) => t.tag === "dp")!;
    expect(dp.contexts.official).toEqual({ n: 1, wins: 0, solveRate: 0 });
    expect(dp.contexts.virtual).toEqual({ n: 1, wins: 1, solveRate: 1 });
    expect(dp.contexts.outOfCompetition).toEqual({
      n: 1,
      wins: 1,
      solveRate: 1,
    });
    expect(dp.contexts.practice).toEqual({ n: 2, wins: 2, solveRate: 1 });
    expect(dp.bands200[0].meanOutcome).toBeCloseTo((0.55 + 1 + 1 + 1) / 4, 6);
  });

  it("tests threshold boundaries: evidence mass, staleness override, bottlenecks, and uniform profiles", () => {
    // 1. Evidence gate: 3 fresh problems (mass=3.0, n=3) -> low/coverage_gap; 4 problems -> moderate
    const three = Array.from({ length: 3 }, (_, i) =>
      makeSub(i + 1, { rating: 1400, tags: ["dp"], ageDays: 1 }),
    );
    expect(assessSkills(three, 1400, AS_OF).topics[0].confidence).toBe("low");
    expect(assessSkills(three, 1400, AS_OF).topics[0].status).toBe(
      "coverage_gap",
    );

    const four = [...three, makeSub(4, { rating: 1400, tags: ["dp"], ageDays: 1 })];
    expect(assessSkills(four, 1400, AS_OF).topics[0].confidence).toBe(
      "moderate",
    );

    // 2. Stale override: 6 ancient failures (> 180 days ago) still route to "stale", not "priority_weakness"
    const oldFails = Array.from({ length: 10 }, (_, i) =>
      makeSub(i + 1, {
        rating: 1400,
        tags: ["trees"],
        verdict: "WRONG_ANSWER",
        ageDays: 200 + i,
      }),
    );
    // 10 * recencyWeight(200) ~= 10 * 0.452 = 4.52 >= 3.0 -> supported, stale!
    const staleRes = assessSkills(oldFails, 1600, AS_OF);
    const trees = staleRes.topics.find((t) => t.tag === "trees")!;
    expect(trees.confidence).toBe("moderate");
    expect(trees.stale).toBe(true);
    expect(trees.status).toBe("stale");

    // 3. Uniformly strong / identical topics must NOT be falsely labeled relative_weakness (no bottom-quartile trap)
    const uniformRows: Sub[] = [];
    let id = 1;
    for (const tag of ["dp", "graphs", "greedy", "math"]) {
      for (let k = 0; k < 6; k++) {
        uniformRows.push(
          makeSub(id++, {
            rating: 1600,
            tags: [tag],
            verdict: k < 5 ? "OK" : "WRONG_ANSWER",
            ageDays: k * 3,
          }),
        );
      }
    }
    const uniform = assessSkills(uniformRows, 1600, AS_OF);
    expect(uniform.topics.every((t) => t.status === "on_track")).toBe(true);
  });

  it("detects difficulty-band masking in dp and relative weakness in high-performing users while preserving V1 score", () => {
    // Difficulty-band masking: 1700 Expert with 12 easy 1300-1400 dp solves + 4 failures at 1700-1800
    const maskingRows: Sub[] = [];
    let id = 1;
    // Strong greedy baseline
    for (let i = 0; i < 16; i++) {
      maskingRows.push(
        makeSub(id++, {
          rating: 1600 + (i % 3) * 100,
          tags: ["greedy"],
          verdict: "OK",
          ageDays: i * 2,
        }),
      );
    }
    // 12 easy dp solves + 4 hard dp misses in target zone [1500, 2000]
    for (let i = 0; i < 12; i++) {
      maskingRows.push(
        makeSub(id++, {
          rating: 1300 + (i % 2) * 100,
          tags: ["dp"],
          verdict: "OK",
          ageDays: 40 + i,
        }),
      );
    }
    for (let i = 0; i < 4; i++) {
      maskingRows.push(
        makeSub(id++, {
          rating: 1700 + (i % 2) * 100,
          tags: ["dp"],
          verdict: "WRONG_ANSWER",
          ageDays: 2 + i,
        }),
      );
    }

    const full = analyze(maskingRows, 1700, AS_OF);
    const dpV1 = full.skills.find((s) => s.tag === "dp")!;
    const dpV2 = full.assessment.topics.find((t) => t.tag === "dp")!;
    // V1 score is preserved untouched (still positive!)
    expect(dpV1.score!).toBeGreaterThan(0);
    // V2 detects target-zone bottleneck & classifies dp as priority_weakness
    expect(dpV2.targetZone.count).toBe(4);
    expect(dpV2.targetZone.bottleneck).toBe(true);
    expect(dpV2.status).toBe("priority_weakness");

    // High-performing 1900 CM with zero V1 weaknesses (all V1 scores >= 0)
    const highPerfRows: Sub[] = [];
    id = 1;
    for (let i = 0; i < 20; i++) {
      highPerfRows.push(
        makeSub(id++, {
          rating: 1800 + (i % 4) * 100,
          tags: ["data structures"],
          verdict: i < 19 ? "OK" : "WRONG_ANSWER",
          ageDays: i * 2,
        }),
      );
    }
    for (let i = 0; i < 14; i++) {
      highPerfRows.push(
        makeSub(id++, {
          rating: 1800 + (i % 3) * 100,
          tags: ["graphs"],
          verdict: i < 12 ? "OK" : "WRONG_ANSWER",
          ageDays: i * 3,
        }),
      );
    }
    for (let i = 0; i < 12; i++) {
      // 9 solved after 3 attempts (0.72), 3 unsolved (0) -> still positive/zero in V1
      const cId = 4000 + i;
      if (i < 9) {
        highPerfRows.push(
          makeSub(id++, {
            contestId: cId,
            rating: 1700 + (i % 3) * 100,
            tags: ["combinatorics"],
            verdict: "WRONG_ANSWER",
            ageDays: i * 3 + 0.1,
          }),
          makeSub(id++, {
            contestId: cId,
            rating: 1700 + (i % 3) * 100,
            tags: ["combinatorics"],
            verdict: "WRONG_ANSWER",
            ageDays: i * 3 + 0.05,
          }),
          makeSub(id++, {
            contestId: cId,
            rating: 1700 + (i % 3) * 100,
            tags: ["combinatorics"],
            verdict: "OK",
            ageDays: i * 3,
          }),
        );
      } else {
        highPerfRows.push(
          makeSub(id++, {
            contestId: cId,
            rating: 1700 + (i % 3) * 100,
            tags: ["combinatorics"],
            verdict: "WRONG_ANSWER",
            ageDays: i * 3,
          }),
        );
      }
    }

    const cm = analyze(highPerfRows, 1900, AS_OF);
    expect(cm.skills.every((s) => (s.score ?? 0) >= 0)).toBe(true);
    const combV2 = cm.assessment.topics.find((t) => t.tag === "combinatorics")!;
    expect(["priority_weakness", "relative_weakness"]).toContain(combV2.status);
    expect(combV2.relativeGap!).toBeLessThan(-100);
  });

  it("enforces historical window cutoffs, lifetime-first semantics, and zero future leakage", () => {
    const tJan = Date.parse("2025-01-10T12:00:00Z") / 1000;
    const tFeb = Date.parse("2025-02-10T12:00:00Z") / 1000;
    const tMar = Date.parse("2025-03-10T12:00:00Z") / 1000;

    const rows: Sub[] = [
      // P1 solved in Jan, retried with WA in Feb -> excluded from Feb+ window (lifetime-first)
      makeSub(1, {
        contestId: 10,
        rating: 1500,
        tags: ["dp"],
        verdict: "OK",
        creationTimeSeconds: tJan,
      }),
      makeSub(2, {
        contestId: 10,
        rating: 1500,
        tags: ["dp"],
        verdict: "WRONG_ANSWER",
        creationTimeSeconds: tFeb,
      }),
      // P2 failed in Feb, solved in Mar -> unsolved when window ends in Feb (no future leakage!)
      makeSub(3, {
        contestId: 11,
        rating: 1500,
        tags: ["graphs"],
        verdict: "WRONG_ANSWER",
        creationTimeSeconds: tFeb,
      }),
      makeSub(4, {
        contestId: 11,
        rating: 1500,
        tags: ["graphs"],
        verdict: "OK",
        creationTimeSeconds: tMar,
      }),
    ];

    const febWindow = assessSkills(rows, 1500, tMar + DAY, {
      zone: "UTC",
      since: "2025-02-01",
      until: "2025-02-28",
    });
    expect(febWindow.ratingLabel).toBe("current_profile_rating");
    expect(febWindow.topics.find((t) => t.tag === "dp")).toBeUndefined();
    const graphs = febWindow.topics.find((t) => t.tag === "graphs")!;
    expect(graphs.n).toBe(1);
    expect(graphs.wins).toBe(0);

    // Also verify explicit asOf strictly ignores submissions after asOf
    const asOfFeb = assessSkills(rows, 1500, tFeb + 3600);
    expect(asOfFeb.topics.find((t) => t.tag === "graphs")!.wins).toBe(0);
  });

  it("checks parameter sensitivity and chronological held-out Brier/log-loss vs V1 without future leakage", () => {
    // Deterministic chronological dataset across 4 topics with distinct true proficiencies
    const trueTheta: Record<string, number> = {
      greedy: 1850,
      math: 1650,
      dp: 1450,
      trees: 1300,
    };
    const tags = Object.keys(trueTheta);
    const rows: Sub[] = [];
    let id = 1;
    // 80 training problems (days 120..41), 40 held-out problems (days 40..1)
    for (let step = 0; step < 120; step++) {
      const tag = tags[step % tags.length];
      const diff = 1300 + ((step * 137) % 7) * 100; // 1300..1900
      const pSolve = stableLogistic(diff - trueTheta[tag], 400);
      // Deterministic quasi-random threshold
      const u = ((step * 73 + 19) % 100) / 100;
      const solved = u < pSolve;
      const ageDays = 120 - step;
      rows.push(
        makeSub(id++, {
          contestId: 7000 + step,
          rating: diff,
          tags: [tag],
          verdict: solved ? "OK" : "WRONG_ANSWER",
          ageDays,
        }),
      );
    }

    const splitTime = AS_OF - 40.5 * DAY;
    const trainAssessment = assessSkills(rows, 1600, splitTime);
    const trainV1 = analyze(
      rows.filter((r) => r.creationTimeSeconds <= splitTime),
      1600,
      splitTime,
    );

    // Held-out observations strictly after splitTime
    const heldOut = rows.filter((r) => r.creationTimeSeconds > splitTime);
    expect(heldOut).toHaveLength(40);

    // Rank order of V2 proficiencies recovers the true topic ordering
    const v2Order = tags
      .map((t) => ({
        tag: t,
        theta: trainAssessment.topics.find((x) => x.tag === t)!.proficiency!,
      }))
      .sort((a, b) => b.theta - a.theta)
      .map((x) => x.tag);
    expect(v2Order[0]).toBe("greedy");
    expect(v2Order[v2Order.length - 1]).toBe("trees");

    // Held-out Brier score: V2 per-topic logistic expectation vs V1 global 600-scale baseline
    let brierV2 = 0;
    let brierV1 = 0;
    for (const h of heldOut) {
      const y = h.verdict === "OK" ? 1 : 0;
      const t = h.problem.tags[0];
      const th = trainAssessment.topics.find((x) => x.tag === t)!.proficiency!;
      const p2 = stableLogistic(h.problem.rating! - th, 400);
      const p1 = 1 / (1 + 10 ** ((h.problem.rating! - trainV1.base) / 600));
      brierV2 += (y - p2) ** 2;
      brierV1 += (y - p1) ** 2;
    }
    expect(brierV2 / heldOut.length).toBeLessThan(brierV1 / heldOut.length);

    // Sensitivity: reasonable parameter perturbations preserve top/bottom topic ranks
    for (const overrides of [
      { scale: 500 },
      { priorMass: 6 },
      { recencyFloor: 0.1 },
      { contextWeights: "weighted" as const },
      { tagAttribution: "specificity" as const },
    ]) {
      const perturbed = assessSkills(rows, 1600, splitTime, {}, overrides);
      const order = tags
        .map((t) => ({
          tag: t,
          theta: perturbed.topics.find((x) => x.tag === t)!.proficiency!,
        }))
        .sort((a, b) => b.theta - a.theta)
        .map((x) => x.tag);
      expect(order[0]).toBe("greedy");
      expect(order[order.length - 1]).toBe("trees");
    }
  });

  it("stays fast on representative large histories (2,200 and 22,000 submissions)", () => {
    const tagPool = [
      "implementation",
      "math",
      "greedy",
      "dp",
      "graphs",
      "trees",
      "binary search",
      "data structures",
      "number theory",
      "combinatorics",
    ];
    const build = (n: number): Sub[] =>
      Array.from({ length: n }, (_, i) =>
        makeSub(i + 1, {
          contestId: 100 + Math.floor(i / 2),
          index: i % 2 === 0 ? "A" : "B",
          rating: 800 + (i % 18) * 100,
          tags: [tagPool[i % tagPool.length], tagPool[(i + 3) % tagPool.length]],
          verdict: i % 3 === 0 ? "WRONG_ANSWER" : "OK",
          ageDays: i % 400,
        }),
      );

    const small = build(2200);
    const t0 = performance.now();
    const resSmall = assessSkills(small, 1650, AS_OF);
    const msSmall = performance.now() - t0;
    expect(resSmall.topics.length).toBe(10);
    expect(msSmall).toBeLessThan(500);

    const large = build(22000);
    const t1 = performance.now();
    const resLarge = assessSkills(large, 1650, AS_OF);
    const msLarge = performance.now() - t1;
    expect(resLarge.topics.length).toBe(10);
    expect(msLarge).toBeLessThan(2000);

    // Recency floor sanity check (5 very old == 1 fresh)
    expect(recencyWeight(100000)).toBeCloseTo(0.2, 4);
    expect(5 * recencyWeight(100000)).toBeCloseTo(recencyWeight(0), 4);
  });

  it("RV-18: handles exact fractional mass thresholds (2, 3, 8) and 0.25 staleness boundary without IEEE-754 drift", () => {
    const sixTags = ["dp", "graphs", "greedy", "math", "trees", "strings"];
    const sevenTags = [...sixTags, "sortings"];

    // 1. Exact RV-18 reproduction: 18 distinct rated misses at exact asOf with 6 unique tags
    // Mathematically 18 * (1/6) = 3.0 -> MUST reach moderate confidence (not low!)
    const exact3Rows: Sub[] = Array.from({ length: 18 }, (_, i) =>
      makeSub(i + 1, {
        contestId: 8000 + i,
        index: "A",
        rating: 1500,
        tags: sixTags,
        verdict: "WRONG_ANSWER",
        creationTimeSeconds: AS_OF,
      }),
    );
    const resExact3 = assessSkills(exact3Rows, 1500, AS_OF);
    const dpExact3 = resExact3.topics.find((t) => t.tag === "dp")!;
    expect(dpExact3.n).toBe(18);
    expect(dpExact3.evidenceMass).toBeCloseTo(3, 12);
    expect(dpExact3.confidence).toBe("moderate");

    // Just below 3: 18 problems 1 day old -> 18 * (1/6) * 2^(-1/180) < 3 -> MUST stay low
    const below3Rows: Sub[] = Array.from({ length: 18 }, (_, i) =>
      makeSub(100 + i, {
        contestId: 8100 + i,
        index: "A",
        rating: 1500,
        tags: sixTags,
        verdict: "WRONG_ANSWER",
        creationTimeSeconds: AS_OF - DAY,
      }),
    );
    const resBelow3 = assessSkills(below3Rows, 1500, AS_OF);
    expect(resBelow3.topics.find((t) => t.tag === "dp")!.confidence).toBe("low");

    // 2. Exact 2.0 in-zone mass with 1/6 shares (12 problems * 1/6 = 2.0 -> zone bottleneck supported!)
    const exact2ZoneRows: Sub[] = [
      // 12 in-zone misses (rating 1500, 6 tags -> zoneMass = 2.0) + 6 out-of-zone misses (rating 2000, 6 tags -> total evidenceMass = 3.0)
      ...Array.from({ length: 12 }, (_, i) =>
        makeSub(200 + i, {
          contestId: 8200 + i,
          index: "A",
          rating: 1500,
          tags: sixTags,
          verdict: "WRONG_ANSWER",
          creationTimeSeconds: AS_OF,
        }),
      ),
      ...Array.from({ length: 6 }, (_, i) =>
        makeSub(250 + i, {
          contestId: 8250 + i,
          index: "A",
          rating: 2000,
          tags: sixTags,
          verdict: "WRONG_ANSWER",
          creationTimeSeconds: AS_OF,
        }),
      ),
      // Add strong unrelated solves in math-free tag so userProficiency stays ~1600 and residual in zone is <= -0.12
      ...Array.from({ length: 12 }, (_, i) =>
        makeSub(280 + i, {
          contestId: 8280 + i,
          index: "A",
          rating: 1700,
          tags: ["binary search"],
          verdict: "OK",
          creationTimeSeconds: AS_OF,
        }),
      ),
    ];
    const resExact2 = assessSkills(exact2ZoneRows, 1600, AS_OF);
    const dpZone = resExact2.topics.find((t) => t.tag === "dp")!;
    expect(dpZone.targetZone.mass).toBeCloseTo(2, 12);
    expect(dpZone.targetZone.bottleneck).toBe(true);

    // Just below 2.0 in-zone mass: 11 in-zone * 1/6 = 1.833 < 2 -> bottleneck must be false
    const below2ZoneRows = exact2ZoneRows.filter((r) => r.id !== 200);
    const resBelow2 = assessSkills(below2ZoneRows, 1600, AS_OF);
    expect(resBelow2.topics.find((t) => t.tag === "dp")!.targetZone.bottleneck).toBe(
      false,
    );

    // 3. Exact 8.0 mass with 1/7 shares (56 problems * 1/7 = 8.0, mixed outcomes so curvatureScale <= 115) -> high confidence!
    const exact8Rows: Sub[] = Array.from({ length: 56 }, (_, i) =>
      makeSub(400 + i, {
        contestId: 8400 + i,
        index: "A",
        rating: 1500,
        tags: sevenTags,
        verdict: i % 2 === 0 ? "OK" : "WRONG_ANSWER",
        creationTimeSeconds: AS_OF,
      }),
    );
    const resExact8 = assessSkills(exact8Rows, 1500, AS_OF);
    const dpExact8 = resExact8.topics.find((t) => t.tag === "dp")!;
    expect(dpExact8.evidenceMass).toBeCloseTo(8, 12);
    expect(dpExact8.curvatureScale).not.toBeNull();
    expect(dpExact8.curvatureScale!).toBeLessThanOrEqual(115);
    expect(dpExact8.confidence).toBe("high");

    // Just below 8.0 (55 * 1/7 = 7.857 < 8) -> moderate (not high)
    const below8Rows = exact8Rows.slice(0, 55);
    const resBelow8 = assessSkills(below8Rows, 1500, AS_OF);
    expect(resBelow8.topics.find((t) => t.tag === "dp")!.confidence).toBe(
      "moderate",
    );

    // Above 8.0 (57 * 1/7 = 8.143 > 8) -> high
    const above8Rows = [
      ...exact8Rows,
      makeSub(499, {
        contestId: 8499,
        index: "A",
        rating: 1500,
        tags: sevenTags,
        verdict: "OK",
        creationTimeSeconds: AS_OF,
      }),
    ];
    const resAbove8 = assessSkills(above8Rows, 1500, AS_OF);
    expect(resAbove8.topics.find((t) => t.tag === "dp")!.confidence).toBe("high");
  });
});
