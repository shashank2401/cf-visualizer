import { useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  HelpCircle,
  Search,
  Target,
} from "lucide-react";
import type { Overview } from "../../server/api";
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
type StatusFilter = "all" | "weak" | "near" | "strong" | "low";

function classify(t: SkillRow): {
  key: Exclude<StatusFilter, "all">;
  label: string;
  variant: "negative" | "warning" | "default" | "positive" | "outline";
} {
  if (t.score == null)
    return { key: "low", label: "Low evidence", variant: "outline" };
  if (t.score <= -3)
    return { key: "weak", label: "Below reference", variant: "negative" };
  if (t.score >= 3)
    return { key: "strong", label: "Above reference", variant: "positive" };
  return { key: "near", label: "Near reference", variant: "default" };
}

function ResidualBar({ score }: { score: number | null }) {
  if (score == null) {
    return (
      <div className="flex items-center gap-2">
        <div className="h-1.5 w-24 rounded-full bg-surface" />
        <span className="font-mono text-[11px] text-subtle">—</span>
      </div>
    );
  }
  const clamped = Math.max(-25, Math.min(25, score));
  const halfPct = (Math.abs(clamped) / 25) * 50;
  const positive = clamped >= 0;
  return (
    <div className="flex items-center gap-2">
      <div className="relative h-1.5 w-24 overflow-hidden rounded-full bg-surface">
        <span className="absolute left-1/2 top-0 h-full w-px bg-border-strong" />
        <span
          className={cn(
            "absolute top-0 h-full rounded-full",
            score <= -3
              ? "bg-negative"
              : score >= 3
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
          "w-14 shrink-0 whitespace-nowrap text-right font-mono text-xs font-medium tabular-nums",
          score <= -3
            ? "text-negative"
            : score >= 3
              ? "text-positive"
              : "text-fg-secondary",
        )}
      >
        {score > 0 ? `+${score}` : score} pts
      </span>
    </div>
  );
}

