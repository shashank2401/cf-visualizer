import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "./components/ui/popover";
import { useQueryClient } from "@tanstack/react-query";
import type { Overview } from "../server/api";
import {
  Scale,
  Target,
  TrendingUp,
  Zap,
  RotateCcw,
  Trophy,
  History,
  ChevronDown,
} from "lucide-react";
import { isAssignmentCompleted } from "../server/workspace";
import { WorkspaceIndicators } from "./components/AppShell";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookmarkCheck,
  BookmarkPlus,
  Eye,
  EyeOff,
  HardDrive,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import { modes } from "./modes";
import { load, useData } from "./data";
import { drillOptions, type Section } from "./trainingRoutes";
import { Clock, Identity, privateRequest } from "./Account";
import {
  abandonActiveSessionPreservingSchema,
  abandonSession,
  abandonV1Session,
  addBookmark,
  applyReview,
  applyV1Review,
  clearAssignmentOutcome,
  clearV1Assignment,
  computeMistakeIntelligence,
  computeTrainingProgress,
  dismissPublicAc,
  finishSessionWithWrapUp,
  finishV1Session,
  getActiveSession,
  getActiveSessions,
  partitionRevisionQueue,
  patchAssignmentMeta,
  patchV1AssignmentFeedback,
  postponeNote,
  postponeV1Note,
  problemId,
  reactivateNote,
  recordAssignmentOutcome,
  recordV1Assignment,
  retireAsMastered,
  startSession,
  startV1Session,
  updateNoteMeta,
  updateV1NoteMeta,
  type EvidenceMap,
  type PartitionedQueueItem,
} from "../server/learning";
import {
  MAX_SESSIONS,
  MergeLimitError,
  buildPracticeSignals,
  documentSchemaVersion,
  mergeGuest,
  practiceRequestBody,
  upgradeToV2,
  workspaceV1,
  type Options,
  type Workspace,
  type WorkspaceNote,
  type WorkspaceSession,
  type WorkspaceV1,
} from "../server/workspace";
import {
  buildGuestImportDocument,
  computeLegacyDivergence,
  dismissLegacyDivergence,
  inspectGuestImport,
  isGuestHandleKey,
  mergeNonConflictingLegacy,
  readGuestWorkspace,
  writeGuestWorkspace,
  type GuestImportPreview,
  type LegacyDivergence,
} from "./guestStorage";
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
import { SessionRunner, type SaveOutcome } from "./TrainingSession";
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
  "due" | "retry" | "upcoming" | "bookmarks" | "patterns" | "mastered" | "all";

type ImportConflictState = {
  guestPayload: Workspace;
  cloudActive: WorkspaceSession;
  guestActive: WorkspaceSession;
};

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

const modeCards = [
  [Scale, "Mix a warm-up, a target and a stretch."],
  [Target, "Focus on topics holding you back."],
  [TrendingUp, "Aim 200 points above your usual level."],
  [Zap, "Build rhythm with shorter problems."],
  [RotateCcw, "Revisit problems you left unsolved."],
  [Trophy, "Finish missed contest problems."],
] as const;

