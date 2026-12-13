import { lazy, Suspense, useState, useSyncExternalStore } from "react";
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
import { useData, num, date, useProfile } from "./data";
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
  const [since, setSince] = useState("");
  const [min, setMin] = useState("");
  const filter = ["overview", "skills", "submissions"].includes(tab);
  const params = new URLSearchParams({ since, min });
  if (!since) params.delete("since");
  if (!min) params.delete("min");
  const version = [status.state, status.progress, status.updated].join("/");
  const { data, error } = useData<Overview>(
    h + "/overview?" + (filter ? params : ""),
    version,
  );
  return (
    <>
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
        {filter && (
          <div className="filters">
            <label>
              From{" "}
              <input
                type="date"
                value={since}
                onChange={(e) => setSince(e.target.value)}
              />
            </label>
            <select
              aria-label="Minimum difficulty"
              value={min}
              onChange={(e) => setMin(e.target.value)}
            >
              <option value="">All difficulties</option>
              {Array.from({ length: 15 }, (_, i) => 800 + i * 200).map((n) => (
                <option key={n} value={n}>
                  {n}+
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {filter && (min || since) && (
        <p>
          Problem statistics use only matching submissions. Ratings and contests
          remain all-time.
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
          <Summary d={data} />
        )}
      </Suspense>
    </>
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
function Summary({ d }: { d: Overview }) {
  const a = d.stats,
    i = d.status.info,
    r = d.ratings;
  const ranks = r.map((x) => x.rank);
  const months = Object.entries(a.monthly).sort().reverse();
  const today = Math.floor(Date.now() / 86400000);
  const days = Array.from({ length: 364 }, (_, j) =>
    date((today - 363 + j) * 86400),
  );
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
            "First try",
            a.attempted ? Math.round((100 * a.first) / a.attempted) + "%" : "—",
            num(a.first) + " of " + num(a.attempted) + " attempted",
          ],
          [
            "Solve streak",
            a.solveStreak.current + " days",
            "Best " + a.solveStreak.longest + " days",
          ],
        ].map(([label, value, note]) => (
          <article key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
            <small>{note}</small>
          </article>
        ))}
      </div>
      <Charts d={d} />
      <article>
        <h3>
          Submission activity <small>Last 52 weeks · UTC</small>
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
          Current streak {a.streak.current} days · Best {a.streak.longest} days
          · {Object.keys(a.activity).length} active days across selection
        </p>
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
  const weak = a.skills.find((s) => s.score !== null && s.score < 0);
  return (
    <article>
      <h3>
        {weak
          ? "Review " + weak.tag + " · " + (weak.n - weak.wins) + " unsolved"
          : "Topic evidence"}
      </h3>
      <p>
        Median solved difficulty {a.median ?? "—"} · Model baseline {a.base}.
        Negative scores indicate outcomes below the difficulty baseline. Low
        evidence topics are unscored.
      </p>
      <details>
        <summary>How to read the index</summary>
        <p>
          Each rated problem gets 0.8 for solving plus 0.2 for first try. We
          subtract the expected result at its difficulty, split weight across
          tags, discount older attempts and shrink toward zero. This is an
          index, not a probability. You choose what to attempt and editorial use
          is unknown.
        </p>
      </details>
      <p>
        <a className="accent" href={"/u/" + h + "/practice"}>
          Build a practice set →
        </a>
      </p>
      {!a.skills.length ? (
        "No rated attempts yet."
      ) : (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Topic",
                  "Index",
                  "Solved / tried",
                  "First try",
                  "Official starts",
                  "Last 90d",
                  "Earlier",
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {a.skills.map((s) => (
                <tr key={s.tag}>
                  <td>{s.tag}</td>
                  <td className={(s.score ?? 0) < 0 ? "loss" : "accent"}>
                    {s.score ?? "Low evidence"}
                  </td>
                  <td>
                    {s.wins} / {s.n}
                  </td>
                  <td>{s.first}</td>
                  <td>{s.official}</td>
                  <td>
                    {s.recentWins} / {s.recent}
                  </td>
                  <td>
                    {s.wins - s.recentWins} / {s.n - s.recent}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}
function Rows({ rows }: { rows: Sub[] }) {
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {[
              "Submitted UTC",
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
                {new Date(s.creationTimeSeconds * 1000)
                  .toISOString()
                  .replace("T", " ")
                  .slice(0, 19)}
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
function History({ prefix, version }: { prefix: string; version: string }) {
  const [q, search] = useState(""),
    [page, set] = useState(1);
  const { data, error } = useData<{ rows: Sub[]; more: boolean }>(
    prefix + "&page=" + page + "&q=" + encodeURIComponent(q),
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
  const ratings = new Map(d.ratings.map((r) => [r.contestId, r]));
  const ids = [...new Set([...ratings.keys()].reverse().concat(d.events))];
  const [id, select] = useState(ids[0]);
  const { data, error } = useData<ReturnType<typeof forensic>>(
    h + "/contest/" + id,
    version,
    !!id,
  );
  if (!ids.length) return <article>No contest history available.</article>;
  const r = ratings.get(id);
  return (
    <article>
      <select
        aria-label="Contest"
        value={id}
        onChange={(e) => select(+e.target.value)}
      >
        {ids.map((i) => (
          <option key={i} value={i}>
            {ratings.get(i)?.contestName ?? "Contest " + i}
            {ratings.has(i) ? " · #" + ratings.get(i)?.rank : ""}
          </option>
        ))}
      </select>
      {r && (
        <p>
          Rating update {date(r.ratingUpdateTimeSeconds)} · {r.oldRating} →{" "}
          {r.newRating} ({r.newRating - r.oldRating}) · Rank #{r.rank}
        </p>
      )}
      {!data ? (
        <Wait error={error} />
      ) : !data.length ? (
        "No contest submissions found."
      ) : (
        data.map((g) => (
          <section key={g.mode}>
            <h3>
              {g.mode} · {g.timeline.length} submissions
            </h3>
            <p>
              {Object.entries(g.verdicts)
                .map(([v, n]) => v + " × " + n)
                .join(" · ")}
            </p>
            {g.problems.map((x) => (
              <p key={x.p.index}>
                <Link p={x.p} /> · {x.p.rating ?? "Unrated"} ·{" "}
                {x.p.tags.join(", ")} · {x.failed} failed ·{" "}
                {x.seconds != null
                  ? "First AC at +" + Math.floor(x.seconds / 60) + " min"
                  : x.upsolved
                    ? "Later solved in practice"
                    : "No contest AC"}
              </p>
            ))}
            <Rows rows={g.timeline} />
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
    other + "/overview",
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
    h + "/peers",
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
        global percentiles.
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
