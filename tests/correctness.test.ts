import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { analyze, forensic, recommend } from "../server/analytics.ts";
import { profile, type Problem, type Sub } from "../server/cf.ts";
import {
  computeFeedback,
  mergeGuest,
  MergeLimitError,
  type Workspace,
} from "../server/workspace.ts";

const nowSec = Date.parse("2026-12-14T00:00:00Z") / 1000;

function sub(id: number, overrides: Partial<Sub> = {}): Sub {
  return {
    id,
    creationTimeSeconds: nowSec - id * 86400,
    problem: {
      contestId: 100 + id,
      index: "A",
      name: `P${id}`,
      type: "PROGRAMMING",
      rating: 1200,
      tags: ["dp"],
    },
    author: { participantType: "PRACTICE" },
    programmingLanguage: "C++",
    verdict: "OK",
    ...overrides,
  };
}

describe("AUD-09 explicit difficulty bounds in recommend()", () => {
  it("honors explicit min/max outside target ± 400 and anchors aims inside the requested range", () => {
    const pool: Problem[] = [
      { contestId: 2001, index: "A", name: "Hard1", type: "PROGRAMMING", rating: 1800, tags: ["dp"] },
      {
        contestId: 2002,
        index: "A",
        name: "Hard2",
        type: "PROGRAMMING",
        rating: 1900,
        tags: ["graphs"],
      },
      {
        contestId: 2003,
        index: "A",
        name: "Hard3",
        type: "PROGRAMMING",
        rating: 2000,
        tags: ["math"],
      },
    ];
    const items = recommend([], pool, 1200, "Balanced", nowSec, {
      mode: "Balanced",
      min: 1800,
      max: 2000,
      target: 0,
      count: 3,
      minutes: 90,
      topic: "",
      fresh: false,
    });
    expect(items).toHaveLength(3);
    expect(items.every((x) => x.aim >= 1800 && x.aim <= 2000)).toBe(true);
    expect(
      items.every((x) => x.p.rating! >= 1800 && x.p.rating! <= 2000),
    ).toBe(true);
  });
});

describe("AUD-10 weak-topic thresholds, unseen scoring, and topic-filter diversity", () => {
  it("ranks confirmed negative evidence above unseen/untagged problems and aligns Weak topics with <= -3", () => {
    // dp score = -2 (Near reference in UI)
    const nearRefHist: Sub[] = [
      sub(1, { verdict: "OK" }),
      sub(2, {
        verdict: "WRONG_ANSWER",
        problem: { contestId: 102, index: "A", name: "P2", type: "PROGRAMMING", rating: 1200, tags: ["dp"] },
      }),
      sub(3, {
        creationTimeSeconds: nowSec - 2 * 86400 + 60,
        verdict: "OK",
        problem: { contestId: 102, index: "A", name: "P2", type: "PROGRAMMING", rating: 1200, tags: ["dp"] },
      }),
      sub(4, { verdict: "WRONG_ANSWER" }),
      sub(5, { verdict: "WRONG_ANSWER" }),
    ];
    const dpNear = analyze(nearRefHist, 1200, nowSec).skills.find(
      (s) => s.tag === "dp",
    );
    expect(dpNear?.score).toBe(-2);

    const pool: Problem[] = [
      { contestId: 3001, index: "A", name: "WeakDP", type: "PROGRAMMING", rating: 1200, tags: ["dp"] },
      { contestId: 3002, index: "A", name: "Untagged", type: "PROGRAMMING", rating: 1200, tags: [] },
      {
        contestId: 3003,
        index: "A",
        name: "UnseenFFT",
        type: "PROGRAMMING",
        rating: 1200,
        tags: ["fft"],
      },
    ];

    // V1 score is preserved at -2 while V2 classifies dp by difficulty-adjusted evidence
    // Weak topics prefers confirmed weaknesses over unseen exploration and labels tiers honestly
    const freshBalanced = recommend(nearRefHist, pool, 1200, "Balanced", nowSec, {
      mode: "Balanced",
      min: 0,
      max: 5000,
      target: 0,
      count: 3,
      minutes: 90,
      topic: "",
      fresh: true,
    });
    expect(freshBalanced[0].p.name).toBe("WeakDP");

    // Adding one more dp failure pushes V1 dp to <= -3 (preserved V1 score)
    const weakHist = [...nearRefHist, sub(6, { verdict: "WRONG_ANSWER" })];
    const dpWeak = analyze(weakHist, 1200, nowSec).skills.find(
      (s) => s.tag === "dp",
    );
    expect(dpWeak!.score!).toBeLessThanOrEqual(-3);
    // With strong deficit evidence (anchorGap <= -100), V2 Weak topics selects WeakDP in Tier 1
    const clearWeakHist = [
      ...weakHist,
      sub(7, { verdict: "WRONG_ANSWER" }),
      sub(8, { verdict: "WRONG_ANSWER" }),
    ];
    const weakRecs = recommend(clearWeakHist, pool, 1200, "Weak topics", nowSec);
    const weakDp = weakRecs.find((r) => r.p.name === "WeakDP");
    expect(weakDp).toBeDefined();
    expect(weakDp!.selectionTier).toBe(1);

    // Explicit options.topic uses requested topic in explanation and does not penalize pure-topic problems
    const dpOnlyPool: Problem[] = [
      { contestId: 4001, index: "A", name: "PureDP1", type: "PROGRAMMING", rating: 1200, tags: ["dp"] },
      { contestId: 4002, index: "A", name: "PureDP2", type: "PROGRAMMING", rating: 1200, tags: ["dp"] },
    ];
    const topicRecs = recommend(weakHist, dpOnlyPool, 1200, "Balanced", nowSec, {
      mode: "Balanced",
      min: 0,
      max: 5000,
      target: 0,
      count: 2,
      minutes: 60,
      topic: "dp",
      fresh: true,
    });
    expect(topicRecs).toHaveLength(2);
    expect(topicRecs[0].why).toMatch(/^dp ·/);
    expect(topicRecs[1].aim).toBe(topicRecs[0].aim + 100);
    // Difference is strictly from aim distance (-10), with zero diversity penalty on explicit topic
    expect(topicRecs[1].score - topicRecs[0].score).toBe(
      -(Math.abs(1200 - topicRecs[1].aim) - Math.abs(1200 - topicRecs[0].aim)) /
        10,
    );
  });
});

