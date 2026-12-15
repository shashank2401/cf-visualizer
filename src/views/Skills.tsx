import { useState } from "react";
import { ChevronDown, ArrowRight, HelpCircle, Search } from "lucide-react";
import type { Overview } from "../../server/api";
import { useTrainingHandle } from "../Account";
import { practiceUrlFor } from "../trainingRoutes";
import { topicLabel, Gauge, groupOf, Spotlight } from "../components/Readiness";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
const groups = [
  "Needs focus",
  "Needs refresh",
  "On track & strengths",
  "Not enough data yet",
];
export function SkillsView({ a, h }: { a: Overview["stats"]; h: string }) {
  const active = useTrainingHandle();
  const [search, setSearch] = useState("");
  const [order, setOrder] = useState("Priority");
  const [grouped, setGrouped] = useState(true);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [showModel, setShowModel] = useState(false);
  const { topics, coverageGaps, anchorB, userProficiency } = a.assessment;
  const list = [
    ...topics,
    ...coverageGaps.filter((g) => !topics.some((t) => t.tag === g.tag)),
  ].filter((t) =>
    [t.tag, topicLabel(t.tag)].some((name) =>
      name.toLowerCase().includes(search.trim().toLowerCase()),
    ),
  );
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-2xl font-semibold">Skill Map</h2>
          <p className="mt-1 text-sm text-muted">
            Estimated topic readiness relative to{" "}
            {userProficiency == null
              ? "the starting estimate"
              : "the overall level"}{" "}
            of ~{Math.round(userProficiency ?? anchorB)}.
          </p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={showModel}
          onClick={() => setShowModel(!showModel)}
        >
          <HelpCircle size={15} />
          How estimates work
        </Button>
      </div>
      {showModel && (
        <div className="space-y-1.5 border-b border-border bg-surface/60 px-4 py-3 text-xs leading-relaxed text-muted">
          <p>
            Each rated judged problem receives a graded outcome (first-try AC{" "}
            <span className="font-mono text-fg">1.0</span>, 2 tries{" "}
            <span className="font-mono text-fg">0.85</span>, 3–4 tries{" "}
            <span className="font-mono text-fg">0.72</span>, 5+ tries{" "}
            <span className="font-mono text-fg">0.60</span>, timed miss upsolved
            in practice <span className="font-mono text-fg">0.55</span>,
            unresolved <span className="font-mono text-fg">0.0</span>), split
            equally across unique tags with neutral context weights and a
            120-day recency decay (floor 0.20). A regularized 400-scale logistic
            fit (4 pseudo-observations) estimates descriptive difficulty levels
            and flags target-band bottlenecks in [{anchorB - 200},{" "}
            {anchorB + 300}].
          </p>
          <p>
            These estimates describe past performance. Actual ratings and future
            solve probabilities may differ. A bottleneck requires sufficient
            evidence and a gap of at least 0.12 below the expected outcome. The
            legacy V1 residual index (shrinkage with 8 neutral observations)
            remains preserved in each topic&apos;s details.
          </p>
        </div>
      )}

      <Spotlight h={h} topics={topics} gaps={coverageGaps} />
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative mr-auto w-full sm:w-56">
          <Search className="absolute top-2.5 left-3 text-muted" size={16} />
          <Input
            className="pl-9"
            aria-label="Filter topics"
            placeholder="Filter topics…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <div className="segments">
          {["Grouped", "All sorted"].map((v, i) => (
            <button
              key={v}
              aria-pressed={grouped === (i === 0)}
              onClick={() => setGrouped(!i)}
            >
              {v}
            </button>
          ))}
        </div>
        <select
          className="h-9 min-w-0 max-w-40 rounded-lg border border-border bg-card px-2 text-xs"
          aria-label="Sort topics"
          value={order}
          onChange={(e) => setOrder(e.target.value)}
        >
          <option>Priority</option>
          <option value="Proficiency">Readiness level</option>
          <option value="Exposure">Most practiced</option>
          <option value="Unresolved">Most unresolved</option>
        </select>
      </div>
      {!list.length && (
        <p className="panel p-5 text-sm text-muted">
          {search
            ? "No matching topics. Try a shorter search."
            : "Solve a few rated problems to build a skill map."}
        </p>
      )}
      {(grouped ? groups : ["All topics"]).map((name, i) => {
        const rows = list.filter((t) => !grouped || groupOf(t) === i);
        if (!rows.length) return null;
        return (
          <details
            key={name}
            open={i !== 3 || !!search || rows.length === list.length}
            className="group"
          >
            <summary className="flex items-center gap-2 py-1 text-[15px]">
              <ChevronDown
                size={16}
                className="-rotate-90 transition-transform group-open:rotate-0"
              />
              {name}
              <Badge>{rows.length}</Badge>
              {i === 3 && (
                <span className="ml-auto hidden text-xs font-normal text-muted sm:inline">
                  Try a few problems to measure readiness
                </span>
              )}
            </summary>
            <div className="panel mt-2 divide-y divide-border overflow-hidden">
              {rows.map((t) => {
                const sparse = groupOf(t) === 3;
                const gap =
                  t.relativeGap == null ? null : Math.round(t.relativeGap);
                const z = t.targetZone;
                const open = !!expanded[t.tag];
                const score = a.skills.find((v) => v.tag === t.tag)?.score;
                return (
                  <article key={topicLabel(t.tag)}>
                    <button
                      aria-expanded={open}
                      onClick={() =>
                        setExpanded({ ...expanded, [t.tag]: !open })
                      }
                      className="grid w-full grid-cols-[1fr_auto_auto] items-center gap-3 p-4 text-left text-sm hover:bg-surface/60 md:grid-cols-[minmax(0,1.2fr)_1.35fr_104px_16px] xl:px-5"
                    >
                      <span className="flex flex-wrap items-center gap-2 font-semibold">
                        <span className="first-letter:uppercase">
                          {topicLabel(t.tag)}
                        </span>
                        {sparse ? (
                          <Badge>{t.n ? "Low evidence" : "Unseen"}</Badge>
                        ) : t.stale ? (
                          <Badge variant="warning">Refresh</Badge>
                        ) : z.bottleneck ? (
                          <Badge variant="negative">
                            Stuck at {z.min}–{z.max}
                          </Badge>
                        ) : t.contestComparison.gap ? (
                          <Badge variant="warning">Harder in contests</Badge>
                        ) : t.status === "strength" ? (
                          <Badge variant="positive">Strength</Badge>
                        ) : null}
                      </span>
                      <span className="col-span-3 flex items-center gap-4 max-md:row-start-2 md:col-span-1">
                        {!sparse && t.proficiency != null && gap != null ? (
                          <>
                            <span className="flex-1">
                              <Gauge gap={gap} />
                            </span>
                            <span className="w-28 text-right font-mono text-xs">
                              ~{Math.round(t.proficiency)}{" "}
                              <span
                                className={
                                  gap < 0 ? "text-negative" : "text-positive"
                                }
                              >
                                ({gap > 0 ? "+" : ""}
                                {gap})
                              </span>
                            </span>
                          </>
                        ) : (
                          <span className="hidden text-xs text-muted md:block">
                            No reliable estimate
                          </span>
                        )}
                      </span>
                      <span className="text-right font-mono text-xs">
                        {t.n ? (
                          <>
                            {t.wins}/{t.n}{" "}
                            <span className="text-muted">
                              · {Math.round((t.wins / t.n) * 100)}%
                            </span>
                          </>
                        ) : (
                          "—"
                        )}
                      </span>
                      <ChevronDown
                        size={16}
                        className={
                          open ? "rotate-180 text-accent" : "text-muted"
                        }
                      />
                    </button>
                    {open && (
                      <div className="space-y-4 border-t border-border bg-surface/50 p-5 text-xs text-muted">
                        <div className="flex flex-wrap gap-2">
                          {t.bands200.map((b) => (
                            <Badge
                              key={b.band}
                              variant={
                                z.bottleneck &&
                                b.band <= z.max &&
                                b.band + 199 >= z.min
                                  ? "negative"
                                  : b.wins === b.n
                                    ? "positive"
                                    : "outline"
                              }
                            >
                              {b.band}–{b.band + 199} · {b.wins}/{b.n}
                            </Badge>
                          ))}
                        </div>
                        <div className="flex flex-wrap items-center gap-4 sm:gap-8">
                          <div>
                            Official vs practice
                            <p className="mt-1 font-medium text-fg">
                              {t.contexts.official.wins}/{t.contexts.official.n}{" "}
                              vs {t.contexts.practice.wins}/
                              {t.contexts.practice.n}
                            </p>
                          </div>
                          {[
                            ["Virtual", t.contexts.virtual],
                            ["Out of contest", t.contexts.outOfCompetition],
                          ].map(
                            ([label, c]) =>
                              typeof c !== "string" &&
                              c.n > 0 && (
                                <span key={String(label)}>
                                  {String(label)} {c.wins}/{c.n}
                                </span>
                              ),
                          )}
                          <div>
                            First try
                            <p className="mt-1 font-medium text-fg">
                              {t.firstTry} solved
                            </p>
                          </div>
                          <div>
                            Last 90 days
                            <p className="mt-1 font-medium text-fg">
                              {t.recentCount90d} attempts ·{" "}
                              {t.trend.label === "insufficient"
                                ? "Too early for a trend"
                                : t.trend.label}
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="primary"
                            className="ml-auto"
                            asChild
                          >
                            <a href={practiceUrlFor(active, h, t.tag)}>
                              {sparse ? "Explore" : "Practice"}{" "}
                              {topicLabel(t.tag)}
                              <ArrowRight size={14} />
                            </a>
                          </Button>
                        </div>
                        <details>
                          <summary>Model telemetry</summary>
                          <p className="mt-2 leading-6">
                            Evidence mass {t.evidenceMass.toFixed(1)} (
                            {t.confidence}) · Clipped {t.saturated || "none"} ·
                            Legacy V1 index{" "}
                            {score == null ? "unavailable" : score + " pts"} ·
                            Target range {z.min}–{z.max} ({z.wins}/{z.count})
                            <br />
                            Average difficulty attempted{" "}
                            {t.meanAttemptedDifficulty?.toFixed(0) ?? "—"} ·
                            solved {t.meanSolvedDifficulty?.toFixed(0) ?? "—"} ·
                            Last attempt{" "}
                            {t.lastAttemptDays == null
                              ? "unknown"
                              : Math.round(t.lastAttemptDays) + " days ago"}
                          </p>
                        </details>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </details>
        );
      })}
    </div>
  );
}
