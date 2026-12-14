import { useContext, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BookmarkCheck,
  BookmarkPlus,
  Eye,
  EyeOff,
  HardDrive,
  Lock,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import { modes } from "./modes";
import { useData } from "./data";
import { drillOptions, type Section } from "./trainingRoutes";
import { Clock, Identity, privateRequest } from "./Account";
import {
  abandonSession,
  addBookmark,
  applyReview,
  clearAssignmentOutcome,
  computeMistakeIntelligence,
  computeTrainingProgress,
  dismissPublicAc,
  finishSessionWithWrapUp,
  getActiveSession,
  partitionRevisionQueue,
  patchAssignmentMeta,
  postponeNote,
  problemId,
  reactivateNote,
  recordAssignmentOutcome,
  retireAsMastered,
  startSession,
  type EvidenceMap,
  type PartitionedQueueItem,
} from "../server/learning";
import {
  buildPracticeSignals,
  documentSchemaVersion,
  upgradeToV2,
  workspace,
  workspaceV1,
  type Options,
  type Workspace,
  type WorkspaceNote,
  type WorkspaceSession,
} from "../server/workspace";
import type { Problem } from "../server/cf";
import type {
  RecommendationItemV2,
  RecommendResultV2,
} from "../server/recommend";
import { cn, navigate } from "./lib/utils";
import { ProblemLink, RatingPill } from "./components/ProblemLink";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "./components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { Input } from "./components/ui/input";
import { Skeleton } from "./components/ui/skeleton";
import { EmptyState, ErrorState } from "./components/ui/state";
import {
  MistakePatternsPanel,
  ProgressPanel,
  TodayPanel,
} from "./TrainingPanels";
import { SessionRunner } from "./TrainingSession";
import { RevisionCard } from "./TrainingRevision";

type Snapshot = {
  version: number;
  schemaVersion?: number;
  writerVersion?: number;
  document: Workspace;
};

type Result = {
  catalog: number;
  items: RecommendationItemV2[];
  target?: number;
  effectiveRating?: number | null;
  fallbackApplied?: RecommendResultV2["fallbackApplied"];
  diagnostics?: RecommendResultV2["diagnostics"];
};

type RevFilter =
  | "due"
  | "retry"
  | "upcoming"
  | "bookmarks"
  | "patterns"
  | "mastered"
  | "all";

const empty = (): Workspace => ({ notes: {}, sessions: [] });

const defaults: Options = {
  target: 0,
  min: 0,
  max: 5000,
  topic: "",
  minutes: 90,
  count: 4,
  fresh: false,
  mode: "Balanced",
};

const descriptions = [
  "Mix familiar difficulty with targeted growth areas and a harder finish.",
  "Target priority and relative topic gaps with topic-calibrated difficulty, falling back to diagnostic sets when none exist.",
  "Raise the reference difficulty by 200, favoring established topics first.",
  "Shorter fluency drills around 200 below baseline, excluding heavy problem types.",
  "Return to unresolved attempts with incubation-aware prioritization.",
  "Revisit unresolved official contest attempts (with labeled virtual fallback).",
];

function guestData(storage: string): Workspace {
  const current = localStorage.getItem(storage);
  if (current) return JSON.parse(current);
  return {
    ...empty(),
    notes: JSON.parse(
      localStorage.getItem(storage.replace("cf-work:", "cf-plan:")) ?? "{}",
    ),
  };
}

function sessionBadgeVariant(
  state: WorkspaceSession["state"],
): "positive" | "accent" | "warning" | "outline" {
  if (state === "Completed") return "positive";
  if (state === "Active") return "accent";
  if (state === "Abandoned") return "outline";
  return "warning";
}

/**
 * Keeps Stage 1 dual-reader-only servers (`WORKSPACE_V2_WRITES=0`) functional
 * by projecting a V2 draft back to strict V1 only when the server explicitly
 * reports `writerVersion === 1` and the stored cloud document is still V1.
 */
function projectForStage1V1(doc: Workspace): Workspace {
  const notes: Record<string, unknown> = {};
  for (const [k, raw] of Object.entries(doc.notes)) {
    const n = raw as WorkspaceNote;
    notes[k] = {
      p: n.p,
      note: n.note,
      mistake: n.mistake,
      assisted: n.assisted,
      stage: n.stage,
      due: n.due,
      ...(n.reviews
        ? { reviews: n.reviews.map((r) => ({ at: r.at, ok: r.ok })) }
        : {}),
    };
  }
  const sessions = doc.sessions.map((s) => ({
    id: s.id,
    created: s.created,
    ...(s.started !== undefined ? { started: s.started } : {}),
    ...(s.ended !== undefined ? { ended: s.ended } : {}),
    state: s.state,
    settings: s.settings,
    items: s.items.map((item) => ({
      p: item.p,
      role: item.role,
      ...(item.done !== undefined ? { done: item.done } : {}),
      ...(item.method !== undefined ? { method: item.method } : {}),
      ...(item.feedback !== undefined ? { feedback: item.feedback } : {}),
    })),
  }));
  return workspaceV1.parse({
    notes,
    sessions,
    ...(doc.settings ? { settings: doc.settings } : {}),
  });
}

export default function Training({
  h,
  section,
  ready,
  version,
}: {
  h: string;
  section: Section;
  ready: boolean;
  version: string;
}) {
  // The parent keys this subtree by session, selection version and handle.
  // A background preferences refresh must not replace a loaded document.
  const identity = useContext(Identity)!;
  const [user] = useState(identity.user);
  const zone = useContext(Clock);
  const storage = "cf-work:" + h.toLowerCase();

  const [guest] = useState(() => {
    try {
      return workspace.parse(guestData(storage));
    } catch {
      return null;
    }
  });

  const [snapshot, set] = useState<Snapshot | undefined>(() =>
    user || !guest ? undefined : { version: 0, document: guest },
  );
  const [busy, lock] = useState(false);
  const [error, fail] = useState("");
  const [imported, mark] = useState(false);
  const [selected, select] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [controller] = useState(() => new AbortController());
  const [revFilter, setRevFilter] = useState<RevFilter>("all");
  const [showAllDue, setShowAllDue] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const doc = snapshot?.document ?? empty();
  const activeSession = getActiveSession(doc);
  const plan =
    doc.sessions.find((s) => s.id === selected) ??
    activeSession ??
    doc.sessions[0];
  const dirty = Object.keys(drafts).some(
    (k) => doc.notes[k] && drafts[k] !== doc.notes[k].note,
  );

  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    const block = (event: Event) => event.preventDefault();
    window.addEventListener("cf-before-account-change", block);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("cf-before-account-change", block);
    };
  }, [dirty, busy]);

  const endpoint = "workspace/" + h;
  const { data: evidence } = useData<EvidenceMap>(
    h + "/acceptances",
    version,
    ready && section === "practice" && plan?.state === "Active",
  );

  useEffect(() => {
    if (user) {
      privateRequest<Snapshot>(
        user,
        endpoint,
        "GET",
        undefined,
        controller.signal,
      )
        .then((s) => {
          if (!controller.signal.aborted) set(s);
        })
        .catch((e) => {
          if (!controller.signal.aborted) fail(e.message);
        });
    }
    return () => controller.abort();
  }, [user, endpoint, controller]);

  async function write(document: Workspace, importGuest = false) {
    if (!snapshot || busy) return;
    lock(true);
    fail("");
    try {
      const serverWriter =
        snapshot.writerVersion ?? identity.workspaceSchema?.writerVersion ?? 2;
      const existingSchema = documentSchemaVersion(snapshot.document);
      const outgoing =
        !importGuest && user && serverWriter === 1 && existingSchema === 1
          ? projectForStage1V1(document)
          : document;

      if (user) {
        set(
          await privateRequest<Snapshot>(
            user,
            endpoint,
            "PUT",
            {
              document: outgoing,
              version: snapshot.version,
              importGuest,
            },
            controller.signal,
          ),
        );
      } else {
        const checked = workspace.safeParse(outgoing);
        if (!checked.success) {
          throw Error(
            "Cannot save this workspace. Check the limits of 150 sessions, 500 saved problems and 4,000 characters per note.",
          );
        }
        if (
          JSON.stringify(workspace.parse(guestData(storage))) !==
          JSON.stringify(snapshot.document)
        ) {
          throw Error(
            "Guest workspace changed in another tab. Reload before saving.",
          );
        }
        const next = checked.data;
        localStorage.setItem(storage, JSON.stringify(next));
        set({
          document: next,
          version: snapshot.version + 1,
          schemaVersion: documentSchemaVersion(next),
        });
      }
      if (importGuest) mark(true);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }

  if (!guest && !user) {
    return (
      <ErrorState message="Unable to read guest data. Check site storage or back up the saved data before clearing it. No local data was changed." />
    );
  }

  if (!snapshot) {
    return error ? (
      <ErrorState message={error} onRetry={() => location.reload()} />
    ) : (
      <div className="space-y-4">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const now = Date.now();
  const nextSession =
    activeSession ?? doc.sessions.find((s) => s.state === "Planned");
  const queue = partitionRevisionQueue(doc, now);
  const mistakes = computeMistakeIntelligence(doc, now);
  const progress = computeTrainingProgress(doc, now, zone);

  function openPlan(s?: WorkspaceSession) {
    select(s?.id ?? "");
    navigate("/training/practice");
  }

  function openRevision(filter: RevFilter) {
    setRevFilter(filter);
    navigate("/training/revision");
  }

  const allQueueItems: PartitionedQueueItem[] = [
    ...queue.dueRevisions,
    ...queue.retryReminders,
    ...queue.upcomingRevisions,
    ...queue.bookmarks,
    ...queue.mastered,
  ];

  const visibleItems: PartitionedQueueItem[] =
    revFilter === "due"
      ? showAllDue
        ? queue.dueRevisions
        : queue.focusBatch
      : revFilter === "retry"
        ? queue.retryReminders
        : revFilter === "upcoming"
          ? queue.upcomingRevisions
          : revFilter === "bookmarks"
            ? queue.bookmarks
            : revFilter === "mastered"
              ? queue.mastered
              : allQueueItems;

  return (
    <div className="space-y-4">
      {/* Workspace Storage & 7d Activity Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-muted">
            {user ? (
              <Lock className="h-3.5 w-3.5 text-accent" />
            ) : (
              <HardDrive className="h-3.5 w-3.5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
              <span>{user ? "Private workspace" : "Guest workspace"}</span>
            </div>
            <p className="text-xs text-muted">
              {user
                ? "Saved to your account across devices."
                : "Saved only in this browser. Other users of this browser can read it."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
          <Badge variant="default">
            <strong className="text-fg">{progress.recent7d.completed}</strong>{" "}
            completed
          </Badge>
          <span className="text-muted">
            {progress.recent7d.independent} indep · {progress.recent7d.assisted}{" "}
            assisted · {progress.recent7d.reviews} rev / 7d
          </span>
        </div>
      </div>

      {dirty && (
        <p role="status" className="text-xs text-warning">
          Unsaved journal edits · Save or discard them in Revision before
          switching handles or accounts.
        </p>
      )}
      {error && (
        <ErrorState message={error} onRetry={() => location.reload()} />
      )}

      {/* Optional Guest Data Import Banner */}
      {user &&
        guest &&
        !imported &&
        (Object.keys(guest.notes).length > 0 || guest.sessions.length > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent/30 bg-accent-soft px-4 py-3 text-xs text-fg">
            <span>
              Import local notes and sessions for{" "}
              <span className="font-mono font-medium">{h}</span>? Existing cloud
              entries win. The local copy stays on this device.
            </span>
            <Button
              size="sm"
              variant="primary"
              disabled={busy}
              onClick={() => void write(guest, true)}
            >
              Import guest data
            </Button>
          </div>
        )}

      <fieldset disabled={busy} className="min-w-0 border-0 p-0 m-0 space-y-4">
        {section === "today" ? (
          <TodayPanel
            nextSession={nextSession}
            queue={queue}
            progress={progress}
            mistakes={mistakes}
            onOpenPlan={openPlan}
            onOpenRevision={openRevision}
          />
        ) : section === "progress" ? (
          <ProgressPanel
            doc={doc}
            progress={progress}
            mistakes={mistakes}
            zone={zone}
            onOpenPlan={openPlan}
            onOpenPatterns={() => openRevision("patterns")}
          />
        ) : section === "revision" ? (
          <>
            {/* Revision Queue Header & Filter Tabs */}
            <Card>
              <CardHeader className="flex-wrap">
                <div>
                  <CardTitle>
                    Adaptive revision & journal · {queue.counts.dueRevisions}{" "}
                    due today
                  </CardTitle>
                  <CardDescription>
                    Spaced recall separates due revisions, retry reminders for
                    unresolved attempts, and saved bookmarks. Intervals are
                    interpretable heuristics, not memory guarantees.
                  </CardDescription>
                </div>
                <div
                  className="inline-flex flex-wrap rounded-md border border-border bg-surface p-0.5 text-[11px]"
                  role="group"
                  aria-label="Filter revision queue"
                >
                  {(
                    [
                      ["all", `All (${queue.counts.total})`],
                      ["due", `Due now (${queue.counts.dueRevisions})`],
                      [
                        "retry",
                        `Retry reminders (${queue.counts.retryReminders})`,
                      ],
                      ["upcoming", `Upcoming (${queue.counts.upcomingRevisions})`],
                      ["bookmarks", `Bookmarks (${queue.counts.bookmarks})`],
                      ["patterns", "Mistake patterns"],
                      ["mastered", `Mastered (${queue.counts.mastered})`],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setRevFilter(k)}
                      className={cn(
                        "rounded-[4px] px-2 py-0.5 font-medium transition-colors cursor-pointer",
                        revFilter === k
                          ? "bg-card text-fg shadow-2xs"
                          : "text-muted hover:text-fg",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </CardHeader>
            </Card>

            {revFilter === "patterns" ? (
              <MistakePatternsPanel mistakes={mistakes} />
            ) : !queue.counts.total ? (
              <EmptyState
                title="No saved problems in revision yet"
                description="Bookmark a problem from Practice or finish a session to queue revisions, retry reminders, and mistake reflections."
              />
            ) : !visibleItems.length ? (
              <EmptyState
                title="No problems in this view"
                description="Switch to another filter tab to inspect scheduled revisions, retry reminders, bookmarks, or mastered problems."
                action={
                  <Button size="sm" onClick={() => setRevFilter("all")}>
                    Show all ({queue.counts.total})
                  </Button>
                }
              />
            ) : (
              <div className="space-y-3">
                {revFilter === "due" && queue.remainingDue.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-accent/30 bg-accent-soft px-3.5 py-2 text-xs text-fg">
                    <span>
                      Today&apos;s focus batch shows the{" "}
                      <strong>{queue.focusBatch.length}</strong> highest-priority
                      due revisions ({queue.remainingDue.length} more queued).
                    </span>
                    <Button
                      size="xs"
                      variant="default"
                      onClick={() => setShowAllDue((v) => !v)}
                    >
                      {showAllDue
                        ? `Focus on top ${queue.focusBatch.length}`
                        : `Show all ${queue.dueRevisions.length} due`}
                    </Button>
                  </div>
                )}

                {visibleItems.map((item) => {
                  const pid = item.id;
                  const n = item.note;
                  return (
                    <RevisionCard
                      key={pid}
                      item={item}
                      draft={drafts[pid] ?? n.note}
                      edit={(value) =>
                        setDrafts((old) => ({ ...old, [pid]: value }))
                      }
                      zone={zone}
                      now={now}
                      onSaveMeta={async (patch) => {
                        const base = upgradeToV2(doc);
                        const cur = base.notes[pid] as WorkspaceNote | undefined;
                        if (!cur) return;
                        const ts = Date.now();
                        const mistakeChanged =
                          patch.mistake !== undefined &&
                          patch.mistake !== cur.mistake &&
                          patch.mistake !== "Unclassified";
                        const updated: WorkspaceNote = {
                          ...cur,
                          ...(patch.note !== undefined ? { note: patch.note } : {}),
                          ...(patch.mistake !== undefined
                            ? { mistake: patch.mistake }
                            : {}),
                          ...(patch.assisted !== undefined
                            ? { assisted: patch.assisted }
                            : {}),
                          ...(mistakeChanged ? { mistakeAt: ts } : {}),
                        };
                        await write({
                          ...base,
                          notes: { ...base.notes, [pid]: updated },
                        });
                      }}
                      onReview={(grade, draftNote) =>
                        write(
                          applyReview(doc, pid, grade, Date.now(), {
                            noteDraft: draftNote,
                          }),
                        )
                      }
                      onPostpone={(days) =>
                        write(postponeNote(doc, pid, days, Date.now()))
                      }
                      onRetire={() =>
                        write(retireAsMastered(doc, pid, Date.now()))
                      }
                      onReactivate={() =>
                        write(reactivateNote(doc, pid, Date.now()))
                      }
                      onRemove={() => {
                        const saved = { ...doc.notes };
                        delete saved[pid];
                        return write({ ...doc, notes: saved });
                      }}
                    />
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <>
            {/* Saved / Active Training Session */}
            {plan && (
              <Card>
                <CardHeader className="flex-wrap">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>My sessions</CardTitle>
                    <Badge variant={sessionBadgeVariant(plan.state)}>
                      {plan.state}
                    </Badge>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {plan.settings.mode}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Saved sessions"
                      value={plan.id}
                      onChange={(e) => select(e.target.value)}
                      className="h-8 max-w-full rounded-md border border-border bg-card-elevated px-2.5 text-xs text-fg focus-visible:border-accent focus-visible:outline-none cursor-pointer"
                    >
                      {doc.sessions.map((s) => (
                        <option key={s.id} value={s.id}>
                          {new Date(s.created).toLocaleString(undefined, {
                            timeZone: zone,
                          })}{" "}
                          · {s.settings.mode} · {s.state}
                        </option>
                      ))}
                    </select>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setConfirmDeleteOpen(true)}
                      className="text-muted hover:text-negative"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete session
                    </Button>
                  </div>
                </CardHeader>

                <CardContent>
                  <SessionRunner
                    key={plan.id}
                    session={plan}
                    conflictingActive={
                      activeSession && activeSession.id !== plan.id
                        ? activeSession
                        : undefined
                    }
                    evidence={ready ? evidence : undefined}
                    onSelectSession={(sid) => select(sid)}
                    onStart={() =>
                      write(startSession(doc, plan.id, Date.now()))
                    }
                    onRecordOutcome={(index, input) =>
                      write(
                        recordAssignmentOutcome(
                          doc,
                          plan.id,
                          index,
                          input,
                          Date.now(),
                        ),
                      )
                    }
                    onPatchMeta={(index, patch) =>
                      write(patchAssignmentMeta(doc, plan.id, index, patch))
                    }
                    onClearOutcome={(index) =>
                      write(clearAssignmentOutcome(doc, plan.id, index))
                    }
                    onDismissAc={(index, acAt) =>
                      write(dismissPublicAc(doc, plan.id, index, acAt))
                    }
                    onFinish={(choices) =>
                      write(
                        finishSessionWithWrapUp(
                          doc,
                          plan.id,
                          choices,
                          Date.now(),
                        ),
                      )
                    }
                    onAbandon={() =>
                      write(abandonSession(doc, plan.id, Date.now()))
                    }
                  />
                </CardContent>

                <Dialog
                  open={confirmDeleteOpen}
                  onOpenChange={setConfirmDeleteOpen}
                >
                  <DialogContent aria-label="Confirm session deletion">
                    <DialogHeader>
                      <div className="flex items-center gap-2 text-xs font-medium text-negative">
                        <AlertTriangle className="h-4 w-4" />
                        <span>Delete training session</span>
                      </div>
                      <DialogTitle>Delete this training session?</DialogTitle>
                      <DialogDescription>
                        This removes the session from your workspace history.
                        Any saved problems and mistake journal notes will remain
                        intact.
                      </DialogDescription>
                    </DialogHeader>
                    <div className="mt-5 flex items-center justify-end gap-2">
                      <Button
                        size="sm"
                        variant="default"
                        onClick={() => setConfirmDeleteOpen(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => {
                          setConfirmDeleteOpen(false);
                          void write({
                            ...doc,
                            sessions: doc.sessions.filter(
                              (s) => s.id !== plan.id,
                            ),
                          });
                        }}
                      >
                        Confirm delete
                      </Button>
                    </div>
                  </DialogContent>
                </Dialog>
              </Card>
            )}

            {/* Practice Session Builder */}
            {ready ? (
              <Generator
                key={location.search}
                h={h}
                doc={doc}
                save={write}
                select={select}
              />
            ) : (
              <EmptyState
                title="Session generation requires a complete public history"
                description="Wait for synchronization to finish so solved problems and skill evidence can calibrate recommendations."
              />
            )}
          </>
        )}
      </fieldset>
    </div>
  );
}

function Generator({
  h,
  doc,
  save,
  select,
}: {
  h: string;
  doc: Workspace;
  save: (d: Workspace) => Promise<void>;
  select: (id: string) => void;
}) {
  const drill = drillOptions(location.search);
  const [options, configure] = useState<Options>({
    ...defaults,
    ...doc.settings,
    ...(drill.topic ? { mode: "Balanced" as const } : {}),
    ...drill,
  });
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const [result, show] = useState<Result>();
  const [message, tell] = useState("");
  const [reveal, toggle] = useState(false);
  const [revealedItems, setRevealedItems] = useState<Record<string, boolean>>(
    {},
  );
  const [loading, setLoading] = useState(false);

  function change(fields: Partial<Options>) {
    request.current?.abort();
    setLoading(false);
    configure({ ...options, ...fields });
    show(undefined);
    tell("");
  }

  async function generate(overrideOptions?: Options) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const activeOptions = overrideOptions ?? options;
    setLoading(true);
    tell("");
    show(undefined);
    toggle(false);
    setRevealedItems({});
    try {
      const { exclusions, feedbackProfile, legacyFeedback } =
        buildPracticeSignals(doc);
      const res = await fetch("/api/" + h + "/practice", {
        method: "POST",
        signal: controller.signal,
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          options: activeOptions,
          feedback: legacyFeedback,
          feedbackProfile,
          exclusions,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      if (!controller.signal.aborted) show(data);
    } catch (e) {
      if (!controller.signal.aborted) tell((e as Error).message);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  function applyRecovery(patch: Partial<Options>) {
    const next = { ...options, ...patch };
    configure(next);
    void generate(next);
  }

  function plan() {
    if (!result) return;
    const base = upgradeToV2(doc);
    const s: WorkspaceSession = {
      id: crypto.randomUUID(),
      created: Date.now(),
      state: "Planned",
      items: result.items.map((i) => ({
        p: i.p as WorkspaceNote["p"],
        role: i.role,
      })),
      settings: options,
    };
    select(s.id);
    void save({ ...base, settings: options, sessions: [s, ...base.sessions] });
    show(undefined);
  }

  const diag = result?.diagnostics;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-wrap">
          <div>
            <CardTitle>Build a practice session</CardTitle>
            <CardDescription>
              {descriptions[modes.indexOf(options.mode)]}
            </CardDescription>
          </div>
          <Badge variant="outline" className="font-mono text-[10px]">
            Adaptive · spoiler-safe
          </Badge>
        </CardHeader>

        <CardContent className="space-y-4">
          <fieldset
            disabled={loading}
            className="min-w-0 border-0 p-0 m-0 space-y-4"
          >
            {/* Mode Selector */}
            <div
              className="flex flex-wrap gap-1.5"
              role="group"
              aria-label="Practice mode"
            >
              {modes.map((m) => {
                const active = options.mode === m;
                return (
                  <Button
                    key={m}
                    size="sm"
                    variant={active ? "primary" : "default"}
                    aria-pressed={active}
                    onClick={() => change({ mode: m })}
                  >
                    {m}
                  </Button>
                );
              })}
            </div>

            {/* Configuration Grid */}
            <form
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
              onSubmit={(e) => {
                e.preventDefault();
                void generate();
              }}
            >
              {(
                [
                  ["target", "Rating goal", 0, 5000],
                  ["min", "Min difficulty", 0, 5000],
                  ["max", "Max difficulty", 800, 5000],
                  ["count", "Problems", 1, 12],
                  ["minutes", "Minutes", 10, 600],
                ] as const
              ).map(([k, label, min, max]) => (
                <label key={k} className="space-y-1 text-xs text-muted">
                  <span className="block font-medium text-fg-secondary">
                    {label}
                  </span>
                  <Input
                    type="number"
                    min={min}
                    max={max}
                    value={options[k] || ""}
                    placeholder="Auto"
                    required={min > 0}
                    onChange={(e) => change({ [k]: Number(e.target.value) })}
                    className="h-8 font-mono text-xs"
                  />
                </label>
              ))}

              <label className="space-y-1 text-xs text-muted">
                <span className="block font-medium text-fg-secondary">
                  Preferred topic
                </span>
                <Input
                  placeholder="Any tag"
                  maxLength={60}
                  value={options.topic}
                  onChange={(e) =>
                    change({ topic: e.target.value.toLowerCase() })
                  }
                  className="h-8 font-mono text-xs"
                />
              </label>

              <label className="flex items-center gap-2 self-end pb-1.5 text-xs font-medium text-fg cursor-pointer">
                <input
                  type="checkbox"
                  checked={options.fresh}
                  onChange={(e) => change({ fresh: e.target.checked })}
                  className="h-4 w-4 rounded border-border accent-[var(--accent-solid)]"
                />
                <span>Fresh only</span>
              </label>

              <div className="flex items-end">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={options.min > options.max}
                  className="w-full"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {loading ? "Generating…" : "Generate session"}
                </Button>
              </div>
            </form>

            {options.min > options.max && (
              <p role="alert" className="text-xs text-negative">
                Minimum must not exceed maximum.
              </p>
            )}
          </fieldset>

          <p className="text-[11px] text-muted">
            Auto uses public rating, V2 skill assessment, and prior session
            feedback (never stacking global and topic shifts). Budget allows one
            slot per 20 minutes (10 for Speed). Explicit filters are never
            relaxed silently.
          </p>

          {message && <ErrorState message={message} />}
        </CardContent>
      </Card>

      {/* Generated Session Preview */}
      {result && (
        <Card>
          <CardHeader className="flex-wrap">
            <div>
              <CardTitle>
                Generated recommendations ({result.items.length})
              </CardTitle>
              <CardDescription>
                Tags stay hidden until you explicitly reveal them.
              </CardDescription>
            </div>
            {result.items.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="default"
                  onClick={() => toggle((v) => !v)}
                >
                  {reveal ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                  {reveal ? "Hide tags" : "Reveal tags & evidence"}
                </Button>
                <Button size="sm" variant="primary" onClick={plan}>
                  <Save className="h-3.5 w-3.5" />
                  Save session
                </Button>
              </div>
            )}
          </CardHeader>

          <CardContent className="space-y-3">
            {!result.catalog && (
              <div className="rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-xs text-fg">
                Catalog unavailable. Only previously seen attempts can appear.
              </div>
            )}

            {result.fallbackApplied && (
              <div className="rounded-md border border-accent/30 bg-accent-soft px-3 py-2 text-xs text-fg">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-accent">
                  Tier {result.fallbackApplied.tier} ·{" "}
                  {result.fallbackApplied.label}
                </span>
                <span className="mx-1.5 text-muted">—</span>
                <span>{result.fallbackApplied.reason}</span>
              </div>
            )}

            {result.items.length > 0 && result.items.length < options.count && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface/60 px-3 py-2 text-xs text-muted">
                <span>
                  {diag?.explanation ||
                    `Found ${result.items.length} of ${options.count} within your filters and time budget.`}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {diag?.suggestedActions.map((act) => (
                    <Button
                      key={act.label}
                      size="xs"
                      onClick={() => applyRecovery(act.patch)}
                    >
                      {act.label}
                    </Button>
                  ))}
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => change(defaults)}
                  >
                    Reset filters
                  </Button>
                </div>
              </div>
            )}

            {!result.items.length ? (
              <div className="space-y-3">
                <EmptyState
                  title="No matching problems found"
                  description={
                    diag?.explanation ||
                    "Try widening your difficulty range, switching mode, or unchecking Fresh only."
                  }
                  action={
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {diag?.suggestedActions.map((act) => (
                        <Button
                          key={act.label}
                          size="sm"
                          variant="primary"
                          onClick={() => applyRecovery(act.patch)}
                        >
                          {act.label}
                        </Button>
                      ))}
                      <Button
                        size="sm"
                        variant="default"
                        onClick={() => change(defaults)}
                      >
                        Reset filters
                      </Button>
                    </div>
                  }
                />
                {diag && (
                  <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-md border border-border bg-surface/40 px-3 py-2 font-mono text-[11px] text-muted">
                    <span>Pool {diag.poolSize}</span>
                    <span>·</span>
                    <span>Unsolved {diag.afterCompletionExclusion}</span>
                    <span>·</span>
                    <span>Topic {diag.afterTopicFilter}</span>
                    <span>·</span>
                    <span>Range {diag.afterRangeFilter}</span>
                    <span>·</span>
                    <span>Mode {diag.afterModeEligibility}</span>
                    <span>·</span>
                    <span>Time slots {diag.timeBudgetSlots}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="divide-y divide-border overflow-hidden rounded-md border border-border">
                {result.items.map((item, idx) => {
                  const { p, role } = item;
                  const pid = problemId(p);
                  const isSaved = !!doc.notes[pid];
                  const itemRevealed = reveal || !!revealedItems[pid];
                  const displaySummary = item.publicSummary ?? item.summary;
                  const displayTags = item.spoiler?.tags ?? p.tags;
                  const displayWhy = item.spoiler?.rationale ?? item.why;
                  const showTierBadge =
                    Boolean(item.tierLabel) && item.tierLabel !== role;
                  return (
                    <div
                      key={pid}
                      className="flex flex-wrap items-center justify-between gap-3 bg-card px-4 py-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant="accent"
                            className="font-mono text-[10px]"
                          >
                            {role}
                          </Badge>
                          <RatingPill rating={p.rating} />
                          {showTierBadge && (
                            <Badge
                              variant="outline"
                              className="font-mono text-[10px]"
                            >
                              {item.tierLabel}
                            </Badge>
                          )}
                        </div>
                        <div className="text-sm">
                          <ProblemLink p={p} showExternal />
                        </div>
                        <p className="text-xs text-muted">{displaySummary}</p>
                        {itemRevealed && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs text-muted">
                            <span className="font-mono text-[11px] text-fg-secondary">
                              {displayTags.join(", ")}
                            </span>
                            <span>·</span>
                            <span>{displayWhy}</span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {!reveal && (
                          <Button
                            size="xs"
                            variant="ghost"
                            aria-label={
                              itemRevealed
                                ? `Hide tags for problem ${idx + 1}`
                                : `Reveal tags for problem ${idx + 1}`
                            }
                            onClick={() =>
                              setRevealedItems((prev) => ({
                                ...prev,
                                [pid]: !prev[pid],
                              }))
                            }
                          >
                            {itemRevealed ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant={isSaved ? "secondary" : "default"}
                          disabled={isSaved}
                          onClick={() =>
                            void save(addBookmark(doc, p as Problem, Date.now()))
                          }
                        >
                          {isSaved ? (
                            <>
                              <BookmarkCheck className="h-3.5 w-3.5 text-positive" />
                              Bookmarked
                            </>
                          ) : (
                            <>
                              <BookmarkPlus className="h-3.5 w-3.5" />
                              + Bookmark
                            </>
                          )}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
