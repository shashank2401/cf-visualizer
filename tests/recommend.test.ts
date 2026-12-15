import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  recommendV2,
  classifyProblemFormat,
  hasInteractiveCue,
} from "../server/recommend.ts";
import { canonicalKeyFromId, problemId, type Problem, type Sub } from "../server/cf.ts";
import {
  buildPracticeSignals,
  ExclusionBudgetError,
  feedbackProfileSchema,
  practiceRequestBody,
  workspace,
  MAX_FEEDBACK_MISTAKE_COUNT,
  type Options,
  type Workspace,
  type WorkspaceV2,
} from "../server/workspace.ts";
import { computeMistakeIntelligence } from "../server/learning.ts";

const NOW = Date.parse("2026-12-14T00:00:00Z") / 1000;
const DAY = 86400;

function mkProb(
  contestId: number,
  index: string,
  rating: number | undefined,
  tags: string[],
  type: string | null = "PROGRAMMING",
): Problem {
  return {
    contestId,
    index,
    name: `Problem ${contestId}${index}`,
    rating,
    tags,
    ...(type !== null ? { type } : {}),
  };
}

function mkSub(
  id: number,
  p: Problem,
  overrides: {
    verdict?: string;
    participantType?: string;
    ageDays?: number;
  } = {},
): Sub {
  return {
    id,
    creationTimeSeconds: NOW - (overrides.ageDays ?? 5) * DAY,
    problem: p,
    author: { participantType: overrides.participantType ?? "PRACTICE" },
    programmingLanguage: "C++20",
    verdict: "verdict" in overrides ? overrides.verdict : "OK",
  };
}

function baseOpts(overrides: Partial<Options> = {}): Options {
  return {
    mode: "Balanced",
    min: 0,
    max: 5000,
    target: 0,
    count: 4,
    minutes: 90,
    topic: "",
    fresh: false,
    ...overrides,
  };
}

