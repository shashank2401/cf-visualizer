import { useEffect, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock as ClockIcon,
  HelpCircle,
  Lightbulb,
  Pencil,
  Play,
  MoreHorizontal,
  SkipForward,
  Undo2,
  X,
} from "lucide-react";
import {
  defaultEnqueueChoice,
  detectPublicAcCandidate,
  problemId,
  type EnqueueTarget,
  type EvidenceMap,
  type OutcomeInput,
  type WrapUpChoice,
} from "../server/learning";
import {
  MAX_REFLECTION_LENGTH,
  MISTAKE_CATEGORIES,
  classifyAssignment,
  isAssignmentCompleted,
  type ItemOutcome,
  type WorkspaceAssignment,
  type WorkspaceSession,
} from "../server/workspace";
import { ProblemLink, RatingPill } from "./components/ProblemLink";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { Input } from "./components/ui/input";

export type SaveOutcome = { ok: boolean; error?: string };

function outcomeBadge(item: WorkspaceAssignment): {
  label: string;
  variant: "positive" | "warning" | "negative" | "outline" | "accent";
} | null {
  const cls = classifyAssignment(item);
  if (cls === "independent")
    return { label: "Independent", variant: "positive" };
  if (cls === "hint") return { label: "Hinted", variant: "warning" };
  if (cls === "editorial") return { label: "Editorial", variant: "warning" };
  if (cls === "unknown_completed")
    return { label: item.method ?? "Completed", variant: "outline" };
  if (cls === "stuck") return { label: "Stuck", variant: "negative" };
  if (cls === "skipped") return { label: "Skipped", variant: "outline" };
  return null;
}

