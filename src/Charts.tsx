import {
  AreaChart,
  ReferenceArea,
  Area,
  ResponsiveContainer,
  CartesianGrid,
  Tooltip,
  XAxis,
  YAxis,
  BarChart,
  Bar,
} from "recharts";
import type { Overview } from "../server/api";
import { calendar } from "./calendar";
export default function Charts({ d, peer }: { d: Overview; peer?: Overview }) {
  const date = calendar(d.stats.zone);
  const points = new Map<number, Record<string, number>>();
  for (const [i, o] of [d, peer].entries())
    for (const r of o?.ratings ?? []) {
      const t = r.ratingUpdateTimeSeconds;
      points.set(t, { ...points.get(t), t, [i]: r.newRating });
    }
  const ratings = [...points.values()].sort((a, b) => a.t - b.t);
  const levels = Object.entries(d.stats.difficulty).map(([rating, count]) => ({
    rating,
    count,
  }));
  const style = {
    background: "var(--card)",
    border: "1px solid var(--line)",
    borderRadius: 10,
    color: "var(--fg)",
  };
  return (
    <div className={peer ? "" : "columns"}>
      <article>
        <h3>
          Rating progression{" "}
          <small>
            {peer
              ? d.status.info?.handle + " vs " + peer.status.info?.handle
              : "By rating update"}
          </small>
        </h3>
        {!ratings.length ? (
          <p>No rating changes yet.</p>
        ) : (
          <ResponsiveContainer width="100%" height={245}>
            <AreaChart
              data={ratings}
              margin={{ top: 12, right: 12, left: -12 }}
            >
              {[
                [0, 1200, "#89949a"],
                [1200, 1400, "#32b875"],
                [1400, 1600, "#21bbc2"],
                [1600, 1900, "#4774f6"],
                [1900, 2100, "#ab50d3"],
                [2100, 2400, "#f4a932"],
                [2400, 5000, "#e64542"],
              ].map(([lo, hi, color]) => (
                <ReferenceArea
                  key={lo}
                  y1={Number(lo)}
                  y2={Number(hi)}
                  fill={String(color)}
                  fillOpacity={0.1}
                  ifOverflow="hidden"
                />
              ))}
              <defs>
                <linearGradient id="rating" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#12ac91" stopOpacity={0.25} />
                  <stop offset="100%" stopColor="#12ac91" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid
                vertical={false}
                stroke="var(--line)"
                strokeDasharray="4 4"
              />
              <XAxis
                dataKey="t"
                type="number"
                domain={["dataMin", "dataMax"]}
                tickFormatter={(v) => date(v).slice(0, 7)}
                minTickGap={26}
              />
              <YAxis domain={["auto", "auto"]} />
              <Tooltip
                contentStyle={style}
                labelFormatter={(t) => date(Number(t))}
              />
              {[d, peer].map(
                (o, i) =>
                  o && (
                    <Area
                      key={i}
                      name={o.status.info?.handle}
                      dataKey={String(i)}
                      stroke={i ? "#ee8547" : "var(--green)"}
                      fill={i ? "transparent" : "url(#rating)"}
                      strokeWidth={2}
                      connectNulls
                      dot={o.ratings.length < 3}
                      isAnimationActive={false}
                    />
                  ),
              )}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </article>
      {!peer && (
        <article>
          <h3>Solved by difficulty</h3>
          {levels.length ? (
            <ResponsiveContainer width="100%" height={245}>
              <BarChart data={levels} margin={{ left: -20, top: 12 }}>
                <CartesianGrid
                  vertical={false}
                  stroke="var(--line)"
                  strokeDasharray="4 4"
                />
                <XAxis dataKey="rating" minTickGap={10} />
                <YAxis allowDecimals={false} />
                <Tooltip
                  contentStyle={style}
                  cursor={{ fill: "var(--soft)" }}
                />
                <Bar
                  dataKey="count"
                  name="Solved"
                  fill="var(--green)"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={42}
                />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <p>No solves in this selection.</p>
          )}
        </article>
      )}
    </div>
  );
}
