import {
  MAX_NOTES,
  MAX_REFLECTION_LENGTH,
  MAX_REVIEWS,
  MergeLimitError,
  SessionLifecycleError,
  WorkspaceLimitError,
  classifyAssignment,
  documentSchemaVersion,
  isAssignmentCompleted,
  normalizeNote,
  upgradeToV2,
  workspaceV1,
  type ItemOutcome,
  type NoteKind,
  type ReviewGrade,
  type Workspace,
  type WorkspaceAssignment,
  type WorkspaceNote,
  type WorkspaceReview,
  type WorkspaceSession,
  type WorkspaceV1,
  type WorkspaceV2,
} from "./workspace.ts";
import type { Problem } from "./cf.ts";
import { calendar, shift } from "../src/calendar.ts";
import { modes } from "../src/modes.ts";
type Mode = (typeof modes)[number];

export const DAY_MS = 86_400_000;
export const MIN_EASE = 1.3;
export const MAX_EASE = 2.8;
export const FOCUS_BATCH_LIMIT = 5;
export const MIN_MISTAKE_EVIDENCE = 3;

export type EvidenceMap = Record<string, [number, number]>;

export type EnqueueTarget = "revision" | "retry" | "none";

export type DefaultEnqueueSpec = {
  kind: EnqueueTarget;
  delayDays: number;
  ease: number;
  defaultOn: boolean;
  label: string;
};

export type OutcomeInput = {
  outcome: ItemOutcome;
  feedback?: "Hard" | "Right" | "Easy";
  mistake?: string;
  reflection?: string;
  solveMinutes?: number;
  publicAcAt?: number;
};

export type WrapUpChoice = {
  index: number;
  enqueue: EnqueueTarget;
  delayDays?: number;
  mistake?: string;
  reflection?: string;
};

export type SchedulePreview = {
  ok: boolean;
  assisted: boolean;
  nextStage: number;
  nextEase: number;
  nextIntervalDays: number;
  nextLapses: number;
  nextDue: number;
};

export type PartitionedQueueItem = {
  id: string;
  note: WorkspaceNote;
  kind: NoteKind;
  overdueDays: number;
  isDue: boolean;
  canGraduate: boolean;
};

export type PartitionedRevisionQueue = {
  dueRevisions: PartitionedQueueItem[];
  focusBatch: PartitionedQueueItem[];
  remainingDue: PartitionedQueueItem[];
  upcomingRevisions: PartitionedQueueItem[];
  retryReminders: PartitionedQueueItem[];
  dueRetryCount: number;
  bookmarks: PartitionedQueueItem[];
  mastered: PartitionedQueueItem[];
  counts: {
    dueRevisions: number;
    upcomingRevisions: number;
    retryReminders: number;
    dueRetries: number;
    bookmarks: number;
    mastered: number;
    total: number;
  };
};

export class SessionConflictError extends Error {
  readonly code = "ACTIVE_SESSION_EXISTS";
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function problemId(p: Pick<Problem, "contestId" | "index">): string {
  return p.contestId + "/" + p.index;
}

function asV2(doc: Workspace): WorkspaceV2 {
  return documentSchemaVersion(doc) === 2
    ? (doc as WorkspaceV2)
    : upgradeToV2(doc);
}

function makeEventId(sessionId: string, index: number, nowMs: number): string {
  const prefix = sessionId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8) || "sess";
  return `evt-${prefix}-${index}-${(nowMs % 1_000_000_000).toString(36)}`.slice(
    0,
    40,
  );
}

function makeReviewId(nowMs: number, count: number): string {
  return `rev-${nowMs.toString(36)}-${count}`.slice(0, 40);
}

function isClassifiedMistake(m: string | undefined): m is string {
  if (!m) return false;
  const trimmed = m.trim();
  return trimmed.length > 0 && trimmed !== "Unclassified";
}

// ---------------------------------------------------------------------------
// Session lifecycle
// ---------------------------------------------------------------------------

export function getActiveSessions(doc: Workspace): WorkspaceSession[] {
  return doc.sessions.filter((s) => s.state === "Active");
}

export function getActiveSession(
  doc: Workspace,
): WorkspaceSession | undefined {
  return getActiveSessions(doc)[0];
}

export function canStartSession(
  doc: Workspace,
  sessionId: string,
): { allowed: boolean; conflictingSession?: WorkspaceSession; reason?: string } {
  const target = doc.sessions.find((s) => s.id === sessionId);
  if (!target) {
    return { allowed: false, reason: "Session not found." };
  }
  if (target.state !== "Planned") {
    return {
      allowed: false,
      reason: `Cannot start a session in ${target.state} state.`,
    };
  }
  const active = getActiveSessions(doc).find((s) => s.id !== sessionId);
  if (active) {
    return { allowed: false, conflictingSession: active };
  }
  return { allowed: true };
}

function assertStartable(doc: Workspace, sessionId: string): void {
  const target = doc.sessions.find((s) => s.id === sessionId);
  if (!target) {
    throw new SessionLifecycleError("Session not found.");
  }
  if (target.state === "Completed" || target.state === "Abandoned") {
    throw new SessionLifecycleError(
      `Cannot restart a ${target.state.toLowerCase()} session.`,
    );
  }
  if (target.state === "Active") {
    throw new SessionLifecycleError("Session is already active.");
  }
  const active = getActiveSessions(doc);
  if (active.length > 0) {
    throw new SessionConflictError(
      "Finish or abandon your active session before starting another.",
    );
  }
}

function assertAbandonable(doc: Workspace, sessionId: string): void {
  const target = doc.sessions.find((s) => s.id === sessionId);
  if (!target) {
    throw new SessionLifecycleError("Session not found.");
  }
  if (target.state === "Completed" || target.state === "Abandoned") {
    throw new SessionLifecycleError(
      `Cannot abandon a ${target.state.toLowerCase()} session.`,
    );
  }
}

function assertMutableSession(
  doc: Workspace,
  sessionId: string,
  requireActive: boolean,
): void {
  const target = doc.sessions.find((s) => s.id === sessionId);
  if (!target) {
    throw new SessionLifecycleError("Session not found.");
  }
  if (target.state === "Completed" || target.state === "Abandoned") {
    throw new SessionLifecycleError(
      `Cannot edit a ${target.state.toLowerCase()} session.`,
    );
  }
  if (requireActive && target.state !== "Active") {
    throw new SessionLifecycleError(
      "Start this session before recording or clearing outcomes.",
    );
  }
}

export function startSession(
  doc: Workspace,
  sessionId: string,
  nowMs: number,
): WorkspaceV2 {
  assertStartable(doc, sessionId);
  const base = asV2(doc);
  return {
    ...base,
    sessions: base.sessions.map((s) =>
      s.id === sessionId
        ? {
            ...s,
            state: "Active" as const,
            started: s.started ?? nowMs,
          }
        : s,
    ),
  };
}

/**
 * Transitions a session to Abandoned while preserving all recorded item outcomes
 * and timestamps for history and learning diagnostics.
 */
export function abandonSession(
  doc: Workspace,
  sessionId: string,
  nowMs: number,
): WorkspaceV2 {
  assertAbandonable(doc, sessionId);
  const base = asV2(doc);
  return {
    ...base,
    sessions: base.sessions.map((s) =>
      s.id === sessionId
        ? {
            ...s,
            state: "Abandoned" as const,
            ended: s.ended ?? nowMs,
          }
        : s,
    ),
  };
}

/**
 * Abandons an active or planned session without upgrading a V1 document to V2.
 * Used when resolving active-session conflicts explicitly while preserving outcomes.
 */
export function abandonActiveSessionPreservingSchema(
  doc: Workspace,
  sessionId: string,
  nowMs: number,
): Workspace {
  assertAbandonable(doc, sessionId);
  if (documentSchemaVersion(doc) === 2) {
    return abandonSession(doc, sessionId, nowMs);
  }
  return abandonV1Session(doc as WorkspaceV1, sessionId, nowMs);
}