export function SessionRunner({
  session: s,
  conflictingActive,
  evidence,
  v1Locked = false,
  onSelectSession,
  onStart,
  onRecordOutcome,
  onRecordV1,
  onPatchMeta,
  onClearOutcome,
  onDismissAc,
  onFinish,
  onAbandon,
}: {
  session: WorkspaceSession;
  conflictingActive?: WorkspaceSession;
  evidence?: EvidenceMap;
  v1Locked?: boolean;
  onSelectSession: (id: string) => void;
  onStart: () => Promise<void>;
  onRecordOutcome: (index: number, input: OutcomeInput) => Promise<void>;
  onRecordV1?: (
    index: number,
    method: "Manual" | "Editorial" | "Public AC",
    doneAt?: number,
  ) => Promise<void>;
  onPatchMeta: (
    index: number,
    patch: Partial<
      Pick<
        WorkspaceAssignment,
        "feedback" | "mistake" | "reflection" | "solveMinutes"
      >
    >,
  ) => Promise<SaveOutcome>;
  onClearOutcome: (index: number) => Promise<void>;
  onDismissAc: (index: number, acAt: number) => Promise<void>;
  onFinish: (choices?: WrapUpChoice[]) => Promise<SaveOutcome>;
  onAbandon: () => Promise<void>;
}) {
  const [now, tick] = useState(Date.now);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [reflectionDrafts, setReflectionDrafts] = useState<
    Record<number, string>
  >({});
  const [wrapUpOpen, setWrapUpOpen] = useState(false);

  useEffect(() => {
    if (s.state !== "Active") return;
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [s.state]);

  const closed = s.state === "Completed" || s.state === "Abandoned";
  const items = s.items as WorkspaceAssignment[];
  const doneCount = items.filter((i) => isAssignmentCompleted(i)).length;
  const stuckCount = items.filter(
    (i) => classifyAssignment(i) === "stuck",
  ).length;
  const pct = items.length ? Math.round((doneCount / items.length) * 100) : 0;
  const elapsed = s.started
    ? Math.max(0, Math.floor(((s.ended ?? now) - s.started) / 1000))
    : 0;

  return (
    <div className="space-y-4">
      {/* Conflicting Active Session Guard Banner */}
      {!closed && s.state === "Planned" && conflictingActive && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning/40 bg-warning-soft px-3.5 py-2.5 text-xs text-fg"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
            <span>
              Another session ({conflictingActive.settings.mode}) is currently
              active. Finish or abandon it before starting this one.
            </span>
          </div>
          <Button
            size="xs"
            variant="primary"
            onClick={() => onSelectSession(conflictingActive.id)}
          >
            Resume active session
          </Button>
        </div>
      )}

      {/* Progress Bar & Elapsed Timer */}
      <div className="hero-wash space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-fg tabular-nums">
                {doneCount} / {items.length} complete
              </span>
              {stuckCount > 0 && (
                <span className="text-negative">· {stuckCount} stuck</span>
              )}
            </div>

            <span
              title="Elapsed time includes breaks"
              className="inline-flex items-center gap-1.5 font-mono text-sm text-fg"
            >
              <ClockIcon className="h-3.5 w-3.5" />
              {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}{" "}
              / {s.settings.minutes}m
            </span>
            <Badge variant="outline" className="hidden sm:inline-flex">
              Tags hidden
            </Badge>
          </div>
          {/* Session Lifecycle Controls */}
          {!closed && (
            <div className="flex flex-wrap items-center gap-2">
              {!s.started ? (
                <Button
                  size="sm"
                  variant="primary"
                  disabled={Boolean(conflictingActive)}
                  onClick={() => void onStart()}
                >
                  <Play className="h-3.5 w-3.5" />
                  Start practice
                </Button>
              ) : (
                <>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={v1Locked}
                    title={
                      v1Locked
                        ? "Wrap-up reflections and selective queuing require Workspace V2 upgrades to be enabled"
                        : undefined
                    }
                    onClick={() => setWrapUpOpen(true)}
                  >
                    <ClipboardCheck className="h-3.5 w-3.5" />
                    Wrap up & finish
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-border">
          <div
            className="h-full rounded-full bg-accent transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Session Problem List */}
      <div className="divide-y divide-border overflow-hidden rounded-md border border-border">
        {items.map((item, i) => {
          const pid = problemId(item.p);
          const acCandidate = detectPublicAcCandidate(s, item, evidence);
          const badge = outcomeBadge(item);
          const cls = classifyAssignment(item);
          const isEditing = !v1Locked && editingIndex === i;

          return (
            <div key={pid} className="space-y-3 bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-[min(220px,100%)] flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="accent" className="text-xs">
                      {item.role}
                    </Badge>
                    <RatingPill rating={item.p.rating} />
                    {(evidence?.[pid]?.[0] ?? Infinity) <= s.created && (
                      <Badge variant="outline">Previously solved</Badge>
                    )}
                    {item.solveMinutes !== undefined && (
                      <Badge variant="outline" className="text-xs">
                        {item.solveMinutes}m
                      </Badge>
                    )}
                    {item.mistake && item.mistake !== "Unclassified" && (
                      <Badge variant="outline" className="text-[10px]">
                        {item.mistake}
                      </Badge>
                    )}
                  </div>
                  <div className="text-sm">
                    <ProblemLink p={item.p} showExternal />
                  </div>
                  {item.reflection && !isEditing && (
                    <p className="text-xs text-muted">{item.reflection}</p>
                  )}
                </div>

                {/* Right-side outcome status & quick controls */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {badge ? (
                    <>
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                      {!closed && s.started && (
                        <>
                          <Button
                            size="xs"
                            variant="ghost"
                            aria-label={`Edit outcome ${i + 1}`}
                            disabled={v1Locked}
                            title={
                              v1Locked
                                ? "V2 outcome details require Workspace V2 upgrades to be enabled"
                                : undefined
                            }
                            onClick={() =>
                              setEditingIndex(isEditing ? null : i)
                            }
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            aria-label={`Undo outcome ${i + 1}`}
                            onClick={() => {
                              setEditingIndex(null);
                              void onClearOutcome(i);
                            }}
                          >
                            <Undo2 className="h-3 w-3" />
                            Undo
                          </Button>
                        </>
                      )}
                    </>
                  ) : !closed && s.started && (!acCandidate || v1Locked) ? (
                    v1Locked ? (
                      <>
                        {onRecordV1 && (
                          <Button
                            size="xs"
                            variant="default"
                            onClick={() => void onRecordV1(i, "Manual")}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 text-positive" />
                            Mark completed (V1)
                          </Button>
                        )}
                        <Button
                          size="xs"
                          variant="default"
                          disabled
                          title="Hint outcome requires Workspace V2 upgrades to be enabled"
                        >
                          <Lightbulb className="h-3.5 w-3.5 text-warning" />
                          Hint
                        </Button>
                        {onRecordV1 && (
                          <Button
                            size="xs"
                            variant="default"
                            onClick={() => void onRecordV1(i, "Editorial")}
                          >
                            <BookOpen className="h-3.5 w-3.5 text-warning" />
                            Used editorial
                          </Button>
                        )}
                        <Button
                          size="xs"
                          variant="default"
                          disabled
                          title="Stuck outcome requires Workspace V2 upgrades to be enabled"
                        >
                          <HelpCircle className="h-3.5 w-3.5 text-negative" />
                          Stuck
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled
                          title="Skip outcome requires Workspace V2 upgrades to be enabled"
                        >
                          <SkipForward className="h-3.5 w-3.5" />
                          Skip
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          size="xs"
                          variant="primary"
                          onClick={() =>
                            void onRecordOutcome(i, {
                              outcome: "solved_independent",
                            })
                          }
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 " />
                          Solved solo
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() =>
                            void onRecordOutcome(i, { outcome: "solved_hint" })
                          }
                        >
                          <Lightbulb className="h-3.5 w-3.5 text-warning" />
                          Hint
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() =>
                            void onRecordOutcome(i, {
                              outcome: "solved_editorial",
                            })
                          }
                        >
                          <BookOpen className="h-3.5 w-3.5 text-warning" />
                          Used editorial
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() =>
                            void onRecordOutcome(i, {
                              outcome: "attempted_stuck",
                            })
                          }
                        >
                          <HelpCircle className="h-3.5 w-3.5 text-negative" />
                          Stuck
                        </Button>
                      </>
                    )
                  ) : null}

                  {!closed && s.started && (
                    <details open={!!badge || isEditing} className="group">
                      <summary
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-surface group-open:hidden"
                        aria-label={"More options " + (i + 1)}
                      >
                        <MoreHorizontal size={16} />
                      </summary>
                      <div className="flex flex-wrap items-center gap-1">
                        {!badge && !acCandidate && !v1Locked && (
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() =>
                              void onRecordOutcome(i, { outcome: "skipped" })
                            }
                          >
                            <SkipForward size={14} /> Skip
                          </Button>
                        )}
                        <div
                          role="group"
                          aria-label={"Difficulty feedback " + (i + 1)}
                          className="segments"
                        >
                          {(["Easy", "Right", "Hard"] as const).map(
                            (feedback) => (
                              <button
                                key={feedback}
                                type="button"
                                aria-pressed={item.feedback === feedback}
                                onClick={() =>
                                  void onPatchMeta(i, { feedback })
                                }
                              >
                                {feedback}
                              </button>
                            ),
                          )}
                        </div>
                        {!badge && (
                          <button
                            className="text-muted"
                            aria-label="Close options"
                            onClick={(e) =>
                              e.currentTarget
                                .closest("details")
                                ?.removeAttribute("open")
                            }
                          >
                            <X size={14} />
                          </button>
                        )}
                      </div>
                    </details>
                  )}
                </div>
              </div>

              {/* Explicit Per-Item Public AC Confirmation Banner */}
              {acCandidate && !closed && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-accent/30 bg-accent-soft px-3 py-2 text-xs text-fg">
                  <span>
                    {v1Locked
                      ? "Public AC detected — confirm V1 Public AC (assistance classification requires V2):"
                      : "Accepted on Codeforces! How did you solve it?"}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {v1Locked ? (
                      <>
                        {onRecordV1 && (
                          <Button
                            size="xs"
                            variant="primary"
                            onClick={() =>
                              void onRecordV1(i, "Public AC", acCandidate)
                            }
                          >
                            Confirm Public AC (V1)
                          </Button>
                        )}
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled
                          title="Dismissing Public AC prompts requires Workspace V2 upgrades to be enabled"
                        >
                          <X className="h-3 w-3" />
                          Dismiss
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          size="xs"
                          variant="primary"
                          onClick={() =>
                            void onRecordOutcome(i, {
                              outcome: "solved_independent",
                              publicAcAt: acCandidate,
                            })
                          }
                        >
                          Solo
                        </Button>
                        <Button
                          size="xs"
                          variant="default"
                          onClick={() =>
                            void onRecordOutcome(i, {
                              outcome: "solved_hint",
                              publicAcAt: acCandidate,
                            })
                          }
                        >
                          With hint
                        </Button>
                        <Button
                          size="xs"
                          variant="default"
                          onClick={() =>
                            void onRecordOutcome(i, {
                              outcome: "solved_editorial",
                              publicAcAt: acCandidate,
                            })
                          }
                        >
                          Editorial
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() => void onDismissAc(i, acCandidate)}
                        >
                          <X className="h-3 w-3" />
                          Dismiss
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Inline Outcome / Reflection Editor (stable eventId) */}
              {isEditing && !closed && (
                <div className="grid gap-2 rounded-md border border-border bg-surface/50 p-3 text-xs sm:grid-cols-3">
                  <label className="space-y-1">
                    <span className="block text-[11px] font-medium text-muted">
                      Outcome
                    </span>
                    <select
                      aria-label={`Outcome select ${i + 1}`}
                      value={
                        item.outcome ??
                        (cls === "editorial" ? "solved_editorial" : "")
                      }
                      onChange={(e) => {
                        if (!e.target.value) return;
                        void onRecordOutcome(i, {
                          outcome: e.target.value as ItemOutcome,
                        });
                      }}
                      className="h-8 w-full rounded-md border border-border bg-card-elevated px-2 text-xs text-fg"
                    >
                      {!item.outcome && cls === "unknown_completed" && (
                        <option value="" disabled>
                          Legacy completion (unknown assistance)
                        </option>
                      )}
                      <option value="solved_independent">
                        Solved independently
                      </option>
                      <option value="solved_hint">Solved with hint</option>
                      <option value="solved_editorial">
                        Solved with editorial
                      </option>
                      <option value="attempted_stuck">Attempted · stuck</option>
                      <option value="skipped">Skipped</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] font-medium text-muted">
                      Mistake category
                    </span>
                    <select
                      aria-label={`Mistake select ${i + 1}`}
                      value={item.mistake ?? "Unclassified"}
                      onChange={(e) =>
                        void onPatchMeta(i, { mistake: e.target.value })
                      }
                      className="h-8 w-full rounded-md border border-border bg-card-elevated px-2 text-xs text-fg"
                    >
                      {MISTAKE_CATEGORIES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] font-medium text-muted">
                      Minutes spent
                    </span>
                    <Input
                      type="number"
                      min={0}
                      max={600}
                      placeholder="Optional"
                      value={item.solveMinutes ?? ""}
                      onChange={(e) => {
                        if (e.target.value === "") return;
                        void onPatchMeta(i, {
                          solveMinutes: Number(e.target.value),
                        });
                      }}
                      className="h-8 font-mono text-xs"
                    />
                  </label>
                  <label className="space-y-1 sm:col-span-3">
                    <span className="block text-[11px] font-medium text-muted">
                      Short takeaway (optional, max {MAX_REFLECTION_LENGTH}{" "}
                      chars, saved to journal if queued)
                    </span>
                    <Input
                      maxLength={MAX_REFLECTION_LENGTH}
                      placeholder="Key observation, invariant, or bug to remember"
                      value={reflectionDrafts[i] ?? item.reflection ?? ""}
                      onChange={(e) =>
                        setReflectionDrafts((prev) => ({
                          ...prev,
                          [i]: e.target.value,
                        }))
                      }
                      onBlur={async (e) => {
                        const val = e.target.value;
                        if (val === (item.reflection ?? "")) return;
                        const res = await onPatchMeta(i, { reflection: val });
                        if (res.ok) {
                          setReflectionDrafts((prev) => {
                            const next = { ...prev };
                            delete next[i];
                            return next;
                          });
                        }
                      }}
                      className="h-8 text-xs"
                    />
                  </label>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!closed && (
        <div className="flex flex-wrap justify-end gap-2">
          {!!s.started && (
            <Button
              size="sm"
              variant={v1Locked ? "primary" : "ghost"}
              onClick={() => void onFinish(undefined)}
            >
              <Check className="h-3.5 w-3.5" />
              {v1Locked ? "Finish session" : "Finish without wrap-up"}
            </Button>
          )}{" "}
          <Button size="sm" variant="ghost" onClick={() => void onAbandon()}>
            Abandon
          </Button>
        </div>
      )}

      {/* Lightweight Session Wrap-Up Dialog */}
      {wrapUpOpen && !v1Locked && (
        <WrapUpDialog
          items={items}
          onClose={() => setWrapUpOpen(false)}
          onConfirm={async (choices) => {
            const res = await onFinish(choices);
            if (res.ok) setWrapUpOpen(false);
            return res;
          }}
        />
      )}
    </div>
  );
}

function WrapUpDialog({
  items,
  onClose,
  onConfirm,
}: {
  items: WorkspaceAssignment[];
  onClose: () => void;
  onConfirm: (choices: WrapUpChoice[]) => Promise<SaveOutcome>;
}) {
  const [drafts, setDrafts] = useState<
    Array<{
      enqueue: EnqueueTarget;
      mistake: string;
      reflection: string;
    }>
  >(() =>
    items.map((item) => {
      const def = defaultEnqueueChoice(item);
      return {
        enqueue: def.kind,
        mistake: item.mistake ?? "Unclassified",
        reflection: item.reflection ?? "",
      };
    }),
  );
  const [submitting, setSubmitting] = useState(false);
  const [dialogError, setDialogError] = useState("");

  const summary = {
    independent: items.filter((i) => classifyAssignment(i) === "independent")
      .length,
    assisted: items.filter((i) => {
      const c = classifyAssignment(i);
      return c === "hint" || c === "editorial";
    }).length,
    stuck: items.filter((i) => classifyAssignment(i) === "stuck").length,
    skipped: items.filter((i) => classifyAssignment(i) === "skipped").length,
  };

  async function submit() {
    if (submitting) return;
    const tooLong = drafts.findIndex(
      (d) => d.reflection.length > MAX_REFLECTION_LENGTH,
    );
    if (tooLong !== -1) {
      setDialogError(
        `Takeaway for ${problemId(items[tooLong].p)} must be at most ${MAX_REFLECTION_LENGTH} characters (currently ${drafts[tooLong].reflection.length}).`,
      );
      return;
    }
    setSubmitting(true);
    setDialogError("");
    try {
      const res = await onConfirm(
        drafts.map((d, index) => ({
          index,
          enqueue: d.enqueue,
          mistake: d.mistake,
          reflection: d.reflection,
        })),
      );
      if (!res.ok) {
        setDialogError(
          res.error || "Could not complete wrap-up. Please retry.",
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !submitting && onClose()}>
      <DialogContent
        aria-label="Session wrap-up"
        className="max-h-[85vh] max-w-2xl overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>Session wrap-up</DialogTitle>
          <DialogDescription>
            {summary.independent} independent · {summary.assisted} assisted ·{" "}
            {summary.stuck} stuck · {summary.skipped} skipped. Review which
            problems should enter spaced revision or retry reminders.
          </DialogDescription>
        </DialogHeader>

        {dialogError && (
          <div
            role="alert"
            className="mt-3 rounded-md border border-negative/30 bg-negative-soft px-3 py-2 text-xs text-fg"
          >
            {dialogError}
          </div>
        )}

        <div className="mt-4 space-y-3">
          {items.map((item, i) => {
            const def = defaultEnqueueChoice(item);
            const badge = outcomeBadge(item);
            const row = drafts[i];
            const overLimit = row.reflection.length > MAX_REFLECTION_LENGTH;
            return (
              <div
                key={problemId(item.p)}
                className="space-y-2 rounded-md border border-border bg-surface/40 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-medium text-fg">
                      {problemId(item.p)}
                    </span>
                    <span className="text-fg-secondary">{item.p.name}</span>
                    {badge && (
                      <Badge variant={badge.variant} className="text-[10px]">
                        {badge.label}
                      </Badge>
                    )}
                  </div>
                  <span className="text-[11px] text-muted">{def.label}</span>
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="space-y-1 sm:col-span-2">
                    <p className="eyebrow">After practice</p>
                    <div
                      className="segments"
                      role="group"
                      aria-label={"Queue action " + (i + 1)}
                    >
                      {(["none", "revision", "retry"] as EnqueueTarget[]).map(
                        (enqueue, k) => (
                          <button
                            key={enqueue}
                            className="max-sm:!px-1"
                            disabled={submitting}
                            aria-pressed={row.enqueue === enqueue}
                            onClick={() =>
                              setDrafts((prev) =>
                                prev.map((d, idx) =>
                                  idx === i ? { ...d, enqueue } : d,
                                ),
                              )
                            }
                          >
                            {
                              ["Skip queue", "Add to revision", "Add to retry"][
                                k
                              ]
                            }
                          </button>
                        ),
                      )}
                    </div>
                  </div>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="block text-xs text-muted">
                      Mistake category (optional)
                    </span>
                    <select
                      aria-label={`Wrap-up mistake ${i + 1}`}
                      disabled={submitting}
                      value={row.mistake}
                      onChange={(e) =>
                        setDrafts((prev) =>
                          prev.map((d, idx) =>
                            idx === i ? { ...d, mistake: e.target.value } : d,
                          ),
                        )
                      }
                      className="h-8 w-full rounded-md border border-border bg-card-elevated px-2 text-xs text-fg"
                    >
                      {MISTAKE_CATEGORIES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="space-y-1">
                  <Input
                    aria-label={`Wrap-up takeaway ${i + 1}`}
                    maxLength={MAX_REFLECTION_LENGTH}
                    disabled={submitting}
                    placeholder={`Optional 1-line takeaway (max ${MAX_REFLECTION_LENGTH} chars)...`}
                    value={row.reflection}
                    onChange={(e) =>
                      setDrafts((prev) =>
                        prev.map((d, idx) =>
                          idx === i ? { ...d, reflection: e.target.value } : d,
                        ),
                      )
                    }
                    className="h-8 text-xs"
                  />
                  {
                    <p
                      className={
                        overLimit
                          ? "text-xs text-negative"
                          : "text-right text-xs text-muted"
                      }
                    >
                      {row.reflection.length} / {MAX_REFLECTION_LENGTH}{" "}
                      characters
                    </p>
                  }
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <Button
            size="sm"
            variant="default"
            disabled={submitting}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={submitting}
            onClick={() => void submit()}
          >
            <Check className="h-3.5 w-3.5" />
            {submitting ? "Saving…" : "Confirm & complete"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
