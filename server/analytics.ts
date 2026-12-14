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
import {
  modes,
  recommendV2,
  type PracticeMode,
  type RecommendationDiagnostics,
  type RecommendationItemV2,
  type RecommendInputsV2,
  type RecommendResultV2,
} from "./recommend.ts";
export {
  modes,
  recommendV2,
  type PracticeMode,
  type RecommendationDiagnostics,
  type RecommendationItemV2,
  type RecommendInputsV2,
  type RecommendResultV2,
};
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
  return recommendV2(rows, catalog, rating, mode, now, {
    options,
    exposure,
    feedback,
  }).items;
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