describe("AUD-11 adaptive feedback preservation and dead-zone elimination", () => {
  it("preserves prior session feedback across newer unmarked Planned sessions and shifts target on positive reviews", () => {
    const p = { contestId: 10, index: "A", name: "T", rating: 1200, tags: ["dp"] };
    const settings = {
      mode: "Balanced" as const,
      min: 0,
      max: 5000,
      target: 0,
      count: 4,
      minutes: 90,
      topic: "",
      fresh: false,
    };
    const makePlanned = (): Workspace["sessions"][number] => ({
      id: randomUUID(),
      created: Date.now(),
      state: "Planned",
      settings,
      items: [
        { p, role: "Warm-up" },
        { p, role: "Consolidate" },
        { p, role: "Stretch" },
        { p, role: "Challenge" },
      ],
    });
    const completedWithEasy: Workspace["sessions"][number] = {
      id: randomUUID(),
      created: Date.now() - 100_000,
      state: "Completed",
      settings,
      items: [
        { p, role: "Warm-up", feedback: "Easy", done: Date.now(), method: "Manual" },
      ],
    };
    const docWith3Planned: Workspace = {
      notes: {},
      sessions: [
        makePlanned(),
        makePlanned(),
        makePlanned(),
        completedWithEasy,
      ],
    };
    // 12 unmarked items in front must NOT erase the earlier Easy feedback
    expect(computeFeedback(docWith3Planned)).toBe(1);

    // 5 positive reviews produce +0.5 feedback, which shifts target symmetrically (+100)
    const reviewOnlyDoc: Workspace = {
      notes: {
        "10/A": {
          p,
          note: "reviewed",
          mistake: "",
          assisted: false,
          stage: 3,
          due: Date.now() + 86400000,
          reviews: Array.from({ length: 5 }, (_, i) => ({
            at: Date.now() - i * 1000,
            ok: true,
          })),
        },
      },
      sessions: [],
    };
    const fb = computeFeedback(reviewOnlyDoc);
    expect(fb).toBe(0.5);
    const pool: Problem[] = [1000, 1100, 1200, 1300, 1400].map((r, i) => ({
      contestId: 5000 + i,
      index: "A",
      name: `R${r}`,
      type: "PROGRAMMING",
      rating: r,
      tags: ["math"],
    }));
    const baseAim = recommend([], pool, 1200, "Balanced", nowSec, undefined, [], 0)[0].aim;
    const upAim = recommend([], pool, 1200, "Balanced", nowSec, undefined, [], fb)[0].aim;
    const downAim = recommend([], pool, 1200, "Balanced", nowSec, undefined, [], -0.5)[0].aim;
    expect(upAim).toBe(baseAim + 100);
    expect(downAim).toBe(baseAim - 100);
  });
});

describe("AUD-12 windowed skill evidence excludes pre-window solved problems", () => {
  it("does not penalize an already-solved problem when a later WA occurs inside the date window", () => {
    const rows: Sub[] = [
      sub(1, {
        creationTimeSeconds: Date.parse("2025-01-01T12:00:00Z") / 1000,
        verdict: "OK",
        problem: { contestId: 1, index: "A", name: "P1", rating: 1200, tags: ["dp"] },
      }),
      sub(2, {
        creationTimeSeconds: Date.parse("2025-02-01T12:00:00Z") / 1000,
        verdict: "WRONG_ANSWER",
        problem: { contestId: 1, index: "A", name: "P1", rating: 1200, tags: ["dp"] },
      }),
    ];
    const windowed = analyze(
      rows,
      1200,
      Date.parse("2025-02-02T12:00:00Z") / 1000,
      { since: "2025-02-01" },
    );
    expect(windowed.skills).toEqual([]);

    // Conversely, a problem failed in Jan and solved in Feb IS counted in Feb window as a win
    const upsolveRows: Sub[] = [
      sub(1, {
        creationTimeSeconds: Date.parse("2025-01-01T12:00:00Z") / 1000,
        verdict: "WRONG_ANSWER",
        problem: { contestId: 2, index: "A", name: "P2", rating: 1200, tags: ["dp"] },
      }),
      sub(2, {
        creationTimeSeconds: Date.parse("2025-02-01T12:00:00Z") / 1000,
        verdict: "OK",
        problem: { contestId: 2, index: "A", name: "P2", rating: 1200, tags: ["dp"] },
      }),
    ];
    const windowedWin = analyze(
      upsolveRows,
      1200,
      Date.parse("2025-02-02T12:00:00Z") / 1000,
      { since: "2025-02-01" },
    );
    expect(windowedWin.skills[0]).toMatchObject({ tag: "dp", n: 1, wins: 1 });
  });
});

