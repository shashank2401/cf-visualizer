import { useTrainingHandle } from "../Account";
import { practiceUrlFor } from "../trainingRoutes";
import { useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  Compass,
  HelpCircle,
  Search,
  Target,
} from "lucide-react";
import type { Overview } from "../../server/api";
import type { TopicAssessmentV2, TopicStatusV2 } from "../../server/assessment";
import { cn, navigate } from "../lib/utils";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui/card";
import { Input } from "../components/ui/input";
import { EmptyState, MetricCard } from "../components/ui/state";

type SkillRow = Overview["stats"]["skills"][number];
type StatusFilter = "all" | "focus" | "stale" | "strong" | "low";
type SortOrder = "Priority" | "Proficiency" | "Exposure" | "Unresolved";

function statusMeta(status: TopicStatusV2): {
  filterKey: Exclude<StatusFilter, "all"> | "track";
  label: string;
  variant: "negative" | "warning" | "default" | "positive" | "outline";
} {
  switch (status) {
    case "priority_weakness":
      return {
        filterKey: "focus",
        label: "Priority focus",
        variant: "negative",
      };
    case "relative_weakness":
      return {
        filterKey: "focus",
        label: "Relative lag",
        variant: "warning",
      };
    case "stale":
      return {
        filterKey: "stale",
        label: "Re-assess",
        variant: "outline",
      };
    case "coverage_gap":
      return {
        filterKey: "low",
        label: "Coverage gap",
        variant: "outline",
      };
    case "low_evidence":
    case "unseen":
      return {
        filterKey: "low",
        label: "Low evidence",
        variant: "outline",
      };
    case "strength":
      return {
        filterKey: "strong",
        label: "Strength",
        variant: "positive",
      };
    default:
      return {
        filterKey: "track",
        label: "On track",
        variant: "default",
      };
  }
}

function GapBar({
  proficiency,
  relativeGap,
  status,
  supported,
}: {
  proficiency: number | null;
  relativeGap: number | null;
  status: TopicStatusV2;
  supported: boolean;
}) {
  if (!supported || proficiency == null || relativeGap == null) {
    return (
      <div className="flex items-center gap-2">
        <div className="h-1.5 w-20 rounded-full bg-surface" />
        <span className="font-mono text-[11px] text-subtle">—</span>
      </div>
    );
  }
  const roundedGap = Math.round(relativeGap);
  const clamped = Math.max(-250, Math.min(250, roundedGap));
  const halfPct = (Math.abs(clamped) / 250) * 50;
  const positive = clamped >= 0;
  return (
    <div className="flex items-center gap-2">
      <div className="relative h-1.5 w-20 overflow-hidden rounded-full bg-surface">
        <span className="absolute left-1/2 top-0 h-full w-px bg-border-strong" />
        <span
          className={cn(
            "absolute top-0 h-full rounded-full",
            status === "priority_weakness"
              ? "bg-negative"
              : status === "relative_weakness"
                ? "bg-warning"
                : status === "strength"
                  ? "bg-positive"
                  : "bg-subtle",
          )}
          style={
            positive
              ? { left: "50%", width: `${Math.max(2, halfPct)}%` }
              : { right: "50%", width: `${Math.max(2, halfPct)}%` }
          }
        />
      </div>
      <span
        className={cn(
          "w-24 shrink-0 whitespace-nowrap text-right font-mono text-xs font-medium tabular-nums",
          status === "priority_weakness"
            ? "text-negative"
            : status === "relative_weakness"
              ? "text-warning"
              : status === "strength"
                ? "text-positive"
                : "text-fg-secondary",
        )}
      >
        ~{Math.round(proficiency)}{" "}
        <span className="text-[10px] opacity-80">
          ({roundedGap > 0 ? `+${roundedGap}` : roundedGap})
        </span>
      </span>
    </div>
  );
}

