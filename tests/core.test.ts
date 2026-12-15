import { it, expect, vi } from "vitest";
import { client, handle, key, pages, profile, type Sub } from "../server/cf.ts";
import { analyze, recommend, forensic } from "../server/analytics.ts";
export function sample(id: number): Sub {
  return {
    id,
    creationTimeSeconds: id,
    problem: {
      contestId: id,
      index: "A",
      name: "Example",
      type: "PROGRAMMING",
      rating: 1200,
      tags: ["dp"],
    },
    author: { participantType: "PRACTICE" },
    programmingLanguage: "C++",
    verdict: "OK",
  };
}
it("pages beyond 2000, overlapping duplicates and a moving head", async () => {
  const data = Array.from({ length: 2209 }, (_, i) => sample(i + 1)).reverse();
  const all: Sub[] = [];
  await pages(
    1,
    async (from) => {
      if (from === 451) data.unshift(sample(2210));
      return data.slice(from - 1, from + 499);
    },
    async (rows) => {
      all.push(...rows);
    },
  );
  expect(analyze(all)).toMatchObject({ total: 2210, solved: 2210 });
});
it("counts repeated solves once, handles UTC midnight and nonstandard keys", () => {
  const a = sample(86399),
    b = { ...a, id: 86400, creationTimeSeconds: 86400 };
  expect(analyze([b, a, a], undefined, 86401)).toMatchObject({
    accepted: 2,
    solved: 1,
    first: 1,
    streak: { current: 2 },
    solveStreak: { current: 1, state: "pending today" },
  });
  expect(
    key({ ...a.problem, contestId: undefined, problemsetName: "x" }),
  ).not.toBe(key({ ...a.problem, contestId: undefined, problemsetName: "y" }));
  expect(analyze([]).skills).toEqual([]);
  expect(
    analyze([{ ...a, problem: { ...a.problem, rating: undefined } }]).rated,
  ).toBe(0);
});
it("shrinks sparse topics and separates repeated misses from wins", () => {
  const rows = Array.from({ length: 20 }, (_, i) => sample(i));
  expect(analyze(rows.slice(0, 1)).skills[0].score).toBeNull();
  expect(analyze(rows).skills[0].score!).toBeGreaterThan(0);
  expect(
    analyze(rows.map((r) => ({ ...r, verdict: "WRONG_ANSWER" }))).skills[0]
      .score!,
  ).toBeLessThan(0);
});
it("excludes solved problems, diversifies, isolates retries and checks contest order", () => {
  const a = sample(1),
    b = {
      ...sample(2),
      verdict: "WRONG_ANSWER",
      author: { participantType: "CONTESTANT" },
    };
  const catalog = [
    a.problem,
    sample(3).problem,
    { ...sample(4).problem, tags: ["math"] },
  ];
  expect(
    recommend([a, b], catalog, 1200, "Balanced").map((x) => x.p.contestId),
  ).toEqual([2, 4, 3]);
  expect(recommend([a, b], [], 1200, "Upsolve")).toHaveLength(1);
  expect(recommend([], [], undefined, "Balanced")).toEqual([]);
  expect(
    forensic([b, { ...b, id: 4, verdict: "OK", relativeTimeSeconds: 500 }])[0]
      .problems[0],
  ).toMatchObject({ failed: 1, seconds: 500 });
});
it("rejects invalid handles", () =>
  expect(handle.safeParse("a&b").success).toBe(false));
