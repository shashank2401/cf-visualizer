import { Clock, Zone } from "./Account";
import { calendar, shift } from "./calendar";
import {
  lazy,
  Suspense,
  useState,
  useContext,
  useSyncExternalStore,
} from "react";
import {
  Activity,
  BookOpen,
  ChartPie,
  GitCompareArrows,
  Layers,
  Target,
  Trophy,
} from "lucide-react";
import type { peers } from "../server/peers";
import type { Overview, Status } from "../server/api";
import type { Problem, Sub, Rating } from "../server/cf";
import type { forensic } from "../server/analytics";
import { useData, num, useProfile } from "./data";
const Charts = lazy(() => import("./Charts"));
const Training = lazy(() => import("./Training"));
const tabs = [
  ["overview", Activity],
  ["skills", ChartPie],
  ["contests", Trophy],
  ["practice", Target],
  ["revision", BookOpen],
  ["submissions", Layers],
  ["compare", GitCompareArrows],
] as const;
function subscribe(update: () => void) {
  window.addEventListener("popstate", update);
  return () => window.removeEventListener("popstate", update);
}
export default function Dashboard({
  h,
  status,
}: {
  h: string;
  status: Status;
}) {
  const parts = useSyncExternalStore(subscribe, () => location.pathname).split(
    "/",
  );
  const duel = parts[1] === "compare";
  const tab = duel
    ? "compare"
    : (tabs.find(([name]) => name === parts[3])?.[0] ?? "overview");
  const other = duel ? parts[3] : parts[4];
  const [zone, setZone] = useState(useContext(Clock));
  const [until, setUntil] = useState("");
  const [since, setSince] = useState("");
  const [min, setMin] = useState("");
  const filter = ["overview", "skills", "submissions"].includes(tab);
  const params = new URLSearchParams({ since, min, zone, until });
  if (!until) params.delete("until");
  if (!since) params.delete("since");
  if (!min) params.delete("min");
  const version = [status.state, status.progress, status.updated].join("/");
  const { data, error } = useData<Overview>(
    h + "/overview?" + (filter ? params : new URLSearchParams({ zone })),
    version,
  );
  return (
    <Clock.Provider value={zone}>
      <nav>
        {tabs.map(([name, Icon]) => (
          <a
            onClick={(event) => {
              if (
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              )
                return;
              event.preventDefault();
              history.pushState(null, "", event.currentTarget.href);
              window.dispatchEvent(new PopStateEvent("popstate"));
            }}
            ref={(el) => {
              if (el && tab === name && el.parentElement)
                el.parentElement.scrollLeft =
                  el.offsetLeft - el.parentElement.offsetWidth / 2;
            }}
            aria-current={tab === name ? "page" : undefined}
            key={name}
            href={"/u/" + h + "/" + name}
          >
            <Icon size={16} />
            {name}
          </a>
        ))}
      </nav>
      <div className="title">
        <h2>{tab}</h2>
        <div className="filters">
          <Zone
            value={zone}
            set={(z) => {
              setZone(z);
              localStorage.setItem("cf-zone", z);
            }}
          />
          {filter && (
            <>
              <label>
                From{" "}
                <input
                  type="date"
                  value={since}
                  onChange={(e) => setSince(e.target.value)}
                />
              </label>
              <label>
                To{" "}
                <input
                  type="date"
                  min={since}
                  value={until}
                  onChange={(e) => setUntil(e.target.value)}
                />
              </label>
              <select
                aria-label="Minimum difficulty"
                value={min}
                onChange={(e) => setMin(e.target.value)}
              >
                <option value="">All difficulties</option>
                {Array.from({ length: 15 }, (_, i) => 800 + i * 200).map(
                  (n) => (
                    <option key={n} value={n}>
                      {n}+
                    </option>
                  ),
                )}
              </select>
              {(since || until || min) && (
                <button
                  onClick={() => {
                    setSince("");
                    setUntil("");
                    setMin("");
                  }}
                >
                  Clear
                </button>
              )}
            </>
          )}
        </div>
      </div>
      <div className="coverage">
        <b>
          Public API ·{" "}
          {status.state === "complete" ? "history synced" : status.state}
        </b>{" "}
        Codeforces may show additional activity. Restricted or unavailable
        submissions can change counts and streaks.
      </div>
      {filter && (min || since || until) && (
        <p>
          Inclusive dates in {zone}. First attempts and new solves use the
          earliest public record across all dates. Ratings remain all-time.
        </p>
      )}
      <Suspense fallback={<div className="skeleton" />}>
        {!data ? (
          <Wait error={error} />
        ) : tab === "skills" ? (
          <Skills a={data.stats} h={h} />
        ) : tab === "contests" ? (
          <Contests d={data} h={h} version={version} />
        ) : tab === "submissions" ? (
          <History
            stats={data.stats}
            key={String(params)}
            prefix={h + "/submissions?" + params}
            version={version}
          />
        ) : tab === "compare" ? (
          <Compare h={h} other={other ?? ""} d={data} />
        ) : tab === "practice" || tab === "revision" ? (
          <Training
            h={h}
            revision={tab === "revision"}
            version={version}
            ready={status.state === "complete"}
          />
        ) : (
          <Summary d={data} until={until} h={h} />
        )}
      </Suspense>
    </Clock.Provider>
  );
}
export function Wait({ error }: { error: Error | null }) {
  return error ? (
    <p role="alert">
      {error.message} <button onClick={() => location.reload()}>Retry</button>
    </p>
  ) : (
    <div className="skeleton">Loading…</div>
  );
}
export function Link({ p }: { p: Problem }) {
  const label =
    (p.contestId ?? p.problemsetName ?? "") + p.index + " · " + p.name;
  return p.contestId ? (
    <a
      className="accent"
      target="_blank"
      rel="noopener noreferrer"
      href={
        "https://codeforces.com/" +
        (p.contestId >= 100000 ? "gym/" : "contest/") +
        p.contestId +
        "/problem/" +
        encodeURIComponent(p.index)
      }
    >
      {label}
    </a>
  ) : (
    <span>{label}</span>
  );
}
function Bars({
  title,
  values,
}: {
  title: string;
  values: Record<string, number>;
}) {
  const list = Object.entries(values).sort((a, b) => b[1] - a[1]);
  return (
    <article>
      <h3>{title}</h3>
      <div className="bars">
        {!list.length && "No observations"}
        {list.map(([k, n]) => (
          <div key={k}>
            <span>{k}</span>
            <meter value={n} max={list[0][1]} aria-label={k} />
            <b>{num(n)}</b>
          </div>
        ))}
      </div>
    </article>
  );
}
function Summary({ d, until, h }: { d: Overview; until: string; h: string }) {
  const a = d.stats,
    i = d.status.info,
    r = d.ratings;
  const ranks = r.map((x) => x.rank);
  const months = Object.entries(a.monthly).sort().reverse();
  const date = calendar(a.zone);
  const end = until || date(Date.now() / 1000);
  const days = Array.from({ length: 364 }, (_, i) => shift(end, i - 363));
  const weak = a.skills.find((t) => t.score != null && t.score <= -3);
  const latest = r.at(-1);
  return (
    <>
      <div className="metrics">
        {[
          [
            "Current rating",
            i?.rating ?? "Unrated",
            "Peak " + (i?.maxRating ?? "—") + " · " + (i?.maxRank ?? "—"),
          ],
          [
            "Unique solves",
            num(a.solved),
            num(a.rated) + " rated · " + num(a.solved - a.rated) + " unrated",
          ],
          ["Submissions", num(a.total), num(a.accepted) + " accepted"],
          [
            "First try · lifetime",
            a.lifetimeAttempted
              ? Math.round((100 * a.lifetimeFirst) / a.lifetimeAttempted) + "%"
              : "—",
            num(a.lifetimeFirst) +
              " of " +
              num(a.lifetimeAttempted) +
              " attempted",
          ],
          [
            "Latest rating change",
            latest
              ? (latest.newRating > latest.oldRating ? "+" : "") +
                (latest.newRating - latest.oldRating)
              : "—",
            r.length + " rated contests",
          ],
        ].map(([label, value, note]) => (
          <article key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
            <small>{note}</small>
          </article>
        ))}
      </div>
      <div className="insight">
        <div>
          <div className="eyebrow">NEXT PRACTICE</div>
          <h3>{weak ? "Revisit " + weak.tag : "Build a balanced session"}</h3>
          <span>
            {weak
              ? weak.n -
                weak.wins +
                " of " +
                weak.n +
                " rated attempts unresolved · below the difficulty reference."
              : a.median
                ? "Median new solve " +
                  a.median +
                  ". Use recent results and your time budget to choose a range."
                : "Limited rated evidence. Begin with a short exploratory set."}
          </span>
        </div>
        <a
          className="primary action"
          href={
            "/u/" +
            h +
            "/practice" +
            (weak ? "?topic=" + encodeURIComponent(weak.tag) : "")
          }
        >
          Plan session →
        </a>
      </div>
      <p>
        Selected history · {a.attempted} distinct attempted ·{" "}
        {a.acceptedProblems} accepted · {a.solved} newly solved · {a.first}{" "}
        first-try successes among {a.started} first attempts. Lifetime ·{" "}
        {a.lifetimeSolved} unique solves.
      </p>
      <Charts d={d} />
      <article>
        <h3>
          Submission activity{" "}
          <small>
            52 weeks ending {end} · {a.zone}
          </small>
        </h3>
        <div className="scroll">
          <div className="heat">
            {days.map((day) => {
              const n = a.activity[day] ?? 0;
              return (
                <div
                  key={day}
                  title={
                    day +
                    " · " +
                    n +
                    " submissions · " +
                    (a.solving[day] ?? 0) +
                    " first solves"
                  }
                  data-level={
                    n === 0 ? 0 : n < 3 ? 1 : n < 6 ? 2 : n < 10 ? 3 : 4
                  }
                />
              );
            })}
          </div>
        </div>
        <p>
          {Object.keys(a.activity).length} active dates in selection. Days are
          inclusive. Pending today preserves yesterday’s run until local
          midnight.
        </p>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Streak · {a.zone}</th>
                <th>Current</th>
                <th>Current dates</th>
                <th>Best</th>
                <th>Best dates</th>
              </tr>
            </thead>
            <tbody>
              {[
                ["Activity · any submission", a.streak],
                ["Acceptance · any OK", a.acceptStreak],
                ["New problem · first OK", a.solveStreak],
              ].map((pair) => {
                const label = String(pair[0]),
                  s = pair[1] as typeof a.streak;
                return (
                  <tr key={label}>
                    <td>{label}</td>
                    <td>
                      {s.current} · {s.state}
                    </td>
                    <td>{s.current ? s.start + " → " + s.end : "—"}</td>
                    <td>{s.longest} days</td>
                    <td>{s.longest ? s.bestStart + " → " + s.bestEnd : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </article>
      <div className="columns">
        <Bars title="Topics · unique solves" values={a.tags} />
        <Bars title="Languages · submissions" values={a.languages} />
        <Bars title="Languages · first solves" values={a.solveLanguages} />
        <Bars title="Verdicts" values={a.verdicts} />
        <Bars title="Participation · submissions" values={a.modes} />
        <article>
          <h3>Recent rating changes</h3>
          {!r.length && <p>No rated contests.</p>}
          {r
            .slice(-5)
            .reverse()
            .map((c) => (
              <p key={c.contestId}>
                {date(c.ratingUpdateTimeSeconds)} · {c.contestName} ·{" "}
                <b>
                  {c.newRating - c.oldRating > 0 ? "+" : ""}
                  {c.newRating - c.oldRating}
                </b>
              </p>
            ))}
        </article>
        <article>
          <h3>Contest record</h3>
          <p>
            {r.length} rated contests · {a.upsolved} practice solves after
            official misses
          </p>
          {r.length > 0 && (
            <>
              <p>
                Best rank #{Math.min(...ranks)} · Worst #{Math.max(...ranks)}
              </p>
              <p>First · {r[0].contestName}</p>
              <p>Latest · {r.at(-1)?.contestName}</p>
            </>
          )}
          <p>
            {a.solved ? (a.tries / a.solved).toFixed(2) : "—"} attempts per
            solve through first acceptance
          </p>
        </article>
        <article>
          <h3>Monthly first solves</h3>
          <div className="scroll limited">
            <table>
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Solved</th>
                  <th>Mean rated difficulty</th>
                </tr>
              </thead>
              <tbody>
                {months.map(([m, v]) => (
                  <tr key={m}>
                    <td>{m}</td>
                    <td>{v.count}</td>
                    <td>{v.rated ? Math.round(v.sum / v.rated) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      </div>
    </>
  );
}
function Skills({ a, h }: { a: Overview["stats"]; h: string }) {
  const [search, filter] = useState(""),
    [order, sort] = useState("Index");
  const list = a.skills.filter((s) => s.tag.includes(search.toLowerCase()));
  if (order === "Exposure") list.sort((x, y) => y.n - x.n);
  if (order === "Unresolved") list.sort((x, y) => y.n - y.wins - x.n + x.wins);
  return (
    <article>
      <h3>Difficulty-adjusted evidence</h3>
      <p>
        Baseline {a.base} · The index compares outcomes to an expected result at
        each difficulty. Low evidence means fewer than three weighted
        observations. Choose a topic to inspect it.
      </p>
      <details>
        <summary>Read the model</summary>
        <p>
          A first-try solve earns 1, a later solve 0.8. We subtract a difficulty
          reference, split each observation across tags, discount older attempts
          and add eight neutral observations. Results reflect selected attempts
          and unknown editorial use. Scores are index points, not probabilities.
        </p>
      </details>
      <div className="filters">
        <input
          aria-label="Find topic"
          placeholder="Filter topics"
          value={search}
          onChange={(e) => filter(e.target.value)}
        />
        <select
          aria-label="Sort topics"
          value={order}
          onChange={(e) => sort(e.target.value)}
        >
          <option>Index</option>
          <option>Exposure</option>
          <option>Unresolved</option>
        </select>
      </div>
      {!list.length && <p>No matching rated evidence.</p>}
      {list.map((t) => {
        const level =
          t.score == null
            ? "Low evidence"
            : t.score <= -3
              ? "Below reference"
              : t.score >= 3
                ? "Above reference"
                : "Near reference";
        const old = t.n - t.recent;
        return (
          <details className="topic" key={t.tag}>
            <summary>
              <b>{t.tag}</b>
              <span className={level === "Below reference" ? "loss" : "accent"}>
                {level}
              </span>
              <span>{t.score ?? "—"} pts</span>
              <span>
                {t.wins} / {t.n} solved
              </span>
              <meter aria-label={t.tag + " solved"} max={t.n} value={t.wins} />
            </summary>
            <p>
              Weighted observations {t.weight.toFixed(1)} · First try {t.first}{" "}
              · Mean difficulty attempted {Math.round(t.sum / t.n)} / solved{" "}
              {t.wins ? Math.round(t.winSum / t.wins) : "—"}
            </p>
            <p>
              Official {t.officialWins}/{t.official} · Practice {t.practiceWins}
              /{t.practice} · First seen last 90 days {t.recentWins}/{t.recent}{" "}
              · Earlier {t.wins - t.recentWins}/{old}
            </p>
            <div className="filters">
              {Object.entries(t.bands).map(([k, v]) => (
                <span className="chip" key={k}>
                  {k}–{+k + 399} · {v.wins}/{v.n} solved
                </span>
              ))}
            </div>
            <a
              className="accent"
              href={"/u/" + h + "/practice?topic=" + encodeURIComponent(t.tag)}
            >
              {t.score == null ? "Explore" : "Practice"} {t.tag} →
            </a>
          </details>
        );
      })}
    </article>
  );
}
function Rows({ rows }: { rows: Sub[] }) {
  const zone = useContext(Clock);
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {[
              "Submitted · " + zone,
              "Problem",
              "Difficulty",
              "Verdict",
              "Language",
              "Mode",
            ].map((x) => (
              <th key={x}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id}>
              <td>
                {new Date(s.creationTimeSeconds * 1000).toLocaleString(
                  "sv-SE",
                  { timeZone: zone },
                )}
              </td>
              <td>
                <Link p={s.problem} />
              </td>
              <td>{s.problem.rating ?? "—"}</td>
              <td className={s.verdict === "OK" ? "accent" : ""}>
                {s.verdict ?? "Pending"}
              </td>
              <td>{s.programmingLanguage}</td>
              <td>{s.author.participantType}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function History({
  prefix,
  version,
  stats,
}: {
  prefix: string;
  version: string;
  stats: Overview["stats"];
}) {
  const [extra, change] = useState<Record<string, string>>({});
  const [q, search] = useState(""),
    [page, set] = useState(1);
  const { data, error } = useData<{ rows: Sub[]; more: boolean }>(
    prefix +
      "&" +
      new URLSearchParams(extra) +
      "&page=" +
      page +
      "&q=" +
      encodeURIComponent(q),
    version,
  );
  return (
    <article>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          search(String(new FormData(e.currentTarget).get("q")));
          set(1);
        }}
      >
        <input
          name="q"
          aria-label="Search submissions"
          placeholder="Problem, tag, language or verdict"
          maxLength={80}
        />
        {Object.entries({
          verdict: stats.verdicts,
          language: stats.languages,
          mode: stats.modes,
        }).map(([k, v]) => (
          <select
            key={k}
            aria-label={k}
            value={extra[k] ?? ""}
            onChange={(e) => {
              change({ ...extra, [k]: e.target.value });
              set(1);
            }}
          >
            <option value="">All · {k}</option>
            {Object.keys(v)
              .sort()
              .map((x) => (
                <option key={x}>{x}</option>
              ))}
          </select>
        ))}
        <button>Search</button>
      </form>
      {!data ? (
        <Wait error={error} />
      ) : data.rows.length ? (
        <Rows rows={data.rows} />
      ) : (
        <p>No matching submissions.</p>
      )}
      <button disabled={page === 1} onClick={() => set(page - 1)}>
        Previous
      </button>{" "}
      {page}{" "}
      <button disabled={!data?.more} onClick={() => set(page + 1)}>
        Next
      </button>
    </article>
  );
}
function Contests({
  d,
  h,
  version,
}: {
  d: Overview;
  h: string;
  version: string;
}) {
  const zone = useContext(Clock);
  const date = calendar(zone);
  const [term, find] = useState(""),
    [mode, filter] = useState("");
  const [focus, highlight] = useState<number>();
  const ratings = new Map(d.ratings.map((r) => [r.contestId, r]));
  const ids = [...new Set([...ratings.keys()].reverse().concat(d.events))];
  const matching = ids.filter(
    (i) =>
      (!mode || d.contestStats?.[i]?.modes.includes(mode)) &&
      (i + " " + (ratings.get(i)?.contestName ?? ""))
        .toLowerCase()
        .includes(term.toLowerCase()),
  );
  const [chosen, select] = useState<number>();
  const id = matching.find((i) => i === chosen) ?? matching[0];
  const { data, error } = useData<ReturnType<typeof forensic>>(
    h + "/contest/" + id,
    version,
    !!id,
  );
  if (!ids.length) return <article>No contest history available.</article>;
  const r = ratings.get(id);
  return (
    <article>
      <div className="filters">
        <input
          placeholder="Find contest by name or ID"
          aria-label="Find contest"
          value={term}
          onChange={(e) => find(e.target.value)}
        />
        <select
          aria-label="Participation"
          value={mode}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">All modes</option>
          <option>CONTESTANT</option>
          <option>VIRTUAL</option>
        </select>
        <select
          aria-label="Contest"
          value={id ?? ""}
          onChange={(e) => select(+e.target.value)}
        >
          {matching.map((i) => (
            <option key={i} value={i}>
              {ratings.get(i)?.contestName ?? "Contest " + i} ·{" "}
              {d.contestStats?.[i]?.solved ?? 0} solved{" "}
              {ratings.has(i) ? " · #" + ratings.get(i)?.rank : ""}
            </option>
          ))}
        </select>
      </div>
      {!matching.length ? (
        <p>No matching contests.</p>
      ) : (
        <details>
          <summary>
            Compare recent participation · {matching.length} contests
          </summary>
          <div className="scroll limited">
            <table>
              <thead>
                <tr>
                  {[
                    "Contest",
                    "Participation",
                    "First AC",
                    "Accepted / sent",
                    "Solved",
                    "Rating Δ",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matching.map((i) => {
                  const s = d.contestStats?.[i],
                    c = ratings.get(i);
                  return (
                    <tr key={i}>
                      <td>
                        <button onClick={() => select(i)}>
                          {c?.contestName ?? i}
                        </button>
                      </td>
                      <td>{s?.modes.join(" · ") || "Unknown"}</td>
                      <td>
                        {s?.first != null
                          ? Math.floor(s.first / 60) + " min"
                          : "—"}
                      </td>
                      <td>{s ? s.ok + " / " + s.total : "—"}</td>
                      <td>{s?.solved ?? "—"}</td>
                      <td>{c ? c.newRating - c.oldRating : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {r && (
        <p>
          Rating update {date(r.ratingUpdateTimeSeconds)} · {r.oldRating} →{" "}
          {r.newRating} ({r.newRating - r.oldRating}) · Rank #{r.rank}
        </p>
      )}
      {!id ? null : !data ? (
        <Wait error={error} />
      ) : !data.length ? (
        "No contest submissions found."
      ) : (
        data.map((g, idx) => (
          <section key={idx}>
            <div className="coverage">
              Observed problems only. Missing problems have unknown
              participation. Virtual runs use inferred starts where possible.
            </div>
            <h3>
              {g.mode} · {g.timeline.length} submissions
            </h3>
            <p>
              {Object.entries(g.verdicts)
                .map(([v, n]) => v + " × " + n)
                .join(" · ")}
            </p>
            <p>
              {g.start
                ? "Start inferred from relative times · " +
                  new Date(g.start * 1000).toLocaleString("sv-SE", {
                    timeZone: zone,
                  })
                : "Start unknown"}{" "}
              ·{" "}
              {g.accepted.length
                ? "First AC +" + Math.floor(g.accepted[0] / 60) + " min"
                : "No timed acceptance"}
            </p>
            <div className="timeline">
              {g.timeline.map((x) => (
                <button
                  key={x.id}
                  onClick={() => highlight(x.id)}
                  aria-pressed={focus === x.id}
                  className={x.verdict === "OK" ? "hit" : ""}
                >
                  {x.problem.index} ·{" "}
                  {x.relativeTimeSeconds != null &&
                  x.relativeTimeSeconds < 2147483647
                    ? "+" + Math.floor(x.relativeTimeSeconds / 60) + "m"
                    : "—"}{" "}
                  · {x.verdict ?? "Pending"}
                </button>
              ))}
            </div>
            {g.timeline
              .filter((s) => s.id === focus)
              .map((x) => (
                <p key={x.id}>
                  <Link p={x.problem} /> · {x.programmingLanguage} · {x.verdict}
                </p>
              ))}
            {g.verdicts.OK === g.timeline.length && (
              <p>Every observed submission in this run was accepted.</p>
            )}
            {g.accepted.length > 1 && (
              <p>
                Intervals between consecutive first acceptances ·{" "}
                {g.accepted
                  .slice(1)
                  .map((t, i) => Math.round((t - g.accepted[i]) / 60) + " min")
                  .join(" / ")}
                . These measure submission gaps, not thinking time.
              </p>
            )}
            {g.problems.map((x) => (
              <p key={x.p.index}>
                <Link p={x.p} /> · {x.p.rating ?? "Unrated"} · {x.failed} failed
                ·{" "}
                {x.seconds != null
                  ? "First AC at +" + Math.floor(x.seconds / 60) + " min"
                  : x.solved
                    ? "Accepted · time unknown"
                    : x.upsolved
                      ? "Later solved in practice"
                      : "No contest AC"}
              </p>
            ))}
            <details>
              <summary>Reveal problem tags</summary>
              {g.problems.map((x) => (
                <p key={x.p.index}>
                  {x.p.index} · {x.p.tags.join(", ")}
                </p>
              ))}
            </details>
            <Rows rows={g.timeline} />
            {g.practice.length > 0 && (
              <details>
                <summary>Practice submissions ({g.practice.length})</summary>
                <Rows rows={g.practice} />
              </details>
            )}
            {g.problems.some((p) => !p.solved && !p.upsolved) && (
              <a className="accent" href={"/u/" + h + "/practice?mode=Upsolve"}>
                Build an upsolve session →
              </a>
            )}
          </section>
        ))
      )}
    </article>
  );
}
function Compare({ h, other, d }: { h: string; other: string; d: Overview }) {
  const valid = /^[\w.-]{1,24}$/.test(other) && /[a-z0-9]/i.test(other);
  const { data: s, error } = useProfile(valid ? other : "");
  const result = useData<Overview>(
    other + "/overview?" + new URLSearchParams({ zone: d.stats.zone }),
    s?.updated ?? "",
    valid && s?.state === "complete",
  );
  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          location.href =
            "/compare/" + h + "/" + new FormData(e.currentTarget).get("peer");
        }}
      >
        <input
          aria-label="Peer handle"
          name="peer"
          defaultValue={other}
          required
          pattern="[a-zA-Z0-9_.\-]{1,24}"
          placeholder="Second handle"
        />
        <button className="primary">Compare profiles</button>
      </form>
      {!valid && <Peers h={h} d={d} />}
      {valid &&
        (s?.error ? (
          <p>{s.error}</p>
        ) : result.data ? (
          <Duel a={d} b={result.data} />
        ) : error || result.error ? (
          <Wait error={error ?? result.error} />
        ) : (
          <p>
            Loading {other} · {s?.progress ?? 0} submissions
          </p>
        ))}
    </>
  );
}
function Duel({ a, b }: { a: Overview; b: Overview }) {
  const labels = [a, b].map((d) => d.status.info?.handle);
  const ratings = new Map(b.ratings.map((r) => [r.contestId, r]));
  const common = a.ratings.filter((r) => ratings.has(r.contestId)).reverse();
  const win = (r: Rating) => Math.sign(ratings.get(r.contestId)!.rank - r.rank);
  const rows = [
    ["Rating", a.status.info?.rating ?? "—", b.status.info?.rating ?? "—"],
    ["Solved", a.stats.solved, b.stats.solved],
    ["First-try solves", a.stats.first, b.stats.first],
    ["Best activity run", a.stats.streak.longest, b.stats.streak.longest],
    ["Practice after misses", a.stats.upsolved, b.stats.upsolved],
    [
      "Active days",
      Object.keys(a.stats.activity).length,
      Object.keys(b.stats.activity).length,
    ],
    ...(["difficulty", "tags"] as const).flatMap((k) =>
      [
        ...new Set([...Object.keys(a.stats[k]), ...Object.keys(b.stats[k])]),
      ].map((x) => [x, a.stats[k][x] ?? 0, b.stats[k][x] ?? 0]),
    ),
  ];
  return (
    <>
      <p className="coverage">
        Lifetime public history · {a.stats.zone}. Last successful sync{" "}
        {[a, b]
          .map(
            (v, i) =>
              labels[i] +
              " " +
              (v.status.updated
                ? calendar(a.stats.zone)(Date.parse(v.status.updated) / 1000)
                : "pending"),
          )
          .join(" · ")}
      </p>
      <Charts d={a} peer={b} />
      <div className="columns">
        <article>
          <h3>Unique solves by difficulty and tag</h3>
          <div className="scroll limited">
            <table>
              <thead>
                <tr>
                  <th>Metric</th>
                  <th>{labels[0]}</th>
                  <th>{labels[1]}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r[0]}>
                    {r.map((v, i) => (
                      <td key={i}>{v}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
        <article>
          <h3>{common.length} shared rated contests</h3>
          <p>
            {labels[0]} wins {common.filter((r) => win(r) > 0).length} ·{" "}
            {labels[1]} wins {common.filter((r) => win(r) < 0).length} · Draws{" "}
            {common.filter((r) => !win(r)).length}
          </p>
          <div className="limited scroll">
            {common.map((r) => (
              <p key={r.contestId}>
                {r.contestName} · #{r.rank} vs #{ratings.get(r.contestId)?.rank}
              </p>
            ))}
          </div>
        </article>
      </div>
    </>
  );
}
function Peers({ h, d }: { h: string; d: Overview }) {
  const { data, error } = useData<Awaited<ReturnType<typeof peers>>>(
    h + "/peers?" + new URLSearchParams({ zone: d.stats.zone }),
    d.status.updated ?? "",
  );
  if (!data) return <Wait error={error} />;
  const m = data.means;
  return (
    <article>
      <h3>Similar ratings · {data.size} peers</h3>
      <p>
        Up to 20 most recently synchronized complete profiles within 150 rating
        points, excluding this handle. A local convenience sample, with no
        global percentiles. Lifetime activity uses {d.stats.zone}.
      </p>
      {!m ? (
        <p>
          Insufficient data. At least three other profiles and a rated, complete
          profile are needed.
        </p>
      ) : (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Metric</th>
                <th>{h}</th>
                <th>Peer mean</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Solved</td>
                <td>{d.stats.solved}</td>
                <td>{m.solved}</td>
              </tr>
              <tr>
                <td>Active days</td>
                <td>{Object.keys(d.stats.activity).length}</td>
                <td>{m.days}</td>
              </tr>
              {Object.entries(m.tags).map(([t, n]) => (
                <tr key={t}>
                  <td>{t} solves</td>
                  <td>{d.stats.tags[t] ?? 0}</td>
                  <td>{n}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}
