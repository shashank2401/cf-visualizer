import { useEffect, useState } from "react";
import { calendar, shift } from "./calendar";
import { detectPublicAcCandidate, type EvidenceMap } from "../server/learning";
import {
  isAssignmentCompleted,
  type WorkspaceAssignment,
} from "../server/workspace";
import {
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Flame,
  HelpCircle,
  Play,
  RotateCcw,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import type {
  MistakeIntelligence,
  PartitionedRevisionQueue,
  TrainingProgress,
} from "../server/learning";
import {
  classifyAssignment,
  type Workspace,
  type WorkspaceSession,
} from "../server/workspace";
import { navigate } from "./lib/utils";
import { topicLabel } from "./components/Readiness";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "./components/ui/card";
import { EmptyState } from "./components/ui/state";

function sessionBadgeVariant(
  state: WorkspaceSession["state"],
): "positive" | "accent" | "warning" | "outline" {
  if (state === "Completed") return "positive";
  if (state === "Active") return "accent";
  if (state === "Abandoned") return "outline";
  return "warning";
}

function pct(value: number | null): string {
  return value === null ? "—" : `${Math.round(value * 100)}%`;
}

function Elapsed({ start }: { start: number }) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const elapsed = Math.max(0, Math.floor((now - start) / 1000));
  return (
    <span className="font-mono text-base font-semibold text-fg">
      {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}
    </span>
  );
}
function Week({ doc, zone }: { doc: Workspace; zone: string }) {
  const day = calendar(zone),
    now = Date.now();
  const days = Array.from({ length: 7 }, (_, i) =>
    shift(day(now / 1000), i - 6),
  );
  const counts = days.map(() => 0);
  function add(at: number) {
    if (at <= 0 || at > now) return;
    const i = days.indexOf(day(at / 1000));
    if (i >= 0) counts[i]++;
  }
  for (const session of doc.sessions)
    for (const item of session.items as WorkspaceAssignment[])
      if (isAssignmentCompleted(item))
        add(
          item.recordedAt ??
            item.done ??
            session.ended ??
            session.started ??
            session.created,
        );
  for (const note of Object.values(doc.notes))
    for (const review of note.reviews ?? []) add(review.at);
  return (
    <div className="mt-5 flex justify-between gap-2">
      {days.map((d, i) => (
        <div
          key={d}
          className="flex flex-1 flex-col items-center gap-2 text-xs text-muted"
          aria-label={d + " · " + counts[i] + " solves and reviews"}
          title={d + " · " + counts[i] + " solves and reviews"}
        >
          <div className="flex h-20 w-full max-w-9 items-end overflow-hidden rounded-lg bg-surface">
            <div
              className="w-full rounded-lg bg-accent"
              style={{
                height: (counts[i] / Math.max(1, ...counts)) * 100 + "%",
              }}
            />
          </div>
          {new Date(d).toLocaleDateString("en-US", {
            weekday: "short",
            timeZone: "UTC",
          })}
        </div>
      ))}
    </div>
  );
}
export function TodayPanel({
  doc,
  zone,
  evidence,
  onStart,
  nextSession,
  queue,
  progress,
  mistakes,
  onOpenPlan,
  onOpenRevision,
}: {
  doc: Workspace;
  zone: string;
  evidence?: EvidenceMap;
  onStart: (s: WorkspaceSession) => Promise<void>;
  nextSession: WorkspaceSession | undefined;
  queue: PartitionedRevisionQueue;
  progress: TrainingProgress;
  mistakes: MistakeIntelligence;
  onOpenPlan: (s?: WorkspaceSession) => void;
  onOpenRevision: (filter: "due" | "retry" | "all" | "patterns") => void;
}) {
  const nextDone = nextSession
    ? nextSession.items.filter((i) => {
        const cls = classifyAssignment(i);
        return (
          cls === "independent" ||
          cls === "hint" ||
          cls === "editorial" ||
          cls === "unknown_completed"
        );
      }).length
    : 0;
  const nextStuck = nextSession
    ? nextSession.items.filter((i) => classifyAssignment(i) === "stuck").length
    : 0;

  const due = queue.counts.dueRevisions,
    week = progress.recent7d;
  const live = nextSession?.state === "Active";
  const top = mistakes.byCategory[0];
  const candidates =
    nextSession?.items.filter((i) =>
      detectPublicAcCandidate(nextSession, i, evidence),
    ).length ?? 0;
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <section className="hero-wash relative isolate col-span-full flex flex-wrap items-center justify-between gap-6 overflow-hidden p-6 sm:p-8">
        <svg
          className="pointer-events-none absolute right-0 -z-10 h-full w-1/2 text-accent opacity-[.14]"
          viewBox="0 0 500 180"
          preserveAspectRatio="none"
          fill="none"
          aria-hidden="true"
        >
          {Array.from({ length: 21 }, (_, i) => (
            <path
              key={i}
              d={`M0 ${205 + i * 4} C210 ${170 - i * 14} 245 ${300 - i * 8} 520 ${28 - i * 6}`}
              stroke="currentColor"
            />
          ))}
        </svg>
        <div className="space-y-3">
          <p className="flex items-center gap-2 text-sm font-semibold text-accent">
            <Sparkles size={16} />
            Your next move
          </p>
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            {nextSession
              ? (live ? "Continue your " : "Start your ") +
                nextSession.settings.mode +
                " session"
              : due
                ? "Recall " + due + " key " + (due === 1 ? "idea" : "ideas")
                : "Build a balanced practice set"}
          </h2>
          {nextSession ? (
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
              <span className="flex gap-1">
                {nextSession.items.map((item, i) => (
                  <span
                    key={i}
                    className={
                      "size-3 rounded-full border " +
                      (isAssignmentCompleted(item)
                        ? "border-accent bg-accent"
                        : "border-border-strong bg-card")
                    }
                  />
                ))}
              </span>
              {nextDone} of {nextSession.items.length} solved{" "}
              {nextStuck ? " · " + nextStuck + " stuck" : ""}
              <span>
                {live && nextSession.started ? (
                  <>
                    <Elapsed start={nextSession.started} /> /{" "}
                  </>
                ) : null}
                {nextSession.settings.minutes} min
              </span>
              {candidates > 0 && (
                <Badge variant="accent">{candidates} to confirm</Badge>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted">
              {due
                ? "Allow about " + 2 * due + " minutes for your due reviews."
                : "Start at your level, then stretch with a harder problem."}
            </p>
          )}
        </div>
        <Button
          size="lg"
          variant="primary"
          onClick={() =>
            nextSession
              ? live
                ? onOpenPlan(nextSession)
                : void onStart(nextSession)
              : due
                ? onOpenRevision("due")
                : navigate("/training/practice?mode=Balanced")
          }
        >
          <Play size={15} />
          {nextSession
            ? live
              ? "Resume session"
              : "Start practice"
            : due
              ? "Start Focus Review"
              : "Plan balanced practice"}
          <ArrowRight size={15} />
        </Button>
      </section>
      <section className="panel flex flex-col gap-4 p-5 sm:p-6">
        <h2 className="flex items-center gap-2 font-semibold">
          <CalendarClock size={18} className="text-accent" />
          Review queue
          <Badge className="ml-auto" variant={due ? "warning" : "positive"}>
            {due ? due + " due" : "All caught up"}
          </Badge>
        </h2>
        <p className="text-sm text-muted">
          {due
            ? "Test your memory before revealing your notes."
            : "No recalls due. Open your journal to revisit saved problems."}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted">
          <button
            className="text-accent hover:underline"
            onClick={() => onOpenRevision("retry")}
          >
            {queue.counts.retryReminders} retry reminders ·{" "}
            {queue.counts.dueRetries} due
          </button>
          <span>
            {queue.counts.upcomingRevisions} upcoming · {queue.counts.bookmarks}{" "}
            bookmarks
          </span>
        </div>
        <Button
          className="mt-auto"
          onClick={() => onOpenRevision(due ? "due" : "all")}
        >
          {due ? "Review due problems" : "Open journal"}
        </Button>
      </section>
      <section className="panel p-5 sm:p-6">
        <h2 className="flex items-center gap-2 font-semibold">
          <Flame size={18} className="text-warning" />
          7-day momentum <Badge className="ml-auto">Journal</Badge>
        </h2>
        <p className="mt-3 text-sm text-muted">
          {week.independent} solved solo · {week.assisted} with help ·{" "}
          {week.reviews} reviewed
          {week.unknownLegacy
            ? " · " + week.unknownLegacy + " unknown assistance"
            : ""}
        </p>
        <Week doc={doc} zone={zone} />
      </section>
      <section className="panel col-span-full flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
        <div className="space-y-2">
          <h2 className="text-base font-semibold">Mistake focus</h2>
          {mistakes.sufficientEvidence && top ? (
            <p className="text-sm text-muted">
              {top.category} · {top.recentCount} in 30 days · {top.priorCount}{" "}
              in the previous 30 days
            </p>
          ) : (
            <>
              <p className="text-sm text-muted">
                Tag mistakes during wrap-up to see patterns.{" "}
                {mistakes.totalClassifiedAll} of {mistakes.minRequired} logged.
              </p>
              <div className="h-1.5 overflow-hidden rounded-full bg-border">
                <div
                  className="h-full bg-coaching"
                  style={{
                    width:
                      (mistakes.totalClassifiedAll / mistakes.minRequired) *
                        100 +
                      "%",
                  }}
                />
              </div>
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => onOpenRevision("patterns")}>
            View patterns
          </Button>
          {mistakes.topDrill && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => navigate(mistakes.topDrill!.drillPath)}
            >
              {mistakes.topDrill.label}
            </Button>
          )}
        </div>
      </section>
    </div>
  );
}
export function MistakePatternsPanel({
  mistakes,
}: {
  mistakes: MistakeIntelligence;
}) {
  if (!mistakes.sufficientEvidence) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Mistake insights</CardTitle>
          <CardDescription>
            Requires at least {mistakes.minRequired} dated classified mistakes
            to distinguish recurring patterns from one-off errors.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-xs text-muted">
          <p>
            Currently logged:{" "}
            <strong className="text-fg">{mistakes.totalClassifiedAll}</strong>{" "}
            dated classified mistake
            {mistakes.totalClassifiedAll === 1 ? "" : "s"} (
            {mistakes.totalClassifiedRecent} in the last 30 days,{" "}
            {mistakes.totalClassifiedPrior} in the prior 30 days).
          </p>
          {mistakes.undatedLegacyCount > 0 && (
            <p>
              {mistakes.undatedLegacyCount} legacy journal note
              {mistakes.undatedLegacyCount === 1 ? " has" : "s have"} a mistake
              tag without a recorded event timestamp and{" "}
              {mistakes.undatedLegacyCount === 1 ? "is" : "are"} excluded from
              30-day trend windows.
            </p>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-wrap">
          <div>
            <CardTitle>Recurring mistake categories</CardTitle>
            <CardDescription>
              {mistakes.totalClassifiedRecent} in the last 30 days, compared
              with {mistakes.totalClassifiedPrior} in the previous 30. Linked
              notes and reflections count once.
            </CardDescription>
          </div>
          {mistakes.topDrill && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => navigate(mistakes.topDrill!.drillPath)}
            >
              {mistakes.topDrill.label}
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="divide-y divide-border rounded-md border border-border overflow-hidden">
            {mistakes.byCategory.map((row) => (
              <div
                key={row.category}
                className="flex flex-wrap items-center justify-between gap-2 bg-card px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-44 flex-1 space-y-0.5">
                  <div className="font-medium text-fg">{row.category}</div>
                  <div className="my-2 h-2 max-w-sm overflow-hidden rounded-full bg-border">
                    <div
                      className="h-full rounded-full bg-coaching"
                      style={{ width: row.shareRecent * 100 + "%" }}
                    />
                  </div>
                  <div className="text-xs text-muted">
                    {row.recentCount} in 30 days · {row.priorCount} previously ·{" "}
                    {row.totalCount} total
                    {row.recentCount > 0 && mistakes.totalClassifiedRecent > 0
                      ? ` · ${Math.round(row.shareRecent * 100)}% of recent`
                      : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {row.delta !== 0 && (
                    <Badge
                      variant={row.delta > 0 ? "warning" : "positive"}
                      className="text-xs"
                    >
                      {row.delta > 0 ? `+${row.delta}` : row.delta} vs prior 30d
                    </Badge>
                  )}
                  <Button
                    size="xs"
                    variant="default"
                    onClick={() => navigate(row.drillPath)}
                  >
                    Drill {row.drillMode}
                  </Button>
                </div>
              </div>
            ))}
          </div>
          {mistakes.undatedLegacyCount > 0 && (
            <p className="text-xs text-muted">
              {mistakes.undatedLegacyCount} legacy note
              {mistakes.undatedLegacyCount === 1 ? "" : "s"} without an observed
              event timestamp are excluded from 30-day comparisons.
            </p>
          )}
        </CardContent>
      </Card>

      {mistakes.byTopic.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Where mistakes recur · 60 days</CardTitle>
            <CardDescription>
              Each problem contributes equally to its tags. The ranking uses
              these shares.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="divide-y divide-border rounded-md border border-border overflow-hidden">
              {mistakes.byTopic.map((pair) => (
                <div
                  key={`${pair.topic}::${pair.category}`}
                  className="flex flex-wrap items-center justify-between gap-2 bg-card px-3.5 py-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="text-xs">
                      {topicLabel(pair.topic)}
                    </Badge>
                    <span className="font-medium text-fg">{pair.category}</span>
                    <span
                      className="text-xs text-muted"
                      title={pair.weightedCount.toFixed(1) + " weighted"}
                    >
                      Seen on {pair.problemCount} problem
                      {pair.problemCount === 1 ? "" : "s"}
                    </span>
                  </div>
                  <Button
                    size="xs"
                    variant="default"
                    onClick={() => navigate(pair.drillPath)}
                  >
                    Drill {topicLabel(pair.topic)}
                    <ArrowRight className="h-3 w-3" />
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export function ProgressPanel({
  doc,
  progress,
  mistakes,
  zone,
  onOpenPlan,
  onOpenPatterns,
}: {
  doc: Workspace;
  progress: TrainingProgress;
  mistakes: MistakeIntelligence;
  zone: string;
  onOpenPlan: (s?: WorkspaceSession) => void;
  onOpenPatterns: () => void;
}) {
  return (
    <div className="space-y-4">
      {/* Honest training progress overview */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-1.5 text-xs font-medium text-muted">
              <CheckCircle2 className="h-3.5 w-3.5 text-positive" />
              Solo solve rate
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="font-mono text-2xl font-semibold text-fg">
              {pct(progress.outcomes.independentRate)}
            </div>
            <p className="text-xs text-muted">
              {progress.outcomes.knownCompleted >= 3
                ? `${progress.outcomes.independent} of ${progress.outcomes.knownCompleted} solves without help`
                : `Log 3 solves with a method (${progress.outcomes.knownCompleted} recorded)`}
            </p>
            {progress.outcomes.unknownLegacy > 0 && (
              <p className="text-xs text-subtle">
                {progress.outcomes.unknownLegacy} legacy solve
                {progress.outcomes.unknownLegacy === 1 ? "" : "s"} (unknown
                assistance) excluded
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-1.5 text-xs font-medium text-muted">
              <BookOpen className="h-3.5 w-3.5 text-warning" />
              Assisted & stuck
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="font-mono text-2xl font-semibold text-fg">
              {progress.outcomes.hint + progress.outcomes.editorial}
              <span className="ml-1.5 font-sans text-sm font-normal text-muted">
                assisted · {progress.outcomes.stuck} stuck
              </span>
            </div>
            <p className="text-xs text-muted">
              {progress.outcomes.hint} hint · {progress.outcomes.editorial}{" "}
              editorial · {progress.outcomes.skipped} skipped
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-1.5 text-xs font-medium text-muted">
              <TrendingUp className="h-3.5 w-3.5 text-accent" />
              Difficulty worked
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="font-mono text-2xl font-semibold text-fg">
              {progress.difficulty.meanRating ?? "—"}
            </div>
            <p className="text-xs text-muted">
              {progress.difficulty.ratedCompletedCount >= 3
                ? `Average of ${progress.difficulty.ratedCompletedCount} solves · Top quarter from ${progress.difficulty.p75Rating}`
                : `Need 3+ rated solves (${progress.difficulty.ratedCompletedCount} recorded)`}
            </p>
            {progress.difficulty.recent30dMeanRating !== null &&
              progress.difficulty.prior30dMeanRating !== null && (
                <p className="text-xs text-fg-secondary">
                  30d avg {progress.difficulty.recent30dMeanRating} vs prior 30d{" "}
                  {progress.difficulty.prior30dMeanRating}
                </p>
              )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-1.5 text-xs font-medium text-muted">
              <Award className="h-3.5 w-3.5 text-positive" />
              30-day recall
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="font-mono text-2xl font-semibold text-fg">
              {pct(progress.revision.recallRate30d)}
            </div>
            <p className="text-xs text-muted">
              {progress.revision.knownRecall30d >= 3
                ? `${progress.revision.independentRecall30d} independent · ${progress.revision.assistedRecall30d} needed a hint · ${progress.revision.forgot30d} forgot`
                : `${progress.revision.knownRecall30d} review${progress.revision.knownRecall30d === 1 ? "" : "s"} in 30d (need 3+)`}
            </p>
            {progress.revision.unknownLegacyRecall30d > 0 && (
              <p className="text-xs text-subtle">
                {progress.revision.unknownLegacyRecall30d} legacy binary review
                {progress.revision.unknownLegacyRecall30d === 1 ? "" : "s"}{" "}
                (unknown assistance) excluded
              </p>
            )}
            <p className="text-xs text-subtle">
              {progress.revision.mastered} retired as mastered ·{" "}
              {progress.revision.dueRetries} retry due
            </p>
          </CardContent>
        </Card>
      </div>

      <p className="flex items-center gap-1.5 text-xs text-muted">
        <HelpCircle className="h-3.5 w-3.5 shrink-0" />
        Journal · Based on self-logged sessions and reviews, separate from
        official Codeforces ratings.
      </p>

      {/* Recurring mistakes summary bar */}
      <Card>
        <CardHeader className="flex-wrap">
          <div>
            <CardTitle className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-accent" />
              Mistake patterns (30d)
            </CardTitle>
            <CardDescription>
              {mistakes.sufficientEvidence
                ? `${mistakes.totalClassifiedRecent} classified mistakes in last 30d (${mistakes.totalClassifiedPrior} prior 30d).`
                : `Log at least ${mistakes.minRequired} classified mistakes to highlight recurring trends.`}
            </CardDescription>
          </div>
          <Button size="sm" variant="default" onClick={onOpenPatterns}>
            Open Mistake Journal
          </Button>
        </CardHeader>
        {mistakes.sufficientEvidence && mistakes.byCategory.length > 0 && (
          <CardContent className="flex flex-wrap gap-2">
            {mistakes.byCategory.slice(0, 5).map((m) => (
              <Badge key={m.category} variant="outline">
                {m.category}: {m.recentCount} (30d)
              </Badge>
            ))}
          </CardContent>
        )}
      </Card>

      {/* Full Session History */}
      <Card>
        <CardHeader className="flex-wrap">
          <div>
            <CardTitle>Session history · {doc.sessions.length}</CardTitle>
            <CardDescription>
              {progress.sessions.completed} completed ·{" "}
              {progress.sessions.active} active · {progress.sessions.planned}{" "}
              planned · {progress.sessions.abandoned} abandoned
            </CardDescription>
          </div>
          <Button size="sm" variant="primary" onClick={() => onOpenPlan()}>
            Plan practice
          </Button>
        </CardHeader>
        <CardContent>
          {!doc.sessions.length ? (
            <EmptyState
              title="No sessions saved yet"
              description="Save a practice set to track its status and completed problems here."
              action={
                <Button onClick={() => onOpenPlan()}>Plan practice</Button>
              }
            />
          ) : (
            <ul className="divide-y divide-border">
              {doc.sessions.map((s) => {
                let ind = 0;
                let assisted = 0;
                let legacy = 0;
                let stuck = 0;
                for (const item of s.items) {
                  const cls = classifyAssignment(item);
                  if (cls === "independent") ind += 1;
                  else if (cls === "hint" || cls === "editorial") assisted += 1;
                  else if (cls === "unknown_completed") legacy += 1;
                  else if (cls === "stuck") stuck += 1;
                }
                const solved = ind + assisted + legacy;
                return (
                  <li
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 font-medium">
                        <span>{s.settings.mode}</span>
                        <span className="inline-flex gap-1">
                          {s.items.map((item, i) => {
                            const c = classifyAssignment(item);
                            const label =
                              c === "unknown_completed"
                                ? "Completed · help unknown"
                                : c;
                            return (
                              <span
                                key={i}
                                title={item.p.name + " · " + label}
                                role="img"
                                aria-label={item.p.name + " · " + label}
                                className={
                                  "size-2.5 rounded-full " +
                                  (c === "independent"
                                    ? "bg-positive"
                                    : c === "stuck"
                                      ? "bg-negative"
                                      : c === "hint" || c === "editorial"
                                        ? "bg-warning"
                                        : c === "pending"
                                          ? "border border-subtle"
                                          : "bg-subtle")
                                }
                              />
                            );
                          })}
                        </span>
                        <Badge variant={sessionBadgeVariant(s.state)}>
                          {s.state}
                        </Badge>
                        {ind > 0 && (
                          <Badge variant="positive" className="text-xs">
                            {ind} solo
                          </Badge>
                        )}
                        {assisted > 0 && (
                          <Badge variant="warning" className="text-xs">
                            {assisted} assisted
                          </Badge>
                        )}
                        {stuck > 0 && (
                          <Badge variant="negative" className="text-xs">
                            {stuck} stuck
                          </Badge>
                        )}
                        {legacy > 0 && (
                          <Badge variant="outline" className="text-xs">
                            {legacy} legacy
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted">
                        {new Date(s.created).toLocaleString(undefined, {
                          timeZone: zone,
                        })}{" "}
                        · {solved} / {s.items.length} complete
                      </p>
                    </div>
                    <Button size="sm" onClick={() => onOpenPlan(s)}>
                      <RotateCcw className="h-3.5 w-3.5" />
                      Open session
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