/**
 * Records or edits an assignment's outcome in place.
 * Reuses a stable `eventId` per assignment so editing an outcome replaces its
 * previous learning contribution instead of duplicating signals.
 */
export function recordAssignmentOutcome(
  doc: Workspace,
  sessionId: string,
  index: number,
  input: OutcomeInput,
  nowMs: number,
): WorkspaceV2 {
  assertMutableSession(doc, sessionId, true);
  const base = asV2(doc);
  const solved =
    input.outcome === "solved_independent" ||
    input.outcome === "solved_hint" ||
    input.outcome === "solved_editorial";

  return {
    ...base,
    sessions: base.sessions.map((s) => {
      if (s.id !== sessionId) return s;
      const items = s.items.map((raw, i) => {
        if (i !== index) return raw;
        const item = raw as WorkspaceAssignment;
        const eventId = item.eventId ?? makeEventId(s.id, i, nowMs);
        const recordedAt = item.recordedAt ?? nowMs;
        const publicAcAt = input.publicAcAt ?? item.publicAcAt;
        const method: WorkspaceAssignment["method"] =
          input.outcome === "solved_editorial"
            ? "Editorial"
            : solved
              ? publicAcAt
                ? "Public AC"
                : "Manual"
              : undefined;
        const next: WorkspaceAssignment = {
          p: item.p,
          role: item.role,
          eventId,
          outcome: input.outcome,
          recordedAt,
        };
        if (solved) {
          next.done = publicAcAt ?? item.done ?? nowMs;
        }
        if (method) next.method = method;
        const feedback = input.feedback ?? item.feedback;
        if (feedback) next.feedback = feedback;
        const mistake =
          input.mistake !== undefined ? input.mistake : item.mistake;
        if (mistake !== undefined && mistake.length > 0) next.mistake = mistake;
        const reflection =
          input.reflection !== undefined ? input.reflection : item.reflection;
        if (reflection !== undefined && reflection.length > MAX_REFLECTION_LENGTH) {
          throw new WorkspaceLimitError(
            `Takeaway must be at most ${MAX_REFLECTION_LENGTH} characters (currently ${reflection.length}).`,
            "REFLECTION_LIMIT",
          );
        }
        if (reflection !== undefined && reflection.length > 0) {
          next.reflection = reflection;
        }
        const solveMinutes =
          input.solveMinutes !== undefined
            ? Math.min(600, Math.max(0, Math.round(input.solveMinutes)))
            : item.solveMinutes;
        if (solveMinutes !== undefined) next.solveMinutes = solveMinutes;
        if (publicAcAt !== undefined) next.publicAcAt = publicAcAt;
        if (item.dismissedAcAt !== undefined) {
          next.dismissedAcAt = item.dismissedAcAt;
        }
        if (item.enqueuedKind !== undefined) {
          next.enqueuedKind = item.enqueuedKind;
        }
        return next;
      });
      return { ...s, items };
    }),
  };
}

export function patchAssignmentMeta(
  doc: Workspace,
  sessionId: string,
  index: number,
  patch: Partial<
    Pick<
      WorkspaceAssignment,
      "feedback" | "mistake" | "reflection" | "solveMinutes"
    >
  >,
): WorkspaceV2 {
  assertMutableSession(doc, sessionId, false);
  if (
    patch.reflection !== undefined &&
    patch.reflection.length > MAX_REFLECTION_LENGTH
  ) {
    throw new WorkspaceLimitError(
      `Takeaway must be at most ${MAX_REFLECTION_LENGTH} characters (currently ${patch.reflection.length}).`,
      "REFLECTION_LIMIT",
    );
  }
  const base = asV2(doc);
  return {
    ...base,
    sessions: base.sessions.map((s) => {
      if (s.id !== sessionId) return s;
      return {
        ...s,
        items: s.items.map((raw, i) => {
          if (i !== index) return raw;
          const next: WorkspaceAssignment = { ...(raw as WorkspaceAssignment) };
          if (patch.feedback !== undefined) next.feedback = patch.feedback;
          if (patch.mistake !== undefined) {
            if (patch.mistake) next.mistake = patch.mistake;
            else delete next.mistake;
          }
          if (patch.reflection !== undefined) {
            if (patch.reflection) next.reflection = patch.reflection;
            else delete next.reflection;
          }
          if (patch.solveMinutes !== undefined) {
            next.solveMinutes = Math.min(
              600,
              Math.max(0, Math.round(patch.solveMinutes)),
            );
          }
          return next;
        }),
      };
    }),
  };
}

/**
 * Undoes a recorded assignment outcome cleanly (keeping problem & role intact).
 */
