import { useTrainingHandle } from "../Account";
import { practiceUrlFor } from "../trainingRoutes";
import { lazy, Suspense, useState } from "react";
import { ArrowRight, Info, Target } from "lucide-react";
import type { Overview as OverviewData } from "../../server/api";
import { calendar } from "../calendar";
import { num } from "../data";
import { cn, navigate, rankInfo } from "../lib/utils";
import { Heatmap } from "../components/Heatmap";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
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
  emptyLabel = "No observations in this selection.",
}: {
  values: Record<string, number>;
  denominator?: number;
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
    <div className="max-h-68 space-y-2.5 overflow-y-auto pr-1">
      {list.map(([key, count]) => {
        const widthPct = Math.max(2, (count / max) * 100);
        const sharePct = base ? Math.round((count / base) * 100) : 0;
        return (
          <div key={key} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate text-fg-secondary" title={key}>
                {key}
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
  const assessmentTopics = a.assessment?.topics ?? [];
  const focusTopic =
    assessmentTopics.find((t) => t.status === "priority_weakness") ??
    assessmentTopics.find((t) => t.status === "relative_weakness") ??
    assessmentTopics.find((t) => t.status === "stale");
  const latest = ratings.at(-1);
  const latestDelta = latest ? latest.newRating - latest.oldRating : null;
  const rankStyle = rankInfo(info?.rating, info?.rank);
  const acceptPct = a.total ? Math.round((100 * a.accepted) / a.total) : 0;

  const active = useTrainingHandle();
  const own = active === h.toLowerCase();
  const practiceHref = practiceUrlFor(
    active,
    h,
    own ? focusTopic?.tag : undefined,
  );

  return (
    <div className="space-y-5">
      {/* 5-KPI Metric Strip */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-3 xl:grid-cols-5">
        <MetricCard
          label="Current rating"
          value={info?.rating ?? "Unrated"}
          valueClassName={rankStyle.color}
          subtext={
            info?.maxRating
              ? `Peak ${info.maxRating} · ${info.maxRank ?? "—"}`
              : "No rated contests yet"
          }
          tooltip={
            <InfoHint text="Official Codeforces rating and all-time peak from user.info." />
          }
        />
        <MetricCard
          label="Unique solves"
          value={num(a.solved)}
          subtext={`${num(a.rated)} rated · ${num(a.solved - a.rated)} unrated`}
          tooltip={
            <InfoHint text="Distinct problems with a lifetime first OK falling inside the active filter window." />
          }
        />
        <MetricCard
          label="Submissions"
          value={num(a.total)}
          subtext={
            a.total
              ? `${num(a.accepted)} accepted (${acceptPct}%)`
              : "No submissions"
          }
        />
        <MetricCard
          label="First try · lifetime"
          value={
            a.lifetimeAttempted
              ? `${Math.round((100 * a.lifetimeFirst) / a.lifetimeAttempted)}%`
              : "—"
          }
          subtext={`${num(a.lifetimeFirst)} of ${num(a.lifetimeAttempted)} attempted`}
          tooltip={
            <InfoHint text="Share of all lifetime attempted problems solved on the very first submission (unresolved problems remain in the denominator)." />
          }
        />
        <div className="col-span-2 sm:col-span-1">
          <MetricCard
            label="Latest rating change"
            value={
              latestDelta != null
                ? `${latestDelta > 0 ? "+" : ""}${latestDelta}`
                : "—"
            }
            valueClassName={
              latestDelta == null
                ? "text-muted"
                : latestDelta > 0
                  ? "text-positive"
                  : latestDelta < 0
                    ? "text-negative"
                    : "text-fg"
            }
            subtext={`${ratings.length} rated contest${ratings.length === 1 ? "" : "s"}`}
          />
        </div>
      </div>

      {/* Contextual Practice Entry Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border border-l-2 border-l-accent bg-card px-4 py-3.5">
        <div className="flex items-start gap-3 min-w-0">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
            <Target className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-accent">
                Public assessment · {h}
              </span>
              <span className="text-sm font-semibold text-fg">
                {focusTopic
                  ? focusTopic.status === "stale"
                    ? `Re-assess ${focusTopic.tag}`
                    : `Focus on ${focusTopic.tag}`
                  : "Build a balanced session"}
              </span>
            </div>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">
              {focusTopic
                ? focusTopic.targetZone.bottleneck
                  ? `Target-band bottleneck (${focusTopic.targetZone.wins}/${focusTopic.targetZone.count} in ${focusTopic.targetZone.min}–${focusTopic.targetZone.max}) · descriptive level ~${Math.round(focusTopic.proficiency ?? a.base)}.`
                  : focusTopic.status === "stale"
                    ? `No recent rated attempts in 90d · short refresh drill recommended.`
                    : `${focusTopic.n - focusTopic.wins} of ${focusTopic.n} rated attempts unresolved · descriptive level ~${Math.round(focusTopic.proficiency ?? a.base)} (${Math.round(focusTopic.relativeGap ?? 0)} vs baseline).`
                : a.median
                  ? `Median new solve ${a.median}. Personal practice uses your training handle.`
                  : "Limited rated evidence. Begin with a short exploratory set."}
            </p>
          </div>
        </div>
        <Button variant="primary" size="sm" asChild className="shrink-0">
          <a
            href={practiceHref}
            onClick={(e) => {
              e.preventDefault();
              navigate(practiceHref);
            }}
          >
            {active ? "Plan for " + active : "Set up My Training"}
            <ArrowRight className="h-3.5 w-3.5" />
          </a>
        </Button>
      </div>

      {/* Selection Telemetry Strip */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-border/70 bg-surface/50 px-3.5 py-2 font-mono text-[11px] text-muted tabular-nums">
        <span>
          <strong className="font-medium text-fg">{num(a.attempted)}</strong>{" "}
          attempted
        </span>
        <span aria-hidden="true">·</span>
        <span>
          <strong className="font-medium text-fg">
            {num(a.acceptedProblems)}
          </strong>{" "}
          accepted problems
        </span>
        <span aria-hidden="true">·</span>
        <span>
          <strong className="font-medium text-fg">{num(a.solved)}</strong> newly
          solved
        </span>
        <span aria-hidden="true">·</span>
        <span>
          <strong className="font-medium text-fg">{num(a.first)}</strong>{" "}
          first-try among {num(a.started)} first attempts
        </span>
        <span className="ml-auto hidden sm:inline">
          Lifetime:{" "}
          <strong className="font-medium text-fg">
            {num(a.lifetimeSolved)}
          </strong>{" "}
          unique solves
        </span>
      </div>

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

          <div className="rounded-md border border-border overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Streak definition</TableHead>
                  <TableHead>Current</TableHead>
                  <TableHead>Current span</TableHead>
                  <TableHead>Best</TableHead>
                  <TableHead>Best span</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(
                  [
                    ["Activity · any submission", a.streak],
                    ["Acceptance · any OK", a.acceptStreak],
                    ["New problem · first OK", a.solveStreak],
                  ] as const
                ).map(([label, s]) => (
                  <TableRow key={label}>
                    <TableCell className="font-medium text-fg">
                      {label}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2 font-mono">
                        <span className="font-semibold text-fg">
                          {s.current}
                        </span>
                        <Badge variant={streakBadgeVariant(s.state)}>
                          {s.state}
                        </Badge>
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted">
                      {s.current ? `${s.start} → ${s.end}` : "—"}
                    </TableCell>
                    <TableCell className="font-mono font-medium text-fg">
                      {s.longest} days
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted">
                      {s.longest ? `${s.bestStart} → ${s.bestEnd}` : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Secondary Distributions & Contest Summaries */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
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
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Verdicts</CardTitle>
              <CardDescription>
                Outcome breakdown across {num(a.total)} submissions
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <DistributionList values={a.verdicts} colorFor={verdictBarColor} />
          </CardContent>
        </Card>

        <Card>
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
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Participation · submissions</CardTitle>
              <CardDescription>
                Official contests, virtual runs, and practice volume
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <DistributionList values={a.modes} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Recent rating changes</CardTitle>
              <CardDescription>Last 5 rated contest updates</CardDescription>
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
                            {date(c.ratingUpdateTimeSeconds)} · Rank #{c.rank} ·{" "}
                            {c.oldRating} → {c.newRating}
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
        </Card>

        <Card>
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
                <dt className="text-muted">Upsolved after official misses</dt>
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
                      #{num(Math.min(...ranks))} / #{num(Math.max(...ranks))}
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
        </Card>
      </div>

      {/* Monthly First Solves */}
      <Card>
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
                      <TableCell className="font-mono text-fg">{m}</TableCell>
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
      </Card>
    </div>
  );
}