function sessionBadgeVariant(
  state: WorkspaceSession["state"],
): "positive" | "accent" | "warning" | "outline" {
  if (state === "Completed") return "positive";
  if (state === "Active") return "accent";
  if (state === "Abandoned") return "outline";
  return "warning";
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

  const [initialGuest] = useState(() => (user ? null : readGuestWorkspace(h)));
  const [importPreview] = useState<GuestImportPreview | null>(() =>
    user ? inspectGuestImport(h) : null,
  );
  const [includeLegacyOnly, setIncludeLegacyOnly] = useState(true);
  const [importConflict, setImportConflict] =
    useState<ImportConflictState | null>(null);

  const [guestSourceKey, setGuestSourceKey] = useState<string | null>(() =>
    initialGuest?.ok ? initialGuest.sourceKey : null,
  );
  const [guestRaw, setGuestRaw] = useState<string | null>(() =>
    initialGuest?.ok ? initialGuest.raw : null,
  );
  const [guestExternalChanged, setGuestExternalChanged] = useState(false);
  const [legacyDivergence, setLegacyDivergence] =
    useState<LegacyDivergence | null>(() =>
      initialGuest?.ok ? initialGuest.legacyDivergence : null,
    );

  const [snapshot, set] = useState<Snapshot | undefined>(() =>
    user || !initialGuest?.ok
      ? undefined
      : {
          version: 0,
          schemaVersion: documentSchemaVersion(initialGuest.doc),
          document: initialGuest.doc,
        },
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
  const existingSchema = documentSchemaVersion(doc);
  const sessionWriter = identity.workspaceSchema?.writerVersion;
  // Conservative default: missing or unknown server capability stays Stage 1 (writerVersion = 1).
  const serverWriter: 1 | 2 = user
    ? snapshot?.writerVersion === 2 && sessionWriter === 2
      ? 2
      : 1
    : sessionWriter === 2
      ? 2
      : 1;
  const v1Locked = serverWriter === 1 && existingSchema === 1;

  const [switching, setSwitching] = useState(false);
  const activeSessions = getActiveSessions(doc);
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

  useEffect(() => {
    if (user || !snapshot) return;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && !isGuestHandleKey(e.key, h)) return;
      const activeKey = guestSourceKey;
      const v2Key = "cf-work-v2:" + h.toLowerCase();
      if (
        e.key === null ||
        e.key === activeKey ||
        (activeKey !== v2Key && e.key === v2Key) ||
        (activeKey === null && isGuestHandleKey(e.key, h))
      ) {
        setGuestExternalChanged(true);
      }
      setLegacyDivergence(
        computeLegacyDivergence(h, snapshot.document, activeKey),
      );
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [user, h, snapshot, guestSourceKey]);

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

  async function write(
    document: Workspace,
    importGuest = false,
    opts?: { updateLegacyBaseline?: string },
  ): Promise<SaveOutcome> {
    if (!snapshot || busy) {
      return { ok: false, error: "Workspace is busy. Retry shortly." };
    }
    lock(true);
    fail("");
    try {
      const currentSchema = documentSchemaVersion(snapshot.document);
      const nextSchema = documentSchemaVersion(document);
      if (
        !importGuest &&
        serverWriter === 1 &&
        currentSchema === 1 &&
        nextSchema === 2
      ) {
        throw Error(
          "Workspace V2 upgrades are disabled on this server. Incompatible V2 changes were not saved.",
        );
      }
      if (!importGuest && currentSchema === 2 && nextSchema === 1) {
        throw Error(
          "This workspace uses format V2 and cannot be downgraded to V1.",
        );
      }

      if (user) {
        set(
          await privateRequest<Snapshot>(
            user,
            endpoint,
            "PUT",
            {
              document,
              version: snapshot.version,
              importGuest,
            },
            controller.signal,
          ),
        );
      } else {
        // Guest writes have no server-side PUT fence. Recheck only at the
        // upgrade boundary in case this tab predates a return to Stage 1.
        if (currentSchema === 1 && nextSchema === 2) {
          const latest = await load<typeof identity>(
            "auth/session",
            "GET",
            controller.signal,
          );
          if (latest.user || latest.workspaceSchema?.writerVersion !== 2) {
            throw Error(
              "Guest V2 upgrades are unavailable. Copy any drafts and reload before saving.",
            );
          }
        }
        const saved = await writeGuestWorkspace({
          handle: h,
          expectedDoc: snapshot.document,
          expectedRaw: guestRaw,
          expectedSourceKey: guestSourceKey,
          nextDoc: document,
          externalChanged: guestExternalChanged,
          updateLegacyBaseline: opts?.updateLegacyBaseline,
        });
        setGuestSourceKey(saved.sourceKey);
        setGuestRaw(saved.raw);
        setLegacyDivergence(saved.legacyDivergence);
        set({
          document: saved.doc,
          version: snapshot.version + 1,
          schemaVersion: documentSchemaVersion(saved.doc),
        });
      }
      if (importGuest) mark(true);
      return { ok: true };
    } catch (e) {
      const msg = (e as Error).message || "Save failed.";
      fail(msg);
      return { ok: false, error: msg };
    } finally {
      lock(false);
    }
  }

  async function mutate(
    build: () => Workspace,
    opts?: { updateLegacyBaseline?: string },
  ): Promise<SaveOutcome> {
    if (!snapshot || busy) {
      return { ok: false, error: "Workspace is busy. Retry shortly." };
    }
    fail("");
    let next: Workspace;
    try {
      next = build();
    } catch (e) {
      const msg = (e as Error).message || "Save failed.";
      fail(msg);
      return { ok: false, error: msg };
    }
    return write(next, false, opts);
  }

  if (!user && initialGuest && !initialGuest.ok) {
    return <ErrorState message={initialGuest.error} />;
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
      <WorkspaceIndicators
        live={!!activeSession}
        due={queue.counts.dueRevisions}
      />

      {!user && (
        <p className="flex items-center gap-2 text-xs text-muted">
          <HardDrive size={15} />
          Guest mode · Saved in this browser{" "}
          <button
            className="text-accent hover:underline"
            onClick={() => window.dispatchEvent(new Event("cf-account-menu"))}
          >
            {identity.enabled ? "Sign in to sync" : "Storage info"}
          </button>
        </p>
      )}

      {v1Locked && (
        <div
          role="status"
          className="rounded-lg border border-border bg-surface/70 px-4 py-2.5 text-xs text-fg"
        >
          <details>
            <summary>
              V1 compatibility mode · Basic outcomes and two review grades are
              available
            </summary>
            Workspace V2 upgrades are currently disabled on this server. Only
            lossless V1 edits are enabled; V2 outcomes, wrap-up reflections,
            bookmarks, and 4-grade SM-2 reviews are temporarily disabled so no
            learning data is lost.
          </details>
        </div>
      )}

      {dirty && (
        <p role="status" className="text-xs text-warning">
          Unsaved journal edits · Save or discard them in Revision before
          switching handles or accounts.
        </p>
      )}
      {error && (
        <ErrorState message={error} onRetry={() => location.reload()} />
      )}

      {/* Divergent Legacy Browser Storage Reconciliation Banner (RV-01) */}
      {!user && legacyDivergence && (
        <div
          role="alert"
          className="space-y-2 rounded-lg border border-warning/40 bg-warning-soft px-4 py-3 text-xs text-fg"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1">
              <div className="font-semibold">
                Legacy browser storage has divergent edits for{" "}
                <span className="font-mono">{h}</span>
              </div>
              <p className="text-muted">
                Your upgraded workspace is preserved under{" "}
                <span className="font-mono">{guestSourceKey}</span>. An older
                tab or legacy storage key ({legacyDivergence.sources.join(", ")}
                ) contains{" "}
                {Object.keys(legacyDivergence.legacyOnlyNotes).length}{" "}
                legacy-only note(s),{" "}
                {legacyDivergence.legacyOnlySessions.length} legacy-only
                session(s), {legacyDivergence.conflictingNotes.length}{" "}
                conflicting note(s), and{" "}
                {legacyDivergence.conflictingSessions.length} conflicting
                session(s). Conflicting histories are never merged
                automatically.
              </p>
              {legacyDivergence.conflictingNotes.length > 0 && (
                <p className="font-mono text-[11px] text-fg-secondary">
                  Conflicting notes:{" "}
                  {legacyDivergence.conflictingNotes
                    .map((c) => c.id)
                    .join(", ")}
                </p>
              )}
              {legacyDivergence.malformedKeys.length > 0 && (
                <p className="text-negative">
                  Malformed legacy key(s):{" "}
                  {legacyDivergence.malformedKeys.join(", ")} (preserved
                  untouched).
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(Object.keys(legacyDivergence.legacyOnlyNotes).length > 0 ||
                legacyDivergence.legacyOnlySessions.length > 0) && (
                <Button
                  size="xs"
                  variant="primary"
                  disabled={busy}
                  onClick={() =>
                    void mutate(
                      () => mergeNonConflictingLegacy(doc, legacyDivergence),
                      { updateLegacyBaseline: legacyDivergence.fingerprint },
                    )
                  }
                >
                  Import non-conflicting legacy items
                </Button>
              )}
              <Button
                size="xs"
                variant="default"
                disabled={busy}
                onClick={() => {
                  dismissLegacyDivergence(h, legacyDivergence.fingerprint);
                  setLegacyDivergence(null);
                }}
              >
                Keep current workspace
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Optional Multi-Key Guest Data Import Banner (RV-01, RV-05, RV-07) */}
      {user &&
        importPreview &&
        !imported &&
        importPreview.hasAnyData &&
        (() => {
          const legacyNoteCount = Object.keys(
            importPreview.legacyOnlyNotes,
          ).length;
          const legacySessionCount = importPreview.legacyOnlySessions.length;
          const hasLegacyOnly = legacyNoteCount > 0 || legacySessionCount > 0;
          const blockedByStage1V2 =
            serverWriter === 1 &&
            existingSchema === 1 &&
            importPreview.primarySchema === 2;

          async function startGuestImport() {
            if (!importPreview || !snapshot) return;
            fail("");
            let payload: Workspace;
            try {
              payload = buildGuestImportDocument(
                importPreview,
                includeLegacyOnly,
              );
            } catch (e) {
              fail((e as Error).message);
              return;
            }
            if (
              serverWriter === 1 &&
              existingSchema === 1 &&
              documentSchemaVersion(payload) === 2
            ) {
              fail(
                "Local guest workspace uses format V2 and cannot be imported into a V1 cloud workspace while V2 upgrades are disabled. Your local copy was preserved.",
              );
              return;
            }
            const cloudIds = new Set(doc.sessions.map((s) => s.id));
            const cloudActiveList = getActiveSessions(doc);
            const guestAddedActive = payload.sessions.filter(
              (s) => !cloudIds.has(s.id) && s.state === "Active",
            );
            if (
              guestAddedActive.length > 0 &&
              cloudActiveList.length + guestAddedActive.length > 1 &&
              cloudActiveList.length > 0
            ) {
              setImportConflict({
                guestPayload: payload,
                cloudActive: cloudActiveList[0],
                guestActive: guestAddedActive[0],
              });
              return;
            }
            await write(payload, true);
          }

          return (
            <div className="space-y-2 rounded-lg border border-accent/30 bg-accent-soft px-4 py-3 text-xs text-fg">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <span>
                    Import {importPreview.primaryDoc?.sessions.length ?? 0}{" "}
                    sessions and{" "}
                    {Object.keys(importPreview.primaryDoc?.notes ?? {}).length}{" "}
                    notes from this device for{" "}
                    <span className="font-mono font-medium">{h}</span>? Existing
                    cloud entries win. Original browser copies stay on this
                    device.
                  </span>
                  {hasLegacyOnly && (
                    <label className="flex items-center gap-2 text-[11px] text-fg-secondary cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeLegacyOnly}
                        onChange={(e) => setIncludeLegacyOnly(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[var(--accent-solid)]"
                      />
                      <span>
                        Include {legacyNoteCount} legacy-only note(s)
                        {legacySessionCount > 0
                          ? ` and ${legacySessionCount} legacy-only session(s)`
                          : ""}{" "}
                        from {importPreview.legacySources.join(", ")} (may
                        include items removed from newer local storage)
                      </span>
                    </label>
                  )}
                  {importPreview.malformedKeys.length > 0 && (
                    <p className="text-[11px] text-warning">
                      Skipped malformed local key(s):{" "}
                      {importPreview.malformedKeys.join(", ")}.
                    </p>
                  )}
                  {blockedByStage1V2 && (
                    <p className="text-[11px] text-warning">
                      This local workspace uses format V2 and cannot be imported
                      into a V1 cloud workspace until V2 upgrades are enabled.
                      Your local copy remains safe on this device.
                    </p>
                  )}
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={busy || blockedByStage1V2}
                  onClick={() => void startGuestImport()}
                >
                  Import guest data
                </Button>
              </div>
            </div>
          );
        })()}

      {user &&
        importPreview &&
        !importPreview.hasAnyData &&
        importPreview.malformedKeys.length > 0 && (
          <div
            role="alert"
            className="rounded-lg border border-warning/40 bg-warning-soft px-4 py-3 text-xs text-fg"
          >
            Unable to read local guest storage for{" "}
            <span className="font-mono font-medium">{h}</span> (
            {importPreview.malformedKeys.join(", ")}). Original local data was
            left untouched.
          </div>
        )}

      {/* Explicit Active-Session Import Conflict Resolution Dialog (RV-05) */}
      {user && importConflict && (
        <Dialog open onOpenChange={(open) => !open && setImportConflict(null)}>
          <DialogContent aria-label="Resolve active session conflict">
            <DialogHeader>
              <div className="flex items-center gap-2 text-xs font-medium text-warning">
                <AlertTriangle className="h-4 w-4" />
                <span>Conflicting active sessions</span>
              </div>
              <DialogTitle>Choose which active session to keep</DialogTitle>
              <DialogDescription>
                Both your cloud workspace (
                {importConflict.cloudActive.settings.mode}) and local guest
                workspace ({importConflict.guestActive.settings.mode}) have
                different active sessions. Only one session can be active at a
                time. Both sessions and all recorded outcomes will be preserved.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-4 space-y-2 text-xs">
              <Button
                size="sm"
                variant="primary"
                className="w-full justify-start"
                disabled={busy}
                onClick={async () => {
                  const conflict = importConflict;
                  setImportConflict(null);
                  const resolvedGuest = abandonActiveSessionPreservingSchema(
                    conflict.guestPayload,
                    conflict.guestActive.id,
                    Date.now(),
                  );
                  await write(resolvedGuest, true);
                }}
              >
                Keep cloud session active &amp; import guest session as
                Abandoned
              </Button>
              <Button
                size="sm"
                variant="default"
                className="w-full justify-start"
                disabled={busy}
                onClick={async () => {
                  if (!snapshot || !user) return;
                  const conflict = importConflict;
                  setImportConflict(null);
                  // Resolve and merge against the same optimistic snapshot.
                  // A failed import must leave the cloud session active.
                  const result = await mutate(() =>
                    mergeGuest(
                      abandonActiveSessionPreservingSchema(
                        snapshot.document,
                        conflict.cloudActive.id,
                        Date.now(),
                      ),
                      conflict.guestPayload,
                    ),
                  );
                  if (result.ok) mark(true);
                }}
              >
                Abandon cloud session (keep outcomes) &amp; keep guest session
                active
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="w-full"
                onClick={() => setImportConflict(null)}
              >
                Cancel import
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      <fieldset disabled={busy} className="min-w-0 border-0 p-0 m-0 space-y-4">
        {section === "today" ? (
          <TodayPanel
            doc={doc}
            zone={zone}
            evidence={ready ? evidence : undefined}
            onStart={async (s) => {
              const result = await mutate(() =>
                v1Locked
                  ? startV1Session(doc as WorkspaceV1, s.id, Date.now())
                  : startSession(doc, s.id, Date.now()),
              );
              if (result.ok) openPlan(s);
            }}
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
                      [
                        "upcoming",
                        `Upcoming (${queue.counts.upcomingRevisions})`,
                      ],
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
                      <strong>{queue.focusBatch.length}</strong>{" "}
                      highest-priority due revisions (
                      {queue.remainingDue.length} more queued).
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
                      v1Locked={v1Locked}
                      onSaveMeta={async (patch) => {
                        if (v1Locked) {
                          await mutate(() =>
                            updateV1NoteMeta(doc as WorkspaceV1, pid, patch),
                          );
                          return;
                        }
                        await mutate(() =>
                          updateNoteMeta(doc, pid, patch, Date.now()),
                        );
                      }}
                      onReview={async (grade, draftNote) => {
                        await mutate(() =>
                          applyReview(doc, pid, grade, Date.now(), {
                            noteDraft: draftNote,
                          }),
                        );
                      }}
                      onV1Review={async (ok, draftNote) => {
                        await mutate(() =>
                          applyV1Review(
                            doc as WorkspaceV1,
                            pid,
                            ok,
                            Date.now(),
                            draftNote,
                          ),
                        );
                      }}
                      onPostpone={async (days) => {
                        await mutate(() =>
                          v1Locked
                            ? postponeV1Note(
                                doc as WorkspaceV1,
                                pid,
                                days,
                                Date.now(),
                              )
                            : postponeNote(doc, pid, days, Date.now()),
                        );
                      }}
                      onRetire={async () => {
                        await mutate(() =>
                          retireAsMastered(doc, pid, Date.now()),
                        );
                      }}
                      onReactivate={async () => {
                        await mutate(() =>
                          reactivateNote(doc, pid, Date.now()),
                        );
                      }}
                      onRemove={async () => {
                        const saved = { ...doc.notes };
                        delete saved[pid];
                        await write({ ...doc, notes: saved } as Workspace);
                      }}
                    />
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <>
            {/* Historically Ambiguous Multiple-Active Sessions Banner (RV-05) */}
            {activeSessions.length > 1 && (
              <div
                role="alert"
                className="space-y-2 rounded-lg border border-warning/40 bg-warning-soft px-4 py-3 text-xs text-fg"
              >
                <div className="font-semibold">
                  Multiple active sessions detected ({activeSessions.length})
                </div>
                <p className="text-muted">
                  Only one session should remain active. Open and finish or
                  abandon the extra active sessions below without losing
                  recorded outcomes.
                </p>
                <div className="flex flex-wrap gap-2">
                  {activeSessions.map((s) => (
                    <Button
                      key={s.id}
                      size="xs"
                      variant={plan?.id === s.id ? "primary" : "default"}
                      onClick={() => select(s.id)}
                    >
                      {s.settings.mode} ·{" "}
                      {new Date(s.created).toLocaleString(undefined, {
                        timeZone: zone,
                      })}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            {/* Saved / Active Training Session */}
            {plan && (
              <Card>
                <CardHeader className="flex-wrap">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>My sessions</CardTitle>
                    <Badge variant={sessionBadgeVariant(plan.state)}>
                      {plan.state}
                    </Badge>
                    <Badge variant="outline" className="text-xs">
                      {plan.settings.mode}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Popover open={switching} onOpenChange={setSwitching}>
                      <PopoverTrigger asChild>
                        <Button size="sm">
                          <History size={14} />
                          Saved sessions
                          <ChevronDown size={13} />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent
                        collisionPadding={10}
                        className="max-h-80 overflow-auto"
                      >
                        {doc.sessions.map((s) => (
                          <button
                            key={s.id}
                            aria-pressed={s.id === plan.id}
                            onClick={() => {
                              select(s.id);
                              setSwitching(false);
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-lg p-3 text-left text-xs hover:bg-surface aria-pressed:bg-accent-soft"
                          >
                            <span>
                              <strong>{s.settings.mode}</strong>
                              <br />
                              {new Date(s.created).toLocaleDateString(
                                undefined,
                                { timeZone: zone },
                              )}
                            </span>
                            <Badge variant={sessionBadgeVariant(s.state)}>
                              {s.state}
                            </Badge>
                            {s.items.filter(isAssignmentCompleted).length}/
                            {s.items.length}
                          </button>
                        ))}
                      </PopoverContent>
                    </Popover>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setConfirmDeleteOpen(true)}
                      aria-label="Delete session"
                      className="text-muted hover:text-negative"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </CardHeader>

                <CardContent>
                  <SessionRunner
                    key={plan.id}
                    session={plan}
                    v1Locked={v1Locked}
                    conflictingActive={
                      activeSession && activeSession.id !== plan.id
                        ? activeSession
                        : undefined
                    }
                    evidence={ready ? evidence : undefined}
                    onSelectSession={(sid) => select(sid)}
                    onStart={async () => {
                      await mutate(() =>
                        v1Locked
                          ? startV1Session(
                              doc as WorkspaceV1,
                              plan.id,
                              Date.now(),
                            )
                          : startSession(doc, plan.id, Date.now()),
                      );
                    }}
                    onRecordV1={async (index, method, doneAt) => {
                      await mutate(() =>
                        recordV1Assignment(
                          doc as WorkspaceV1,
                          plan.id,
                          index,
                          method,
                          doneAt ?? Date.now(),
                        ),
                      );
                    }}
                    onRecordOutcome={async (index, input) => {
                      await mutate(() =>
                        recordAssignmentOutcome(
                          doc,
                          plan.id,
                          index,
                          input,
                          Date.now(),
                        ),
                      );
                    }}
                    onPatchMeta={(index, patch) =>
                      mutate(() => {
                        if (v1Locked) {
                          if (!patch.feedback) {
                            throw Error(
                              "V2 outcome metadata requires Workspace V2 upgrades to be enabled.",
                            );
                          }
                          return patchV1AssignmentFeedback(
                            doc as WorkspaceV1,
                            plan.id,
                            index,
                            patch.feedback,
                          );
                        }
                        return patchAssignmentMeta(doc, plan.id, index, patch);
                      })
                    }
                    onClearOutcome={async (index) => {
                      await mutate(() =>
                        v1Locked
                          ? clearV1Assignment(
                              doc as WorkspaceV1,
                              plan.id,
                              index,
                            )
                          : clearAssignmentOutcome(doc, plan.id, index),
                      );
                    }}
                    onDismissAc={async (index, acAt) => {
                      await mutate(() =>
                        dismissPublicAc(doc, plan.id, index, acAt),
                      );
                    }}
                    onFinish={(choices) =>
                      mutate(() =>
                        v1Locked
                          ? finishV1Session(
                              doc as WorkspaceV1,
                              plan.id,
                              Date.now(),
                            )
                          : finishSessionWithWrapUp(
                              doc,
                              plan.id,
                              choices,
                              Date.now(),
                            ),
                      )
                    }
                    onAbandon={async () => {
                      await mutate(() =>
                        v1Locked
                          ? abandonV1Session(
                              doc as WorkspaceV1,
                              plan.id,
                              Date.now(),
                            )
                          : abandonSession(doc, plan.id, Date.now()),
                      );
                    }}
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
                          } as Workspace);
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
                publicVersion={version}
                workspaceVersion={snapshot.version}
                v1Locked={v1Locked}
                mutate={mutate}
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
  publicVersion,
  workspaceVersion,
  v1Locked,
  mutate,
  select,
}: {
  h: string;
  doc: Workspace;
  publicVersion: string;
  workspaceVersion: number;
  v1Locked: boolean;
  mutate: (build: () => Workspace) => Promise<SaveOutcome>;
  select: (id: string) => void;
}) {
  const drill = drillOptions(location.search);
  const [options, configure] = useState<Options>({
    ...defaults,
    ...doc.settings,
    ...(drill.topic ? { mode: "Balanced" as const } : {}),
    ...drill,
  });
  const [advanced, setAdvanced] = useState(
    !!(options.target || options.min || options.max !== 5000 || options.fresh),
  );
  const zone = useContext(Clock);
  const client = useQueryClient();
  const cached = client.getQueryData<Overview>([
    h + "/overview?" + new URLSearchParams({ zone }),
    publicVersion,
  ]);
  const topics =
    cached?.stats.assessment.topics
      .filter(
        (t) =>
          t.status === "priority_weakness" ||
          t.status === "relative_weakness" ||
          t.status === "stale",
      )
      .slice(0, 3) ?? [];
  const conflict = !!getActiveSession(doc);
  const preview = useRef<HTMLDivElement>(null);
  const [signalEpoch] = useState(() => Date.now());
  const relevantInputKey = useMemo(() => {
    try {
      const sig = buildPracticeSignals(doc, signalEpoch);
      return JSON.stringify({
        publicVersion,
        exclusions: sig.exclusions,
        feedbackProfile: sig.feedbackProfile,
        legacyFeedback: sig.legacyFeedback,
      });
    } catch {
      return `${publicVersion}:${workspaceVersion}`;
    }
  }, [doc, publicVersion, workspaceVersion, signalEpoch]);

  const request = useRef<AbortController | null>(null);
  const latestInputKeyRef = useRef(relevantInputKey);
  const resultBindingRef = useRef<string | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const [result, show] = useState<Result>();
  const [message, tell] = useState("");
  const [staleNotice, setStaleNotice] = useState("");
  const [reveal, toggle] = useState(false);
  const [revealedItems, setRevealedItems] = useState<Record<string, boolean>>(
    {},
  );
  const [loading, setLoading] = useState(false);

  // RV-11: Invalidate previews and abort/ignore late generation responses
  // whenever relevant workspace signals or the public snapshot change.
  useEffect(() => {
    if (latestInputKeyRef.current === relevantInputKey) return;
    latestInputKeyRef.current = relevantInputKey;
    if (request.current) {
      request.current.abort();
      request.current = null;
      setLoading(false);
    }
    if (resultBindingRef.current !== null) {
      resultBindingRef.current = null;
      show(undefined);
      setStaleNotice(
        "Your workspace or public history changed. The previous preview was cleared — generate again to refresh recommendations.",
      );
    }
  }, [relevantInputKey]);

  function change(fields: Partial<Options>) {
    request.current?.abort();
    request.current = null;
    resultBindingRef.current = null;
    setLoading(false);
    configure({ ...options, ...fields });
    show(undefined);
    tell("");
    setStaleNotice("");
  }

  async function generate(overrideOptions?: Options) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const capturedInputKey = relevantInputKey;
    const activeOptions = overrideOptions ?? options;
    setLoading(true);
    tell("");
    setStaleNotice("");
    resultBindingRef.current = null;
    show(undefined);
    toggle(false);
    setRevealedItems({});
    try {
      const signals = buildPracticeSignals(doc);
      const res = await fetch("/api/" + h + "/practice", {
        method: "POST",
        signal: controller.signal,
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: practiceRequestBody(activeOptions, signals),
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      if (
        !controller.signal.aborted &&
        latestInputKeyRef.current === capturedInputKey
      ) {
        resultBindingRef.current = capturedInputKey;
        show(data);
        requestAnimationFrame(() =>
          preview.current?.scrollIntoView({ block: "nearest" }),
        );
      }
    } catch (e) {
      if (
        !controller.signal.aborted &&
        latestInputKeyRef.current === capturedInputKey
      ) {
        tell((e as Error).message);
      }
    } finally {
      if (!controller.signal.aborted && request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }

  function applyRecovery(patch: Partial<Options>) {
    const next = { ...options, ...patch };
    configure(next);
    void generate(next);
  }

  async function plan(start = false) {
    if (!result) return;
    if (resultBindingRef.current !== latestInputKeyRef.current) {
      resultBindingRef.current = null;
      show(undefined);
      tell(
        "Your workspace or public history changed since this preview was generated. Generate a fresh session before saving.",
      );
      return;
    }
    // RV-11 defense-in-depth: recheck current workspace exclusions right before saving.
    try {
      const { exclusions } = buildPracticeSignals(doc);
      const completedSet = new Set(exclusions.completedIds);
      const openSet = new Set(exclusions.openIds);
      const attemptedSet = new Set(exclusions.attemptedIds ?? []);
      const blocked = result.items
        .map((i) => i.p.contestId + "/" + i.p.index)
        .filter(
          (pid) =>
            completedSet.has(pid) ||
            openSet.has(pid) ||
            (options.fresh && attemptedSet.has(pid)),
        );
      if (blocked.length > 0) {
        resultBindingRef.current = null;
        show(undefined);
        tell(
          `Cannot save stale preview: ${blocked.join(", ")} ${blocked.length === 1 ? "is" : "are"} now excluded by your workspace. Generate a fresh session.`,
        );
        return;
      }
    } catch (e) {
      tell(
        (e as Error).message || "Unable to verify exclusions before saving.",
      );
      return;
    }

    const s = {
      id: crypto.randomUUID(),
      created: Date.now(),
      state: "Planned" as const,
      items: result.items.map((i) => ({
        p: i.p as WorkspaceNote["p"],
        role: i.role,
      })),
      settings: options,
    };
    const res = await mutate(() => {
      if (doc.sessions.length >= MAX_SESSIONS) {
        throw new MergeLimitError(
          `Cannot save session: workspace reached the ${MAX_SESSIONS}-session limit. Delete an older session first.`,
        );
      }
      if (v1Locked) {
        const updated = workspaceV1.parse({
          ...(doc as WorkspaceV1),
          settings: options,
          sessions: [s, ...(doc as WorkspaceV1).sessions],
        });
        return start ? startV1Session(updated, s.id, Date.now()) : updated;
      }
      const base = upgradeToV2(doc);
      const updated = {
        ...base,
        settings: options,
        sessions: [s, ...base.sessions],
      };
      return start ? startSession(updated, s.id, Date.now()) : updated;
    });
    if (res.ok) {
      resultBindingRef.current = null;
      select(s.id);
      window.scrollTo(0, 0);
      show(undefined);
    }
  }

  const diag = result?.diagnostics;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-wrap">
          <div>
            <CardTitle className="text-lg">Build a practice session</CardTitle>
            <CardDescription>
              Choose a goal. Difficulty adjusts to your public history and
              practice feedback.
            </CardDescription>
          </div>
          <Badge variant="outline" className="text-xs">
            Tags hidden
          </Badge>
        </CardHeader>

        <CardContent className="space-y-4">
          <fieldset
            disabled={loading}
            className="min-w-0 border-0 p-0 m-0 space-y-4"
          >
            <div
              className="grid grid-cols-2 gap-3 sm:grid-cols-3"
              role="group"
              aria-label="Practice mode"
            >
              {modes.map((m, i) => {
                const [Icon, copy] = modeCards[i];
                return (
                  <button
                    key={m}
                    aria-label={m}
                    aria-pressed={options.mode === m}
                    onClick={() => change({ mode: m })}
                    className="rounded-xl border border-border p-3 text-left hover:border-accent/60 aria-pressed:border-accent aria-pressed:bg-accent-soft sm:p-4"
                  >
                    <span className="flex items-center gap-2 text-sm font-semibold">
                      <Icon className="text-accent" size={17} />
                      {m}
                      <span
                        className={
                          "ml-auto hidden size-3 rounded-full border sm:block " +
                          (options.mode === m
                            ? "border-4 border-accent"
                            : "border-border-strong")
                        }
                      />
                    </span>
                    <span className="mt-2 block text-xs leading-relaxed text-muted">
                      {copy}
                    </span>
                  </button>
                );
              })}
            </div>
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void generate();
              }}
            >
              <div className="grid items-start gap-4 md:grid-cols-[1.3fr_1fr]">
                <div className="space-y-1">
                  <p className="eyebrow">
                    Session length · {options.count} problems
                  </p>
                  <div className="segments">
                    {[30, 60, 90, 120].map((minutes, i) => (
                      <button
                        type="button"
                        className="max-sm:!px-1"
                        key={minutes}
                        aria-pressed={
                          options.minutes === minutes && options.count === i + 2
                        }
                        onClick={() => change({ minutes, count: i + 2 })}
                      >
                        {minutes}m · {i + 2}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  {" "}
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
                  <div className="mt-1 flex flex-wrap gap-1">
                    {topics.map((t) => (
                      <Button
                        size="xs"
                        key={t.tag}
                        variant="ghost"
                        onClick={() => change({ topic: t.tag })}
                      >
                        {t.tag}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
              <details
                open={advanced}
                onToggle={(e) => setAdvanced(e.currentTarget.open)}
                className="rounded-lg bg-surface/60 p-3 text-xs text-muted"
              >
                <summary>Fine-tune difficulty &amp; filters</summary>
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  {" "}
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
                        value={
                          k === "max" && options[k] === 5000
                            ? ""
                            : options[k] || ""
                        }
                        placeholder={k === "max" ? "No limit" : "Auto"}
                        required={min > 0 && k !== "max"}
                        onChange={(e) =>
                          change({
                            [k]:
                              k === "max" && !e.target.value
                                ? 5000
                                : Number(e.target.value),
                          })
                        }
                        className="h-8 font-mono text-xs"
                      />
                    </label>
                  ))}
                  <label className="flex items-center gap-2 self-end pb-1.5 text-xs font-medium text-fg cursor-pointer">
                    <input
                      type="checkbox"
                      checked={options.fresh}
                      onChange={(e) => change({ fresh: e.target.checked })}
                      className="h-4 w-4 rounded border-border accent-[var(--accent-solid)]"
                    />
                    <span>Fresh only</span>
                  </label>
                </div>
                <p className="mt-3">
                  Allow 20 minutes per problem, or 10 for Speed. Your filters
                  stay in place even if fewer problems fit.
                </p>
              </details>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-muted">
                  Up to {options.count} problems · {options.minutes} min
                </span>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={options.min > options.max}
                >
                  <Sparkles size={15} />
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

          {staleNotice && (
            <div
              role="status"
              className="rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-xs text-fg"
            >
              {staleNotice}
            </div>
          )}
          {message && <ErrorState message={message} />}
        </CardContent>
      </Card>

      {/* Generated Session Preview */}
      <div ref={preview} className="scroll-mt-20 scroll-mb-24">
        {result && (
          <Card>
            <CardHeader className="flex-wrap">
              <div>
                <CardTitle>Recommended set ({result.items.length})</CardTitle>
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
                  {!conflict && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => void plan(true)}
                    >
                      Save &amp; Start
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant={conflict ? "primary" : "default"}
                    aria-label="Save session for later"
                    onClick={() => void plan()}
                  >
                    <Save className="h-3.5 w-3.5" />
                    Save session for later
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
                  <span className="text-xs font-semibold text-accent">
                    {result.fallbackApplied.label}
                  </span>
                  <span className="mx-1.5 text-muted">—</span>
                  <span>{result.fallbackApplied.reason}</span>
                </div>
              )}
              {result.items.length > 0 &&
                result.items.length < options.count && (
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
              {diag && (
                <details>
                  <summary className="eyebrow">See filter counts</summary>
                  <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-md border border-border bg-surface/40 px-3 py-2 text-xs text-muted">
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
                </details>
              )}{" "}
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
                            <Badge variant="accent" className="text-xs">
                              {role}
                            </Badge>
                            <RatingPill rating={p.rating} />
                            {showTierBadge && (
                              <Badge variant="outline" className="text-xs">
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
                            disabled={isSaved || v1Locked}
                            title={
                              v1Locked && !isSaved
                                ? "Bookmarks require Workspace V2 upgrades to be enabled"
                                : undefined
                            }
                            onClick={() =>
                              void mutate(() =>
                                addBookmark(doc, p as Problem, Date.now()),
                              )
                            }
                          >
                            {isSaved ? (
                              <>
                                <BookmarkCheck className="h-3.5 w-3.5 text-positive" />
                                Bookmarked
                              </>
                            ) : (
                              <>
                                <BookmarkPlus className="h-3.5 w-3.5" />+
                                Bookmark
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
    </div>
  );
}