it("deduplicates, spaces calls and retries throttled requests", async () => {
  vi.useFakeTimers();
  try {
    const times: number[] = [];
    const get = client(async () => {
      times.push(Date.now());
      return Response.json(
        times.length === 1
          ? { status: "FAILED", comment: "Call limit exceeded" }
          : { status: "OK", result: { handle: "test" } },
      );
    });
    const call = (h: string) => get("user.info", { handles: h }, profile);
    const result = Promise.all([call("x"), call("x"), call("y")]);
    await vi.runAllTimersAsync();
    expect(await result).toHaveLength(3);
    expect(times).toHaveLength(3);
    expect(times[1] - times[0]).toBeGreaterThan(2000);
    expect(times[2] - times[1]).toBeGreaterThan(2000);
  } finally {
    vi.useRealTimers();
  }
});
it("stops incremental scans at the overlap and restarts if a resumed head moved by a full page", async () => {
  const batch = Array.from({ length: 500 }, (_, i) => sample(i + 1));
  const get = vi.fn(async () => batch);
  expect(await pages(1, get, async () => {}, 400)).toBe(0);
  expect(get).toHaveBeenCalledTimes(1);
  expect(
    await pages(
      451,
      async (from) => (from === 1 ? batch : []),
      async () => {},
      undefined,
      900,
    ),
  ).toBe(1);
});
it("does not retry permanent failures", async () => {
  const send = vi.fn(async () =>
    Response.json({ status: "FAILED", comment: "Handle not found" }),
  );
  await expect(
    client(send)("user.info", { handles: "bad" }, profile),
  ).rejects.toThrow("Handle not found");
  expect(send).toHaveBeenCalledTimes(1);
});
it("uses labeled diagnostic fallback for Weak topics when evidence is absent, and targets speed and progression", () => {
  const easy = { ...sample(7).problem, rating: 1000, tags: ["implementation"] };
  const hard = { ...sample(8).problem, rating: 1400, tags: ["math"] };
  const weak = recommend([], [easy, hard], 1200, "Weak topics");
  expect(weak.length).toBeGreaterThan(0);
  expect(weak[0].selectionTier).toBeGreaterThanOrEqual(3);
  expect(weak[0].tierLabel.toLowerCase()).not.toContain("weakness");
  expect(recommend([], [easy, hard], 1200, "Speed")[0].p).toEqual(easy);
  expect(recommend([], [easy, hard], 1200, "Progression")[0].p).toEqual(hard);
});
it("keeps firsts lifetime-aware across inclusive filters and failed days", () => {
  const fail = { ...sample(1), verdict: "WRONG_ANSWER" };
  const ac = { ...fail, id: 2, creationTimeSeconds: 86401, verdict: "OK" };
  const repeat = { ...ac, id: 3, creationTimeSeconds: 172801 };
  const all = [repeat, ac, fail];
  const stats = analyze(all, undefined, 259201);
  expect(stats.streak).toMatchObject({
    current: 3,
    state: "pending today",
    bestStart: "1970-01-01",
    bestEnd: "1970-01-03",
  });
  expect(stats.acceptStreak.longest).toBe(2);
  expect(stats.solveStreak).toMatchObject({ longest: 1, state: "broken" });
  expect(
    analyze(all, undefined, 259201, { since: "1970-01-03" }),
  ).toMatchObject({
    solved: 0,
    acceptedProblems: 1,
    started: 0,
    first: 0,
    attempted: 1,
  });
  expect(
    analyze(all, undefined, 259201, {
      since: "1970-01-02",
      until: "1970-01-02",
    }),
  ).toMatchObject({ first: 0, solved: 1, tries: 2, total: 1 });
});
it("uses civil dates for UTC+3, IST and both DST boundaries", () => {
  for (const [zone, start, end] of [
    ["Etc/GMT-3", "2024-01-01T20:59Z", "2024-01-01T21:00Z"],
    ["Asia/Kolkata", "2024-01-01T18:29Z", "2024-01-01T18:30Z"],
    ["America/New_York", "2024-03-10T05:30Z", "2024-03-11T04:30Z"],
    ["America/New_York", "2024-11-03T04:30Z", "2024-11-04T05:30Z"],
  ]) {
    const rows = [start, end].map((t, i) => ({
      ...sample(i),
      creationTimeSeconds: Date.parse(t) / 1000,
    }));
    expect(
      analyze(rows, undefined, rows[1].creationTimeSeconds, { zone }).streak
        .current,
    ).toBe(2);
  }
});
it("honors fresh, topic and difficulty constraints and adapts to exposure", () => {
  const pool = Array.from({ length: 9 }, (_, i) => ({
    ...sample(i + 1).problem,
    rating: 1300 + 100 * i,
  }));
  const o = {
    mode: "Balanced" as const,
    target: 1800,
    min: 1400,
    max: 2000,
    minutes: 80,
    count: 4,
    topic: "dp",
    fresh: true,
  };
  const rows = [{ ...sample(4), verdict: "WRONG_ANSWER" }];
  const plan = recommend(rows, pool, 1650, o.mode, undefined, o);
  expect(plan).toHaveLength(4);
  expect(
    plan.every(
      (x) => x.p.contestId !== 4 && x.p.rating! >= 1400 && x.p.rating! <= 2000,
    ),
  ).toBe(true);
  expect(plan[0].aim).toBeLessThan(plan[3].aim);
  expect(
    recommend(rows, pool, 1650, o.mode, undefined, { ...o, topic: "geometry" }),
  ).toHaveLength(0);
  expect(
    recommend(rows, pool, 1650, o.mode, undefined, o, [
      plan[0].p.contestId + "/A",
    ])[0].p,
  ).not.toEqual(plan[0].p);
  expect(
    recommend(rows, pool, 1650, o.mode, undefined, o, [], 1)[0].aim,
  ).toBeGreaterThan(plan[0].aim);
});
it("separates virtual runs by inferred start and orders first AC gaps", () => {
  const v = {
    ...sample(1),
    author: { participantType: "VIRTUAL" },
    creationTimeSeconds: 500,
    relativeTimeSeconds: 100,
  };
  const g = forensic([
    v,
    { ...v, id: 2, creationTimeSeconds: 900 },
    {
      ...v,
      id: 3,
      problem: { ...v.problem, index: "B" },
      creationTimeSeconds: 620,
      relativeTimeSeconds: 220,
    },
  ]);
  expect(g.map((x) => x.accepted)).toEqual([[100, 220], [100]]);
});
it("keeps an untimed acceptance without interpreting the sentinel as elapsed time", () => {
  const [run] = forensic([
    {
      ...sample(1),
      author: { participantType: "CONTESTANT" },
      relativeTimeSeconds: 2147483647,
    },
  ]);
  expect(run.accepted).toEqual([]);
  expect(run.problems[0]).toMatchObject({
    solved: true,
    seconds: undefined,
    upsolved: false,
  });
});
it("respects HTTP Retry-After across a timeout and bounds retries", async () => {
  vi.useFakeTimers();
  try {
    const calls: number[] = [];
    const get = client(async () => {
      calls.push(Date.now());
      if (calls.length === 1)
        return new Response(null, {
          status: 429,
          headers: { "Retry-After": "8" },
        });
      throw new DOMException("timeout", "TimeoutError");
    });
    const failure = expect(
      get("user.info", { handles: "demo" }, profile),
    ).rejects.toThrow("temporarily unavailable");
    await vi.runAllTimersAsync();
    await failure;
    expect(calls).toHaveLength(3);
    expect(calls[1] - calls[0]).toBeGreaterThanOrEqual(8000);
  } finally {
    vi.useRealTimers();
  }
});
