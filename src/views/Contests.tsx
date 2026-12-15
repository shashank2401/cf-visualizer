import { useTrainingHandle } from "../Account";
import { practiceUrlFor } from "../trainingRoutes";
import { useContext, useState } from "react";
import {
  ArrowRight,
  Clock as ClockIcon,
  Eye,
  EyeOff,
  Search,
} from "lucide-react";
import type { Overview } from "../../server/api";
import type { forensic } from "../../server/analytics";
import { Clock } from "../Account";
import { calendar } from "../calendar";
import { useData } from "../data";
import { cn, navigate } from "../lib/utils";
import {
  ProblemLink,
  formatModeLabel,
  formatVerdict,
  RatingPill,
  VerdictBadge,
} from "../components/ProblemLink";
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
import { Skeleton } from "../components/ui/skeleton";
import { EmptyState, ErrorState } from "../components/ui/state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/table";
import { SubmissionTable } from "./Submissions";

export function ContestsView({
  d,
  h,
  version,
}: {
  d: Overview;
  h: string;
  version: string;
}) {
  const active = useTrainingHandle();
  const upsolveUrl = practiceUrlFor(active, h, undefined, true);
  const zone = useContext(Clock);
  const date = calendar(zone);
  const [term, setTerm] = useState("");
  const [mode, setMode] = useState("");
  const [focus, setFocus] = useState<number>();

  const [revealTags, setRevealTags] = useState<Record<number, boolean>>({});

  const ratings = new Map(d.ratings.map((r) => [r.contestId, r]));
  const ids = [...new Set([...ratings.keys()].reverse().concat(d.events))];
  const matching = ids.filter(
    (i) =>
      (!mode || d.contestStats?.[i]?.modes.includes(mode)) &&
      (i + " " + (ratings.get(i)?.contestName ?? ""))
        .toLowerCase()
        .includes(term.toLowerCase()),
  );
  const [chosen, setChosen] = useState<number>();
  const id = matching.find((i) => i === chosen) ?? matching[0];
  const { data, error } = useData<ReturnType<typeof forensic>>(
    h + "/contest/" + id,
    version,
    !!id,
  );

  if (!ids.length) {
    return (
      <EmptyState
        title="No contest history available"
        description="Official and virtual contest runs will appear here once public contest submissions or rating updates are present."
      />
    );
  }

  const r = id ? ratings.get(id) : undefined;
  const ratingDelta = r ? r.newRating - r.oldRating : null;

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[258px_minmax(0,1fr)] xl:grid-cols-[292px_minmax(0,1fr)]">
      <Card className="overflow-hidden lg:sticky lg:top-18">
        <div className="space-y-3 p-3">
          <h2 className="hidden px-1 font-semibold lg:block">
            Contests <Badge>{matching.length}</Badge>
          </h2>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle" />
            <Input
              placeholder="Find contest by name or ID…"
              aria-label="Find contest"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              className="h-8 pl-8 text-xs"
            />
          </div>

          <div className="segments">
            {["", "CONTESTANT", "VIRTUAL"].map((v) => (
              <button
                key={v}
                aria-pressed={mode === v}
                onClick={() => setMode(v)}
              >
                {v ? formatModeLabel(v) : "All"}
              </button>
            ))}
          </div>
          <select
            aria-label="Contest"
            value={id ?? ""}
            onChange={(e) => setChosen(+e.target.value)}
            className="w-full lg:hidden h-8 rounded-md border border-border bg-card-elevated px-2.5 text-xs text-fg focus-visible:border-accent focus-visible:outline-none cursor-pointer"
          >
            {matching.map((i) => (
              <option key={i} value={i}>
                {ratings.get(i)?.contestName ?? "Contest " + i} ·{" "}
                {d.contestStats?.[i]?.solved ?? 0} solved
                {ratings.has(i) ? " · #" + ratings.get(i)?.rank : ""}
              </option>
            ))}
          </select>
        </div>

        {!matching.length && (
          <EmptyState
            title="No matching contests"
            description="Try a different contest ID, name, or participation mode."
            action={
              <Button
                size="sm"
                onClick={() => {
                  setTerm("");
                  setMode("");
                }}
              >
                Clear filters
              </Button>
            }
          />
        )}

        <div className="hidden max-h-[calc(100dvh-244px)] divide-y divide-border overflow-auto lg:block">
          {matching.map((i) => {
            const c = ratings.get(i),
              stats = d.contestStats?.[i],
              delta = c ? c.newRating - c.oldRating : null;
            return (
              <button
                key={i}
                aria-pressed={i === id}
                onClick={() => {
                  setChosen(i);
                  window.scrollTo(0, 0);
                }}
                className="w-full space-y-2 p-4 text-left hover:bg-surface aria-pressed:bg-accent-soft aria-pressed:shadow-[inset_3px_0_var(--accent)]"
              >
                <span className="block text-[13px] font-semibold">
                  {c?.contestName ?? "Contest " + i}
                </span>
                <span className="flex items-center gap-2 text-xs text-muted">
                  {stats ? stats.solved + " solved" : "—"}
                  {c && " · #" + c.rank}
                  {delta != null && (
                    <Badge
                      className="ml-auto"
                      variant={delta >= 0 ? "positive" : "negative"}
                    >
                      {delta > 0 ? "+" : ""}
                      {delta}
                    </Badge>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </Card>
      <div className="min-w-0 space-y-4">
        {/* Selected Contest Rating Update Banner */}
        {r && (
          <div className="flex flex-wrap items-center justify-between gap-3 hero-wash p-5 text-xs">
            <div className="min-w-0">
              <div className="text-lg font-semibold text-fg">
                {r.contestName}
              </div>
              <div className="mt-0.5 text-xs text-muted">
                Rating update {date(r.ratingUpdateTimeSeconds)} · Rank #{r.rank}{" "}
                · {r.oldRating} → {r.newRating}
              </div>
            </div>
            {ratingDelta != null && (
              <Badge
                variant={
                  ratingDelta > 0
                    ? "positive"
                    : ratingDelta < 0
                      ? "negative"
                      : "outline"
                }
                className="font-mono text-xs"
              >
                {ratingDelta > 0 ? `+${ratingDelta}` : ratingDelta}
              </Badge>
            )}
          </div>
        )}
        {/* Run Forensics */}
        {!id ? null : error ? (
          <ErrorState
            message={error.message}
            onRetry={() => location.reload()}
          />
        ) : !data ? (
          <Skeleton className="h-64 w-full" />
        ) : !data.length ? (
          <EmptyState
            title="No contest submissions found"
            description="This contest has a rating update without public contest-mode submissions."
          />
        ) : (
          data.map((g, idx) => {
            const hasUpsolveTargets = g.problems.some(
              (p) => !p.solved && !p.upsolved,
            );
            const run = id * 1000 + idx;
            const tagsShown = !!revealTags[run];

            const focusedSub = g.timeline.find((s) => s.id === focus);

            return (
              <Card key={run}>
                <CardHeader className="flex-wrap">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={g.mode === "CONTESTANT" ? "accent" : "default"}
                      >
                        {formatModeLabel(g.mode)}
                      </Badge>
                      <CardTitle>{g.timeline.length} submissions</CardTitle>
                      {g.verdicts.OK === g.timeline.length && (
                        <Badge variant="positive">100% accepted</Badge>
                      )}
                    </div>
                    <CardDescription className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px]">
                      <span className="inline-flex items-center gap-1">
                        <ClockIcon className="h-3 w-3" />
                        {g.start
                          ? `Start ${new Date(g.start * 1000).toLocaleString("sv-SE", { timeZone: zone })}`
                          : "Start unknown"}
                      </span>
                      <span>·</span>
                      <span>
                        {g.accepted.length
                          ? `First AC +${Math.floor(g.accepted[0] / 60)} min`
                          : "No timed acceptance"}
                      </span>
                    </CardDescription>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {Object.entries(g.verdicts).map(([v, n]) => (
                      <Badge
                        key={v}
                        variant={
                          v === "OK"
                            ? "positive"
                            : v === "WRONG_ANSWER" || v === "RUNTIME_ERROR"
                              ? "negative"
                              : "outline"
                        }
                        className="text-xs"
                      >
                        {formatVerdict(v)} × {n}
                      </Badge>
                    ))}
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  <p className="text-[11px] text-muted">
                    Observed problems only. Missing problems have unknown
                    participation. Virtual runs use inferred starts where
                    possible.
                  </p>

                  {/* Interactive Submission Timeline */}
                  <div className="space-y-2">
                    <div className="eyebrow">Submission timeline</div>
                    <div className="flex gap-2 overflow-x-auto py-2 px-1 bg-[linear-gradient(var(--border),var(--border))] bg-center bg-size-[100%_2px] bg-no-repeat">
                      {g.timeline.map((x) => {
                        const ok = x.verdict === "OK";
                        const active = focus === x.id;
                        return (
                          <button
                            key={x.id}
                            aria-label={
                              x.problem.index +
                              " · " +
                              formatVerdict(x.verdict ?? "PENDING")
                            }
                            type="button"
                            onClick={() => setFocus(active ? undefined : x.id)}
                            aria-pressed={active}
                            className={cn(
                              "inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-mono text-[11px] transition-colors cursor-pointer",
                              ok
                                ? "border-positive/35 bg-card text-positive"
                                : "border-warning/35 bg-surface text-fg-secondary",
                              active && "ring-2 ring-accent",
                            )}
                          >
                            <span className="font-semibold text-fg">
                              {x.problem.index}
                            </span>
                            <span className="text-muted">
                              {x.relativeTimeSeconds != null &&
                              x.relativeTimeSeconds < 2147483647
                                ? `+${Math.floor(x.relativeTimeSeconds / 60)}m`
                                : "—"}
                            </span>
                            <span
                              className={ok ? "text-positive" : "text-muted"}
                            >
                              {ok ? "✓" : "×"}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {focusedSub && (
                      <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface/60 px-3 py-2 text-xs">
                        <ProblemLink p={focusedSub.problem} />
                        <span className="text-muted">·</span>
                        <span className="font-mono text-muted">
                          {focusedSub.programmingLanguage}
                        </span>
                        <VerdictBadge verdict={focusedSub.verdict} />
                      </div>
                    )}

                    {g.accepted.length > 1 && (
                      <p className="text-xs text-muted">
                        Time between first acceptances{" "}
                        <span className="text-fg">
                          {g.accepted
                            .slice(1)
                            .map(
                              (t, i) =>
                                `${Math.round((t - g.accepted[i]) / 60)} min`,
                            )
                            .join(" / ")}
                        </span>{" "}
                        (includes breaks).
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="mr-auto text-sm font-semibold">Scorecard</h3>{" "}
                    <Button
                      size="xs"
                      variant="default"
                      onClick={() =>
                        setRevealTags((prev) => ({
                          ...prev,
                          [run]: !prev[run],
                        }))
                      }
                    >
                      {tagsShown ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                      {tagsShown ? "Hide problem tags" : "Reveal problem tags"}
                    </Button>
                    {hasUpsolveTargets &&
                      (!active || active === h.toLowerCase()) && (
                        <Button size="sm" variant="primary" asChild>
                          <a
                            href={upsolveUrl}
                            onClick={(e) => {
                              e.preventDefault();
                              navigate(upsolveUrl);
                            }}
                          >
                            Upsolve missed <ArrowRight size={14} />
                          </a>
                        </Button>
                      )}
                  </div>
                  <div className="overflow-hidden rounded-md border border-border">
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead>Problem</TableHead>
                          <TableHead>Difficulty</TableHead>
                          <TableHead>Attempts</TableHead>
                          <TableHead>Outcome</TableHead>
                          {tagsShown && <TableHead>Tags</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {g.problems.map((x) => (
                          <TableRow key={x.p.index}>
                            <TableCell>
                              <ProblemLink p={x.p} />
                            </TableCell>
                            <TableCell>
                              <RatingPill rating={x.p.rating} />
                            </TableCell>
                            <TableCell className="font-mono text-xs text-muted">
                              {x.failed} failed
                            </TableCell>
                            <TableCell>
                              {x.seconds != null ? (
                                <Badge variant="positive">
                                  Solved +{Math.floor(x.seconds / 60)} min
                                </Badge>
                              ) : x.solved ? (
                                <Badge variant="positive">
                                  Accepted · time unknown
                                </Badge>
                              ) : x.upsolved ? (
                                <Badge variant="accent">Upsolved later</Badge>
                              ) : (
                                <Badge variant="negative">Missed</Badge>
                              )}
                            </TableCell>
                            {tagsShown && (
                              <TableCell className="text-xs text-muted">
                                {x.p.tags.length ? x.p.tags.join(", ") : "—"}
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>

                  <details className="space-y-3">
                    <summary className="eyebrow">
                      Contest submissions ({g.timeline.length})
                    </summary>
                    <SubmissionTable rows={g.timeline} />
                  </details>
                  {g.practice.length > 0 && (
                    <details className="space-y-3">
                      <summary className="eyebrow">
                        Practice submissions ({g.practice.length})
                      </summary>
                      <SubmissionTable rows={g.practice} />
                    </details>
                  )}
                </CardContent>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