describe("AUD-13 actionable guest import merge limit errors", () => {
  it("throws MergeLimitError with exact combined count when guest import exceeds 500 notes", () => {
    const mkNotes = (start: number, count: number) => {
      const notes: Workspace["notes"] = {};
      for (let i = start; i < start + count; i++) {
        notes[`${i}/A`] = {
          p: { contestId: i, index: "A", name: `P${i}`, tags: [] },
          note: "n",
          mistake: "",
          assisted: false,
          stage: 0,
          due: 0,
        };
      }
      return notes;
    };
    const existing: Workspace = { notes: mkNotes(1, 400), sessions: [] };
    const incoming: Workspace = { notes: mkNotes(401, 150), sessions: [] };
    expect(() => mergeGuest(existing, incoming)).toThrow(MergeLimitError);
    expect(() => mergeGuest(existing, incoming)).toThrow(
      /combined notes \(550\) exceed the 500-note limit/,
    );
  });
});

describe("AUD-14 through AUD-16 low-severity correctness & hardening fixes", () => {
  it("clusters virtual contest submissions with ±1s timestamp jitter into one run (AUD-14)", () => {
    const runs = forensic([
      sub(1, {
        author: { participantType: "VIRTUAL" },
        creationTimeSeconds: 1700001000,
        relativeTimeSeconds: 1000,
        problem: { contestId: 1900, index: "A", name: "A", rating: 800, tags: ["math"] },
      }),
      sub(2, {
        author: { participantType: "VIRTUAL" },
        creationTimeSeconds: 1700002001,
        relativeTimeSeconds: 2000,
        problem: { contestId: 1900, index: "B", name: "B", rating: 1000, tags: ["math"] },
      }),
    ]);
    expect(runs).toHaveLength(1);
    expect(runs[0].problems).toHaveLength(2);
  });

  it("handles clock-skew streak, recommend() duplicate IDs, and count=3 Consolidate staging (AUD-15)", () => {
    const skewed = analyze(
      [
        sub(1, { creationTimeSeconds: Date.parse("2025-05-01T12:00:00Z") / 1000 }),
        sub(2, { creationTimeSeconds: Date.parse("2025-05-02T12:00:00Z") / 1000 }),
        sub(3, { creationTimeSeconds: Date.parse("2025-05-03T12:00:00Z") / 1000 }),
      ],
      1200,
      Date.parse("2025-05-02T12:00:00Z") / 1000,
    );
    expect(skewed.streak).toMatchObject({ current: 3, state: "active" });

    const dup = sub(99, {
      verdict: "WRONG_ANSWER",
      problem: { contestId: 5001, index: "A", name: "Dup", type: "PROGRAMMING", rating: 1200, tags: ["math"] },
    });
    const rec = recommend([dup, dup, dup], [], 1200, "Retry", nowSec);
    expect(rec[0].summary).toContain("1 previous submissions");

    const pool: Problem[] = [1100, 1200, 1300, 1400].map((r, i) => ({
      contestId: 6000 + i,
      index: "A",
      name: `R${r}`,
      type: "PROGRAMMING",
      rating: r,
      tags: [`t${i}`],
    }));
    const staged3 = recommend([], pool, 1200, "Balanced", nowSec, {
      mode: "Balanced",
      min: 0,
      max: 5000,
      target: 0,
      count: 3,
      minutes: 90,
      topic: "",
      fresh: false,
    });
    expect(staged3.map((x) => x.role)).toEqual([
      "Warm-up",
      "Consolidate",
      "Challenge",
    ]);
  });

  it("sanitizes profile.avatar to Codeforces userpic HTTPS origin only (AUD-16)", () => {
    expect(
      profile.parse({
        handle: "demo",
        avatar: "https://userpic.codeforces.org/1/avatar/a.jpg",
      }).avatar,
    ).toBe("https://userpic.codeforces.org/1/avatar/a.jpg");
    expect(
      profile.parse({ handle: "demo", avatar: "https://evil.example/a.png" })
        .avatar,
    ).toBeUndefined();
    expect(
      profile.parse({ handle: "demo", avatar: "javascript:alert(1)" }).avatar,
    ).toBeUndefined();
  });
});
