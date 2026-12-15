import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Overview } from "../server/api";
import { calendar } from "./calendar";
import { num } from "./data";
import { difficultyHex, rankInfo } from "./lib/utils";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "./components/ui/card";

type RatingPoint = {
  t: number;
  0?: number;
  1?: number;
  contestName?: string;
  delta?: number;
  rank?: number;
};

const RATING_BANDS: readonly [number, number, string][] = [
  [0, 1200, "#64748b"],
  [1200, 1400, "#10b981"],
  [1400, 1600, "#06b6d4"],
  [1600, 1900, "#3b82f6"],
  [1900, 2100, "#c026d3"],
  [2100, 2400, "#f59e0b"],
  [2400, 5000, "#ef4444"],
];

function RatingTooltip({
  active,
  payload,
  label,
  date,
  handles,
}: {
  active?: boolean;
  payload?: {
    name?: string;
    value?: number;
    color?: string;
    payload?: RatingPoint;
  }[];
  label?: number;
  date: (s: number) => string;
  handles: (string | undefined)[];
}) {
  if (!active || !payload?.length || label == null) return null;
  const point = payload[0]?.payload;
  return (
    <div className="rounded-md border border-border bg-card-elevated px-3 py-2 text-xs shadow-lg">
      <div className="font-mono text-[11px] text-muted">{date(label)}</div>
      {point?.contestName && !handles[1] && (
        <div className="mt-0.5 max-w-[230px] truncate font-medium text-fg">
          {point.contestName}
        </div>
      )}
      <div className="mt-1.5 space-y-1">
        {payload.map((entry, idx) => {
          const val = Number(entry.value);
          const info = rankInfo(val);
          return (
            <div
              key={idx}
              className="flex items-center justify-between gap-4 font-mono tabular-nums"
            >
              <span className="flex items-center gap-1.5 text-fg-secondary">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: entry.color }}
                />
                {entry.name}
              </span>
              <span className="font-semibold text-fg">
                {val}{" "}
                <span className="font-sans text-[10px] font-normal text-muted">
                  ({info.label})
                </span>
              </span>
            </div>
          );
        })}
      </div>
      {point?.delta != null && !handles[1] && (
        <div className="mt-1.5 flex items-center justify-between gap-3 border-t border-border pt-1 font-mono text-[11px]">
          <span className="text-muted">
            Rank #{point.rank} · {(point[0] ?? 0) - point.delta} → {point[0]}
          </span>
          <span
            className={
              point.delta > 0
                ? "text-positive"
                : point.delta < 0
                  ? "text-negative"
                  : "text-muted"
            }
          >
            {point.delta > 0 ? "+" : ""}
            {point.delta}
          </span>
        </div>
      )}
    </div>
  );
}

function DifficultyTooltip({
  active,
  payload,
  total,
}: {
  active?: boolean;
  payload?: { payload?: { rating: string; count: number } }[];
  total: number;
}) {
  if (!active || !payload?.[0]?.payload) return null;
  const { rating, count } = payload[0].payload;
  const pct = total ? Math.round((count / total) * 1000) / 10 : 0;
  return (
    <div className="rounded-md border border-border bg-card-elevated px-3 py-2 text-xs shadow-lg">
      <div className="flex items-center gap-2 font-mono">
        <span
          className="h-2 w-2 rounded-xs"
          style={{ backgroundColor: difficultyHex(rating) }}
        />
        <span className="font-semibold text-fg">
          {rating === "Unrated" ? "Unrated" : `Rating ${rating}`}
        </span>
      </div>
      <div className="mt-1 font-mono text-[11px] text-muted tabular-nums">
        <span className="font-semibold text-fg">{num(count)}</span> solved ·{" "}
        {pct}% of solves
      </div>
    </div>
  );
}