describe("Milestone 3 — Recommendation Engine V2", () => {
  it("handles beginners, unrated users, and uniformly strong users via labeled diagnostic fallbacks", () => {
    const catalog: Problem[] = [
      mkProb(2001, "A", 900, ["implementation"]),
      mkProb(2002, "A", 1000, ["math"]),
      mkProb(2003, "B", 1000, ["greedy"]),
      mkProb(2004, "B", 1100, ["strings"]),
    ];

    // Beginner / unrated with 0 submissions -> Tier 3/4 diagnostic, NEVER labeled weakness
    const beg = recommendV2([], catalog, undefined, "Weak topics", NOW, {
      options: baseOpts({ mode: "Weak topics", count: 3 }),
    });
    expect(beg.items).toHaveLength(3);
    expect(beg.diagnostics.insufficientSkillEvidence).toBe(true);
    expect(beg.diagnostics.noConfirmedWeaknesses).toBe(true);
    expect(beg.fallbackApplied).not.toBeNull();
    expect(beg.fallbackApplied!.tier).toBeGreaterThanOrEqual(3);
    for (const item of beg.items) {
      expect(item.tierLabel.toLowerCase()).not.toContain("weakness");
      expect(item.publicSummary.toLowerCase()).not.toContain("weakness");
    }

    // Uniformly strong user: identical solve rate across all observed topics -> reaches diagnostic/coverage tiers
    const uniformRows: Sub[] = [];
    let sid = 1;
    for (const tag of ["dp", "graphs", "greedy", "math"]) {
      for (let k = 0; k < 6; k++) {
        uniformRows.push(
          mkSub(sid++, mkProb(100 + sid, "A", 1600, [tag]), {
            verdict: k < 5 ? "OK" : "WRONG_ANSWER",
            ageDays: k * 2,
          }),
        );
      }
    }
    const strongPool: Problem[] = [
      mkProb(3001, "C", 1600, ["trees"]), // unseen curriculum coverage gap
      mkProb(3002, "C", 1600, ["dp"]), // on_track core topic
      mkProb(3003, "C", 1600, ["dsu"]), // unseen curriculum coverage gap
    ];
    const uniRes = recommendV2(uniformRows, strongPool, 1600, "Weak topics", NOW, {
      options: baseOpts({ mode: "Weak topics", count: 3, fresh: true }),
    });
    expect(uniRes.items).toHaveLength(3);
    expect(uniRes.diagnostics.noConfirmedWeaknesses).toBe(true);
    // Coverage gaps (trees, dsu) selected in Tier 3 before on_track dp in Tier 4
    expect(uniRes.items[0].selectionTier).toBe(3);
    expect(uniRes.items[1].selectionTier).toBe(3);
    expect(uniRes.items[2].selectionTier).toBe(4);
  });

  it("recommends relative weaknesses for high-performing users with zero V1 weaknesses and calibrates topic aims", () => {
    const rows: Sub[] = [];
    let sid = 1;
    for (let i = 0; i < 18; i++) {
      rows.push(
        mkSub(sid++, mkProb(1100 + i, "C", 1800 + (i % 3) * 100, ["data structures"]), {
          verdict: "OK",
          ageDays: i * 2,
        }),
      );
    }
    for (let i = 0; i < 10; i++) {
      rows.push(
        mkSub(sid++, mkProb(1200 + i, "C", 1700 + (i % 2) * 100, ["combinatorics"]), {
          verdict: i < 5 ? "OK" : "WRONG_ANSWER",
          ageDays: i * 2,
        }),
      );
    }

    const catalog: Problem[] = [
      mkProb(4001, "C", 1700, ["combinatorics"]),
      mkProb(4002, "D", 1800, ["combinatorics"]),
      mkProb(4003, "D", 2100, ["data structures"]),
    ];

    const res = recommendV2(rows, catalog, 1900, "Weak topics", NOW, {
      options: baseOpts({ mode: "Weak topics", count: 2, fresh: true }),
    });
    expect(res.items).toHaveLength(2);
    expect(res.items.every((i) => i.spoiler.primaryTag === "combinatorics")).toBe(
      true,
    );
    expect(res.items[0].selectionTier).toBeLessThanOrEqual(2);
    // Topic-calibrated aim for weaker combinatorics sits below overall 1900+ target
    expect(res.items[0].aim).toBeLessThanOrEqual(1900);
  });

  it("implements Speed fluency without restricting to implementation and excludes heavy tags automatically", () => {
    const catalog: Problem[] = [
      mkProb(5001, "A", 1400, ["greedy"]), // Speed Tier 1 (non-implementation!)
      mkProb(5002, "B", 1400, ["math"]), // Speed Tier 1
      mkProb(5003, "D", 1400, ["dp"]), // Speed Tier 2 (non-heavy)
      mkProb(5004, "A", 1400, ["flows"]), // Heavy — excluded automatically!
      mkProb(5005, "B", 1400, ["geometry", "greedy"]), // Heavy tag taints candidate!
    ];

    const speed = recommendV2([], catalog, 1600, "Speed", NOW, {
      options: baseOpts({ mode: "Speed", count: 5, minutes: 60 }),
    });
    const ids = speed.items.map((x) => problemId(x.p));
    // Must include greedy, math (Tier 1) and dp (Tier 2), but NEVER flows or geometry
    expect(ids).toEqual(["5001/A", "5002/B", "5003/D"]);
    expect(speed.items[0].selectionTier).toBe(1);
    expect(speed.items[2].selectionTier).toBe(2);

    // Explicitly requested heavy topic IS allowed as a labeled drill
    const heavyDrill = recommendV2([], catalog, 1600, "Speed", NOW, {
      options: baseOpts({ mode: "Speed", topic: "flows", count: 2, minutes: 30 }),
    });
    expect(heavyDrill.items).toHaveLength(1);
    expect(heavyDrill.items[0].tierLabel).toBe("Explicit heavy topic drill");
  });

  it("implements Progression tiers, Retry incubation & stuck outcomes, and Upsolve official->virtual fallback", () => {
    // Progression: prefers on_track/strength Tier 1, penalizes >=4 misses
    const progRows: Sub[] = Array.from({ length: 6 }, (_, i) =>
      mkSub(i + 1, mkProb(6000 + i, "B", 1400, ["greedy"]), { ageDays: i + 1 }),
    );
    const progCatalog: Problem[] = [
      mkProb(6101, "C", 1600, ["greedy"]), // Tier 1 (on_track)
      mkProb(6102, "C", 1600, ["graphs"]), // Tier 2 (unseen)
    ];
    const prog = recommendV2(progRows, progCatalog, 1400, "Progression", NOW, {
      options: baseOpts({ mode: "Progression", count: 2 }),
    });
    expect(prog.items.map((x) => problemId(x.p))).toEqual(["6101/C", "6102/C"]);
    expect(prog.items[0].selectionTier).toBe(1);
    expect(prog.items[1].selectionTier).toBe(2);

    // Retry: incubation sweet spot (10d beats 0d) + private stuckItems eligibility
    const pTooFresh = mkProb(7001, "B", 1500, ["dp"]);
    const pSweetSpot = mkProb(7002, "B", 1500, ["math"]);
    const pPrivateStuck = mkProb(7003, "B", 1500, ["graphs"]);
    const retryRows: Sub[] = [
      mkSub(1, pTooFresh, { verdict: "WRONG_ANSWER", ageDays: 0 }),
      mkSub(2, pSweetSpot, { verdict: "WRONG_ANSWER", ageDays: 10 }),
    ];
    const retry = recommendV2(retryRows, [pPrivateStuck], 1500, "Retry", NOW, {
      options: baseOpts({ mode: "Retry", count: 3 }),
      feedbackProfile: {
        global: 0,
        byTag: {},
        stuckItems: [{ id: "7003/B", at: Math.round((NOW - 10 * DAY) * 1000) }],
        recentExposure: [{ id: "7003/B", ageDays: 2, open: false, stuck: true }],
      },
    });
    expect(retry.items).toHaveLength(3);
    // Sweet spot public + private stuck outrank 0-day fresh attempt
    expect(retry.items[2].p.contestId).toBe(7001);

    // Upsolve: official Tier 1 before labeled virtual Tier 2; practice never included
    const pOfficial = mkProb(8001, "C", 1600, ["dp"]);
    const pVirtual = mkProb(8002, "C", 1600, ["trees"]);
    const pPractice = mkProb(8003, "C", 1600, ["math"]);
    const upsolveRows: Sub[] = [
      mkSub(1, pOfficial, {
        verdict: "WRONG_ANSWER",
        participantType: "CONTESTANT",
        ageDays: 5,
      }),
      mkSub(2, pVirtual, {
        verdict: "WRONG_ANSWER",
        participantType: "VIRTUAL",
        ageDays: 3,
      }),
      mkSub(3, pPractice, {
        verdict: "WRONG_ANSWER",
        participantType: "PRACTICE",
        ageDays: 1,
      }),
    ];
    const upsolve = recommendV2(upsolveRows, [], 1500, "Upsolve", NOW, {
      options: baseOpts({ mode: "Upsolve", count: 3 }),
    });
    expect(upsolve.items.map((x) => problemId(x.p))).toEqual(["8001/C", "8002/C"]);
    expect(upsolve.items[0].tierLabel).toBe("Official contest upsolve");
    expect(upsolve.items[1].tierLabel).toBe("Virtual contest upsolve");
    expect(upsolve.fallbackApplied?.tier).toBe(2);
  });

  it("enforces hard constraints, diagnoses contradictions/time/filters, and excludes unsuitable formats", () => {
    const pool: Problem[] = [
      mkProb(9001, "A", 1400, ["dp"], "PROGRAMMING"),
      mkProb(9002, "A", 1400, ["dp", "interactive"], "PROGRAMMING"),
      mkProb(9003, "A", 1400, ["dp", "*special"], "PROGRAMMING"),
      mkProb(9004, "A", 1400, ["dp"], "QUESTION"),
      mkProb(100001, "A", 1400, ["dp"], "PROGRAMMING"), // gym
      mkProb(9005, "A", undefined, ["dp"], "PROGRAMMING"), // unrated
      mkProb(9006, "A", 1400, ["dp"], null), // legacy untyped catalog row!
    ];

    expect(classifyProblemFormat(pool[1])).toBe("interactive");
    expect(classifyProblemFormat(pool[2])).toBe("special");
    expect(classifyProblemFormat(pool[3])).toBe("non_programming");
    expect(classifyProblemFormat(pool[4])).toBe("unsafe_or_gym");
    expect(classifyProblemFormat(pool[5])).toBe("unrated");
    expect(classifyProblemFormat(pool[6])).toBe("legacy_untyped");

    // RV-13: Ordinary recommendation admits verified PROGRAMMING only (legacy_untyped quarantined)
    const clean = recommendV2([], pool, 1400, "Balanced", NOW, {
      options: baseOpts({ count: 5, minutes: 120 }),
    });
    expect(clean.items.map((x) => problemId(x.p))).toEqual(["9001/A"]);
    expect(clean.diagnostics.legacyUntypedCatalogCount).toBe(1);

    // Explicit interactive topic opts in cleanly
    const inter = recommendV2([], pool, 1400, "Balanced", NOW, {
      options: baseOpts({ topic: "interactive", count: 2 }),
    });
    expect(inter.items.map((x) => problemId(x.p))).toEqual(["9002/A"]);

    // Contradiction: Retry + fresh -> immediate structured diagnostic
    const conflict = recommendV2([], pool, 1400, "Retry", NOW, {
      options: baseOpts({ mode: "Retry", fresh: true }),
    });
    expect(conflict.items).toEqual([]);
    expect(conflict.diagnostics.bottleneck).toBe("conflict_fresh_retry");
    expect(conflict.diagnostics.suggestedActions.length).toBeGreaterThan(0);

    // Insufficient time budget (15 min for Balanced -> 0 slots)
    const lowTime = recommendV2([], pool, 1400, "Balanced", NOW, {
      options: baseOpts({ minutes: 15, count: 3 }),
    });
    expect(lowTime.items).toEqual([]);
    expect(lowTime.diagnostics.bottleneck).toBe("insufficient_time");
    expect(lowTime.diagnostics.timeBudgetSlots).toBe(0);

    // Restrictive explicit range NEVER silently relaxed
    const narrow = recommendV2([], pool, 1400, "Balanced", NOW, {
      options: baseOpts({ min: 2600, max: 2800 }),
    });
    expect(narrow.items).toEqual([]);
    expect(narrow.diagnostics.bottleneck).toBe("explicit_range_empty");

    // Unavailable catalog + fresh -> catalog_empty
    const cold = recommendV2([], [], 1400, "Balanced", NOW, {
      options: baseOpts({ fresh: true }),
    });
    expect(cold.items).toEqual([]);
    expect(cold.diagnostics.bottleneck).toBe("catalog_empty");
  });

  it("handles large private exclusion sets without truncation and fails closed when over budget", () => {
    expect(canonicalKeyFromId("1945/E")).toBe('[1945,"E"]');
    expect(canonicalKeyFromId("bad/id")).toBeNull();

    // Build 1,200 completed IDs (well above V1's 200 cap) + 1 remaining problem
    const completedIds = Array.from({ length: 1200 }, (_, i) => `${1000 + i}/A`);
    const catalog = [
      ...Array.from({ length: 1200 }, (_, i) =>
        mkProb(1000 + i, "A", 1400, ["dp"]),
      ),
      mkProb(9999, "A", 1400, ["dp"]),
      mkProb(9998, "A", 1400, ["dp"]), // open assignment
    ];

    const res = recommendV2([], catalog, 1400, "Balanced", NOW, {
      options: baseOpts({ count: 4 }),
      exclusions: {
        completedIds,
        openIds: ["9998/A"],
      },
    });
    expect(res.items.map((x) => problemId(x.p))).toEqual(["9999/A"]);

    // Over-budget exclusion set fails closed (never silently truncates!)
    const hugeIds = Array.from({ length: 2600 }, (_, i) => `${1000 + i}/A`);
    expect(() =>
      recommendV2([], catalog, 1400, "Balanced", NOW, {
        exclusions: { completedIds: hugeIds, openIds: [] },
      }),
    ).toThrow(ExclusionBudgetError);
  });

  it("never stacks tag and global feedback, preserves spoiler-safe summaries, and adapts from V1 workspace", () => {
    const pDp = mkProb(301, "A", 1500, ["dp"]);
    const doc: Workspace = {
      notes: {
        "301/A": {
          p: { contestId: 301, index: "A", name: "DP1", rating: 1500, tags: ["dp"] },
          note: "missed state",
          mistake: "Missed observation",
          assisted: true,
          stage: 1,
          due: Date.now() + 86400000,
          // Legacy note without reviews: must NOT be dated by `due`!
        },
      },
      sessions: [
        {
          id: randomUUID(),
          created: NOW * 1000 - 2 * DAY * 1000,
          started: NOW * 1000 - 2 * DAY * 1000,
          ended: NOW * 1000 - 2 * DAY * 1000,
          state: "Completed",
          settings: baseOpts(),
          items: [
            {
              p: { contestId: 301, index: "A", name: "DP1", rating: 1500, tags: ["dp"] },
              role: "Core",
              done: NOW * 1000 - 2 * DAY * 1000,
              method: "Editorial",
              feedback: "Hard",
            },
            {
              p: { contestId: 302, index: "A", name: "DP2", rating: 1500, tags: ["dp"] },
              role: "Core",
              done: NOW * 1000 - 1 * DAY * 1000,
              method: "Editorial",
              feedback: "Hard",
            },
            {
              p: { contestId: 303, index: "A", name: "DP3", rating: 1500, tags: ["dp"] },
              role: "Core",
              done: NOW * 1000 - 1 * DAY * 1000,
              method: "Editorial",
              feedback: "Hard",
            },
          ],
        },
      ],
    };

    const signals = buildPracticeSignals(doc, NOW * 1000);
    expect(signals.exclusions.completedIds).toEqual(["301/A", "302/A", "303/A"]);
    // Legacy note without reviews was NOT dated by `due`
    expect(signals.feedbackProfile.mistakeCounts).toEqual({});
    expect(signals.feedbackProfile.stuckItems).toEqual([]);
    expect(signals.feedbackProfile.byTag["dp"]).toBeLessThan(-0.4);

    // Verify tag feedback replaces (does NOT stack with) global feedback
    const catalog = [1200, 1300, 1400, 1500, 1600].map((r, i) =>
      mkProb(4100 + i, "A", r, ["dp"]),
    );
    const stackedCheckA = recommendV2([], catalog, 1500, "Balanced", NOW, {
      options: baseOpts({ topic: "dp", count: 1 }),
      feedbackProfile: {
        global: -1,
        byTag: { dp: -0.8 },
        byTagSupport: { dp: 3.0 },
      },
    });
    const stackedCheckB = recommendV2([], catalog, 1500, "Balanced", NOW, {
      options: baseOpts({ topic: "dp", count: 1 }),
      feedbackProfile: {
        global: 1, // opposite global feedback must NOT affect supported tag aim!
        byTag: { dp: -0.8 },
        byTagSupport: { dp: 3.0 },
      },
    });
    expect(stackedCheckA.items[0].aim).toBe(stackedCheckB.items[0].aim);

    // Spoiler safety: publicSummary never leaks tags when options.topic is unset
    const unhinted = recommendV2([], [pDp], 1500, "Balanced", NOW, {
      options: baseOpts({ count: 1 }),
    });
    expect(unhinted.items[0].publicSummary.toLowerCase()).not.toContain("dp");
    expect(unhinted.items[0].spoiler.tags).toEqual(["dp"]);
  });

  it("stays deterministic and performant on an 11,500-problem catalog", () => {
    const tagPool = [
      "implementation",
      "math",
      "greedy",
      "dp",
      "graphs",
      "trees",
      "binary search",
      "data structures",
    ];
    const bigCatalog: Problem[] = Array.from({ length: 11500 }, (_, i) =>
      mkProb(
        100 + Math.floor(i / 6),
        ["A", "B", "C", "D", "E", "F"][i % 6],
        800 + (i % 20) * 100,
        [tagPool[i % tagPool.length], tagPool[(i + 3) % tagPool.length]],
      ),
    );
    const rows: Sub[] = Array.from({ length: 1000 }, (_, i) =>
      mkSub(i + 1, bigCatalog[i], {
        verdict: i % 4 === 0 ? "WRONG_ANSWER" : "OK",
        ageDays: i % 200,
      }),
    );

    const t0 = performance.now();
    const a = recommendV2(rows, bigCatalog, 1650, "Weak topics", NOW, {
      options: baseOpts({ mode: "Weak topics", count: 6, minutes: 120 }),
    });
    const elapsed = performance.now() - t0;
    const b = recommendV2(rows, bigCatalog, 1650, "Weak topics", NOW, {
      options: baseOpts({ mode: "Weak topics", count: 6, minutes: 120 }),
    });
    expect(a.items).toHaveLength(6);
    expect(a).toEqual(b);
    expect(elapsed).toBeLessThan(1500);
  });
});

