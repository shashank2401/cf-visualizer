import { useTrainingHandle } from "../Account";
import { practiceUrlFor } from "../trainingRoutes";
import { useContext, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  Clock as ClockIcon,
  Eye,
  EyeOff,
  Search,
  Trophy,
} from "lucide-react";
import type { Overview } from "../../server/api";
import type { forensic } from "../../server/analytics";
import { Clock } from "../Account";
import { calendar } from "../calendar";
import { useData } from "../data";
import { cn, navigate } from "../lib/utils";
import {
  ProblemLink,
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
  const [showList, setShowList] = useState(false);
  const [revealTags, setRevealTags] = useState<Record<number, boolean>>({});
  const [showPractice, setShowPractice] = useState<Record<number, boolean>>({});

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
    <div className="space-y-4">
      {/* Contest Selector & History Controls */}
      <Card>
        <CardHeader className="flex-wrap">
          <div>
            <CardTitle>Contest replay &amp; history</CardTitle>
            <CardDescription>
              {ids.length} observed contests · inspect official runs, virtual
              attempts, submission timelines, and upsolving opportunities
            </CardDescription>
          </div>
          <Button
            size="xs"
            variant="default"
            onClick={() => setShowList((v) => !v)}
            aria-expanded={showList}
          >
            <Trophy className="h-3.5 w-3.5 text-muted" />
            {showList ? "Hide" : "Compare"} recent ({matching.length})
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 transition-transform",
                showList && "rotate-180",
              )}
            />
          </Button>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_160px_minmax(0,1.4fr)]">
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

            <select
              aria-label="Participation"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
              className="h-8 rounded-md border border-border bg-card-elevated px-2.5 text-xs text-fg focus-visible:border-accent focus-visible:outline-none cursor-pointer"
            >
              <option value="">All modes</option>
              <option value="CONTESTANT">Official (CONTESTANT)</option>
              <option value="VIRTUAL">Virtual</option>
            </select>

            <select
              aria-label="Contest"
              value={id ?? ""}
              onChange={(e) => setChosen(+e.target.value)}
              className="h-8 rounded-md border border-border bg-card-elevated px-2.5 text-xs text-fg focus-visible:border-accent focus-visible:outline-none cursor-pointer"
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

          {showList && matching.length > 0 && (
            <div className="max-h-72 overflow-y-auto rounded-md border border-border">
              <Table>
                <TableHeader className="sticky top-0 z-10 bg-surface">
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Contest</TableHead>
                    <TableHead>Participation</TableHead>
                    <TableHead>First AC</TableHead>
                    <TableHead>Accepted / Sent</TableHead>
                    <TableHead>Solved</TableHead>
                    <TableHead>Rating Δ</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {matching.map((i) => {
                    const s = d.contestStats?.[i];
                    const c = ratings.get(i);
                    const delta = c ? c.newRating - c.oldRating : null;
                    return (
                      <TableRow
                        key={i}
                        className={i === id ? "bg-accent-soft/60" : undefined}
                      >
                        <TableCell>
                          <button
                            type="button"
                            onClick={() => {
                              setChosen(i);
                              setShowList(false);
                            }}
                            className="font-medium text-fg hover:text-accent hover:underline text-left cursor-pointer"
                          >
                            {c?.contestName ?? `Contest ${i}`}
                          </button>
                        </TableCell>
                        <TableCell>
                          <div className="flex gap-1">
                            {(s?.modes ?? ["Unknown"]).map((m) => (
                              <Badge
                                key={m}
                                variant={
                                  m === "CONTESTANT"
                                    ? "accent"
                                    : m === "VIRTUAL"
                                      ? "default"
                                      : "outline"
                                }
                                className="font-mono text-[10px]"
                              >
                                {m}
                              </Badge>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted">
                          {s?.first != null
                            ? `${Math.floor(s.first / 60)} min`
                            : "—"}
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          {s ? `${s.ok} / ${s.total}` : "—"}
                        </TableCell>
                        <TableCell className="font-mono font-medium">
                          {s?.solved ?? "—"}
                        </TableCell>
                        <TableCell className="font-mono">
                          {delta != null ? (
                            <Badge
                              variant={
                                delta > 0
                                  ? "positive"
                                  : delta < 0
                                    ? "negative"
                                    : "outline"
                              }
                            >
                              {delta > 0 ? `+${delta}` : delta}
                            </Badge>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          {/* Selected Contest Rating Update Banner */}
          {r && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface/50 px-3.5 py-2.5 text-xs">
              <div className="min-w-0">
                <div className="font-semibold text-fg">{r.contestName}</div>
                <div className="mt-0.5 font-mono text-[11px] text-muted">
                  Rating update {date(r.ratingUpdateTimeSeconds)} · Rank #
                  {r.rank} · {r.oldRating} → {r.newRating}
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
        </CardContent>
      </Card>

      {/* Run Forensics */}
      {!id ? null : error ? (
        <ErrorState message={error.message} onRetry={() => location.reload()} />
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
          const tagsShown = !!revealTags[idx];
          const practiceShown = !!showPractice[idx];
          const focusedSub = g.timeline.find((s) => s.id === focus);

          return (
            <Card key={idx}>
              <CardHeader className="flex-wrap">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={g.mode === "CONTESTANT" ? "accent" : "default"}
                      className="font-mono"
                    >
                      {g.mode}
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
                      className="font-mono text-[10px]"
                    >
                      {v} × {n}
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
                  <div className="font-mono text-[10px] font-medium uppercase tracking-wider text-muted">
                    Submission timeline
                  </div>
                  <div className="flex gap-2 overflow-x-auto pb-1.5">
                    {g.timeline.map((x) => {
                      const ok = x.verdict === "OK";
                      const active = focus === x.id;
                      return (
                        <button
                          key={x.id}
                          type="button"
                          onClick={() => setFocus(active ? undefined : x.id)}
                          aria-pressed={active}
                          className={cn(
                            "inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-mono text-[11px] transition-colors cursor-pointer",
                            ok
                              ? "border-positive/35 bg-positive-soft text-fg"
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
                          <span className={ok ? "text-positive" : "text-muted"}>
                            {x.verdict ?? "Pending"}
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
                    <p className="font-mono text-[11px] text-muted">
                      Intervals between consecutive first ACs:{" "}
                      <span className="text-fg">
                        {g.accepted
                          .slice(1)
                          .map(
                            (t, i) =>
                              `${Math.round((t - g.accepted[i]) / 60)} min`,
                          )
                          .join(" / ")}
                      </span>{" "}
                      (submission gaps, not thinking time).
                    </p>
                  )}
                </div>

                {/* Problem Outcome Table */}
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
                              <Badge variant="positive" className="font-mono">
                                First AC +{Math.floor(x.seconds / 60)} min
                              </Badge>
                            ) : x.solved ? (
                              <Badge variant="positive">
                                Accepted · time unknown
                              </Badge>
                            ) : x.upsolved ? (
                              <Badge variant="accent">
                                Later solved in practice
                              </Badge>
                            ) : (
                              <Badge variant="outline">No contest AC</Badge>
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

                {/* Action Row: Spoiler-guarded tags + Practice separation + Upsolve CTA */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="xs"
                      variant="default"
                      onClick={() =>
                        setRevealTags((prev) => ({
                          ...prev,
                          [idx]: !prev[idx],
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

                    {g.practice.length > 0 && (
                      <Button
                        size="xs"
                        variant="default"
                        onClick={() =>
                          setShowPractice((prev) => ({
                            ...prev,
                            [idx]: !prev[idx],
                          }))
                        }
                      >
                        Practice submissions ({g.practice.length})
                        <ChevronDown
                          className={cn(
                            "h-3.5 w-3.5 transition-transform",
                            practiceShown && "rotate-180",
                          )}
                        />
                      </Button>
                    )}
                  </div>

                  {hasUpsolveTargets &&
                    (!active || active === h.toLowerCase()) && (
                      <Button size="xs" variant="primary" asChild>
                        <a
                          href={upsolveUrl}
                          onClick={(e) => {
                            e.preventDefault();
                            navigate(upsolveUrl);
                          }}
                        >
                          {active
                            ? "Upsolve with " + active
                            : "Set up My Training to upsolve"}
                          <ArrowRight className="h-3 w-3" />
                        </a>
                      </Button>
                    )}
                </div>

                {/* Contest Submissions Table */}
                <div className="space-y-1.5">
                  <div className="font-mono text-[10px] font-medium uppercase tracking-wider text-muted">
                    {g.mode} submissions
                  </div>
                  <SubmissionTable rows={g.timeline} />
                </div>

                {/* Separated Practice Submissions */}
                {practiceShown && g.practice.length > 0 && (
                  <div className="space-y-1.5 border-t border-border pt-3">
                    <div className="font-mono text-[10px] font-medium uppercase tracking-wider text-accent">
                      Practice submissions ({g.practice.length})
                    </div>
                    <SubmissionTable rows={g.practice} />
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}
