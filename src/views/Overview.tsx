import { Spotlight } from "../components/Readiness";
import { formatModeLabel, formatVerdict } from "../components/ProblemLink";
import { lazy, Suspense, useState } from "react";
import { Info } from "lucide-react";
import type { Overview as OverviewData } from "../../server/api";
import { calendar } from "../calendar";
import { num } from "../data";
import { cn, rankInfo } from "../lib/utils";
import { Heatmap } from "../components/Heatmap";
import { Badge } from "../components/ui/badge";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui/card";
import { Skeleton } from "../components/ui/skeleton";
import { MetricCard } from "../components/ui/state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "../components/ui/tooltip";

const Charts = lazy(() => import("../Charts"));

function InfoHint({ text }: { text: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={text}
          className="text-subtle transition-colors hover:text-fg cursor-help"
        >
          <Info className="h-3.5 w-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}

function streakBadgeVariant(state: string): "positive" | "warning" | "outline" {
  if (state === "active") return "positive";
  if (state === "pending today") return "warning";
  return "outline";
}

function verdictBarColor(verdict: string): string {
  if (verdict === "OK") return "bg-positive";
  if (verdict === "WRONG_ANSWER" || verdict === "RUNTIME_ERROR")
    return "bg-negative";
  if (verdict === "TIME_LIMIT_EXCEEDED" || verdict === "MEMORY_LIMIT_EXCEEDED")
    return "bg-warning";
  return "bg-subtle";
}

function DistributionList({
  values,
  denominator,
  colorFor,
  format,
  emptyLabel = "No observations in this selection.",
}: {
  values: Record<string, number>;
  denominator?: number;
  format?: (v: string) => string;
  colorFor?: (key: string) => string;
  emptyLabel?: string;
}) {
  const list = Object.entries(values).sort((a, b) => b[1] - a[1]);
  const base = denominator ?? list.reduce((sum, [, n]) => sum + n, 0);
  if (!list.length) {
    return <p className="py-6 text-center text-xs text-muted">{emptyLabel}</p>;
  }
  const max = list[0][1] || 1;
  return (
    <div className="grid max-h-64 gap-x-10 gap-y-3 overflow-y-auto pr-1 xl:grid-cols-2">
      {list.map(([key, count]) => {
        const widthPct = Math.max(2, (count / max) * 100);
        const sharePct = base ? Math.round((count / base) * 100) : 0;
        return (
          <div key={key} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate text-fg-secondary" title={key}>
                {format ? format(key) : key}
              </span>
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-fg">
                {num(count)} <span className="text-muted">({sharePct}%)</span>
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
              <div
                className={cn(
                  "h-full rounded-full transition-all",
                  colorFor ? colorFor(key) : "bg-accent",
                )}
                style={{ width: `${widthPct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function OverviewView({
  d,
  until,
  h,
}: {
  d: OverviewData;
  until: string;
  h: string;
}) {
  const [langTab, setLangTab] = useState<"submissions" | "solves">(
    "submissions",
  );
  const a = d.stats;
  const info = d.status.info;
  const ratings = d.ratings;
  const ranks = ratings.map((x) => x.rank);
  const months = Object.entries(a.monthly).sort().reverse();
  const date = calendar(a.zone);
  const end = until || date(Date.now() / 1000);
  const [breakdown, setBreakdown] = useState(0);
  const [streak, setStreak] = useState(0);
  const current = [a.solveStreak, a.acceptStreak, a.streak][streak];
  const latest = ratings.at(-1);
  const latestDelta = latest ? latest.newRating - latest.oldRating : null;
  const rankStyle = rankInfo(info?.rating, info?.rank);
  const acceptPct = a.total ? Math.round((100 * a.accepted) / a.total) : 0;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border bg-border lg:grid-cols-4">
        <MetricCard
          label="Rating"
          value={
            <span className="flex flex-wrap items-center gap-2">
              {info?.rating ?? (
                <span className="font-sans text-lg">Unrated</span>
              )}
              {latestDelta != null && (
                <Badge
                  variant={
                    latestDelta > 0
                      ? "positive"
                      : latestDelta < 0
                        ? "negative"
                        : "outline"
                  }
                >
                  {latestDelta > 0 ? "+" : ""}
                  {latestDelta}
                </Badge>
              )}
            </span>
          }
          valueClassName={rankStyle.color}
          subtext={
            <span className="capitalize">
              {rankStyle.label}
              {info?.maxRating ? " · Peak " + info.maxRating : ""}
            </span>
          }
          tooltip={
            <InfoHint
              text={
                "Official CF · " +
                ratings.length +
                " rated contests · Best rank " +
                (info?.maxRank ?? "unknown")
              }
            />
          }
        />
        <MetricCard
          label="Unique solves"
          value={num(a.solved)}
          subtext={
            num(a.rated) + " rated" + (a.median ? " · Median " + a.median : "")
          }
          tooltip={
            <InfoHint
              text={
                "First accepted in this selection, including " +
                num(a.solved - a.rated) +
                " unrated. " +
                num(a.lifetimeSolved) +
                " lifetime solves."
              }
            />
          }
        />
        <MetricCard
          label="First-try rate"
          value={
            a.lifetimeAttempted
              ? `${Math.round((100 * a.lifetimeFirst) / a.lifetimeAttempted)}%`
              : "—"
          }
          subtext={`${num(a.lifetimeFirst)} of ${num(a.lifetimeAttempted)} lifetime attempts`}
          tooltip={
            <InfoHint text="Share of all lifetime attempted problems solved on the very first submission (unresolved problems remain in the denominator)." />
          }
        />

        <MetricCard
          label="New solve streak"
          value={
            <span className="flex flex-wrap items-center gap-2">
              {a.solveStreak.current}d{" "}
              <Badge
                className="font-sans capitalize tracking-normal"
                variant={streakBadgeVariant(a.solveStreak.state)}
              >
                {a.solveStreak.state}
              </Badge>
            </span>
          }
          subtext={"Best " + a.solveStreak.longest + "d · " + a.zone}
        />
      </div>
      <Spotlight
        h={h}
        topics={a.assessment.topics}
        gaps={a.assessment.coverageGaps}
        overview
      />
      {/* Primary Charts */}
      <Suspense
        fallback={
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-[312px] w-full" />
            <Skeleton className="h-[312px] w-full" />
          </div>
        }
      >
        <Charts d={d} />
      </Suspense>

      {/* Submission Activity Heatmap & Streaks */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Submission activity &amp; streaks</CardTitle>
            <CardDescription>
              {num(Object.keys(a.activity).length)} active dates in selection ·
              pending today preserves yesterday&rsquo;s run until local midnight
            </CardDescription>
          </div>
          <Badge variant="outline" className="font-mono">
            {a.zone}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-5">
          <Heatmap
            activity={a.activity}
            solving={a.solving}
            endDate={end}
            zone={a.zone}
          />

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="segments">
              {["New solves", "Any AC", "Any submission"].map((v, i) => (
                <button
                  key={v}
                  aria-pressed={streak === i}
                  onClick={() => setStreak(i)}
                >
                  {v}
                </button>
              ))}
            </div>
            <div>
              Current <strong>{current.current}d</strong>{" "}
              <Badge variant={streakBadgeVariant(current.state)}>
                {current.state}
              </Badge>
              <p className="mt-1 text-muted">
                {current.current ? current.start + " → " + current.end : "—"}
              </p>
            </div>
            <div>
              Best <strong>{current.longest}d</strong>
              <p className="mt-1 text-muted">
                {current.longest
                  ? current.bestStart + " → " + current.bestEnd
                  : "—"}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <h2 className="font-semibold">Breakdowns</h2>
          <div className="segments">
            {[
              "Topics",
              "Verdicts",
              "Languages & modes",
              "Recent contests",
              "Monthly pace",
            ].map((v, i) => (
              <button
                key={v}
                aria-pressed={breakdown === i}
                onClick={() => setBreakdown(i)}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
        <div className="grid border-t border-border sm:grid-cols-2">
          {breakdown === 0 && (
            <div className="min-w-0 sm:col-span-2">
              <CardHeader>
                <div>
                  <CardTitle>Topics · unique solves</CardTitle>
                  <CardDescription>
                    Share of {num(a.solved)} newly solved problems (problems can
                    carry multiple tags)
                  </CardDescription>
                </div>
                <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-muted">
                  {Object.keys(a.tags).length} tags
                </span>
              </CardHeader>
              <CardContent>
                <DistributionList values={a.tags} denominator={a.solved} />
              </CardContent>
            </div>
          )}

          {breakdown === 1 && (
            <div className="min-w-0 sm:col-span-2">
              <CardHeader>
                <div>
                  <CardTitle>Verdicts</CardTitle>
                  <CardDescription>
                    {num(a.accepted)} accepted of {num(a.total)} submissions (
                    {acceptPct}%) · {a.attempted} problems attempted ·{" "}
                    {a.acceptedProblems} accepted · {a.first} first-try among{" "}
                    {a.started} first attempts
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <DistributionList
                  format={formatVerdict}
                  values={a.verdicts}
                  colorFor={verdictBarColor}
                />
              </CardContent>
            </div>
          )}

          {breakdown === 2 && (
            <div className="min-w-0 ">
              <CardHeader>
                <div>
                  <CardTitle>Languages</CardTitle>
                  <CardDescription>
                    {langTab === "submissions"
                      ? "All submissions in selection"
                      : "Language used on first acceptance"}
                  </CardDescription>
                </div>
                <div className="inline-flex rounded-md border border-border bg-surface p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setLangTab("submissions")}
                    className={cn(
                      "rounded-[4px] px-2 py-0.5 font-medium transition-colors cursor-pointer",
                      langTab === "submissions"
                        ? "bg-card text-fg shadow-2xs"
                        : "text-muted hover:text-fg",
                    )}
                  >
                    Submissions
                  </button>
                  <button
                    type="button"
                    onClick={() => setLangTab("solves")}
                    className={cn(
                      "rounded-[4px] px-2 py-0.5 font-medium transition-colors cursor-pointer",
                      langTab === "solves"
                        ? "bg-card text-fg shadow-2xs"
                        : "text-muted hover:text-fg",
                    )}
                  >
                    First solves
                  </button>
                </div>
              </CardHeader>
              <CardContent>
                <DistributionList
                  values={
                    langTab === "submissions" ? a.languages : a.solveLanguages
                  }
                />
              </CardContent>
            </div>
          )}

          {breakdown === 2 && (
            <div className="min-w-0 ">
              <CardHeader>
                <div>
                  <CardTitle>Participation · submissions</CardTitle>
                  <CardDescription>
                    Official contests, virtual runs, and practice volume
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <DistributionList format={formatModeLabel} values={a.modes} />
              </CardContent>
            </div>
          )}

          {breakdown === 3 && (
            <div className="min-w-0 ">
              <CardHeader>
                <div>
                  <CardTitle>Recent rating changes</CardTitle>
                  <CardDescription>
                    Last 5 rated contest updates
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                {!ratings.length ? (
                  <p className="py-6 text-center text-xs text-muted">
                    No rated contests yet.
                  </p>
                ) : (
                  <div className="divide-y divide-border/70">
                    {ratings
                      .slice(-5)
                      .reverse()
                      .map((c) => {
                        const delta = c.newRating - c.oldRating;
                        return (
                          <div
                            key={c.contestId}
                            className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0 text-xs"
                          >
                            <div className="min-w-0">
                              <div
                                className="truncate font-medium text-fg"
                                title={c.contestName}
                              >
                                {c.contestName}
                              </div>
                              <div className="mt-0.5 font-mono text-[11px] text-muted">
                                {date(c.ratingUpdateTimeSeconds)} · Rank #
                                {c.rank} · {c.oldRating} → {c.newRating}
                              </div>
                            </div>
                            <Badge
                              variant={
                                delta > 0
                                  ? "positive"
                                  : delta < 0
                                    ? "negative"
                                    : "outline"
                              }
                              className="shrink-0 font-mono"
                            >
                              {delta > 0 ? "+" : ""}
                              {delta}
                            </Badge>
                          </div>
                        );
                      })}
                  </div>
                )}
              </CardContent>
            </div>
          )}

          {breakdown === 3 && (
            <div className="min-w-0 ">
              <CardHeader>
                <div>
                  <CardTitle>Contest record</CardTitle>
                  <CardDescription>
                    Efficiency &amp; upsolving summary
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <dl className="divide-y divide-border/70 text-xs">
                  <div className="flex items-center justify-between gap-4 py-2 first:pt-0">
                    <dt className="text-muted">Rated contests</dt>
                    <dd className="font-mono font-medium text-fg">
                      {num(ratings.length)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 py-2">
                    <dt className="text-muted">
                      Upsolved after official misses
                    </dt>
                    <dd className="font-mono font-medium text-fg">
                      {num(a.upsolved)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 py-2">
                    <dt className="text-muted">
                      Attempts per solve (through first AC)
                    </dt>
                    <dd className="font-mono font-medium text-fg">
                      {a.solved ? (a.tries / a.solved).toFixed(2) : "—"}
                    </dd>
                  </div>
                  {ratings.length > 0 && (
                    <>
                      <div className="flex items-center justify-between gap-4 py-2">
                        <dt className="text-muted">Best / Worst rank</dt>
                        <dd className="font-mono font-medium text-fg">
                          #{num(Math.min(...ranks))} / #
                          {num(Math.max(...ranks))}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-4 py-2">
                        <dt className="shrink-0 text-muted">First rated</dt>
                        <dd
                          className="truncate text-right text-fg"
                          title={ratings[0].contestName}
                        >
                          {ratings[0].contestName}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-4 py-2 last:pb-0">
                        <dt className="shrink-0 text-muted">Latest rated</dt>
                        <dd
                          className="truncate text-right text-fg"
                          title={ratings.at(-1)?.contestName}
                        >
                          {ratings.at(-1)?.contestName}
                        </dd>
                      </div>
                    </>
                  )}
                </dl>
              </CardContent>
            </div>
          )}

          {breakdown === 4 && (
            <div className="min-w-0 sm:col-span-2">
              <CardHeader>
                <div>
                  <CardTitle>Monthly first solves</CardTitle>
                  <CardDescription>
                    Unique first acceptances grouped by civil month ({a.zone})
                  </CardDescription>
                </div>
                <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-muted">
                  {months.length} active months
                </span>
              </CardHeader>
              <CardContent className="p-0">
                {!months.length ? (
                  <p className="px-4 py-8 text-center text-xs text-muted">
                    No monthly solve records in this selection.
                  </p>
                ) : (
                  <div className="max-h-72 overflow-y-auto">
                    <Table>
                      <TableHeader className="sticky top-0 z-10 bg-surface">
                        <TableRow className="hover:bg-transparent">
                          <TableHead>Month</TableHead>
                          <TableHead>Solved</TableHead>
                          <TableHead>Mean rated difficulty</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {months.map(([m, v]) => (
                          <TableRow key={m}>
                            <TableCell className="font-mono text-fg">
                              {m}
                            </TableCell>
                            <TableCell className="font-mono font-medium text-fg">
                              {num(v.count)}
                            </TableCell>
                            <TableCell className="font-mono text-muted">
                              {v.rated ? Math.round(v.sum / v.rated) : "—"}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