export function clearAssignmentOutcome(
  doc: Workspace,
  sessionId: string,
  index: number,
): WorkspaceV2 {
  assertMutableSession(doc, sessionId, true);
  const base = asV2(doc);
  return {
    ...base,
    sessions: base.sessions.map((s) => {
      if (s.id !== sessionId) return s;
      return {
        ...s,
        items: s.items.map((raw, i) => {
          if (i !== index) return raw;
          const item = raw as WorkspaceAssignment;
          const cleaned: WorkspaceAssignment = {
            p: item.p,
            role: item.role,
          };
          if (item.dismissedAcAt !== undefined) {
            cleaned.dismissedAcAt = item.dismissedAcAt;
          }
          return cleaned;
        }),
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// Public acceptance evidence (observation only — never auto-confirmed)
// ---------------------------------------------------------------------------

/**
 * Returns the candidate public acceptance timestamp (ms) for an active session
 * assignment, or `undefined` if no unconfirmed post-start acceptance exists.
 *
 * Rules:
 * - Only active sessions with a `started` timestamp trigger prompts.
 * - Accepts repeated ACs: checks both `first` and `latest` strictly > `started`.
 * - Ignores an AC timestamp already confirmed (`publicAcAt`) or dismissed (`dismissedAcAt`),
 *   while still surfacing a strictly newer repeat AC if the item is unresolved or stuck.
 * - Never auto-confirms or mutates other assignments.
 */
export function detectPublicAcCandidate(
  session: WorkspaceSession,
  rawItem: WorkspaceAssignment,
  evidence: EvidenceMap | undefined,
): number | undefined {
  if (session.state !== "Active" || !session.started || !evidence) {
    return undefined;
  }
  const cls = classifyAssignment(rawItem);
  // Already solved (independent, hint, editorial, or legacy completed) → no prompt
  if (
    cls === "independent" ||
    cls === "hint" ||
    cls === "editorial" ||
    cls === "unknown_completed"
  ) {
    return undefined;
  }
  const entry = evidence[problemId(rawItem.p)];
  if (!entry) return undefined;
  const threshold = Math.max(
    session.started,
    rawItem.dismissedAcAt ?? 0,
    rawItem.publicAcAt ?? 0,
    cls === "stuck" ? (rawItem.recordedAt ?? 0) : 0,
  );
  // Check earliest valid AC strictly after threshold, falling back to latest (repeat AC)
  return entry.find((ts) => ts > threshold);
}

export function dismissPublicAc(
  doc: Workspace,
  sessionId: string,
  index: number,
  acTimestamp: number,
): WorkspaceV2 {
  assertMutableSession(doc, sessionId, true);
  const base = asV2(doc);
  return {
    ...base,
    sessions: base.sessions.map((s) => {
      if (s.id !== sessionId) return s;
      return {
        ...s,
        items: s.items.map((raw, i) => {
          if (i !== index) return raw;
          const item = raw as WorkspaceAssignment;
          return {
            ...item,
            dismissedAcAt: Math.max(item.dismissedAcAt ?? 0, acTimestamp),
          };
        }),
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// Selective enqueue defaults & session wrap-up
// ---------------------------------------------------------------------------

export function defaultEnqueueChoice(
  item: WorkspaceAssignment,
): DefaultEnqueueSpec {
  const cls = classifyAssignment(item);
  if (cls === "editorial") {
    return {
      kind: "revision",
      delayDays: 1,
      ease: 1.7,
      defaultOn: true,
      label: "Revision in 1d (editorial-assisted)",
    };
  }
  if (cls === "hint") {
    return {
      kind: "revision",
      delayDays: 2,
      ease: 1.9,
      defaultOn: true,
      label: "Revision in 2d (hint-assisted)",
    };
  }
  if (cls === "stuck") {
    return {
      kind: "retry",
      delayDays: 2,
      ease: 1.7,
      defaultOn: true,
      label: "Retry reminder in 2d (unresolved)",
    };
  }
  if (cls === "independent" && item.feedback === "Hard") {
    return {
      kind: "revision",
      delayDays: 3,
      ease: 2.0,
      defaultOn: true,
      label: "Revision in 3d (difficult solve)",
    };
  }
  if (cls === "independent" || cls === "unknown_completed") {
    return {
      kind: "none",
      delayDays: 0,
      ease: 2.2,
      defaultOn: false,
      label: "Opt-in revision (comfortable solve)",
    };
  }
  return {
    kind: "none",
    delayDays: 0,
    ease: 2.1,
    defaultOn: false,
    label: "Not queued automatically",
  };
}

export function finishSessionWithWrapUp(
  doc: Workspace,
  sessionId: string,
  choices: WrapUpChoice[] | undefined,
  nowMs: number,
): WorkspaceV2 {
  const rawTarget = doc.sessions.find((s) => s.id === sessionId);
  if (!rawTarget) {
    throw new SessionLifecycleError("Session not found.");
  }
  if (rawTarget.state === "Completed" || rawTarget.state === "Abandoned") {
    throw new SessionLifecycleError(
      `Cannot finalize a ${rawTarget.state.toLowerCase()} session again.`,
    );
  }
  if (rawTarget.state !== "Active") {
    throw new SessionLifecycleError("Start this session before finishing it.");
  }
  const base = asV2(doc);
  const target = base.sessions.find((s) => s.id === sessionId)!;

  const choiceByIndex = new Map<number, WrapUpChoice>();
  for (const c of choices ?? []) choiceByIndex.set(c.index, c);

  const nextNotes: Record<string, WorkspaceNote> = { ...base.notes };
  const nextItems: WorkspaceAssignment[] = target.items.map((raw, i) => {
    const item = { ...(raw as WorkspaceAssignment) };
    const override = choiceByIndex.get(i);
    const def = defaultEnqueueChoice(item);

    if (override?.mistake !== undefined) {
      if (override.mistake) item.mistake = override.mistake;
      else delete item.mistake;
    }
    if (override?.reflection !== undefined) {
      if (override.reflection.length > MAX_REFLECTION_LENGTH) {
        throw new WorkspaceLimitError(
          `Takeaway for ${problemId(item.p)} must be at most ${MAX_REFLECTION_LENGTH} characters (currently ${override.reflection.length}).`,
          "REFLECTION_LIMIT",
        );
      }
      if (override.reflection) item.reflection = override.reflection;
      else delete item.reflection;
    }

    const enqueue = override ? override.enqueue : def.kind;
    item.enqueuedKind = enqueue;

    const pid = problemId(item.p);
    const existing = nextNotes[pid] as WorkspaceNote | undefined;
    const itemCompleted = isAssignmentCompleted(item);

    // RV-09: Resolve an existing retry reminder when the problem is subsequently
    // solved, even if no new revision is scheduled (enqueue === "none").
    if (enqueue === "none") {
      if (existing && itemCompleted) {
        const norm = normalizeNote(existing);
        const reflection = item.reflection?.trim() ?? "";
        const existingText = existing.note.trim();
        let mergedNote = existing.note;
        if (reflection) {
          if (!existingText) mergedNote = reflection;
          else if (!existingText.includes(reflection)) {
            mergedNote = `${existingText}\n${reflection}`.slice(0, 4000);
          }
        }
        if (norm.kind === "retry") {
          nextNotes[pid] = {
            ...existing,
            note: mergedNote,
            kind: "bookmark",
            state: "active",
            due: 0,
            intervalDays: 0,
            everCompleted: true,
            updatedAt: nowMs,
          };
        } else if (!norm.everCompleted || mergedNote !== existing.note) {
          nextNotes[pid] = {
            ...existing,
            note: mergedNote,
            everCompleted: true,
            updatedAt: nowMs,
          };
        }
      }
      return item;
    }

    if (!existing && Object.keys(nextNotes).length >= MAX_NOTES) {
      throw new MergeLimitError(
        `Cannot queue ${pid}: workspace reached the ${MAX_NOTES}-problem limit. Remove unused bookmarks or notes first.`,
      );
    }

    const delayDays =
      override?.delayDays && override.delayDays > 0
        ? override.delayDays
        : def.delayDays > 0
          ? def.delayDays
          : enqueue === "retry"
            ? 2
            : 3;

    const norm = existing ? normalizeNote(existing) : undefined;
    const cls = classifyAssignment(item);
    const eventTime = item.recordedAt ?? item.done ?? nowMs;
    const eventId = item.eventId ?? makeEventId(target.id, i, nowMs);
    item.eventId = eventId;

    // Preserve existing note text while appending any new reflection
    const reflection = item.reflection?.trim() ?? "";
    const existingText = existing?.note.trim() ?? "";
    let mergedNote = existing?.note ?? "";
    if (reflection) {
      if (!existingText) mergedNote = reflection;
      else if (!existingText.includes(reflection)) {
        mergedNote = `${existingText}\n${reflection}`.slice(0, 4000);
      }
    }

    // A new event already survives on the session. Copy its classification
    // only into an unclassified note, preserving any earlier journal event.
    const copyMistake =
      isClassifiedMistake(item.mistake) && !isClassifiedMistake(existing?.mistake);
    const mistake = copyMistake
      ? item.mistake!
      : (existing?.mistake ?? "Unclassified");
    const mistakeAt = copyMistake ? eventTime : existing?.mistakeAt;
    // RV-10: Only associate sourceEventId when this session event actually
    // supplies the note's mistake contribution; never relink an existing
    // independent note to an unclassified session event.
    const nextSourceEventId = copyMistake
      ? eventId
      : existing?.sourceEventId;

    const nextNote: WorkspaceNote = {
      p: item.p,
      note: mergedNote,
      mistake,
      assisted:
        cls === "editorial" || cls === "hint"
          ? true
          : (existing?.assisted ?? false),
      stage: existing?.stage ?? 0,
      due: nowMs + delayDays * DAY_MS,
      kind: enqueue,
      state: "active",
      ease: existing ? Math.min(norm!.ease, def.ease) : def.ease,
      intervalDays: delayDays,
      lapses: norm?.lapses ?? 0,
      everCompleted: Boolean(norm?.everCompleted || itemCompleted),
      createdAt: existing?.createdAt ?? nowMs,
      ...(nextSourceEventId !== undefined
        ? { sourceEventId: nextSourceEventId }
        : {}),
      ...(mistakeAt !== undefined ? { mistakeAt } : {}),
      ...(existing?.reviews ? { reviews: existing.reviews } : {}),
    };
    nextNotes[pid] = nextNote;
    return item;
  });

  return {
    ...base,
    notes: nextNotes,
    sessions: base.sessions.map((s) =>
      s.id === sessionId
        ? {
            ...s,
            state: "Completed" as const,
            ended: s.ended ?? nowMs,
            wrappedUpAt: nowMs,
            items: nextItems,
          }
        : s,
    ),
  };
}

// ---------------------------------------------------------------------------
// Bookmarks vs Retry Reminders vs Revision
// ---------------------------------------------------------------------------

/**
 * Creates a clean bookmark entry (`kind: "bookmark"`). Untouched bookmarks
 * never appear as overdue revision tasks.
 */
export function createBookmarkNote(p: Problem, nowMs: number): WorkspaceNote {
  return {
    p: p as WorkspaceNote["p"],
    note: "",
    mistake: "Unclassified",
    assisted: false,
    stage: 0,
    due: 0,
    kind: "bookmark",
    state: "active",
    ease: 2.1,
    intervalDays: 0,
    lapses: 0,
    everCompleted: false,
    createdAt: nowMs,
  };
}

export function addBookmark(
  doc: Workspace,
  p: Problem,
  nowMs: number,
): WorkspaceV2 {
  const base = asV2(doc);
  const pid = problemId(p);
  if (base.notes[pid]) return base;
  if (Object.keys(base.notes).length >= MAX_NOTES) {
    throw new MergeLimitError(
      `Cannot bookmark ${pid}: workspace reached the ${MAX_NOTES}-problem limit.`,
    );
  }
  return {
    ...base,
    notes: {
      ...base.notes,
      [pid]: createBookmarkNote(p, nowMs),
    },
  };
}

// ---------------------------------------------------------------------------
// Adaptive CP-calibrated SM-2 revision scheduler
// ---------------------------------------------------------------------------

/**
 * Deterministic, interpretable CP-calibrated SM-2 scheduler.
 *
 * - `forgot`: resets independent streak (`stage = 0`), reduces ease by 0.25
 *   (min 1.3), schedules retry in +1 day (never immediately overdue at `due=0`),
 *   increments `lapses`, and preserves `everCompleted`.
 * - `hard`: assisted/hinted recall (`ok: true, assisted: true`); does NOT
 *   advance independent streak `stage`, reduces ease by 0.12 (min 1.3),
 *   gentle bounded interval `[1, 21]` days.
 * - `good`: independent recall (`ok: true, assisted: false`); advances `stage`,
 *   increases ease by +0.05 (max 2.8), interval `1d/2d → 5d → round(I * ease)`
 *   capped at 90d.
 * - `easy`: fluent independent recall (`ok: true, assisted: false`); advances
 *   `stage`, increases ease by +0.15 (max 2.8), interval `4d → 10d → round(I * ease * 1.3)`
 *   capped at 120d.
 */
export function computeNextSchedule(
  note: WorkspaceNote,
  grade: ReviewGrade,
  nowMs: number,
): SchedulePreview {
  const norm = normalizeNote(note);
  const ef = clamp(norm.ease, MIN_EASE, MAX_EASE);
  const prevI = Math.max(0, norm.intervalDays);

  if (grade === "forgot") {
    const nextEase = clamp(round2(ef - 0.25), MIN_EASE, MAX_EASE);
    return {
      ok: false,
      assisted: false,
      nextStage: 0,
      nextEase,
      nextIntervalDays: 1,
      nextLapses: norm.lapses + 1,
      nextDue: nowMs + DAY_MS,
    };
  }

  if (grade === "hard") {
    const nextEase = clamp(round2(ef - 0.12), MIN_EASE, MAX_EASE);
    const nextIntervalDays = clamp(Math.round(Math.max(1, prevI * 1.2)), 1, 21);
    return {
      ok: true,
      assisted: true,
      // Reviewed §5: hinted/hard recall must NOT advance independent streaks
      nextStage: note.stage,
      nextEase,
      nextIntervalDays,
      nextLapses: norm.lapses,
      nextDue: nowMs + nextIntervalDays * DAY_MS,
    };
  }

  if (grade === "good") {
    const nextEase = clamp(round2(ef + 0.05), MIN_EASE, MAX_EASE);
    const nextStage = Math.min(20, note.stage + 1);
    let nextIntervalDays: number;
    if (note.stage === 0) {
      nextIntervalDays = note.assisted || norm.kind === "retry" ? 1 : 2;
    } else if (note.stage === 1) {
      nextIntervalDays = 5;
    } else {
      nextIntervalDays = clamp(
        Math.round(Math.max(1, prevI) * nextEase),
        1,
        90,
      );
    }
    return {
      ok: true,
      assisted: false,
      nextStage,
      nextEase,
      nextIntervalDays,
      nextLapses: norm.lapses,
      nextDue: nowMs + nextIntervalDays * DAY_MS,
    };
  }

  // grade === "easy"
  const nextEase = clamp(round2(ef + 0.15), MIN_EASE, MAX_EASE);
  const nextStage = Math.min(20, note.stage + 1);
  let nextIntervalDays: number;
  if (note.stage === 0) {
    nextIntervalDays = 4;
  } else if (note.stage === 1) {
    nextIntervalDays = 10;
  } else {
    nextIntervalDays = clamp(
      Math.round(Math.max(1, prevI) * nextEase * 1.3),
      1,
      120,
    );
  }
  return {
    ok: true,
    assisted: false,
    nextStage,
    nextEase,
    nextIntervalDays,
    nextLapses: norm.lapses,
    nextDue: nowMs + nextIntervalDays * DAY_MS,
  };
}

export function previewNextIntervalDays(
  note: WorkspaceNote,
  grade: ReviewGrade,
  nowMs = 0,
): number {
  return computeNextSchedule(note, grade, nowMs).nextIntervalDays;
}

export function applyReview(
  doc: Workspace,
  pid: string,
  grade: ReviewGrade,
  nowMs: number,
  opts?: { noteDraft?: string; mistake?: string },
): WorkspaceV2 {
  const rawExisting = doc.notes[pid] as WorkspaceNote | undefined;
  if (!rawExisting) return asV2(doc);
  const existingReviews = (rawExisting.reviews ?? []) as WorkspaceReview[];
  if (existingReviews.length >= MAX_REVIEWS) {
    throw new WorkspaceLimitError(
      `Cannot record another review for ${pid}: this problem has reached the ${MAX_REVIEWS}-review history limit. Existing reviews and schedule were preserved.`,
      "REVIEW_LIMIT_REACHED",
    );
  }

  const base = asV2(doc);
  const existing = base.notes[pid] as WorkspaceNote;
  const norm = normalizeNote(existing);
  const sched = computeNextSchedule(existing, grade, nowMs);
  const prevReviews = (existing.reviews ?? []) as WorkspaceReview[];
  const reviewEntry: WorkspaceReview = {
    id: makeReviewId(nowMs, prevReviews.length),
    at: nowMs,
    ok: sched.ok,
    grade,
    assisted: sched.assisted,
  };

  // Promote bookmarks or successful retries into active revision;
  // failed retry stays a retry reminder; failed revision (or previously completed bookmark)
  // stays revision while preserving everCompleted.
  let nextKind: NoteKind = norm.kind;
  if (norm.kind === "bookmark") {
    nextKind = sched.ok || norm.everCompleted ? "revision" : "retry";
  } else if (norm.kind === "retry" && sched.ok) {
    nextKind = "revision";
  } else if (norm.kind === "legacy") {
    nextKind = "revision";
  }

  const nextMistake =
    opts?.mistake !== undefined ? opts.mistake : existing.mistake;
  const mistakeChanged =
    opts?.mistake !== undefined &&
    opts.mistake !== existing.mistake &&
    isClassifiedMistake(opts.mistake);

  const nextNote: WorkspaceNote = {
    ...existing,
    note: opts?.noteDraft !== undefined ? opts.noteDraft.slice(0, 4000) : existing.note,
    mistake: nextMistake,
    assisted: sched.assisted,
    stage: sched.nextStage,
    due: sched.nextDue,
    kind: nextKind,
    state: "active",
    ease: sched.nextEase,
    intervalDays: sched.nextIntervalDays,
    lapses: sched.nextLapses,
    everCompleted: Boolean(norm.everCompleted || sched.ok),
    createdAt: existing.createdAt ?? nowMs,
    ...(mistakeChanged
      ? { mistakeAt: nowMs }
      : existing.mistakeAt !== undefined
        ? { mistakeAt: existing.mistakeAt }
        : {}),
    reviews: [reviewEntry, ...prevReviews],
  };
  delete nextNote.retiredAt;

  return {
    ...base,
    notes: {
      ...base.notes,
      [pid]: nextNote,
    },
  };
}

// ---------------------------------------------------------------------------
// Lossless V1 operations for Stage 1 compatibility mode (WORKSPACE_V2_WRITES=0)
// ---------------------------------------------------------------------------

const V1_REVIEW_INTERVAL_DAYS = [1, 3, 7, 14] as const;

export function startV1Session(
  doc: WorkspaceV1,
  sessionId: string,
  nowMs: number,
): WorkspaceV1 {
  assertStartable(doc, sessionId);
  return workspaceV1.parse({
    ...doc,
    sessions: doc.sessions.map((s) =>
      s.id === sessionId
        ? { ...s, state: "Active" as const, started: s.started ?? nowMs }
        : s,
    ),
  });
}

export function abandonV1Session(
  doc: WorkspaceV1,
  sessionId: string,
  nowMs: number,
): WorkspaceV1 {
  assertAbandonable(doc, sessionId);
  return workspaceV1.parse({
    ...doc,
    sessions: doc.sessions.map((s) =>
      s.id === sessionId
        ? { ...s, state: "Abandoned" as const, ended: s.ended ?? nowMs }
        : s,
    ),
  });
}

export function finishV1Session(
  doc: WorkspaceV1,
  sessionId: string,
  nowMs: number,
): WorkspaceV1 {
  const target = doc.sessions.find((s) => s.id === sessionId);
  if (!target) throw new SessionLifecycleError("Session not found.");
  if (target.state === "Completed" || target.state === "Abandoned") {
    throw new SessionLifecycleError(
      `Cannot finalize a ${target.state.toLowerCase()} session again.`,
    );
  }
  if (target.state !== "Active") {
    throw new SessionLifecycleError("Start this session before finishing it.");
  }
  return workspaceV1.parse({
    ...doc,
    sessions: doc.sessions.map((s) =>
      s.id === sessionId
        ? { ...s, state: "Completed" as const, ended: s.ended ?? nowMs }
        : s,
    ),
  });
}

export function recordV1Assignment(
  doc: WorkspaceV1,
  sessionId: string,
  index: number,
  method: "Manual" | "Editorial" | "Public AC",
  doneAt: number,
): WorkspaceV1 {
  assertMutableSession(doc, sessionId, true);
  return workspaceV1.parse({
    ...doc,
    sessions: doc.sessions.map((s) =>
      s.id === sessionId
        ? {
            ...s,
            items: s.items.map((item, i) =>
              i === index
                ? {
                    p: item.p,
                    role: item.role,
                    done: doneAt,
                    method,
                    ...(item.feedback ? { feedback: item.feedback } : {}),
                  }
                : item,
            ),
          }
        : s,
    ),
  });
}

export function patchV1AssignmentFeedback(
  doc: WorkspaceV1,
  sessionId: string,
  index: number,
  feedback: "Hard" | "Right" | "Easy",
): WorkspaceV1 {
  assertMutableSession(doc, sessionId, false);
  return workspaceV1.parse({
    ...doc,
    sessions: doc.sessions.map((s) =>
      s.id === sessionId
        ? {
            ...s,
            items: s.items.map((item, i) =>
              i === index ? { ...item, feedback } : item,
            ),
          }
        : s,
    ),
  });
}

export function clearV1Assignment(
  doc: WorkspaceV1,
  sessionId: string,
  index: number,
): WorkspaceV1 {
  assertMutableSession(doc, sessionId, true);
  return workspaceV1.parse({
    ...doc,
    sessions: doc.sessions.map((s) =>
      s.id === sessionId
        ? {
            ...s,
            items: s.items.map((item, i) =>
              i === index ? { p: item.p, role: item.role } : item,
            ),
          }
        : s,
    ),
  });
}

export function updateV1NoteMeta(
  doc: WorkspaceV1,
  pid: string,
  patch: { note?: string; mistake?: string; assisted?: boolean },
): WorkspaceV1 {
  const cur = doc.notes[pid];
  if (!cur) return doc;
  return workspaceV1.parse({
    ...doc,
    notes: {
      ...doc.notes,
      [pid]: {
        ...cur,
        ...(patch.note !== undefined ? { note: patch.note } : {}),
        ...(patch.mistake !== undefined ? { mistake: patch.mistake } : {}),
        ...(patch.assisted !== undefined ? { assisted: patch.assisted } : {}),
      },
    },
  });
}

export function postponeV1Note(
  doc: WorkspaceV1,
  pid: string,
  days: number,
  nowMs: number,
): WorkspaceV1 {
  const cur = doc.notes[pid];
  if (!cur) return doc;
  const anchor = Math.max(cur.due, nowMs);
  return workspaceV1.parse({
    ...doc,
    notes: {
      ...doc.notes,
      [pid]: {
        ...cur,
        due: anchor + Math.max(1, Math.round(days)) * DAY_MS,
      },
    },
  });
}

export function applyV1Review(
  doc: WorkspaceV1,
  pid: string,
  ok: boolean,
  nowMs: number,
  noteDraft?: string,
): WorkspaceV1 {
  const existing = doc.notes[pid];
  if (!existing) return doc;
  const prevReviews = existing.reviews ?? [];
  if (prevReviews.length >= MAX_REVIEWS) {
    throw new WorkspaceLimitError(
      `Cannot record another review for ${pid}: this problem has reached the ${MAX_REVIEWS}-review history limit. Existing reviews and schedule were preserved.`,
      "REVIEW_LIMIT_REACHED",
    );
  }
  const nextStage = ok ? existing.stage + 1 : 0;
  const nextDue = ok
    ? nowMs + (V1_REVIEW_INTERVAL_DAYS[existing.stage] ?? 30) * DAY_MS
    : 0;
  return workspaceV1.parse({
    ...doc,
    notes: {
      ...doc.notes,
      [pid]: {
        ...existing,
        note: noteDraft !== undefined ? noteDraft.slice(0, 4000) : existing.note,
        stage: nextStage,
        due: nextDue,
        reviews: [{ at: nowMs, ok }, ...prevReviews],
      },
    },
  });
}

export type ReviewClass =
  | "forgot"
  | "assisted"
  | "independent"
  | "unknown_legacy";

/**
 * Classifies a review entry without fabricating independence for V1 binary
 * `{ at, ok: true }` records where both `grade` and `assisted` are absent (RV-06).
 */
export function classifyReview(r: WorkspaceReview): ReviewClass {
  if (r.grade === "forgot" || !r.ok) return "forgot";
  if (r.grade === "hard" || r.assisted === true) return "assisted";
  if (
    r.grade === "good" ||
    r.grade === "easy" ||
    (r.ok && r.assisted === false)
  ) {
    return "independent";
  }
  return "unknown_legacy";
}

export function canGraduateMastered(note: WorkspaceNote): boolean {
  const norm = normalizeNote(note);
  if (norm.state !== "active") return false;
  if (norm.kind === "bookmark" || norm.kind === "retry") return false;
  if (note.stage < 4 || norm.intervalDays < 30) return false;
  const reviews = (note.reviews ?? []) as WorkspaceReview[];
  const latest = reviews[0];
  if (!latest || classifyReview(latest) !== "independent") return false;
  // Require 4 affirmative independent recalls since any lapse or unverified
  // legacy binary review so unverified legacy stages never qualify for mastery.
  let independentStreak = 0;
  for (const r of reviews) {
    const cls = classifyReview(r);
    if (cls === "independent") independentStreak += 1;
    else if (cls === "assisted") continue;
    else break;
  }
  return independentStreak >= 4;
}

/**
 * Updates V2 note metadata cleanly while preserving mistake deduplication (RV-10):
 * - If correcting the mistake category of a note linked to a surviving session
 *   event that recorded that same mistake, updates the authoritative session
 *   event in place so the single mistake reflects the new category.
 * - If classifying a note whose linked session event was unclassified (or had a
 *   different category), detaches `sourceEventId` so the independently recorded
 *   mistake is not suppressed.
 */
export function updateNoteMeta(
  doc: Workspace,
  pid: string,
  patch: { note?: string; mistake?: string; assisted?: boolean },
  nowMs: number,
): WorkspaceV2 {
  const base = asV2(doc);
  const cur = base.notes[pid] as WorkspaceNote | undefined;
  if (!cur) return base;

  const mistakeChanged =
    patch.mistake !== undefined && patch.mistake !== cur.mistake;
  const nextMistake =
    patch.mistake !== undefined ? patch.mistake : cur.mistake;
  const nextClassified = isClassifiedMistake(nextMistake);

  let nextSessions = base.sessions;
  let nextSourceEventId = cur.sourceEventId;
  let mistakeAt = nowMs;

  if (mistakeChanged && cur.sourceEventId) {
    let syncedOrigin = false;
    nextSessions = base.sessions.map((s) => {
      let changedInSession = false;
      const items = s.items.map((raw) => {
        const item = raw as WorkspaceAssignment;
        if (item.eventId !== cur.sourceEventId) return raw;
        if (
          isClassifiedMistake(item.mistake) &&
          item.mistake.trim() === cur.mistake.trim()
        ) {
          syncedOrigin = true;
          mistakeAt = item.recordedAt ?? item.done ?? s.ended ?? s.started ?? s.created;
          changedInSession = true;
          const nextItem: WorkspaceAssignment = { ...item };
          if (nextClassified) nextItem.mistake = nextMistake;
          else delete nextItem.mistake;
          return nextItem;
        }
        return raw;
      });
      return changedInSession ? { ...s, items } : s;
    });
    if (!syncedOrigin || !nextClassified) {
      nextSourceEventId = undefined;
    }
  }

  const updated: WorkspaceNote = {
    ...cur,
    ...(patch.note !== undefined ? { note: patch.note } : {}),
    ...(patch.mistake !== undefined ? { mistake: patch.mistake } : {}),
    ...(patch.assisted !== undefined ? { assisted: patch.assisted } : {}),
    ...(mistakeChanged && nextClassified ? { mistakeAt } : {}),
    updatedAt: nowMs,
  };
  if (nextSourceEventId !== undefined) {
    updated.sourceEventId = nextSourceEventId;
  } else {
    delete updated.sourceEventId;
  }

  return {
    ...base,
    sessions: nextSessions,
    notes: { ...base.notes, [pid]: updated },
  };
}

export function retireAsMastered(
  doc: Workspace,
  pid: string,
  nowMs: number,
): WorkspaceV2 {
  const base = asV2(doc);
  const existing = base.notes[pid] as WorkspaceNote | undefined;
  if (!existing || !canGraduateMastered(existing)) return base;
  return {
    ...base,
    notes: {
      ...base.notes,
      [pid]: {
        ...existing,
        state: "mastered",
        retiredAt: nowMs,
      },
    },
  };
}

export function reactivateNote(
  doc: Workspace,
  pid: string,
  nowMs: number,
  delayDays = 0,
): WorkspaceV2 {
  const base = asV2(doc);
  const existing = base.notes[pid] as WorkspaceNote | undefined;
  if (!existing) return base;
  const norm = normalizeNote(existing);
  const next: WorkspaceNote = {
    ...existing,
    kind: norm.kind === "bookmark" ? "revision" : norm.kind,
    state: "active",
    due: delayDays > 0 ? nowMs + delayDays * DAY_MS : nowMs,
  };
  delete next.retiredAt;
  return {
    ...base,
    notes: {
      ...base.notes,
      [pid]: next,
    },
  };
}

export function postponeNote(
  doc: Workspace,
  pid: string,
  days: number,
  nowMs: number,
): WorkspaceV2 {
  const base = asV2(doc);
  const existing = base.notes[pid] as WorkspaceNote | undefined;
  if (!existing) return base;
  const anchor = Math.max(existing.due, nowMs);
  return {
    ...base,
    notes: {
      ...base.notes,
      [pid]: {
        ...existing,
        due: anchor + Math.max(1, Math.round(days)) * DAY_MS,
      },
    },
  };
}

export function partitionRevisionQueue(
  doc: Workspace,
  nowMs: number,
): PartitionedRevisionQueue {
  const dueRevisions: PartitionedQueueItem[] = [];
  const upcomingRevisions: PartitionedQueueItem[] = [];
  const retryReminders: PartitionedQueueItem[] = [];
  const bookmarks: PartitionedQueueItem[] = [];
  const mastered: PartitionedQueueItem[] = [];

  for (const [pid, raw] of Object.entries(doc.notes)) {
    const note = raw as WorkspaceNote;
    const norm = normalizeNote(note);
    const overdueDays =
      note.due > 0 && note.due <= nowMs
        ? Math.floor((nowMs - note.due) / DAY_MS)
        : 0;
    const isDue = note.due <= nowMs;
    const item: PartitionedQueueItem = {
      id: pid,
      note,
      kind: norm.kind,
      overdueDays,
      isDue,
      canGraduate: canGraduateMastered(note),
    };

    if (norm.state === "mastered") {
      mastered.push(item);
    } else if (norm.kind === "bookmark") {
      bookmarks.push(item);
    } else if (norm.kind === "retry") {
      retryReminders.push(item);
    } else {
      // "revision" and "legacy" preserve due vs upcoming semantics
      if (isDue) dueRevisions.push(item);
      else upcomingRevisions.push(item);
    }
  }

  // Due revisions: most overdue first, then lower rating first, then pid
  dueRevisions.sort(
    (a, b) =>
      b.overdueDays - a.overdueDays ||
      (a.note.p.rating ?? 9999) - (b.note.p.rating ?? 9999) ||
      a.id.localeCompare(b.id),
  );
  upcomingRevisions.sort(
    (a, b) => a.note.due - b.note.due || a.id.localeCompare(b.id),
  );
  retryReminders.sort(
    (a, b) => a.note.due - b.note.due || a.id.localeCompare(b.id),
  );
  bookmarks.sort(
    (a, b) =>
      (b.note.createdAt ?? 0) - (a.note.createdAt ?? 0) ||
      a.id.localeCompare(b.id),
  );
  mastered.sort(
    (a, b) =>
      (b.note.retiredAt ?? 0) - (a.note.retiredAt ?? 0) ||
      a.id.localeCompare(b.id),
  );

  const dueRetryCount = retryReminders.filter((r) => r.isDue).length;
  return {
    dueRevisions,
    focusBatch: dueRevisions.slice(0, FOCUS_BATCH_LIMIT),
    remainingDue: dueRevisions.slice(FOCUS_BATCH_LIMIT),
    upcomingRevisions,
    retryReminders,
    dueRetryCount,
    bookmarks,
    mastered,
    counts: {
      dueRevisions: dueRevisions.length,
      upcomingRevisions: upcomingRevisions.length,
      retryReminders: retryReminders.length,
      dueRetries: dueRetryCount,
      bookmarks: bookmarks.length,
      mastered: mastered.length,
      total: Object.keys(doc.notes).length,
    },
  };
}

// ---------------------------------------------------------------------------
// Mistake Intelligence (M5C)
// ---------------------------------------------------------------------------

export type MistakeCategorySummary = {
  category: string;
  recentCount: number;
  priorCount: number;
  totalCount: number;
  delta: number;
  shareRecent: number;
  drillMode: Mode;
  drillPath: string;
};

export type MistakeTopicPair = {
  topic: string;
  category: string;
  weightedCount: number;
  problemCount: number;
  drillMode: Mode;
  drillPath: string;
};

export type MistakeIntelligence = {
  sufficientEvidence: boolean;
  minRequired: number;
  totalClassifiedRecent: number;
  totalClassifiedPrior: number;
  totalClassifiedAll: number;
  undatedLegacyCount: number;
  byCategory: MistakeCategorySummary[];
  byTopic: MistakeTopicPair[];
  topDrill: {
    label: string;
    category: string;
    topic?: string;
    drillPath: string;
  } | null;
};

function drillModeForMistake(category: string): Mode {
  if (category === "Time management") return "Speed";
  if (
    category === "Implementation bug" ||
    category === "Edge case" ||
    category === "Misread statement"
  ) {
    return "Balanced";
  }
  return "Weak topics";
}

function buildDrillPath(mode: Mode, topic?: string): string {
  const q = new URLSearchParams();
  q.set("mode", mode);
  if (topic) q.set("topic", topic);
  return "/training/practice?" + q.toString();
}

/**
 * Computes recurring mistake patterns over deduplicated learning events.
 *
 * Safeguards:
 * - Deduplicates linked session reflections (`note.sourceEventId === item.eventId`).
 * - Never fabricates timestamps from `note.due`; undated legacy notes are reported
 *   separately in `undatedLegacyCount`.
 * - Splits multi-tag attribution equally (`1 / uniqueTags.length`) per event so
 *   multi-tag problems do not inflate Mistake × Topic totals.
 * - Requires at least `MIN_MISTAKE_EVIDENCE` (3) dated classified events before
 *   claiming recurring patterns.
 */
export function computeMistakeIntelligence(
  doc: Workspace,
  nowMs: number,
): MistakeIntelligence {
  type MistakeEvent = {
    category: string;
    at: number;
    tags: string[];
    pid: string;
  };

  const events: MistakeEvent[] = [];
  const countedSessionMistakes = new Map<string, string>();
  let undatedLegacyCount = 0;

  for (const s of doc.sessions) {
    const fallbackTime = s.ended ?? s.started ?? s.created;
    for (const rawItem of s.items) {
      const item = rawItem as WorkspaceAssignment;
      if (!isClassifiedMistake(item.mistake)) continue;
      const at = item.recordedAt ?? item.done ?? fallbackTime;
      if (!at || at > nowMs) continue;
      const category = item.mistake.trim();
      events.push({
        category,
        at,
        tags: [...new Set(item.p.tags.filter(Boolean))],
        pid: problemId(item.p),
      });
      if (item.eventId) {
        countedSessionMistakes.set(item.eventId, category);
      }
    }
  }

  for (const [pid, rawNote] of Object.entries(doc.notes)) {
    const n = rawNote as WorkspaceNote;
    if (!isClassifiedMistake(n.mistake)) continue;
    const category = n.mistake.trim();
    // RV-10: Skip only if the originating surviving session event already
    // contributed this exact mistake category.
    if (
      n.sourceEventId &&
      countedSessionMistakes.get(n.sourceEventId) === category
    ) {
      continue;
    }
    const reviews = (n.reviews ?? []) as WorkspaceReview[];
    const latestReviewAt = reviews.reduce((max, r) => Math.max(max, r.at), 0);
    const observedAt = n.mistakeAt ?? latestReviewAt;
    if (!observedAt || observedAt > nowMs) {
      undatedLegacyCount += 1;
      continue;
    }
    events.push({
      category,
      at: observedAt,
      tags: [...new Set(n.p.tags.filter(Boolean))],
      pid,
    });
  }

  const recentStart = nowMs - 30 * DAY_MS;
  const priorStart = nowMs - 60 * DAY_MS;

  const catMap = new Map<
    string,
    { recent: number; prior: number; total: number }
  >();
  const topicPairMap = new Map<
    string,
    { topic: string; category: string; weight: number; pids: Set<string> }
  >();

  let totalClassifiedRecent = 0;
  let totalClassifiedPrior = 0;

  for (const ev of events) {
    const inRecent = ev.at >= recentStart && ev.at <= nowMs;
    const inPrior = ev.at >= priorStart && ev.at < recentStart;
    const entry = catMap.get(ev.category) ?? { recent: 0, prior: 0, total: 0 };
    entry.total += 1;
    if (inRecent) {
      entry.recent += 1;
      totalClassifiedRecent += 1;
    } else if (inPrior) {
      entry.prior += 1;
      totalClassifiedPrior += 1;
    }
    catMap.set(ev.category, entry);

    // Use 60d events (or all dated events if recent < 3) for Mistake × Topic
    if (ev.at >= priorStart && ev.tags.length > 0) {
      const share = 1 / ev.tags.length;
      for (const topic of ev.tags) {
        const key = `${topic}::${ev.category}`;
        const cur = topicPairMap.get(key) ?? {
          topic,
          category: ev.category,
          weight: 0,
          pids: new Set<string>(),
        };
        cur.weight += share;
        cur.pids.add(ev.pid);
        topicPairMap.set(key, cur);
      }
    }
  }

  const byCategory: MistakeCategorySummary[] = [...catMap.entries()]
    .map(([category, c]) => {
      const drillMode = drillModeForMistake(category);
      return {
        category,
        recentCount: c.recent,
        priorCount: c.prior,
        totalCount: c.total,
        delta: c.recent - c.prior,
        shareRecent:
          totalClassifiedRecent > 0 ? c.recent / totalClassifiedRecent : 0,
        drillMode,
        drillPath: buildDrillPath(drillMode),
      };
    })
    .sort(
      (a, b) =>
        b.recentCount - a.recentCount ||
        b.totalCount - a.totalCount ||
        a.category.localeCompare(b.category),
    );

  const byTopic: MistakeTopicPair[] = [...topicPairMap.values()]
    .filter((p) => p.weight >= 0.75)
    .map((p) => {
      const drillMode = drillModeForMistake(p.category);
      return {
        topic: p.topic,
        category: p.category,
        weightedCount: round2(p.weight),
        problemCount: p.pids.size,
        drillMode,
        drillPath: buildDrillPath(drillMode, p.topic),
      };
    })
    .sort(
      (a, b) =>
        b.weightedCount - a.weightedCount ||
        b.problemCount - a.problemCount ||
        a.topic.localeCompare(b.topic) ||
        a.category.localeCompare(b.category),
    )
    .slice(0, 8);

  const sufficientEvidence =
    totalClassifiedRecent >= MIN_MISTAKE_EVIDENCE ||
    events.length >= MIN_MISTAKE_EVIDENCE;

  let topDrill: MistakeIntelligence["topDrill"] = null;
  if (sufficientEvidence) {
    const actionableTopic = byTopic.find((p) => p.category !== "Other");
    const actionableCat = byCategory.find((c) => c.category !== "Other");
    if (actionableTopic && actionableTopic.weightedCount >= 1.0) {
      topDrill = {
        label: `Drill ${actionableTopic.topic} (${actionableTopic.category})`,
        category: actionableTopic.category,
        topic: actionableTopic.topic,
        drillPath: actionableTopic.drillPath,
      };
    } else if (actionableCat) {
      topDrill = {
        label: `Drill ${actionableCat.drillMode} for ${actionableCat.category}`,
        category: actionableCat.category,
        drillPath: actionableCat.drillPath,
      };
    }
  }

  return {
    sufficientEvidence,
    minRequired: MIN_MISTAKE_EVIDENCE,
    totalClassifiedRecent,
    totalClassifiedPrior,
    totalClassifiedAll: events.length,
    undatedLegacyCount,
    byCategory,
    byTopic,
    topDrill,
  };
}

// ---------------------------------------------------------------------------
// Training Progress Analytics (M5C)
// ---------------------------------------------------------------------------

export type TrainingProgress = {
  sessions: {
    total: number;
    planned: number;
    active: number;
    completed: number;
    abandoned: number;
  };
  outcomes: {
    independent: number;
    hint: number;
    editorial: number;
    unknownLegacy: number;
    stuck: number;
    skipped: number;
    pending: number;
    knownCompleted: number;
    /** Independent share among known-method solves only (excludes unknownLegacy). Null if < 3 known solves. */
    independentRate: number | null;
  };
  difficulty: {
    ratedCompletedCount: number;
    meanRating: number | null;
    p75Rating: number | null;
    recent30dMeanRating: number | null;
    prior30dMeanRating: number | null;
    recent30dCount: number;
    prior30dCount: number;
  };
  revision: {
    reviews30d: number;
    knownRecall30d: number;
    independentRecall30d: number;
    assistedRecall30d: number;
    forgot30d: number;
    unknownLegacyRecall30d: number;
    /** Independent recall rate over known-grade 30d reviews only (excludes unknown legacy binary reviews). Null if < 3 known reviews in 30d. */
    recallRate30d: number | null;
    dueRevisions: number;
    dueRetries: number;
    bookmarks: number;
    mastered: number;
  };
  recent7d: {
    completed: number;
    independent: number;
    assisted: number;
    unknownLegacy: number;
    stuck: number;
    reviews: number;
  };
};

function mean(nums: number[]): number {
  return Math.round(nums.reduce((s, x) => s + x, 0) / nums.length);
}

function percentile(sorted: number[], p: number): number {
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.floor((sorted.length - 1) * p)),
  );
  return sorted[idx];
}

/**
 * Summarizes personal training history honestly from recorded workspace data.
 *
 * - Never includes legacy unknown-assistance records in independent-solve ratios.
 * - Requires at least 3 data points before surfacing ratios or rating means.
 * - Reports observations only (never claims verified rating gains or memory curves).
 */
export function computeTrainingProgress(
  doc: Workspace,
  nowMs: number,
  zone = "UTC",
): TrainingProgress {
  const day = calendar(zone);
  const weekStartDay = shift(day(nowMs / 1000), -6);
  const recentStart = nowMs - 30 * DAY_MS;
  const priorStart = nowMs - 60 * DAY_MS;

  const sessions = {
    total: doc.sessions.length,
    planned: 0,
    active: 0,
    completed: 0,
    abandoned: 0,
  };
  const outcomes = {
    independent: 0,
    hint: 0,
    editorial: 0,
    unknownLegacy: 0,
    stuck: 0,
    skipped: 0,
    pending: 0,
    knownCompleted: 0,
    independentRate: null as number | null,
  };
  const recent7d = {
    completed: 0,
    independent: 0,
    assisted: 0,
    unknownLegacy: 0,
    stuck: 0,
    reviews: 0,
  };

  const allRatedSolved: number[] = [];
  const recentRatedSolved: number[] = [];
  const priorRatedSolved: number[] = [];

  for (const s of doc.sessions) {
    if (s.state === "Planned") sessions.planned += 1;
    else if (s.state === "Active") sessions.active += 1;
    else if (s.state === "Completed") sessions.completed += 1;
    else if (s.state === "Abandoned") sessions.abandoned += 1;

    const fallbackTime = s.ended ?? s.started ?? s.created;
    for (const rawItem of s.items) {
      const item = rawItem as WorkspaceAssignment;
      const cls = classifyAssignment(item);
      const ts = item.recordedAt ?? item.done ?? fallbackTime;
      const inWeek = ts > 0 && ts <= nowMs && day(ts / 1000) >= weekStartDay;

      if (cls === "independent") {
        outcomes.independent += 1;
        if (inWeek) {
          recent7d.completed += 1;
          recent7d.independent += 1;
        }
      } else if (cls === "hint") {
        outcomes.hint += 1;
        if (inWeek) {
          recent7d.completed += 1;
          recent7d.assisted += 1;
        }
      } else if (cls === "editorial") {
        outcomes.editorial += 1;
        if (inWeek) {
          recent7d.completed += 1;
          recent7d.assisted += 1;
        }
      } else if (cls === "unknown_completed") {
        outcomes.unknownLegacy += 1;
        if (inWeek) {
          recent7d.completed += 1;
          recent7d.unknownLegacy += 1;
        }
      } else if (cls === "stuck") {
        outcomes.stuck += 1;
        if (inWeek) recent7d.stuck += 1;
      } else if (cls === "skipped") {
        outcomes.skipped += 1;
      } else {
        outcomes.pending += 1;
      }

      if (isAssignmentCompleted(item) && typeof item.p.rating === "number") {
        allRatedSolved.push(item.p.rating);
        if (ts >= recentStart && ts <= nowMs) {
          recentRatedSolved.push(item.p.rating);
        } else if (ts >= priorStart && ts < recentStart) {
          priorRatedSolved.push(item.p.rating);
        }
      }
    }
  }

  outcomes.knownCompleted =
    outcomes.independent + outcomes.hint + outcomes.editorial;
  outcomes.independentRate =
    outcomes.knownCompleted >= 3
      ? outcomes.independent / outcomes.knownCompleted
      : null;

  allRatedSolved.sort((a, b) => a - b);

  let reviews30d = 0;
  let independentRecall30d = 0;
  let assistedRecall30d = 0;
  let forgot30d = 0;
  let unknownLegacyRecall30d = 0;

  for (const rawNote of Object.values(doc.notes)) {
    const n = rawNote as WorkspaceNote;
    for (const r of (n.reviews ?? []) as WorkspaceReview[]) {
      if (r.at > nowMs) continue;
      if (day(r.at / 1000) >= weekStartDay) recent7d.reviews += 1;
      if (r.at >= recentStart) {
        reviews30d += 1;
        const revClass = classifyReview(r);
        if (revClass === "forgot") {
          forgot30d += 1;
        } else if (revClass === "assisted") {
          assistedRecall30d += 1;
        } else if (revClass === "independent") {
          independentRecall30d += 1;
        } else {
          unknownLegacyRecall30d += 1;
        }
      }
    }
  }

  const knownRecall30d =
    independentRecall30d + assistedRecall30d + forgot30d;

  const queue = partitionRevisionQueue(doc, nowMs);

  return {
    sessions,
    outcomes,
    difficulty: {
      ratedCompletedCount: allRatedSolved.length,
      meanRating: allRatedSolved.length >= 3 ? mean(allRatedSolved) : null,
      p75Rating:
        allRatedSolved.length >= 3 ? percentile(allRatedSolved, 0.75) : null,
      recent30dMeanRating:
        recentRatedSolved.length >= 3 ? mean(recentRatedSolved) : null,
      prior30dMeanRating:
        priorRatedSolved.length >= 3 ? mean(priorRatedSolved) : null,
      recent30dCount: recentRatedSolved.length,
      prior30dCount: priorRatedSolved.length,
    },
    revision: {
      reviews30d,
      knownRecall30d,
      independentRecall30d,
      assistedRecall30d,
      forgot30d,
      unknownLegacyRecall30d,
      recallRate30d:
        knownRecall30d >= 3 ? independentRecall30d / knownRecall30d : null,
      dueRevisions: queue.counts.dueRevisions,
      dueRetries: queue.counts.dueRetries,
      bookmarks: queue.counts.bookmarks,
      mastered: queue.counts.mastered,
    },
    recent7d,
  };
}
