import { key, type Sub, type Problem } from "./cf.ts";
export const day = (seconds: number) =>
  new Date(seconds * 1000).toISOString().slice(0, 10);
type Counts = Record<string, number>;
function inc(c: Counts, k: string) {
  c[k] = (c[k] ?? 0) + 1;
}
export function streak(counts: Counts, now: number) {
  let longest = 0,
    run = 0,
    last = -Infinity;
  for (const date of Object.keys(counts).sort()) {
    const d = Date.parse(date);
    run = d - last === 86400000 ? run + 1 : 1;
    longest = Math.max(longest, run);
    last = d;
  }
  return { longest, current: last === Date.parse(day(now)) ? run : 0 };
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
export function analyze(rows: Sub[], rating?: number, now = Date.now() / 1000) {
  const sorted = [...new Map(rows.map((s) => [s.id, s])).values()].sort(
    (a, b) => a.creationTimeSeconds - b.creationTimeSeconds || a.id - b.id,
  );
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
  for (const s of sorted) {
    inc(activity, day(s.creationTimeSeconds));
    inc(languages, s.programmingLanguage);
    inc(verdicts, s.verdict ?? "PENDING");
    inc(modes, s.author.participantType);
    if (s.verdict === "OK") accepted++;
  }
  const levels: number[] = [];
  const groups = group(sorted);
  for (const list of groups.values()) {
    const index = list.findIndex((s) => s.verdict === "OK");
    if (index < 0) continue;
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
      recent: number;
      recentWins: number;
      weight: number;
      residual: number;
    }
  >();
  for (const list of groups.values()) {
    const s = list[0],
      p = s.problem;
    if (!p.rating || !list.some((x) => x.verdict && x.verdict !== "TESTING"))
      continue;
    const win = Number(list.some((x) => x.verdict === "OK"));
    const immediate = Number(s.verdict === "OK");
    const recent = Number(s.creationTimeSeconds >= now - 90 * 86400);
    const expected = 1 / (1 + 10 ** ((p.rating - base) / 600));
    const weight = (recent ? 1 : 0.65) / p.tags.length;
    for (const t of p.tags) {
      const e = evidence.get(t) ?? {
        n: 0,
        wins: 0,
        first: 0,
        official: 0,
        recent: 0,
        recentWins: 0,
        weight: 0,
        residual: 0,
      };
      e.n++;
      e.wins += win;
      e.first += immediate;
      e.official += Number(s.author.participantType === "CONTESTANT");
      e.recent += recent;
      e.recentWins += recent * win;
      e.weight += weight;
      e.residual += weight * (0.8 * win + 0.2 * immediate - expected);
      evidence.set(t, e);
    }
  }
  const skills = [...evidence]
    .map(([tag, e]) => ({
      tag,
      ...e,
      score:
        e.weight < 3 ? null : Math.round((100 * e.residual) / (e.weight + 8)),
    }))
    .sort((a, b) => (a.score ?? Infinity) - (b.score ?? Infinity) || b.n - a.n);
  return {
    total: sorted.length,
    accepted,
    solved,
    attempted: groups.size,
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
    streak: streak(activity, now),
    solveStreak: streak(solving, now),
    skills,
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
) {
  const a = analyze(rows, rating, now);
  const target = Math.max(
    800,
    Math.round((a.base + (a.median ?? a.base)) / 2 / 100) * 100 +
      (mode === "Speed" ? -200 : mode === "Progression" ? 200 : 0),
  );
  const stats = new Map(a.skills.map((s) => [s.tag, s.score]));
  const attempts = group(rows);
  const pool = new Map(
    [...rows.map((s) => s.problem), ...catalog].map((p) => [key(p), p]),
  );
  const candidates = [];
  for (const [id, p] of pool) {
    if (!p.contestId || p.contestId >= 100000 || p.tags.includes("*special"))
      continue;
    const history = attempts.get(id) ?? [];
    if (
      history.some((s) => !s.verdict || ["OK", "TESTING"].includes(s.verdict))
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
    const tag =
      [...p.tags].sort(
        (x, y) => (stats.get(x) ?? 0) - (stats.get(y) ?? 0),
      )[0] ?? "mixed";
    const adjustment = stats.get(tag);
    if (mode === "Weak topics" && (adjustment ?? 0) >= 0) continue;
    if (mode === "Speed" && !p.tags.includes("implementation")) continue;
    const distance = p.rating ? Math.abs(p.rating - target) : 600;
    if (distance > 400 && mode !== "Retry" && mode !== "Upsolve") continue;
    const recent = history.some((s) => s.creationTimeSeconds > now - 7 * 86400);
    const score =
      -distance / 10 -
      (adjustment ?? -3) +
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
    candidates.push({ p, tag, score, why: why.join(" / ") });
  }
  candidates.sort(
    (a, b) => b.score - a.score || key(a.p).localeCompare(key(b.p)),
  );
  const used = new Set<string>();
  const unique = candidates
    .filter((c) => {
      if (used.has(c.tag)) return false;
      used.add(c.tag);
      return true;
    })
    .slice(0, 4);
  return [...unique, ...candidates.filter((c) => !unique.includes(c))].slice(
    0,
    8,
  );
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
  return ["CONTESTANT", "VIRTUAL"]
    .map((mode) => {
      const timeline = events.filter((s) => s.author.participantType === mode);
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
            seconds: ac?.relativeTimeSeconds,
            upsolved: !ac && !!after,
          };
        })
        .sort((a, b) => (a.seconds ?? Infinity) - (b.seconds ?? Infinity));
      return { mode, timeline, problems, verdicts };
    })
    .filter((g) => g.timeline.length);
}
