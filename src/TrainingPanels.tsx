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
import { classifyAssignment, type Workspace, type WorkspaceSession } from "../server/workspace";
import { navigate } from "./lib/utils";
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

export function TodayPanel({
  nextSession,
  queue,
  progress,
  mistakes,
  onOpenPlan,
  onOpenRevision,
}: {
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

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {/* Priority 1: Active / Planned / Suggested Practice */}
      <Card>
        <CardHeader>
          <CardTitle>
            {nextSession ? `${nextSession.state} session` : "Next practice"}
          </CardTitle>
          <CardDescription>
            {nextSession
              ? "Continue your current training block before starting another."
              : "Generate a calibrated set from your public history and training feedback."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted">
            {nextSession
              ? `${nextSession.settings.mode} · ${nextDone} of ${nextSession.items.length} complete${nextStuck > 0 ? ` · ${nextStuck} stuck` : ""} · ${nextSession.settings.minutes} min budget`
              : "Build a set from your public history and saved practice feedback."}
          </p>
          <Button variant="primary" onClick={() => onOpenPlan(nextSession)}>
            <Play className="h-4 w-4" />
            {nextSession?.state === "Active"
              ? "Resume session"
              : nextSession
                ? "Open planned session"
                : "Plan practice"}
          </Button>
        </CardContent>
      </Card>

      {/* Priority 2: Revision & Retry Reminders */}
      <Card>
        <CardHeader>
          <CardTitle>Revision & retry queue</CardTitle>
          <CardDescription>
            Spaced recall for solved problems and separate retry reminders for
            unresolved attempts.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge
              variant={queue.counts.dueRevisions > 0 ? "warning" : "positive"}
              className="font-mono"
            >
              {queue.counts.dueRevisions} revision due
            </Badge>
            <Badge
              variant={queue.counts.dueRetries > 0 ? "warning" : "outline"}
              className="font-mono"
            >
              {queue.counts.dueRetries} retry due
            </Badge>
            <Badge variant="outline" className="font-mono">
              {queue.counts.upcomingRevisions} upcoming
            </Badge>
            <Badge variant="outline" className="font-mono">
              {queue.counts.bookmarks} bookmarks
            </Badge>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() =>
                onOpenRevision(
                  queue.counts.dueRevisions > 0
                    ? "due"
                    : queue.counts.retryReminders > 0
                      ? "retry"
                      : "all",
                )
              }
            >
              <CalendarClock className="h-4 w-4" />
              {queue.counts.dueRevisions > 0
                ? "Review due problems"
                : queue.counts.dueRetries > 0
                  ? "Open retry reminders"
                  : "Open journal"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Priority 3: Recent 7-day Learning Activity */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-accent" />
            Recent activity (7d)
          </CardTitle>
          <CardDescription>
            Recorded outcomes in your active workspace over the past 7 days.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-md border border-border bg-surface/50 px-3 py-2">
              <div className="font-mono text-base font-semibold text-fg">
                {progress.recent7d.independent}
              </div>
              <div className="text-muted">Independent solves</div>
            </div>
            <div className="rounded-md border border-border bg-surface/50 px-3 py-2">
              <div className="font-mono text-base font-semibold text-fg">
                {progress.recent7d.assisted}
              </div>
              <div className="text-muted">Hint / editorial</div>
            </div>
            <div className="rounded-md border border-border bg-surface/50 px-3 py-2">
              <div className="font-mono text-base font-semibold text-fg">
                {progress.recent7d.stuck}
              </div>
              <div className="text-muted">Unresolved stuck</div>
            </div>
            <div className="rounded-md border border-border bg-surface/50 px-3 py-2">
              <div className="font-mono text-base font-semibold text-fg">
                {progress.recent7d.reviews}
              </div>
              <div className="text-muted">Recall reviews</div>
            </div>
          </div>
          {progress.recent7d.unknownLegacy > 0 && (
            <p className="text-[11px] text-muted">
              Plus {progress.recent7d.unknownLegacy} legacy solve
              {progress.recent7d.unknownLegacy === 1 ? "" : "s"} with unknown
              assistance method.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Priority 4: Recurring Mistake Insight */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-accent" />
            Mistake focus
          </CardTitle>
          <CardDescription>
            Surfaces recurring mistake categories once enough reflections are
            recorded.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {mistakes.sufficientEvidence && mistakes.byCategory.length > 0 ? (
            <>
              <div className="space-y-1.5 text-xs">
                {mistakes.byCategory.slice(0, 3).map((m) => (
                  <div
                    key={m.category}
                    className="flex items-center justify-between gap-2 rounded-md border border-border bg-surface/40 px-2.5 py-1.5"
                  >
                    <span className="font-medium text-fg">{m.category}</span>
                    <span className="font-mono text-[11px] text-muted">
                      {m.recentCount} in 30d
                      {m.priorCount > 0 ? ` (prev ${m.priorCount})` : ""}
                    </span>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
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
                <Button
                  size="sm"
                  variant="default"
                  onClick={() => onOpenRevision("patterns")}
                >
                  Inspect patterns
                </Button>
              </div>
            </>
          ) : (
            <p className="text-xs leading-relaxed text-muted">
              Insufficient evidence ({mistakes.totalClassifiedAll} of{" "}
              {mistakes.minRequired} classified mistakes logged). Tag mistakes
              during session wrap-up or revision to unlock recurring pattern
              drills.
            </p>
          )}
        </CardContent>
      </Card>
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
          <CardTitle>Mistake intelligence</CardTitle>
          <CardDescription>
            Requires at least {mistakes.minRequired} dated classified mistakes
            to distinguish recurring patterns from one-off errors.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-xs text-muted">
          <p>
            Currently logged: <strong className="text-fg">{mistakes.totalClassifiedAll}</strong>{" "}
            dated classified mistake{mistakes.totalClassifiedAll === 1 ? "" : "s"}{" "}
            ({mistakes.totalClassifiedRecent} in the last 30 days,{" "}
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
              Deduplicated across linked session reflections and journal notes.
              Last 30d ({mistakes.totalClassifiedRecent} events) vs prior 30d (
              {mistakes.totalClassifiedPrior} events).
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
                <div className="space-y-0.5">
                  <div className="font-medium text-fg">{row.category}</div>
                  <div className="font-mono text-[11px] text-muted">
                    30d: {row.recentCount} · Prior 30d: {row.priorCount} · All:{" "}
                    {row.totalCount}
                    {row.recentCount > 0 && mistakes.totalClassifiedRecent > 0
                      ? ` · ${Math.round(row.shareRecent * 100)}% of recent`
                      : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {row.delta !== 0 && (
                    <Badge
                      variant={row.delta > 0 ? "warning" : "positive"}
                      className="font-mono text-[10px]"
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
            <p className="text-[11px] text-muted">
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
            <CardTitle>Mistake × Topic intersections (60d)</CardTitle>
            <CardDescription>
              Tag weight is split equally across each problem&apos;s tags so
              multi-tag problems do not inflate counts.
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
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {pair.topic}
                    </Badge>
                    <span className="font-medium text-fg">{pair.category}</span>
                    <span className="font-mono text-[11px] text-muted">
                      {pair.weightedCount.toFixed(1)} weighted ({pair.problemCount}{" "}
                      problem{pair.problemCount === 1 ? "" : "s"})
                    </span>
                  </div>
                  <Button
                    size="xs"
                    variant="default"
                    onClick={() => navigate(pair.drillPath)}
                  >
                    Drill {pair.topic}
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
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-1.5 text-xs font-medium text-muted">
              <CheckCircle2 className="h-3.5 w-3.5 text-positive" />
              Independent solve share
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="font-mono text-2xl font-semibold text-fg">
              {pct(progress.outcomes.independentRate)}
            </div>
            <p className="text-[11px] text-muted">
              {progress.outcomes.knownCompleted >= 3
                ? `${progress.outcomes.independent} independent of ${progress.outcomes.knownCompleted} known-method solves`
                : `Need at least 3 known-method solves (${progress.outcomes.knownCompleted} recorded)`}
            </p>
            {progress.outcomes.unknownLegacy > 0 && (
              <p className="text-[11px] text-subtle">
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
              Assisted & unresolved
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="font-mono text-2xl font-semibold text-fg">
              {progress.outcomes.hint + progress.outcomes.editorial}
              <span className="ml-1.5 text-sm font-normal text-muted">
                / {progress.outcomes.stuck} stuck
              </span>
            </div>
            <p className="text-[11px] text-muted">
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
            <p className="text-[11px] text-muted">
              {progress.difficulty.ratedCompletedCount >= 3
                ? `Mean rating (P75 ${progress.difficulty.p75Rating}) across ${progress.difficulty.ratedCompletedCount} rated solves`
                : `Need 3+ rated solves (${progress.difficulty.ratedCompletedCount} recorded)`}
            </p>
            {progress.difficulty.recent30dMeanRating !== null &&
              progress.difficulty.prior30dMeanRating !== null && (
                <p className="font-mono text-[11px] text-fg-secondary">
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
              30d recall & mastery
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="font-mono text-2xl font-semibold text-fg">
              {pct(progress.revision.recallRate30d)}
            </div>
            <p className="text-[11px] text-muted">
              {progress.revision.knownRecall30d >= 3
                ? `${progress.revision.independentRecall30d} independent · ${progress.revision.assistedRecall30d} hard · ${progress.revision.forgot30d} forgot`
                : `${progress.revision.knownRecall30d} review${progress.revision.knownRecall30d === 1 ? "" : "s"} in 30d (need 3+)`}
            </p>
            {progress.revision.unknownLegacyRecall30d > 0 && (
              <p className="text-[11px] text-subtle">
                {progress.revision.unknownLegacyRecall30d} legacy binary review
                {progress.revision.unknownLegacyRecall30d === 1 ? "" : "s"}{" "}
                (unknown assistance) excluded
              </p>
            )}
            <p className="text-[11px] text-subtle">
              {progress.revision.mastered} retired as mastered ·{" "}
              {progress.revision.dueRetries} retry due
            </p>
          </CardContent>
        </Card>
      </div>

      <p className="flex items-center gap-1.5 text-[11px] text-muted">
        <HelpCircle className="h-3.5 w-3.5 shrink-0" />
        Progress metrics summarize your self-logged practice and review history.
        They are descriptive training records, not verified Codeforces rating
        gains or memory-retention probabilities.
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
              <Badge key={m.category} variant="outline" className="font-mono">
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
              {progress.sessions.completed} completed · {progress.sessions.active}{" "}
              active · {progress.sessions.planned} planned ·{" "}
              {progress.sessions.abandoned} abandoned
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
              action={<Button onClick={() => onOpenPlan()}>Plan practice</Button>}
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
                        <Badge variant={sessionBadgeVariant(s.state)}>
                          {s.state}
                        </Badge>
                        {ind > 0 && (
                          <Badge variant="positive" className="font-mono text-[10px]">
                            {ind} indep
                          </Badge>
                        )}
                        {assisted > 0 && (
                          <Badge variant="warning" className="font-mono text-[10px]">
                            {assisted} assisted
                          </Badge>
                        )}
                        {stuck > 0 && (
                          <Badge variant="negative" className="font-mono text-[10px]">
                            {stuck} stuck
                          </Badge>
                        )}
                        {legacy > 0 && (
                          <Badge variant="outline" className="font-mono text-[10px]">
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