function formatAge(days: number | null) {
  if (days == null) return "Never";
  if (days < 1) return "Today";
  if (days < 30) return `${Math.round(days)}d ago`;
  return `${Math.round(days / 30)}mo ago`;
}

export function SkillsView({ a, h }: { a: Overview["stats"]; h: string }) {
  const active = useTrainingHandle();
  const target = active ? " for " + active : " in My Training";
  const [search, setSearch] = useState("");
  const [order, setOrder] = useState<SortOrder>("Priority");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [showModel, setShowModel] = useState(false);

  const assessment = a.assessment;
  const v1ByTag = new Map<string, SkillRow>(a.skills.map((s) => [s.tag, s]));
  const topics: TopicAssessmentV2[] = assessment?.topics ?? [];
  const coverageGaps: TopicAssessmentV2[] = assessment?.coverageGaps ?? [];
  const unseenGaps = coverageGaps.filter((g) => g.n === 0);

  const priorityCount = topics.filter(
    (t) => t.status === "priority_weakness",
  ).length;
  const relativeCount = topics.filter(
    (t) => t.status === "relative_weakness",
  ).length;
  const focusCount = priorityCount + relativeCount;
  const staleCount = topics.filter((t) => t.status === "stale").length;
  const strongCount = topics.filter((t) => t.status === "strength").length;
  const lowCount = topics.filter(
    (t) => t.confidence === "low" || t.confidence === "unseen",
  ).length;
  const supportedCount = topics.length - lowCount;

  const list = topics
    .filter((t) => {
      if (search && !t.tag.includes(search.trim().toLowerCase())) return false;
      if (statusFilter === "all") return true;
      const meta = statusMeta(t.status);
      if (statusFilter === "low") {
        return t.confidence === "low" || meta.filterKey === "low";
      }
      return meta.filterKey === statusFilter;
    })
    .slice();

  if (order === "Proficiency") {
    list.sort(
      (x, y) =>
        (x.proficiency ?? Infinity) - (y.proficiency ?? Infinity) ||
        x.tag.localeCompare(y.tag),
    );
  } else if (order === "Exposure") {
    list.sort((x, y) => y.n - x.n || x.tag.localeCompare(y.tag));
  } else if (order === "Unresolved") {
    list.sort(
      (x, y) =>
        y.n - y.wins - (x.n - x.wins) ||
        y.n - x.n ||
        x.tag.localeCompare(y.tag),
    );
  }

  const topAction =
    topics.find((t) => t.status === "priority_weakness") ??
    topics.find((t) => t.status === "relative_weakness") ??
    topics.find((t) => t.status === "stale") ??
    coverageGaps[0];

  function toggleRow(tag: string) {
    setExpanded((prev) => ({ ...prev, [tag]: !prev[tag] }));
  }

  const anchorB = assessment?.anchorB ?? a.base;
  const userProf = assessment?.userProficiency ?? null;

  return (
    <div className="space-y-4">
      {/* Summary Metric Strip */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-4">
        <MetricCard
          label="Difficulty anchor"
          value={anchorB}
          subtext={
            userProf != null
              ? `Personal baseline ~${Math.round(userProf)} (${assessment?.ratingLabel === "current_profile_rating" ? "current rating" : "unrated"})`
              : "Anchor fallback · no rated evidence"
          }
        />
        <MetricCard
          label="Focus topics"
          value={focusCount}
          valueClassName={
            priorityCount > 0
              ? "text-negative"
              : relativeCount > 0
                ? "text-warning"
                : "text-fg"
          }
          subtext={
            focusCount > 0
              ? `${priorityCount} priority · ${relativeCount} relative`
              : "No confirmed lags in window"
          }
        />
        <MetricCard
          label="Strengths"
          value={strongCount}
          valueClassName={strongCount > 0 ? "text-positive" : "text-fg"}
          subtext={`${supportedCount} topics with evidence`}
        />
        <MetricCard
          label="Low evidence & stale"
          value={lowCount + staleCount}
          valueClassName="text-muted"
          subtext={`${coverageGaps.length} core gaps · ${staleCount} stale`}
        />
      </div>

      {/* Actionable Practice Recommendation */}
      {topAction && (
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border border-l-2 bg-card px-4 py-3",
            topAction.status === "priority_weakness"
              ? "border-l-negative"
              : topAction.status === "relative_weakness"
                ? "border-l-warning"
                : "border-l-accent",
          )}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <div
              className={cn(
                "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md",
                topAction.status === "priority_weakness"
                  ? "bg-negative-soft text-negative"
                  : topAction.status === "relative_weakness"
                    ? "bg-warning-soft text-warning"
                    : "bg-accent-soft text-accent",
              )}
            >
              {topAction.status === "coverage_gap" ? (
                <Compass className="h-3.5 w-3.5" />
              ) : (
                <Target className="h-3.5 w-3.5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={cn(
                    "font-mono text-[10px] font-semibold uppercase tracking-wider",
                    topAction.status === "priority_weakness"
                      ? "text-negative"
                      : topAction.status === "relative_weakness"
                        ? "text-warning"
                        : "text-accent",
                  )}
                >
                  {topAction.status === "priority_weakness"
                    ? "Highest-leverage topic"
                    : topAction.status === "relative_weakness"
                      ? "Relative growth area"
                      : topAction.status === "stale"
                        ? "Needs fresh re-assessment"
                        : "Diagnostic opportunity"}
                </span>
                <span className="font-semibold text-fg">{topAction.tag}</span>
                {topAction.proficiency != null &&
                  topAction.relativeGap != null &&
                  topAction.confidence !== "low" &&
                  topAction.confidence !== "unseen" && (
                    <Badge
                      variant={statusMeta(topAction.status).variant}
                      className="font-mono"
                    >
                      ~{Math.round(topAction.proficiency)} (
                      {Math.round(topAction.relativeGap) > 0
                        ? `+${Math.round(topAction.relativeGap)}`
                        : Math.round(topAction.relativeGap)}
                      )
                    </Badge>
                  )}
              </div>
              <p className="mt-0.5 text-xs text-muted">
                {topAction.targetZone.bottleneck
                  ? `Target-band bottleneck (${topAction.targetZone.wins}/${topAction.targetZone.count} solved in ${topAction.targetZone.min}–${topAction.targetZone.max}) · ${topAction.evidenceMass.toFixed(1)} evidence mass.`
                  : topAction.status === "stale"
                    ? `Last attempted ${formatAge(topAction.lastAttemptDays)} · run a short drill to refresh current evidence.`
                    : topAction.status === "coverage_gap"
                      ? `Core topic for this difficulty tier with ${topAction.n === 0 ? "no public attempts yet" : `only ${topAction.n} rated attempt${topAction.n === 1 ? "" : "s"}`} (not a proven weakness).`
                      : `${topAction.n - topAction.wins} of ${topAction.n} rated attempts unresolved · ${topAction.evidenceMass.toFixed(1)} evidence mass.`}
              </p>
            </div>
          </div>
          <Button size="sm" variant="primary" asChild>
            <a
              href={practiceUrlFor(active, h, topAction.tag)}
              onClick={(e) => {
                e.preventDefault();
                navigate(practiceUrlFor(active, h, topAction.tag));
              }}
            >
              {topAction.status === "coverage_gap"
                ? `Diagnose ${topAction.tag}`
                : topAction.status === "stale"
                  ? `Re-assess ${topAction.tag}`
                  : `Practice ${topAction.tag}`}
              {target}
              <ArrowRight className="h-3.5 w-3.5" />
            </a>
          </Button>
        </div>
      )}

      {/* Main Skill Diagnostics Card */}
      <Card>
        <CardHeader className="flex-wrap">
          <div>
            <CardTitle>Difficulty-adjusted skill assessment</CardTitle>
            <CardDescription>
              Descriptive difficulty-scale estimates anchored at {anchorB}
              {userProf != null
                ? ` and centered on your observed baseline (~${Math.round(userProf)}).`
                : "."}{" "}
              Topics with low evidence mass or stale history are separated from
              confirmed weaknesses.
            </CardDescription>
          </div>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => setShowModel((v) => !v)}
            aria-expanded={showModel}
          >
            <HelpCircle className="h-3.5 w-3.5" />
            Read the model
          </Button>
        </CardHeader>

        {showModel && (
          <div className="space-y-1.5 border-b border-border bg-surface/60 px-4 py-3 text-xs leading-relaxed text-muted">
            <p>
              Each rated judged problem receives a graded outcome (first-try AC{" "}
              <span className="font-mono text-fg">1.0</span>, 2 tries{" "}
              <span className="font-mono text-fg">0.85</span>, 3–4 tries{" "}
              <span className="font-mono text-fg">0.72</span>, 5+ tries{" "}
              <span className="font-mono text-fg">0.60</span>, timed miss
              upsolved in practice{" "}
              <span className="font-mono text-fg">0.55</span>, unresolved{" "}
              <span className="font-mono text-fg">0.0</span>), split equally
              across unique tags with neutral context weights and a 120-day
              recency decay (floor 0.20). A regularized 400-scale logistic fit
              (4 pseudo-observations) estimates descriptive difficulty levels
              and flags target-band bottlenecks in [{anchorB - 200},{" "}
              {anchorB + 300}].
            </p>
            <p>
              These values are descriptive heuristics—not verified Codeforces
              ratings, calibrated solve probabilities, or statistical confidence
              intervals. The legacy V1 residual index (shrinkage with 8 neutral
              observations) remains preserved in each topic&apos;s details.
            </p>
          </div>
        )}

        <CardContent className="space-y-4">
          {/* Controls Row */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-52 max-w-full">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle" />
                <Input
                  aria-label="Find topic"
                  placeholder="Filter topics…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-8 pl-8 text-xs"
                />
              </div>

              <div
                className="inline-flex flex-wrap rounded-md border border-border bg-surface p-0.5 text-[11px]"
                role="group"
                aria-label="Filter by evidence status"
              >
                {(
                  [
                    ["all", `All (${topics.length})`],
                    ["focus", `Focus (${focusCount})`],
                    ["stale", `Stale (${staleCount})`],
                    ["strong", `Strengths (${strongCount})`],
                    ["low", `Low evidence (${lowCount})`],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setStatusFilter(k)}
                    className={cn(
                      "rounded-[4px] px-2 py-0.5 font-medium transition-colors cursor-pointer",
                      statusFilter === k
                        ? "bg-card text-fg shadow-2xs"
                        : "text-muted hover:text-fg",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className="text-muted">Sort</span>
              <select
                aria-label="Sort topics"
                value={order}
                onChange={(e) => setOrder(e.target.value as SortOrder)}
                className="h-8 rounded-md border border-border bg-card-elevated px-2.5 text-xs text-fg focus-visible:border-accent focus-visible:outline-none cursor-pointer"
              >
                <option value="Priority">Priority</option>
                <option value="Proficiency">Difficulty level</option>
                <option value="Exposure">Exposure</option>
                <option value="Unresolved">Unresolved</option>
              </select>
            </div>
          </div>

          {!list.length ? (
            <EmptyState
              title="No matching rated evidence"
              description="Try clearing your topic search or widening the date and difficulty filters."
              action={
                (search || statusFilter !== "all") && (
                  <Button
                    size="sm"
                    onClick={() => {
                      setSearch("");
                      setStatusFilter("all");
                    }}
                  >
                    Reset topic filters
                  </Button>
                )
              }
            />
          ) : (
            <div className="divide-y divide-border overflow-hidden rounded-md border border-border">
              {/* Column Header (Desktop) */}
              <div className="hidden grid-cols-[minmax(0,1.4fr)_145px_185px_110px_110px_28px] items-center gap-3 bg-surface/60 px-3.5 py-2 font-mono text-[10px] font-medium uppercase tracking-wider text-muted md:grid">
                <span>Topic</span>
                <span>Assessment</span>
                <span>Est. level (vs base)</span>
                <span>Solved</span>
                <span>Solve rate</span>
                <span />
              </div>

              {list.map((t) => {
                const cls = statusMeta(t.status);
                const isOpen = !!expanded[t.tag];
                const solvePct = t.n ? Math.round((t.wins / t.n) * 100) : 0;
                const supported =
                  t.confidence === "high" || t.confidence === "moderate";
                const v1 = v1ByTag.get(t.tag);
                const practiceUrl = practiceUrlFor(active, h, t.tag);

                return (
                  <div key={t.tag} className="bg-card">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => toggleRow(t.tag)}
                      className="grid w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 px-3.5 py-2.5 text-left transition-colors hover:bg-surface/50 cursor-pointer md:grid-cols-[minmax(0,1.4fr)_145px_185px_110px_110px_28px]"
                    >
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="truncate font-mono text-[13px] font-medium text-fg">
                          {t.tag}
                        </span>
                        <span className="font-mono text-[10px] text-subtle">
                          m={t.evidenceMass.toFixed(1)}
                        </span>
                        {t.targetZone.bottleneck && (
                          <Badge
                            variant="negative"
                            className="font-mono text-[9px] px-1.5 py-0"
                          >
                            Band wall
                          </Badge>
                        )}
                        {t.contestComparison.gap && (
                          <Badge
                            variant="warning"
                            className="font-mono text-[9px] px-1.5 py-0"
                          >
                            Contest gap
                          </Badge>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1 justify-self-end md:justify-self-start">
                        <Badge variant={cls.variant}>
                          {t.confidence === "low" ? "Low evidence" : cls.label}
                        </Badge>
                      </div>

                      <div className="col-span-2 flex items-center justify-between gap-3 md:col-span-1">
                        <GapBar
                          proficiency={t.proficiency}
                          relativeGap={t.relativeGap}
                          status={t.status}
                          supported={supported}
                        />
                        <span className="font-mono text-xs text-muted md:hidden">
                          {t.wins} / {t.n} solved
                        </span>
                      </div>

                      <div className="hidden font-mono text-xs text-fg tabular-nums md:block">
                        {t.wins} / {t.n}{" "}
                        <span className="text-muted">({solvePct}%)</span>
                      </div>

                      <div className="hidden items-center gap-2 md:flex">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface">
                          <div
                            className={cn(
                              "h-full rounded-full",
                              t.status === "priority_weakness"
                                ? "bg-negative"
                                : t.status === "relative_weakness"
                                  ? "bg-warning"
                                  : !supported
                                    ? "bg-subtle"
                                    : "bg-accent",
                            )}
                            style={{ width: `${solvePct}%` }}
                          />
                        </div>
                      </div>

                      <ChevronDown
                        className={cn(
                          "hidden h-4 w-4 text-subtle transition-transform md:block",
                          isOpen && "rotate-180 text-fg",
                        )}
                      />
                    </button>

                    {isOpen && (
                      <div className="space-y-3 border-t border-border/70 bg-surface/40 px-4 py-3.5 text-xs">
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                          <div className="rounded-md border border-border bg-card px-3 py-2">
                            <div className="font-mono text-[10px] uppercase tracking-wider text-muted">
                              Evidence &amp; First-try
                            </div>
                            <div className="mt-1 font-mono text-xs text-fg">
                              {t.evidenceMass.toFixed(1)} mass ({t.confidence})
                              · {t.firstTry} first-try
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-muted">
                              {t.status === "coverage_gap"
                                ? "Core coverage gap · "
                                : ""}
                              V1 index:{" "}
                              {v1?.score == null
                                ? "low evidence"
                                : `${v1.score > 0 ? "+" : ""}${v1.score} pts`}
                            </div>
                          </div>

                          <div className="rounded-md border border-border bg-card px-3 py-2">
                            <div className="font-mono text-[10px] uppercase tracking-wider text-muted">
                              Difficulty &amp; Target Zone
                            </div>
                            <div className="mt-1 font-mono text-xs text-fg">
                              Attempted{" "}
                              {t.meanAttemptedDifficulty != null
                                ? Math.round(t.meanAttemptedDifficulty)
                                : "—"}{" "}
                              · Solved{" "}
                              {t.meanSolvedDifficulty != null
                                ? Math.round(t.meanSolvedDifficulty)
                                : "—"}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-muted">
                              Zone {t.targetZone.min}–{t.targetZone.max}:{" "}
                              {t.targetZone.wins}/{t.targetZone.count}
                              {t.saturated ? ` · clipped ${t.saturated}` : ""}
                            </div>
                          </div>

                          <div className="rounded-md border border-border bg-card px-3 py-2">
                            <div className="font-mono text-[10px] uppercase tracking-wider text-muted">
                              Official vs Practice
                            </div>
                            <div className="mt-1 font-mono text-xs text-fg">
                              Official {t.contexts.official.wins}/
                              {t.contexts.official.n} · Practice{" "}
                              {t.contexts.practice.wins}/{t.contexts.practice.n}
                            </div>
                            {(t.contexts.virtual.n > 0 ||
                              t.contexts.outOfCompetition.n > 0) && (
                              <div className="mt-0.5 font-mono text-[11px] text-muted">
                                Virtual {t.contexts.virtual.wins}/
                                {t.contexts.virtual.n} · OOC{" "}
                                {t.contexts.outOfCompetition.wins}/
                                {t.contexts.outOfCompetition.n}
                              </div>
                            )}
                          </div>

                          <div className="rounded-md border border-border bg-card px-3 py-2">
                            <div className="font-mono text-[10px] uppercase tracking-wider text-muted">
                              Recency &amp; Trend
                            </div>
                            <div className="mt-1 font-mono text-xs text-fg">
                              Last 90d: {t.recentCount90d} · Last{" "}
                              {formatAge(t.lastAttemptDays)}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-muted capitalize">
                              Trend: {t.trend.label}
                              {t.stale ? " · stale" : ""}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {t.bands200.map((b) => (
                              <Badge
                                key={b.band}
                                variant="default"
                                className="font-mono text-[10px]"
                              >
                                {b.band}–{b.band + 199}: {b.wins}/{b.n}
                              </Badge>
                            ))}
                          </div>
                          <Button size="xs" variant="primary" asChild>
                            <a
                              href={practiceUrl}
                              onClick={(e) => {
                                e.preventDefault();
                                navigate(practiceUrl);
                              }}
                            >
                              {!supported
                                ? "Diagnose"
                                : t.stale
                                  ? "Re-assess"
                                  : "Practice"}{" "}
                              {t.tag}
                              {target}
                              <ArrowRight className="h-3 w-3" />
                            </a>
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Unseen Curriculum Coverage Gaps */}
      {unseenGaps.length > 0 && (
        <Card>
          <CardHeader className="flex-wrap">
            <div>
              <CardTitle>Unseen core topics ({unseenGaps.length})</CardTitle>
              <CardDescription>
                Core topics for the{" "}
                <span className="font-mono text-fg">
                  {assessment?.curriculumTier ?? "beginner"}
                </span>{" "}
                curriculum tier with no rated attempts in this window. Treated
                as diagnostic opportunities rather than proven weaknesses.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {unseenGaps.map((g) => {
                const url = practiceUrlFor(active, h, g.tag);
                return (
                  <a
                    key={g.tag}
                    href={url}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(url);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface/60 px-2.5 py-1 font-mono text-xs text-fg transition-colors hover:border-accent hover:text-accent"
                  >
                    <span>
                      {g.tag}
                      {target}
                    </span>
                    <ArrowRight className="h-3 w-3 text-subtle" />
                  </a>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