export default function Charts({ d, peer }: { d: Overview; peer?: Overview }) {
  const date = calendar(d.stats.zone);
  const points = new Map<number, RatingPoint>();
  for (const [i, o] of [d, peer].entries()) {
    for (const r of o?.ratings ?? []) {
      const t = r.ratingUpdateTimeSeconds;
      const existing = points.get(t) ?? { t };
      if (i === 0) {
        existing[0] = r.newRating;
        existing.contestName = r.contestName;
        existing.delta = r.newRating - r.oldRating;
        existing.rank = r.rank;
      } else {
        existing[1] = r.newRating;
      }
      points.set(t, existing);
    }
  }
  const ratings = [...points.values()].sort((a, b) => a.t - b.t);
  const levels = Object.entries(d.stats.difficulty)
    .map(([rating, count]) => ({ rating, count }))
    .sort((a, b) => {
      if (a.rating === "Unrated") return 1;
      if (b.rating === "Unrated") return -1;
      return Number(a.rating) - Number(b.rating);
    });
  const rating = d.status.info?.rating;
  const rated = levels.filter((l) => l.rating !== "Unrated");
  const nearest =
    rating != null &&
    rated.length &&
    rating >= Number(rated[0].rating) &&
    rating <= Number(rated.at(-1)?.rating)
      ? rated.reduce((a, b) =>
          Math.abs(Number(a.rating) - rating) <
          Math.abs(Number(b.rating) - rating)
            ? a
            : b,
        )
      : null;
  const totalSolved = levels.reduce((sum, x) => sum + x.count, 0);
  const handles = [d.status.info?.handle, peer?.status.info?.handle];

  return (
    <div className={peer ? "space-y-4" : "grid gap-5 sm:grid-cols-2"}>
      <Card>
        <CardHeader className="flex-wrap">
          <div>
            <CardTitle>Rating progression</CardTitle>
            <CardDescription>
              {peer
                ? `${handles[0] ?? "Profile A"} vs ${handles[1] ?? "Profile B"}`
                : `${d.ratings.length} rated contests · Official CF`}
            </CardDescription>
          </div>
          {peer && (
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[var(--chart-series-1)]" />
                {handles[0]}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[var(--chart-series-2)]" />
                {handles[1]}
              </span>
            </div>
          )}
        </CardHeader>
        <CardContent className="pt-3">
          {!ratings.length ? (
            <div className="flex h-[240px] items-center justify-center rounded-md border border-dashed border-border bg-surface/30 text-xs text-muted">
              No rating changes yet.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={240}>
              <AreaChart
                data={ratings}
                margin={{ top: 8, right: 8, left: -14, bottom: 0 }}
              >
                {RATING_BANDS.map(([lo, hi, color]) => (
                  <ReferenceArea
                    key={lo}
                    y1={lo}
                    y2={hi}
                    fill={color}
                    fillOpacity={0.07}
                    ifOverflow="hidden"
                  />
                ))}
                <defs>
                  <linearGradient id="ratingFill" x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor="var(--chart-series-1)"
                      stopOpacity={0.22}
                    />
                    <stop
                      offset="100%"
                      stopColor="var(--chart-series-1)"
                      stopOpacity={0}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  vertical={false}
                  stroke="var(--chart-grid)"
                  strokeDasharray="3 3"
                />
                <XAxis
                  dataKey="t"
                  type="number"
                  domain={["dataMin", "dataMax"]}
                  tickFormatter={(v) => date(v).slice(0, 7)}
                  minTickGap={34}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  domain={["auto", "auto"]}
                  tickLine={false}
                  axisLine={false}
                  width={48}
                />
                <Tooltip
                  cursor={{
                    stroke: "var(--border-strong)",
                    strokeWidth: 1,
                    strokeDasharray: "3 3",
                  }}
                  content={<RatingTooltip date={date} handles={handles} />}
                />
                {[d, peer].map(
                  (o, i) =>
                    o && (
                      <Area
                        key={i}
                        name={o.status.info?.handle}
                        dataKey={String(i)}
                        stroke={
                          i ? "var(--chart-series-2)" : "var(--chart-series-1)"
                        }
                        fill={i ? "transparent" : "url(#ratingFill)"}
                        strokeWidth={2}
                        connectNulls
                        dot={o.ratings.length < 3 ? { r: 3 } : false}
                        activeDot={{ r: 4, strokeWidth: 0 }}
                        isAnimationActive={false}
                      />
                    ),
                )}
              </AreaChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      {!peer && (
        <Card>
          <CardHeader className="flex-wrap">
            <div>
              <CardTitle>Solved by difficulty</CardTitle>
              <CardDescription>
                {levels.length
                  ? `${num(totalSolved)} unique solves · ${rating != null ? "Current rating " + rating : "All levels"}`
                  : "Unique first acceptances by problem rating"}
                {nearest && (
                  <span className="ml-1 inline-flex items-center gap-1">
                    <span className="w-4 border-t-2 border-dashed border-fg" />
                    nearest level
                  </span>
                )}
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="pt-3">
            {levels.length ? (
              <ResponsiveContainer width="100%" height={240}>
                <BarChart
                  data={levels}
                  margin={{ top: 8, right: 16, left: -18, bottom: 0 }}
                >
                  <CartesianGrid
                    vertical={false}
                    stroke="var(--chart-grid)"
                    strokeDasharray="3 3"
                  />
                  <XAxis
                    dataKey="rating"
                    minTickGap={14}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tickLine={false}
                    axisLine={false}
                    width={46}
                  />
                  <Tooltip
                    cursor={{ fill: "var(--accent-soft)" }}
                    content={<DifficultyTooltip total={totalSolved} />}
                  />
                  {nearest && (
                    <ReferenceLine
                      x={nearest.rating}
                      stroke="var(--fg)"
                      strokeWidth={1.5}
                      strokeDasharray="4 4"
                    />
                  )}
                  <Bar
                    dataKey="count"
                    name="Solved"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={32}
                    isAnimationActive={false}
                  >
                    {levels.map((entry) => (
                      <Cell
                        key={entry.rating}
                        fill={difficultyHex(entry.rating)}
                        fillOpacity={1}
                        stroke="var(--fg)"
                        strokeOpacity={0.22}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-[240px] items-center justify-center rounded-md border border-dashed border-border bg-surface/30 text-xs text-muted">
                No solves in this selection.
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