import { afterAll, beforeAll } from "vitest";
import { app, invalidateCatalogCache } from "../server/api.ts";
import { sql } from "../server/db.ts";

describe("Milestone 3 — /api/:h/practice HTTP contract & fail-closed exclusions", () => {
  beforeAll(async () => {
    await sql`create schema if not exists cf_test`;
    for (const file of [
      "schema",
      "002-private",
      "003-sync",
      "004-reliability",
      "005-reliability-perf",
      "006-hardening",
      "007-sync-retry",
      "008-training-identity",
    ])
      await sql.file("server/" + file + ".sql");
  });

  afterAll(async () => {
    await sql.end();
  });

  it("supports legacy and V2 POST payloads and rejects over-budget exclusions with 413", async () => {
    const api = await app(false);
    const h = "rec" + randomUUID().slice(0, 8);
    const p1 = mkProb(8101, "A", 1400, ["dp"]);
    const p2 = mkProb(8102, "A", 1400, ["graphs"]);
    const s1 = mkSub(810101, p1, { verdict: "WRONG_ANSWER" });
    const s2 = mkSub(810201, p2, { verdict: "WRONG_ANSWER" });
    try {
      await sql`insert into profiles(handle,state,info,updated,progress) values(${h},'complete',${sql.json({ handle: h, rating: 1400 })},now(),2)`;
      await sql`insert into problems(key,data,catalog) values
        (${JSON.stringify([8101, "A"])},${sql.json(p1)},false),
        (${JSON.stringify([8102, "A"])},${sql.json(p2)},false)
        on conflict(key) do update set data=excluded.data`;
      await sql`insert into submissions(handle,id,problem,sent,data) values
        (${h},${s1.id},${JSON.stringify([8101, "A"])},now(),${sql.json(s1)}),
        (${h},${s2.id},${JSON.stringify([8102, "A"])},now(),${sql.json(s2)})`;

      // Legacy caller payload still accepted
      const legacyRes = await api.inject({
        method: "POST",
        url: `/api/${h}/practice`,
        payload: {
          options: baseOpts({ mode: "Retry", count: 2 }),
          exposure: [],
          feedback: 0,
        },
      });
      expect(legacyRes.statusCode).toBe(200);
      expect(legacyRes.json().version).toBe(2);
      expect(legacyRes.json().items.length).toBe(2);

      // V2 payload excludes completedIds without touching public DB
      const v2Res = await api.inject({
        method: "POST",
        url: `/api/${h}/practice`,
        payload: {
          options: baseOpts({ mode: "Retry", count: 2 }),
          exclusions: { completedIds: ["8101/A"], openIds: [] },
          feedbackProfile: { global: 0, byTag: {} },
        },
      });
      expect(v2Res.statusCode).toBe(200);
      expect(
        v2Res.json().items.map((i: { p: Problem }) => problemId(i.p)),
      ).toEqual(["8102/A"]);

      // Over-budget exclusion payload (>48KB) fails closed with 413
      const hugeCompleted = Array.from(
        { length: 2400 },
        (_, i) => `${10000 + i}/ABCDEFG`,
      );
      const hugeOpen = Array.from(
        { length: 1700 },
        (_, i) => `${20000 + i}/ABCDEFG`,
      );
      const tooBig = await api.inject({
        method: "POST",
        url: `/api/${h}/practice`,
        payload: {
          options: baseOpts({ mode: "Balanced", count: 2 }),
          exclusions: { completedIds: hugeCompleted, openIds: hugeOpen },
        },
      });
      expect(tooBig.statusCode).toBe(413);
    } finally {
      await sql`delete from profiles where handle=${h}`;
      await api.close();
    }
  });

  it("RV-15: accepts 500, 501, and full 150x12 + 500-note workspaces through POST /api/:h/practice while preserving real analytics counts and complete exclusions", async () => {
    const api = await app(false);
    const h = "rv15" + randomUUID().slice(0, 8);
    const pCandidate = mkProb(8200, "A", 1400, ["math"]);
    const nowMs = Math.floor(NOW * 1000);

    // Build a valid max-scale 150-session x 12-item + 500-note workspace where
    // every item has a recent "Math / formula" mistake (1,800 events!).
    const sessions: WorkspaceV2["sessions"] = [];
    for (let s = 0; s < 150; s++) {
      const items: WorkspaceV2["sessions"][number]["items"] = [];
      for (let i = 0; i < 12; i++) {
        items.push({
          p: {
            contestId: 2000 + s,
            index: String.fromCharCode(65 + i),
            name: `P ${s}-${i}`,
            rating: 1400,
            tags: ["math"],
          },
          role: "Core",
          eventId: `evt-${s}-${i}`,
          outcome: "solved_editorial",
          done: nowMs - 86_400_000,
          method: "Editorial",
          recordedAt: nowMs - 86_400_000,
          mistake: "Math / formula",
        });
      }
      sessions.push({
        id: randomUUID(),
        state: "Completed",
        created: nowMs - 2 * 86_400_000,
        started: nowMs - 2 * 86_400_000,
        ended: nowMs - 86_400_000,
        settings: baseOpts({ count: 12 }),
        items,
      });
    }
    const notes: WorkspaceV2["notes"] = {};
    for (let n = 0; n < 500; n++) {
      notes[`${4000 + n}/A`] = {
        p: {
          contestId: 4000 + n,
          index: "A",
          name: `N ${n}`,
          rating: 1400,
          tags: ["math"],
        },
        note: "",
        mistake: "Math / formula",
        assisted: false,
        stage: 0,
        due: 0,
        kind: "bookmark",
        state: "active",
        mistakeAt: nowMs - 86_400_000,
      };
    }
    const maxDoc: WorkspaceV2 = { schemaVersion: 2, notes, sessions };

    // Analytics retains exact uncapped count (1,800 + 500 = 2,300)
    const intel = computeMistakeIntelligence(maxDoc, nowMs);
    expect(
      intel.byCategory.find((c) => c.category === "Math / formula")?.totalCount,
    ).toBe(2300);

    // Ranking summary saturates cleanly at 500 while exclusions remain complete (1,800 completedIds)
    const signals = buildPracticeSignals(maxDoc, nowMs);
    expect(signals.feedbackProfile.mistakeCounts?.["Math / formula"]).toBe(
      MAX_FEEDBACK_MISTAKE_COUNT,
    );
    expect(feedbackProfileSchema.safeParse(signals.feedbackProfile).success).toBe(
      true,
    );
    expect(signals.exclusions.completedIds).toHaveLength(1800);

    // Also verify boundary counts 500 and 501
    const doc500: WorkspaceV2 = {
      schemaVersion: 2,
      notes,
      sessions: [],
    };
    expect(
      buildPracticeSignals(doc500, nowMs).feedbackProfile.mistakeCounts?.[
        "Math / formula"
      ],
    ).toBe(500);
    const doc501: WorkspaceV2 = {
      schemaVersion: 2,
      notes,
      sessions: [
        {
          ...sessions[0],
          items: [sessions[0].items[0]],
        },
      ],
    };
    expect(
      buildPracticeSignals(doc501, nowMs).feedbackProfile.mistakeCounts?.[
        "Math / formula"
      ],
    ).toBe(500);

    try {
      await sql`insert into profiles(handle,state,info,updated,progress) values(${h},'complete',${sql.json({ handle: h, rating: 1400 })},now(),1)`;
      await sql`insert into problems(key,data,catalog) values(${JSON.stringify([8200, "A"])},${sql.json(pCandidate)},true) on conflict(key) do update set data=excluded.data,catalog=true`;
      invalidateCatalogCache();

      const postRes = await api.inject({
        method: "POST",
        url: `/api/${h}/practice`,
        payload: {
          options: baseOpts({ mode: "Balanced", count: 1 }),
          feedback: signals.legacyFeedback,
          feedbackProfile: signals.feedbackProfile,
          exclusions: signals.exclusions,
        },
      });
      expect(postRes.statusCode).toBe(200);
      expect(postRes.json().items.map((i: { p: Problem }) => problemId(i.p))).toContain(
        "8200/A",
      );

      // Combine 100 unresolved items with 2,200 completions and 40 tags.
      const dense = structuredClone(maxDoc);
      dense.sessions.flatMap((s) => s.items).forEach((item, i) => {
        item.p.contestId = 10000 + i;
        item.p.index = i < 1580 ? "A1" : "A12";
        item.p.tags = ["combinatorics" + (i % 20), "implementation" + (i % 21)];
        if (i < 100) {
          item.outcome = "attempted_stuck";
          delete item.done;
          delete item.method;
        }
      });
      for (const note of Object.values(dense.notes)) note.everCompleted = true;
      const combined = buildPracticeSignals(workspace.parse(dense), nowMs);
      const options = baseOpts({ mode: "Balanced", count: 1 });
      expect(Buffer.byteLength(JSON.stringify(combined.exclusions))).toBe(47_988);
      expect(Buffer.byteLength(JSON.stringify(combined))).toBeGreaterThan(65_536);
      const body = practiceRequestBody(options, combined);
      expect(Buffer.byteLength(body)).toBeLessThanOrEqual(65_536);
      expect(JSON.parse(body).exclusions).toEqual(combined.exclusions);
      expect(JSON.parse(body).feedbackProfile.stuckItems).toHaveLength(100);
      const response = await api.inject({
        method: "POST",
        url: `/api/${h}/practice`,
        headers: { "content-type": "application/json" },
        payload: body,
      });
      expect(response.statusCode).toBe(200);
    } finally {
      await sql`delete from profiles where handle=${h}`;
      await sql`delete from problems where key=${JSON.stringify([8200, "A"])}`;
      await api.close();
    }
  });
});