export function SkillsView({
  a,
  h,
}: {
  a: Overview["stats"];
  h: string;
}) {
  const [search, setSearch] = useState("");
  const [order, setOrder] = useState<"Index" | "Exposure" | "Unresolved">(
    "Index",
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [showModel, setShowModel] = useState(false);

  const weakCount = a.skills.filter((s) => s.score != null && s.score <= -3).length;
  const strongCount = a.skills.filter((s) => s.score != null && s.score >= 3).length;
  const lowCount = a.skills.filter((s) => s.score == null).length;
  const ratedTopics = a.skills.length - lowCount;

  const list = a.skills
    .filter((s) => {
      if (search && !s.tag.includes(search.trim().toLowerCase())) return false;
      if (statusFilter !== "all" && classify(s).key !== statusFilter)
        return false;
      return true;
    })
    .slice();

  if (order === "Exposure") list.sort((x, y) => y.n - x.n);
  if (order === "Unresolved")
    list.sort((x, y) => y.n - y.wins - (x.n - x.wins) || y.n - x.n);

  const topWeak = a.skills.find((s) => s.score != null && s.score <= -3);

  function toggleRow(tag: string) {
    setExpanded((prev) => ({ ...prev, [tag]: !prev[tag] }));
  }

  return (
    <div className="space-y-4">
      {/* Summary Metric Strip */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-4">
        <MetricCard
          label="Difficulty baseline"
          value={a.base}
          subtext="Reference curve anchor"
        />
        <MetricCard
          label="Below reference"
          value={weakCount}
          valueClassName={weakCount > 0 ? "text-negative" : "text-fg"}
          subtext={
            weakCount > 0
              ? "Index ≤ −3 · practice targets"
              : "No weak topics in window"
          }
        />
        <MetricCard
          label="Above reference"
          value={strongCount}
          valueClassName={strongCount > 0 ? "text-positive" : "text-fg"}
          subtext={`Index ≥ +3 · ${ratedTopics} topics with evidence`}
        />
        <MetricCard
          label="Low-evidence topics"
          value={lowCount}
          valueClassName="text-muted"
          subtext="< 3 weighted observations"
        />
      </div>

      {/* Actionable Practice Recommendation */}
      {topWeak && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border border-l-2 border-l-negative bg-card px-4 py-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-negative-soft text-negative">
              <Target className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-negative">
                  Highest-leverage topic
                </span>
                <span className="font-semibold text-fg">{topWeak.tag}</span>
                <Badge variant="negative" className="font-mono">
                  {topWeak.score} pts
                </Badge>
              </div>
              <p className="mt-0.5 text-xs text-muted">
                {topWeak.n - topWeak.wins} of {topWeak.n} rated attempts
                unresolved · {topWeak.weight.toFixed(1)} weighted observations.
              </p>
            </div>
          </div>
          <Button size="sm" variant="primary" asChild>
            <a
              href={`/u/${h}/practice?topic=${encodeURIComponent(topWeak.tag)}`}
              onClick={(e) => {
                e.preventDefault();
                navigate(
                  `/u/${h}/practice?topic=${encodeURIComponent(topWeak.tag)}`,
                );
              }}
            >
              Practice {topWeak.tag}
              <ArrowRight className="h-3.5 w-3.5" />
            </a>
          </Button>
        </div>
      )}

      {/* Main Skill Diagnostics Card */}
      <Card>
        <CardHeader className="flex-wrap">
          <div>
            <CardTitle>Difficulty-adjusted skill evidence</CardTitle>
            <CardDescription>
              Compares solve outcomes against an expected rating curve anchored
              at {a.base}. Topics with fewer than 3 weighted observations stay
              marked as low evidence.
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
          <div className="border-b border-border bg-surface/60 px-4 py-3 text-xs leading-relaxed text-muted">
            A first-try solve earns <span className="font-mono text-fg">1.0</span>,
            a later solve <span className="font-mono text-fg">0.8</span>. We
            subtract a difficulty-adjusted expected rate, split each observation
            across problem tags, discount attempts older than 90 days (0.65×),
            and apply shrinkage with 8 neutral observations. Results reflect
            public attempts and unknown editorial use — scores are index points,
            not probabilities.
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
                    ["all", `All (${a.skills.length})`],
                    ["weak", `Below (${weakCount})`],
                    ["strong", `Above (${strongCount})`],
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
                onChange={(e) =>
                  setOrder(
                    e.target.value as "Index" | "Exposure" | "Unresolved",
                  )
                }
                className="h-8 rounded-md border border-border bg-card-elevated px-2.5 text-xs text-fg focus-visible:border-accent focus-visible:outline-none cursor-pointer"
              >
                <option value="Index">Index</option>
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
              <div className="hidden grid-cols-[minmax(0,1.4fr)_130px_160px_110px_120px_28px] items-center gap-3 bg-surface/60 px-3.5 py-2 font-mono text-[10px] font-medium uppercase tracking-wider text-muted md:grid">
                <span>Topic</span>
                <span>Classification</span>
                <span>Residual vs curve</span>
                <span>Solved</span>
                <span>Solve rate</span>
                <span />
              </div>

              {list.map((t) => {
                const cls = classify(t);
                const isOpen = !!expanded[t.tag];
                const old = t.n - t.recent;
                const solvePct = t.n ? Math.round((t.wins / t.n) * 100) : 0;
                const practiceUrl = `/u/${h}/practice?topic=${encodeURIComponent(t.tag)}`;

                return (
                  <div key={t.tag} className="bg-card">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => toggleRow(t.tag)}
                      className="grid w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 px-3.5 py-2.5 text-left transition-colors hover:bg-surface/50 cursor-pointer md:grid-cols-[minmax(0,1.4fr)_130px_160px_110px_120px_28px]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="truncate font-mono text-[13px] font-medium text-fg">
                          {t.tag}
                        </span>
                        <span className="font-mono text-[10px] text-subtle">
                          w={t.weight.toFixed(1)}
                        </span>
                      </div>

                      <div className="justify-self-end md:justify-self-start">
                        <Badge variant={cls.variant}>{cls.label}</Badge>
                      </div>

                      <div className="col-span-2 flex items-center justify-between gap-3 md:col-span-1">
                        <ResidualBar score={t.score} />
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
                              cls.key === "weak"
                                ? "bg-negative"
                                : cls.key === "low"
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
                              Confidence &amp; First-try
                            </div>
                            <div className="mt-1 font-mono text-xs text-fg">
                              {t.weight.toFixed(1)} weighted obs · {t.first}{" "}
                              first-try
                            </div>
                          </div>
                          <div className="rounded-md border border-border bg-card px-3 py-2">
                            <div className="font-mono text-[10px] uppercase tracking-wider text-muted">
                              Mean difficulty
                            </div>
                            <div className="mt-1 font-mono text-xs text-fg">
                              Attempted {Math.round(t.sum / t.n)} · Solved{" "}
                              {t.wins ? Math.round(t.winSum / t.wins) : "—"}
                            </div>
                          </div>
                          <div className="rounded-md border border-border bg-card px-3 py-2">
                            <div className="font-mono text-[10px] uppercase tracking-wider text-muted">
                              Official vs Practice
                            </div>
                            <div className="mt-1 font-mono text-xs text-fg">
                              Official {t.officialWins}/{t.official} · Practice{" "}
                              {t.practiceWins}/{t.practice}
                            </div>
                          </div>
                          <div className="rounded-md border border-border bg-card px-3 py-2">
                            <div className="font-mono text-[10px] uppercase tracking-wider text-muted">
                              Recency split
                            </div>
                            <div className="mt-1 font-mono text-xs text-fg">
                              Last 90d {t.recentWins}/{t.recent} · Earlier{" "}
                              {t.wins - t.recentWins}/{old}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {Object.entries(t.bands)
                              .sort((x, y) => Number(x[0]) - Number(y[0]))
                              .map(([k, v]) => (
                                <Badge
                                  key={k}
                                  variant="default"
                                  className="font-mono text-[10px]"
                                >
                                  {k}–{+k + 399}: {v.wins}/{v.n}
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
                              {t.score == null ? "Explore" : "Practice"} {t.tag}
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
    </div>
  );
}
