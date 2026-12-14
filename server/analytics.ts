import type { Options } from "./workspace.ts";
import { calendar, shift } from "../src/calendar.ts";
import { key, type Sub, type Problem } from "./cf.ts";
import {
  assessSkills,
  type AssessmentV2,
  type TopicAssessmentV2,
} from "./assessment.ts";
export { assessSkills, type AssessmentV2, type TopicAssessmentV2 };
export const day = (seconds: number) =>
  new Date(seconds * 1000).toISOString().slice(0, 10);
type Counts = Record<string, number>;
function inc(c: Counts, k: string) {
  c[k] = (c[k] ?? 0) + 1;
}
export function streak(counts: Counts, now: number, zone = "UTC") {
  const today = calendar(zone)(now);
  let longest = 0,
    run = 0,
    last = "",
    start = "",
    bestStart = "",
    bestEnd = "";
  for (const date of Object.keys(counts).sort()) {
    if (!last || date !== shift(last, 1)) {
      run = 0;
      start = date;
    }
    run++;
    if (run > longest) {
      longest = run;
      bestStart = start;
      bestEnd = date;
    }
    last = date;
  }
  const state = !last
    ? "empty"
    : last >= today
      ? "active"
      : last === shift(today, -1)
        ? "pending today"
        : "broken";
  const current = state === "active" || state === "pending today" ? run : 0;
  return {
    longest,
    current,
    state,
    bestStart,
    bestEnd,
    start: current ? start : "",
    end: current ? last : "",
  };
}
export function group(rows: Sub[]) {
  const attempts = new Map<string, Sub[]>();
  for (const s of rows) {
    const k = key(s.problem);
    if (!attempts.has(k)) attempts.set(k, []);
    attempts.get(k)!.push(s);
  }
  return attempts;
}
export function analyze(
  rows: Sub[],
  rating?: number,
  now = Date.now() / 1000,
  filter: { zone?: string; since?: string; until?: string; min?: number } = {},
) {
  const sorted = [...new Map(rows.map((s) => [s.id, s])).values()].sort(
    (a, b) => a.creationTimeSeconds - b.creationTimeSeconds || a.id - b.id,
  );
  const { zone = "UTC", since = "", until = "9999-12-31", min = 0 } = filter;
  const day = calendar(zone);
  const inWindow = (s: Sub) => {
    const d = day(s.creationTimeSeconds);
    return d >= since && d <= until && (s.problem.rating ?? 0) >= min;
  };
  const visible = sorted.filter(inWindow);
  const acceptedDays: Counts = {};
  const attemptedKeys = new Set<string>(),
    acceptedKeys = new Set<string>();
  const activity: Counts = {},
    solving: Counts = {},
    solveLanguages: Counts = {},
    languages: Counts = {},
    verdicts: Counts = {},
    modes: Counts = {},
    difficulty: Counts = {},
    tags: Counts = {};
  const monthly: Record<string, { count: number; rated: number; sum: number }> =
    {};
  let accepted = 0,
    solved = 0,
    first = 0,
    tries = 0,
    upsolved = 0;
  for (const s of visible) {
    attemptedKeys.add(key(s.problem));
    inc(activity, day(s.creationTimeSeconds));
    inc(languages, s.programmingLanguage);
    inc(verdicts, s.verdict ?? "PENDING");
    inc(modes, s.author.participantType);
    if (s.verdict === "OK") {
      accepted++;
      inc(acceptedDays, day(s.creationTimeSeconds));
      acceptedKeys.add(key(s.problem));
    }
  }
  const levels: number[] = [];
  const groups = group(sorted);
  const lifetimeFirst = sorted.filter(
    (s) => s.verdict === "OK" && groups.get(key(s.problem))![0] === s,
  ).length;
  let lifetimeSolved = 0,
    started = 0;
  for (const list of groups.values()) {
    if (inWindow(list[0])) started++;
    const index = list.findIndex((s) => s.verdict === "OK");
    if (index < 0) continue;
    lifetimeSolved++;
    if (!inWindow(list[index])) continue;
    const s = list[index],
      p = s.problem;
    inc(solveLanguages, s.programmingLanguage);
    solved++;
    tries += index + 1;
    if (!index) first++;
    if (
      s.author.participantType === "PRACTICE" &&
      list
        .slice(0, index)
        .some((x) => x.author.participantType === "CONTESTANT")
    )
      upsolved++;
    const date = day(s.creationTimeSeconds);
    inc(solving, date);
    inc(difficulty, String(p.rating ?? "Unrated"));
    p.tags.forEach((t) => inc(tags, t));
    const month = (monthly[date.slice(0, 7)] ??= {
      count: 0,
      sum: 0,
      rated: 0,
    });
    month.count++;
    if (p.rating) {
      levels.push(p.rating);
      month.rated++;
      month.sum += p.rating;
    }
  }
  levels.sort((a, b) => a - b);
  const median = levels[Math.floor(levels.length / 2)];
  const base = rating ?? median ?? 1000;
  const evidence = new Map<
    string,
    {
      n: number;
      wins: number;
      first: number;
      official: number;
      officialWins: number;
      practice: number;
      practiceWins: number;
      sum: number;
      winSum: number;
      bands: Record<string, { n: number; wins: number }>;
      recent: number;
      recentWins: number;
      weight: number;
      residual: number;
    }
  >();
  for (const list of groups.values()) {
    const cohort = list.filter(inWindow);
    if (!cohort.length) continue;
    const firstOk = list.find((x) => x.verdict === "OK");
    if (since && firstOk && day(firstOk.creationTimeSeconds) < since) continue;
    const s = list[0],
      p = s.problem;
    if (!p.rating || !cohort.some((x) => x.verdict && x.verdict !== "TESTING"))
      continue;
    const win = Number(cohort.some((x) => x.verdict === "OK"));
    const immediate = Number(cohort.includes(s) && s.verdict === "OK");
    const recent = Number(s.creationTimeSeconds >= now - 90 * 86400);
    const expected = 1 / (1 + 10 ** ((p.rating - base) / 600));
    const weight = (recent ? 1 : 0.65) / p.tags.length;
    for (const t of p.tags) {
      const e = evidence.get(t) ?? {
        n: 0,
        wins: 0,
        first: 0,
        official: 0,
        officialWins: 0,
        practice: 0,
        practiceWins: 0,
        sum: 0,
        winSum: 0,
        bands: {},
        recent: 0,
        recentWins: 0,
        weight: 0,
        residual: 0,
      };
      e.n++;
      e.wins += win;
      e.first += immediate;
      e.sum += p.rating;
      e.winSum += p.rating * win;
      const band = (e.bands[String(Math.floor(p.rating / 400) * 400)] ??= {
        n: 0,
        wins: 0,
      });
      band.n++;
      band.wins += win;
      for (const mode of ["CONTESTANT", "PRACTICE"]) {
        const matching = cohort.filter(
          (x) => x.author.participantType === mode,
        );
        if (matching.length) {
          const success = Number(matching.some((x) => x.verdict === "OK"));
          if (mode === "CONTESTANT") {
            e.official++;
            e.officialWins += success;
          } else {
            e.practice++;
            e.practiceWins += success;
          }
        }
      }
      e.recent += recent;
      e.recentWins += recent * win;
      e.weight += weight;
      e.residual += weight * (0.8 * win + 0.2 * immediate - expected);
      evidence.set(t, e);
    }
  }
  const assessment = assessSkills(sorted, rating, now, filter);
  const v2ByTag = new Map(assessment.topics.map((t) => [t.tag, t]));
  const skills = [...evidence]
    .map(([tag, e]) => ({
      tag,
      ...e,
      score:
        e.weight < 3 ? null : Math.round((100 * e.residual) / (e.weight + 8)),
      v2: v2ByTag.get(tag) ?? null,
    }))
    .sort((a, b) => (a.score ?? Infinity) - (b.score ?? Infinity) || b.n - a.n);
  return {
    total: visible.length,
    zone,
    started,
    acceptedProblems: acceptedKeys.size,
    lifetimeFirst,
    lifetimeSolved,
    lifetimeAttempted: groups.size,
    acceptedDays,
    acceptStreak: streak(acceptedDays, now, zone),
    accepted,
    solved,
    attempted: attemptedKeys.size,
    first,
    tries,
    upsolved,
    rated: levels.length,
    median,
    base,
    activity,
    solving,
    solveLanguages,
    languages,
    verdicts,
    modes,
    difficulty,
    tags,
    monthly,
    streak: streak(activity, now, zone),
    solveStreak: streak(solving, now, zone),
    skills,
    assessment,
  };
}
import { modes } from "../src/modes.ts";
export { modes };
export function recommend(
  rows: Sub[],
  catalog: Problem[],
  rating: number | undefined,
  mode: (typeof modes)[number],
  now = Date.now() / 1000,
  options?: Options,
  exposure: string[] = [],
  feedback = 0,
) {
  const a = analyze(rows, rating, now);
  const attempts = group(
    [...new Map(rows.map((s) => [s.id, s])).values()].sort(
      (a, b) => a.creationTimeSeconds - b.creationTimeSeconds || a.id - b.id,
    ),
  );
  const recentProblems = [...attempts.values()].filter(
    (v) =>
      v[0].creationTimeSeconds >= now - 90 * 86400 &&
      v[0].problem.rating &&
      v.some((x) => x.verdict && x.verdict !== "TESTING"),
  );
  const levels = recentProblems
    .filter((list) => list.some((x) => x.verdict === "OK"))
    .map((v) => v[0].problem.rating!)
    .sort((a, b) => a - b);
  const demonstrated =
    levels.length >= 5 ? levels[Math.floor(levels.length * 0.65)] : a.base;
  const reference =
    rating == null ? demonstrated : rating * 0.7 + demonstrated * 0.3;
  const drift =
    recentProblems.length >= 10 && levels.length / recentProblems.length < 0.45
      ? -100
      : 0;
  const goal = options?.target
    ? Math.max(-100, Math.min(100, (options.target - reference) * 0.25))
    : 0;
  const customRange = Boolean(
    options && (options.min > 0 || options.max < 5000),
  );
  const rawTarget = Math.max(
    800,
    Math.round((reference + goal + drift + feedback * 120) / 100) * 100 +
      (mode === "Speed" ? -200 : mode === "Progression" ? 200 : 0),
  );
  const target = customRange
    ? Math.max(Math.max(800, options!.min), Math.min(options!.max, rawTarget))
    : rawTarget;
  const seen = new Set(exposure);
  const stats = new Map(a.skills.map((s) => [s.tag, s.score]));

  const pool = new Map(
    [...rows.map((s) => s.problem), ...catalog].map((p) => [key(p), p]),
  );
  const candidates = [];
  for (const [id, p] of pool) {
    if (
      !p.contestId ||
      p.contestId < 1 ||
      !/^[A-Za-z0-9]{1,10}$/.test(p.index) ||
      p.contestId >= 100000 ||
      p.tags.includes("*special")
    )
      continue;
    const history = attempts.get(id) ?? [];
    if (
      history.some((s) => !s.verdict || ["OK", "TESTING"].includes(s.verdict))
    )
      continue;
    if (
      options &&
      ((options.fresh && history.length) ||
        (options.topic && !p.tags.includes(options.topic)) ||
        (p.rating && (p.rating < options.min || p.rating > options.max)) ||
        (!p.rating && (options.min || options.max < 5000)))
    )
      continue;
    const official = history.some(
      (s) => s.author.participantType === "CONTESTANT",
    );
    if (
      (mode === "Upsolve" && !official) ||
      (mode === "Retry" && !history.length)
    )
      continue;
    const sortedTags = [...p.tags].sort(
      (x, y) => (stats.get(x) ?? 0) - (stats.get(y) ?? 0),
    );
    const tag = options?.topic ? options.topic : (sortedTags[0] ?? "mixed");
    const diversityTag = options?.topic
      ? (sortedTags.find((t) => t !== options.topic) ?? "")
      : tag;
    const adjustment = stats.get(tag);
    if (mode === "Weak topics" && (adjustment ?? 0) > -3) continue;
    if (mode === "Speed" && !p.tags.includes("implementation")) continue;
    const distance = p.rating ? Math.abs(p.rating - target) : 600;
    if (
      !customRange &&
      distance > 400 &&
      mode !== "Retry" &&
      mode !== "Upsolve"
    )
      continue;
    const recent = history.some((s) => s.creationTimeSeconds > now - 7 * 86400);
    const score =
      -(seen.has(p.contestId + "/" + p.index) ? 65 : 0) -
      (adjustment ?? 0) +
      (history.length ? 8 : 0) -
      (recent ? 15 : 0);
    const why = [
      p.rating ? "Target " + target : "Unrated",
      tag +
        (adjustment == null ? " · limited evidence" : " · index " + adjustment),
      history.length
        ? history.length +
          " previous attempts" +
          (official ? " including official" : "")
        : "New problem",
    ];
    candidates.push({
      p,
      tag: diversityTag,
      score,
      detail: why.slice(1).join(" / "),
      distance,
      history: history.length,
    });
  }
  const used = new Set<string>();
  const count = options
    ? Math.min(
        options.count,
        Math.max(1, Math.floor(options.minutes / (mode === "Speed" ? 10 : 20))),
      )
    : 8;
  const result = [];
  for (let i = 0; i < count && candidates.length; i++) {
    const staged =
      options && count >= 3 && ["Balanced", "Progression"].includes(mode);
    const delta = !staged
      ? 0
      : count === 3
        ? [-100, 0, 200][i]
        : Math.round(-1 + (3 * i) / (count - 1)) * 100;
    const role = !staged
      ? mode
      : delta < 0
        ? "Warm-up"
        : delta === 0
          ? "Consolidate"
          : delta === 100
            ? "Stretch"
            : "Challenge";
    const uncappedAim = Math.max(800, target + delta);
    const aim = customRange
      ? Math.max(
          Math.max(800, options!.min),
          Math.min(options!.max, uncappedAim),
        )
      : uncappedAim;
    let best = 0,
      top = -Infinity;
    for (const [j, c] of candidates.entries()) {
      const value =
        c.score -
        (c.p.rating ? Math.abs(c.p.rating - aim) : 600) / 10 -
        (c.tag && used.has(c.tag) ? 12 : 0);
      if (
        value > top ||
        (value === top && key(c.p) < key(candidates[best].p))
      ) {
        best = j;
        top = value;
      }
    }
    const [choice] = candidates.splice(best, 1);
    if (choice.tag) used.add(choice.tag);
    result.push({
      p: choice.p,
      role,
      aim,
      score: top,
      why: choice.detail,
      summary:
        "Target " +
        aim +
        " · " +
        (choice.history
          ? choice.history + " previous submissions"
          : "New to this profile"),
    });
  }
  return result;
}
export function forensic(rows: Sub[]) {
  const ordered = rows
    .slice()
    .sort(
      (a, b) => a.creationTimeSeconds - b.creationTimeSeconds || a.id - b.id,
    );
  const events = ordered.filter((s) =>
    ["CONTESTANT", "VIRTUAL"].includes(s.author.participantType),
  );
  const runs = new Map<string, Sub[]>();
  const virtualStarts: { key: string; start: number }[] = [];
  for (const s of events) {
    const start =
      s.relativeTimeSeconds != null && s.relativeTimeSeconds < 2147483647
        ? s.creationTimeSeconds - s.relativeTimeSeconds
        : undefined;
    let run = "CONTESTANT";
    if (s.author.participantType === "VIRTUAL") {
      if (start == null) {
        run = "VIRTUAL/undefined";
      } else {
        const match = virtualStarts.find(
          (v) => Math.abs(v.start - start) <= 120,
        );
        if (match) {
          run = match.key;
        } else {
          run = "VIRTUAL/" + start;
          virtualStarts.push({ key: run, start });
        }
      }
    }
    if (!runs.has(run)) runs.set(run, []);
    runs.get(run)!.push(s);
  }
  return [...runs.values()]
    .map((timeline) => {
      const mode = timeline[0].author.participantType;
      const verdicts: Counts = {};
      timeline.forEach((x) => inc(verdicts, x.verdict ?? "PENDING"));
      const problems = [...group(timeline).values()]
        .map((list) => {
          const ac = list.find((x) => x.verdict === "OK");
          const after = ordered.find(
            (s) =>
              s.author.participantType === "PRACTICE" &&
              key(s.problem) === key(list[0].problem) &&
              s.verdict === "OK" &&
              s.creationTimeSeconds > list.at(-1)!.creationTimeSeconds,
          );
          return {
            p: list[0].problem,
            failed: list
              .slice(0, ac ? list.indexOf(ac) : list.length)
              .filter((s) => s.verdict && s.verdict !== "TESTING").length,
            solved: !!ac,
            seconds:
              ac?.relativeTimeSeconds != null &&
              ac.relativeTimeSeconds < 2147483647
                ? ac.relativeTimeSeconds
                : undefined,
            upsolved: !ac && !!after,
          };
        })
        .sort((a, b) => (a.seconds ?? Infinity) - (b.seconds ?? Infinity));
      const accepted = problems.flatMap((p) =>
        p.seconds == null ? [] : [p.seconds],
      );
      const first = timeline.find(
        (s) =>
          s.relativeTimeSeconds != null && s.relativeTimeSeconds < 2147483647,
      );
      return {
        mode,
        timeline,
        problems,
        verdicts,
        accepted,
        start: first
          ? first.creationTimeSeconds - first.relativeTimeSeconds!
          : undefined,
        practice: ordered.filter(
          (s) => s.author.participantType === "PRACTICE",
        ),
      };
    })
    .filter((g) => g.timeline.length);
}