describe("Checkpoint C regressions (RV-13, RV-17)", () => {
  it("RV-13: excludes Interactive Bulls and Cows (753/B & 753/C), conflicting metadata, unknown/missing types across modes, and requires positive interactive opt-in", () => {
    const bullsB: Problem = {
      contestId: 753,
      index: "B",
      name: "Interactive Bulls and Cows (Easy)",
      type: "PROGRAMMING",
      rating: 1600,
      tags: ["brute force", "constructive algorithms", "implementation"],
    };
    const bullsC: Problem = {
      contestId: 753,
      index: "C",
      name: "Interactive Bulls and Cows (Hard)",
      type: "PROGRAMMING",
      rating: 2100,
      tags: ["brute force", "constructive algorithms", "implementation", "interactive"],
    };
    const unknownType: Problem = mkProb(9101, "A", 1600, ["dp"], "OTHER");
    const emptyType: Problem = mkProb(9102, "A", 1600, ["dp"], "");
    const missingType: Problem = mkProb(9103, "A", 1600, ["dp"], null);
    const specialProb: Problem = mkProb(9104, "A", 1600, ["dp", "*special"], "PROGRAMMING");
    const gymProb: Problem = mkProb(100500, "A", 1600, ["dp"], "PROGRAMMING");
    const interactiveQuestion: Problem = {
      contestId: 9105,
      index: "A",
      name: "Interactive Quiz",
      type: "QUESTION",
      rating: 1600,
      tags: ["interactive"],
    };
    const interactiveUntyped: Problem = {
      contestId: 9106,
      index: "A",
      name: "Interactive Untyped",
      rating: 1600,
      tags: ["interactive"],
    };
    const cleanOrdinary: Problem = mkProb(9107, "A", 1600, ["implementation"], "PROGRAMMING");

    expect(hasInteractiveCue(bullsB)).toBe(true);
    expect(hasInteractiveCue(bullsC)).toBe(true);
    expect(classifyProblemFormat(bullsB)).toBe("interactive");
    expect(classifyProblemFormat(bullsC)).toBe("interactive");
    expect(classifyProblemFormat(unknownType)).toBe("non_programming");
    expect(classifyProblemFormat(emptyType)).toBe("non_programming");
    expect(classifyProblemFormat(missingType)).toBe("legacy_untyped");
    expect(classifyProblemFormat(interactiveQuestion)).toBe("non_programming");

    // Balanced, Weak topics, Progression, Speed must exclude 753/B, 753/C, unknown/missing types, special, gym
    const allMixed = [
      bullsB,
      bullsC,
      unknownType,
      emptyType,
      missingType,
      specialProb,
      gymProb,
      interactiveQuestion,
      interactiveUntyped,
      cleanOrdinary,
    ];
    for (const mode of ["Balanced", "Weak topics", "Progression", "Speed"] as const) {
      const r = recommendV2([], allMixed, 1600, mode, NOW, {
        options: baseOpts({ mode, count: 8, minutes: 180 }),
      });
      expect(r.items.map((x) => problemId(x.p))).toEqual(["9107/A"]);
    }

    // Full-catalog Retry with sole WA on 753/B and no opt-in MUST NOT return 753/B!
    const retryRows: Sub[] = [
      mkSub(1, bullsB, { verdict: "WRONG_ANSWER", ageDays: 5 }),
      mkSub(2, bullsC, { verdict: "WRONG_ANSWER", ageDays: 5 }),
      mkSub(3, missingType, { verdict: "WRONG_ANSWER", ageDays: 5 }),
    ];
    const retryNoOptIn = recommendV2(retryRows, [bullsB, bullsC, missingType], 1600, "Retry", NOW, {
      options: baseOpts({ mode: "Retry", count: 5 }),
    });
    expect(retryNoOptIn.items).toEqual([]);

    // Upsolve with official contest WA on 753/B without opt-in MUST NOT return 753/B!
    const upsolveRows: Sub[] = [
      mkSub(10, bullsB, { verdict: "WRONG_ANSWER", participantType: "CONTESTANT", ageDays: 3 }),
    ];
    const upsolveNoOptIn = recommendV2(upsolveRows, [bullsB], 1600, "Upsolve", NOW, {
      options: baseOpts({ mode: "Upsolve", count: 5 }),
    });
    expect(upsolveNoOptIn.items).toEqual([]);

    // Conflicting metadata across observed submission vs catalog preserves disqualifiers!
    const catalogCleanMask: Problem = {
      contestId: 753,
      index: "B",
      name: "Bulls and Cows",
      type: "PROGRAMMING",
      rating: 1600,
      tags: ["brute force"],
    };
    const observedInteractiveSub = mkSub(20, bullsB, {
      verdict: "WRONG_ANSWER",
      ageDays: 5,
    });
    const conflictRes = recommendV2(
      [observedInteractiveSub],
      [catalogCleanMask],
      1600,
      "Balanced",
      NOW,
      { options: baseOpts({ mode: "Balanced", count: 2 }) },
    );
    expect(conflictRes.items).toEqual([]);

    const observedQuestion = mkSub(
      21,
      mkProb(9108, "A", 1600, ["dp"], "QUESTION"),
      { verdict: "WRONG_ANSWER", ageDays: 5 },
    );
    const catalogClaimsProg = mkProb(9108, "A", 1600, ["dp"], "PROGRAMMING");
    const conflictTypeRes = recommendV2(
      [observedQuestion],
      [catalogClaimsProg],
      1600,
      "Balanced",
      NOW,
      { options: baseOpts({ mode: "Balanced", count: 2 }) },
    );
    expect(conflictTypeRes.items).toEqual([]);

    // Positive opt-in via topic="interactive" admits 753/B and 753/C (verified PROGRAMMING),
    // but STILL excludes QUESTION and untyped interactive rows!
    const topicOptIn = recommendV2([], allMixed, 1800, "Balanced", NOW, {
      options: baseOpts({ mode: "Balanced", topic: "interactive", count: 5 }),
    });
    expect(topicOptIn.items.map((x) => problemId(x.p)).sort()).toEqual([
      "753/B",
      "753/C",
    ]);

    // Positive opt-in via includeInteractive=true allows Retry on 753/B
    const retryOptIn = recommendV2(retryRows, [bullsB, bullsC], 1600, "Retry", NOW, {
      options: baseOpts({ mode: "Retry", count: 2 }),
      includeInteractive: true,
    });
    expect(retryOptIn.items.map((x) => problemId(x.p))).toContain("753/B");

    // All-untyped legacy catalog quarantines conservatively with diagnostic explanation
    const legacyOnly = recommendV2([], [missingType], 1600, "Balanced", NOW, {
      options: baseOpts({ mode: "Balanced", count: 2 }),
    });
    expect(legacyOnly.items).toEqual([]);
    expect(legacyOnly.diagnostics.legacyUntypedCatalogCount).toBe(1);
    expect(legacyOnly.diagnostics.explanation).toMatch(/quarantined|refresh/i);
  });

  it("RV-17: afterDifficultyWindow matches actual slot, primary tag, and tier eligibility and covers all returned items", () => {
    // 1. Exact RV-17 reproduction: no history, rating 1600, Balanced count 2, Auto, candidates 1600 and 2200
    const p1600 = mkProb(9201, "A", 1600, ["greedy"], "PROGRAMMING");
    const p2200 = mkProb(9202, "B", 2200, ["math"], "PROGRAMMING");
    const rampRes = recommendV2([], [p1600, p2200], 1600, "Balanced", NOW, {
      options: baseOpts({ mode: "Balanced", count: 2, minutes: 90 }),
    });
    expect(rampRes.items.map((x) => problemId(x.p))).toEqual(["9201/A", "9202/B"]);
    expect(rampRes.diagnostics.afterDifficultyWindow).toBe(2);
    expect(rampRes.diagnostics.afterDifficultyWindow).toBeGreaterThanOrEqual(
      rampRes.items.length,
    );

    // 2. Topic-specific shift in Weak topics: weak dp proficiency (~1300) vs global ~1900 -> 900 dp candidate is within topic aim ±500
    const rows: Sub[] = [];
    let sid = 1;
    for (let i = 0; i < 16; i++) {
      rows.push(
        mkSub(sid++, mkProb(9300 + i, "C", 1900, ["greedy"]), {
          verdict: "OK",
          ageDays: i + 1,
        }),
      );
    }
    for (let i = 0; i < 8; i++) {
      rows.push(
        mkSub(sid++, mkProb(9400 + i, "C", 1400, ["dp"]), {
          verdict: i < 2 ? "OK" : "WRONG_ANSWER",
          ageDays: i + 1,
        }),
      );
    }
    const lowDp = mkProb(9501, "A", 1200, ["dp"], "PROGRAMMING");
    const weakRes = recommendV2(rows, [lowDp], 1900, "Weak topics", NOW, {
      options: baseOpts({ mode: "Weak topics", count: 2, fresh: true }),
    });
    expect(weakRes.target).toBeGreaterThanOrEqual(1800);
    expect(weakRes.items.map((x) => problemId(x.p))).toEqual(["9501/A"]);
    expect(weakRes.diagnostics.afterDifficultyWindow).toBe(1);
    expect(weakRes.diagnostics.afterDifficultyWindow).toBeGreaterThanOrEqual(
      weakRes.items.length,
    );

    // 3. Partial pool & later tiers (Upsolve virtual Tier 2 with far rating 2600, allowAutoWindow: false)
    const farVirtual = mkProb(9601, "E", 2600, ["graphs"], "PROGRAMMING");
    const upRes = recommendV2(
      [
        mkSub(99, farVirtual, {
          verdict: "WRONG_ANSWER",
          participantType: "VIRTUAL",
          ageDays: 4,
        }),
      ],
      [farVirtual],
      1400,
      "Upsolve",
      NOW,
      { options: baseOpts({ mode: "Upsolve", count: 3 }) },
    );
    expect(upRes.items).toHaveLength(1);
    expect(upRes.diagnostics.afterDifficultyWindow).toBe(1);
    expect(upRes.diagnostics.afterDifficultyWindow).toBeGreaterThanOrEqual(
      upRes.items.length,
    );
  });
});
