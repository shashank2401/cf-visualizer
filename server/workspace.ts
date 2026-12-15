import { z } from "zod";
import { modes } from "../src/modes.ts";
const time = z.int().min(0).max(8640000000000000);
const saved = z.object({
  contestId: z.int().positive().max(99999),
  index: z.string().regex(/^[a-zA-Z0-9]{1,10}$/),
  name: z.string().max(300),
  rating: z.int().optional(),
  tags: z.array(z.string().max(100)).max(60),
});
const id = z.string().regex(/^\d{1,5}\/[a-zA-Z0-9]{1,10}$/);
export const settings = z
  .object({
    mode: z.enum(modes),
    min: z.int().min(0).max(5000),
    max: z.int().min(800).max(5000),
    target: z.int().min(0).max(5000),
    count: z.int().min(1).max(12),
    minutes: z.int().min(10).max(600),
    topic: z.string().max(60),
    fresh: z.boolean(),
  })
  .strict()
  .refine((v) => v.min <= v.max);
export const itemOutcomes = [
  "solved_independent",
  "solved_hint",
  "solved_editorial",
  "attempted_stuck",
  "skipped",
] as const;
export type ItemOutcome = (typeof itemOutcomes)[number];

export const reviewGrades = ["forgot", "hard", "good", "easy"] as const;
export type ReviewGrade = (typeof reviewGrades)[number];

export const noteKinds = ["revision", "retry", "bookmark", "legacy"] as const;
export type NoteKind = (typeof noteKinds)[number];

export const noteStates = ["active", "mastered", "paused"] as const;
export type NoteState = (typeof noteStates)[number];

export const MISTAKE_CATEGORIES = [
  "Unclassified",
  "Missed observation",
  "Incorrect algorithm",
  "Implementation bug",
  "Edge case",
  "Complexity",
  "Math",
  "Misread statement",
  "Time management",
  "Other",
] as const;

const eventIdSchema = z.string().min(1).max(40);

const reviewV1 = z
  .object({
    at: time,
    ok: z.boolean(),
  })
  .strict();

const reviewV2 = z
  .object({
    id: eventIdSchema.optional(),
    at: time,
    ok: z.boolean(),
    grade: z.enum(reviewGrades).optional(),
    assisted: z.boolean().optional(),
  })
  .strict();

const noteV1 = z
  .object({
    p: saved,
    note: z.string().max(4000),
    mistake: z.string().max(80),
    assisted: z.boolean(),
    stage: z.int().min(0),
    due: time,
    reviews: z.array(reviewV1).max(500).optional(),
  })
  .strict();

const noteV2 = z
  .object({
    p: saved,
    note: z.string().max(4000),
    mistake: z.string().max(80),
    assisted: z.boolean(),
    stage: z.int().min(0),
    due: time,
    reviews: z.array(reviewV2).max(500).optional(),
    kind: z.enum(noteKinds).optional(),
    state: z.enum(noteStates).optional(),
    ease: z.number().finite().min(1.3).max(2.8).optional(),
    intervalDays: z.int().min(0).max(365).optional(),
    lapses: z.int().min(0).max(500).optional(),
    createdAt: time.optional(),
    updatedAt: time.optional(),
    retiredAt: time.optional(),
    sourceEventId: eventIdSchema.optional(),
    everCompleted: z.boolean().optional(),
    mistakeAt: time.optional(),
  })
  .strict();

const assignmentV1 = z
  .object({
    p: saved,
    role: z.string().max(40),
    done: time.optional(),
    method: z.enum(["Manual", "Public AC", "Editorial"]).optional(),
    feedback: z.enum(["Hard", "Right", "Easy"]).optional(),
  })
  .strict();

export const MAX_REFLECTION_LENGTH = 500;

const assignmentV2 = z
  .object({
    p: saved,
    role: z.string().max(40),
    done: time.optional(),
    method: z.enum(["Manual", "Public AC", "Editorial"]).optional(),
    feedback: z.enum(["Hard", "Right", "Easy"]).optional(),
    eventId: eventIdSchema.optional(),
    outcome: z.enum(itemOutcomes).optional(),
    recordedAt: time.optional(),
    solveMinutes: z.int().min(0).max(600).optional(),
    mistake: z.string().max(80).optional(),
    reflection: z.string().max(MAX_REFLECTION_LENGTH).optional(),
    publicAcAt: time.optional(),
    dismissedAcAt: time.optional(),
    enqueuedKind: z.enum(["revision", "retry", "none"]).optional(),
  })
  .strict();

const sessionV1 = z
  .object({
    id: z.uuid(),
    created: time,
    started: time.optional(),
    ended: time.optional(),
    state: z.enum(["Planned", "Active", "Completed", "Abandoned"]),
    settings,
    items: z.array(assignmentV1).min(1).max(12),
  })
  .strict();

const sessionV2 = z
  .object({
    id: z.uuid(),
    created: time,
    started: time.optional(),
    ended: time.optional(),
    state: z.enum(["Planned", "Active", "Completed", "Abandoned"]),
    settings,
    items: z.array(assignmentV2).min(1).max(12),
    wrappedUpAt: time.optional(),
  })
  .strict();

const validNotes = <T extends z.ZodType<{ p: { contestId: number; index: string } }>>(
  schema: T,
) =>
  z
    .record(id, schema)
    .refine(
      (v) =>
        Object.keys(v).length <= 500 &&
        Object.entries(v).every(
          ([k, n]) => k === n.p.contestId + "/" + n.p.index,
        ),
    );

const validSessions = <T extends z.ZodType<{ id: string }>>(schema: T) =>
  z
    .array(schema)
    .max(150)
    .refine((v) => new Set(v.map((s) => s.id)).size === v.length);

export const workspaceV1 = z
  .object({
    notes: validNotes(noteV1),
    sessions: validSessions(sessionV1),
    settings: settings.optional(),
  })
  .strict();

export const workspaceV2 = z
  .object({
    schemaVersion: z.literal(2),
    notes: validNotes(noteV2),
    sessions: validSessions(sessionV2),
    settings: settings.optional(),
  })
  .strict();

export const workspace = z.union([workspaceV2, workspaceV1]);

export type WorkspaceV1 = z.infer<typeof workspaceV1>;
export type WorkspaceV2 = z.infer<typeof workspaceV2>;
export type Workspace = z.infer<typeof workspace>;
export type WorkspaceSession = WorkspaceV2["sessions"][number];
export type WorkspaceAssignment = WorkspaceV2["sessions"][number]["items"][number];
export type WorkspaceNote = WorkspaceV2["notes"][string];
export type WorkspaceReview = NonNullable<WorkspaceNote["reviews"]>[number];
export type Options = z.infer<typeof settings>;

export const MAX_NOTES = 500;
export const MAX_SESSIONS = 150;
export const MAX_REVIEWS = 500;

export class WorkspaceLimitError extends Error {
  readonly statusCode = 422;
  readonly code: string;
  constructor(message: string, code = "WORKSPACE_LIMIT") {
    super(message);
    this.code = code;
  }
}

export class MergeLimitError extends WorkspaceLimitError {
  constructor(message: string) {
    super(message, "MERGE_LIMIT");
  }
}

export class ActiveSessionConflictError extends Error {
  readonly statusCode = 409;
  readonly code = "ACTIVE_SESSION_CONFLICT";
  readonly conflictingSessionIds: string[];
  constructor(message: string, conflictingSessionIds: string[] = []) {
    super(message);
    this.conflictingSessionIds = conflictingSessionIds;
  }
}

export class SessionLifecycleError extends Error {
  readonly statusCode = 409;
  readonly code = "INVALID_SESSION_TRANSITION";
}

export function documentSchemaVersion(
  doc: Workspace | Record<string, unknown> | null | undefined,
): 1 | 2 {
  return doc && "schemaVersion" in doc && doc.schemaVersion === 2 ? 2 : 1;
}

/**
 * Strict fail-safe parser for WORKSPACE_V2_WRITES.
 * Missing value disables V2 upgrades (Stage 1 safe default).
 * Only explicit "0" (disabled) and "1" (enabled) are valid; any other configured
 * value throws so typos cannot silently activate upgrades.
 */
export function parseV2WritesFlag(raw: string | undefined): boolean {
  if (raw === undefined) return false;
  const trimmed = raw.trim();
  if (trimmed === "0") return false;
  if (trimmed === "1") return true;
  throw Error(
    `Invalid WORKSPACE_V2_WRITES value (${JSON.stringify(raw)}): expected "0" or "1", or leave unset to keep V2 upgrades disabled.`,
  );
}

/**
 * Staged rollout activation gate for V2 workspace persistence.
 * Defaults to disabled (Stage 1) when unset. Set WORKSPACE_V2_WRITES=1 only
 * when explicitly activating Stage 2 V2 upgrades.
 */
export function v2WritesEnabled(
  env: Record<string, string | undefined> = typeof process !== "undefined"
    ? process.env
    : {},
): boolean {
  return parseV2WritesFlag(env.WORKSPACE_V2_WRITES);
}

/**
 * Enforces single-active-session and terminal-state integrity across writes.
 * Historically ambiguous documents that already had >1 active sessions remain
 * readable and allow corrective writes that do not introduce new active sessions.
 */
export function assertSessionLifecycle(
  existing: Workspace | undefined,
  next: Workspace,
): void {
  const existingSessions = existing?.sessions ?? [];
  const existingById = new Map(existingSessions.map((s) => [s.id, s]));
  const existingActiveIds = new Set(
    existingSessions.filter((s) => s.state === "Active").map((s) => s.id),
  );
  const nextActiveIds = next.sessions
    .filter((s) => s.state === "Active")
    .map((s) => s.id);

  if (nextActiveIds.length > 1) {
    const introducesNewActive = nextActiveIds.some(
      (id) => !existingActiveIds.has(id),
    );
    if (
      existingActiveIds.size <= 1 ||
      introducesNewActive ||
      nextActiveIds.length > existingActiveIds.size
    ) {
      throw new ActiveSessionConflictError(
        "Only one training session can be active at a time. Finish or abandon the current active session first.",
        nextActiveIds,
      );
    }
  }

  for (const s of next.sessions) {
    const prev = existingById.get(s.id);
    if (!prev) continue;
    if (
      (prev.state === "Completed" || prev.state === "Abandoned") &&
      s.state !== prev.state
    ) {
      throw new SessionLifecycleError(
        `Cannot change a ${prev.state.toLowerCase()} session to ${s.state}.`,
      );
    }
  }
}

export function upgradeToV2(doc: Workspace): WorkspaceV2 {
  if (documentSchemaVersion(doc) === 2) return doc as WorkspaceV2;
  return workspaceV2.parse({
    schemaVersion: 2,
    notes: doc.notes,
    sessions: doc.sessions,
    ...(doc.settings ? { settings: doc.settings } : {}),
  });
}

export type AssistanceClass =
  | "independent"
  | "hint"
  | "editorial"
  | "unknown_completed"
  | "stuck"
  | "skipped"
  | "pending";

/**
 * Pure non-mutating classification of an assignment's outcome.
 * Preserves legacy Manual and Public AC completions as "unknown_completed"
 * (never inferring independent work from legacy methods).
 */
export function classifyAssignment(item: WorkspaceAssignment): AssistanceClass {
  if (item.outcome === "solved_independent") return "independent";
  if (item.outcome === "solved_hint") return "hint";
  if (item.outcome === "solved_editorial" || item.method === "Editorial")
    return "editorial";
  if (item.outcome === "attempted_stuck") return "stuck";
  if (item.outcome === "skipped") return "skipped";
  if (item.done != null) return "unknown_completed";
  return "pending";
}

export function isAssignmentCompleted(item: WorkspaceAssignment): boolean {
  const cls = classifyAssignment(item);
  return (
    cls === "independent" ||
    cls === "hint" ||
    cls === "editorial" ||
    cls === "unknown_completed"
  );
}

export type NormalizedNote = {
  raw: WorkspaceNote;
  id: string;
  kind: NoteKind;
  state: NoteState;
  ease: number;
  intervalDays: number;
  lapses: number;
  everCompleted: boolean;
};

const LEGACY_STAGE_INTERVALS = [0, 1, 3, 7, 14, 30] as const;

/**
 * Pure non-mutating normalizer for V1 and V2 notes.
 * Legacy notes without `kind` stay "legacy" so ambiguous due semantics are
 * preserved intact without silently converting them into bookmarks or rewriting JSONB.
 */
export function normalizeNote(n: WorkspaceNote): NormalizedNote {
  const pid = n.p.contestId + "/" + n.p.index;
  const reviews = n.reviews ?? [];
  const kind: NoteKind = n.kind ?? "legacy";
  const state: NoteState = n.state ?? "active";
  const ease = n.ease ?? (n.assisted ? 1.7 : 2.1);
  const intervalDays =
    n.intervalDays ??
    LEGACY_STAGE_INTERVALS[Math.min(n.stage, LEGACY_STAGE_INTERVALS.length - 1)];
  const lapses = n.lapses ?? reviews.filter((r) => !r.ok).length;
  const everCompleted =
    n.everCompleted ??
    (kind === "revision" ||
      n.stage > 0 ||
      reviews.some((r) => r.ok));
  return {
    raw: n,
    id: pid,
    kind,
    state,
    ease,
    intervalDays,
    lapses,
    everCompleted,
  };
}

export function computeFeedback(doc: Workspace): number {
  const signals = doc.sessions
    .flatMap((s) => s.items)
    .flatMap((i: WorkspaceAssignment) => {
      const cls = classifyAssignment(i);
      if (cls === "stuck" || cls === "editorial" || i.feedback === "Hard")
        return [-1];
      if (cls === "hint") return [-0.5];
      if (i.feedback === "Easy") return [1];
      if (i.feedback === "Right") return [0];
      return [];
    })
    .slice(0, 12);
  const reviews = Object.values(doc.notes)
    .flatMap((n) => n.reviews ?? [])
    .sort((a, b) => b.at - a.at)
    .slice(0, 5);
  for (const review of reviews) signals.push(review.ok ? 0.5 : -1);
  return signals.reduce((sum, x) => sum + x, 0) / Math.max(1, signals.length);
}

export function mergeGuest(existing: Workspace, incoming: Workspace): Workspace {
  const ids = new Set(existing.sessions.map((s) => s.id));
  const addedSessions = incoming.sessions.filter((s) => !ids.has(s.id));
  const existingActive = existing.sessions.filter((s) => s.state === "Active");
  const addedActive = addedSessions.filter((s) => s.state === "Active");
  if (
    addedActive.length > 0 &&
    existingActive.length + addedActive.length > 1
  ) {
    throw new ActiveSessionConflictError(
      "Cannot import guest data: both workspaces have different active sessions. Finish or abandon one active session first, or resolve the conflict explicitly so all recorded outcomes are preserved.",
      [...existingActive, ...addedActive].map((s) => s.id),
    );
  }
  const notes: Record<string, WorkspaceNote> = {
    ...incoming.notes,
    ...existing.notes,
  };
  const sessions: WorkspaceSession[] = [...existing.sessions, ...addedSessions];
  const noteCount = Object.keys(notes).length;
  if (noteCount > MAX_NOTES)
    throw new MergeLimitError(
      `Cannot import guest data: combined notes (${noteCount}) exceed the ${MAX_NOTES}-note limit. Remove at least ${noteCount - MAX_NOTES} notes before importing.`,
    );
  if (sessions.length > MAX_SESSIONS)
    throw new MergeLimitError(
      `Cannot import guest data: combined sessions (${sessions.length}) exceed the ${MAX_SESSIONS}-session limit. Delete at least ${sessions.length - MAX_SESSIONS} older sessions before importing.`,
    );
  const useV2 =
    documentSchemaVersion(existing) === 2 ||
    documentSchemaVersion(incoming) === 2;
  const payload = {
    ...(useV2 ? { schemaVersion: 2 as const } : {}),
    notes,
    sessions,
    ...(existing.settings ?? incoming.settings
      ? { settings: existing.settings ?? incoming.settings }
      : {}),
  };
  return useV2 ? workspaceV2.parse(payload) : workspaceV1.parse(payload);
}

export const MAX_EXCLUSION_BYTES = 48_000;
export const MAX_COMPLETED_EXCLUSIONS = 2500;
export const MAX_OPEN_EXCLUSIONS = 1800;
export const MAX_ATTEMPTED_EXCLUSIONS = 2500;
export const MAX_RECENT_EXPOSURE = 200;
export const MAX_FEEDBACK_TAGS = 40;
export const MAX_STUCK_ITEMS = 100;
export const MAX_FEEDBACK_MISTAKE_COUNT = 500;

export class ExclusionBudgetError extends Error {
  readonly statusCode = 413;
}

export const practiceExclusions = z
  .object({
    completedIds: z.array(id).max(MAX_COMPLETED_EXCLUSIONS),
    openIds: z.array(id).max(MAX_OPEN_EXCLUSIONS),
    attemptedIds: z.array(id).max(MAX_ATTEMPTED_EXCLUSIONS).optional(),
  })
  .strict();

export const feedbackProfileSchema = z
  .object({
    global: z.number().finite().min(-1).max(1),
    globalSupport: z.number().finite().min(0).max(500).optional(),
    byTag: z
      .record(z.string().min(1).max(60), z.number().finite().min(-1).max(1))
      .refine((v) => Object.keys(v).length <= MAX_FEEDBACK_TAGS),
    byTagSupport: z
      .record(z.string().min(1).max(60), z.number().finite().min(0).max(500))
      .refine((v) => Object.keys(v).length <= MAX_FEEDBACK_TAGS)
      .optional(),
    mistakeCounts: z
      .record(
        z.string().min(1).max(80),
        z.int().min(0).max(MAX_FEEDBACK_MISTAKE_COUNT),
      )
      .refine((v) => Object.keys(v).length <= 12)
      .optional(),
    stuckItems: z
      .array(z.object({ id, at: time }).strict())
      .max(MAX_STUCK_ITEMS)
      .optional(),
    recentExposure: z
      .array(
        z
          .object({
            id,
            ageDays: z.int().min(0).max(36500),
            open: z.boolean(),
            stuck: z.boolean().optional(),
          })
          .strict(),
      )
      .max(MAX_RECENT_EXPOSURE)
      .optional(),
  })
  .strict();

export type PracticeExclusions = z.infer<typeof practiceExclusions>;
export type FeedbackProfile = z.infer<typeof feedbackProfileSchema>;

export function exclusionsByteLength(exclusions: PracticeExclusions): number {
  return new TextEncoder().encode(JSON.stringify(exclusions)).length;
}

export function assertExclusionBudget(exclusions: PracticeExclusions): void {
  if (exclusions.completedIds.length > MAX_COMPLETED_EXCLUSIONS) {
    throw new ExclusionBudgetError(
      `Private completion exclusion set (${exclusions.completedIds.length}) exceeds the ${MAX_COMPLETED_EXCLUSIONS}-item request limit.`,
    );
  }
  if (exclusions.openIds.length > MAX_OPEN_EXCLUSIONS) {
    throw new ExclusionBudgetError(
      `Open assignment exclusion set (${exclusions.openIds.length}) exceeds the ${MAX_OPEN_EXCLUSIONS}-item request limit.`,
    );
  }
  if ((exclusions.attemptedIds?.length ?? 0) > MAX_ATTEMPTED_EXCLUSIONS) {
    throw new ExclusionBudgetError(
      `Private attempt exclusion set (${exclusions.attemptedIds!.length}) exceeds the ${MAX_ATTEMPTED_EXCLUSIONS}-item request limit.`,
    );
  }
  const bytes = exclusionsByteLength(exclusions);
  if (bytes > MAX_EXCLUSION_BYTES) {
    throw new ExclusionBudgetError(
      `Private exclusion payload (${bytes} bytes) exceeds the ${MAX_EXCLUSION_BYTES}-byte request limit.`,
    );
  }
}

/**
 * Pure closed-loop practice signal builder for Recommendation Engine V2.
 *
 * Handles both V1 and V2 workspaces without mutating documents:
 * - Consumes all 5 V2 outcomes (`solved_independent`, `solved_hint`,
 *   `solved_editorial`, `attempted_stuck`, `skipped`) while preserving legacy
 *   Manual/Public AC items as unknown assistance.
 * - Populates `stuckItems` from unresolved `attempted_stuck` outcomes and
 *   active `retry` reminders so Retry mode surfaces private stuck problems.
 * - Preserves `everCompleted` completion exclusions even after a later failed
 *   recall (`forgot`), while keeping untouched bookmarks out of `attemptedIds`.
 * - Deduplicates linked session reflections via `sourceEventId` so the same
 *   mistake is never double-counted across session + journal.
 * - Never dates legacy notes by `due`; only real event timestamps count.
 * - Enforces fail-closed `assertExclusionBudget()` with zero silent truncation.
 */
export function buildPracticeSignals(
  doc: Workspace,
  nowMs = Date.now(),
): {
  exclusions: PracticeExclusions;
  feedbackProfile: FeedbackProfile;
  legacyFeedback: number;
} {
  const completed = new Set<string>();
  const open = new Set<string>();
  const attempted = new Set<string>();
  const stuckCandidates = new Map<string, number>();
  const seenSessionEventIds = new Set<string>();
  const countedSessionMistakes = new Map<string, string>();
  const exposureById = new Map<
    string,
    { id: string; ageDays: number; open: boolean; stuck: boolean; at: number }
  >();

  type SignalEvent = {
    problemKey: string;
    at: number;
    score: number;
    tags: string[];
  };
  const sessionSignals: SignalEvent[] = [];
  const mistakeCounts: Record<string, number> = {};
  const thirtyDaysMs = 30 * 86_400_000;

  for (const s of doc.sessions) {
    const isOpen = s.state === "Planned" || s.state === "Active";
    const sessionTime = s.ended ?? s.started ?? s.created;
    for (const rawItem of s.items) {
      const item = rawItem as WorkspaceAssignment;
      const pid = item.p.contestId + "/" + item.p.index;
      const cls = classifyAssignment(item);
      const itemCompleted = isAssignmentCompleted(item);

      if (item.eventId) seenSessionEventIds.add(item.eventId);

      if (itemCompleted) {
        completed.add(pid);
        attempted.add(pid);
      } else if (isOpen && cls !== "skipped") {
        open.add(pid);
      }

      // Separate exposure from actual attempt evidence (RV-12):
      // abandoning or skipping untouched items must not mark them as attempted.
      const hasAttemptEvidence =
        itemCompleted ||
        cls === "stuck" ||
        Boolean(item.feedback) ||
        (typeof item.solveMinutes === "number" && item.solveMinutes > 0) ||
        Boolean(item.mistake && item.mistake !== "Unclassified") ||
        Boolean(item.reflection && item.reflection.trim().length > 0);
      if (hasAttemptEvidence) {
        attempted.add(pid);
      }

      const itemTime = item.recordedAt ?? item.done ?? sessionTime;
      if (cls === "stuck") {
        const prev = stuckCandidates.get(pid) ?? 0;
        if (itemTime >= prev) stuckCandidates.set(pid, itemTime);
      }

      const ageDays = Math.min(
        36500,
        Math.floor(Math.max(0, (nowMs - itemTime) / 86_400_000)),
      );
      const existingExp = exposureById.get(pid);
      if (!existingExp || itemTime > existingExp.at) {
        exposureById.set(pid, {
          id: pid,
          ageDays,
          open: isOpen && !itemCompleted && cls !== "skipped",
          stuck: cls === "stuck",
          at: itemTime,
        });
      } else {
        if (isOpen && !itemCompleted && cls !== "skipped") {
          existingExp.open = true;
        }
        if (cls === "stuck" && itemTime === existingExp.at) {
          existingExp.stuck = true;
        }
      }

      // Bounded outcome + perception signal (preserving V1 compatibility)
      let signal: number | null = null;
      if (cls === "stuck") {
        signal = -1.0;
      } else if (cls === "editorial") {
        signal = -0.85;
      } else if (cls === "hint") {
        signal = item.feedback === "Hard" ? -0.65 : -0.45;
      } else if (cls === "independent") {
        if (item.feedback === "Easy") signal = 0.85;
        else if (item.feedback === "Hard") signal = -0.35;
        else if (item.feedback === "Right") signal = 0.25;
        else signal = 0.15;
      } else if (cls === "unknown_completed" || cls === "pending") {
        if (item.feedback === "Hard") signal = -0.6;
        else if (item.feedback === "Easy") signal = 0.85;
        else if (item.feedback === "Right") signal = 0;
      }

      if (signal !== null) {
        sessionSignals.push({
          problemKey: pid,
          at: itemTime,
          score: signal,
          tags: item.p.tags,
        });
      }

      // Count classified session mistakes once using real event timestamp
      const trimmedMistake = item.mistake?.trim();
      if (
        trimmedMistake &&
        trimmedMistake !== "Unclassified" &&
        trimmedMistake !== "Other" &&
        itemTime > 0 && itemTime <= nowMs
      ) {
        // Resolve linked copies before filtering by age. Correcting an old
        // event today must not add a new contribution to the recent window.
        if (nowMs - itemTime <= thirtyDaysMs) {
          mistakeCounts[trimmedMistake] =
            (mistakeCounts[trimmedMistake] ?? 0) + 1;
        }
        if (item.eventId) {
          countedSessionMistakes.set(item.eventId, trimmedMistake);
        }
      }
    }
  }

  const reviewSignals: SignalEvent[] = [];

  for (const [pid, rawNote] of Object.entries(doc.notes)) {
    const n = rawNote as WorkspaceNote;
    const norm = normalizeNote(n);
    const reviews = (n.reviews ?? []) as WorkspaceReview[];

    // Historical completion (`everCompleted`) stays excluded even after a later failed recall
    if (norm.everCompleted) {
      completed.add(pid);
      attempted.add(pid);
    } else if (
      norm.kind === "retry" ||
      n.assisted ||
      reviews.length > 0 ||
      (norm.kind !== "bookmark" && n.note.trim().length > 0)
    ) {
      attempted.add(pid);
    }

    const linkedToSurvivingSession =
      Boolean(n.sourceEventId) && seenSessionEventIds.has(n.sourceEventId!);

    if (
      !linkedToSurvivingSession &&
      norm.kind === "retry" &&
      norm.state === "active"
    ) {
      const retryAt = n.mistakeAt ?? n.createdAt ?? 0;
      if (retryAt > 0) {
        const prev = stuckCandidates.get(pid) ?? 0;
        if (retryAt >= prev) stuckCandidates.set(pid, retryAt);
      }
    }

    for (const r of reviews) {
      let score: number;
      if (r.grade === "forgot") score = -1.0;
      else if (r.grade === "hard") score = -0.4;
      else if (r.grade === "good") score = 0.35;
      else if (r.grade === "easy") score = 0.75;
      else score = r.ok ? (r.assisted ? -0.4 : 0.35) : -1.0;

      reviewSignals.push({
        problemKey: pid,
        at: r.at,
        score,
        tags: n.p.tags,
      });
    }

    // Deduplicate only genuinely duplicated mistake contributions (RV-10):
    // skip only if the originating surviving session event already contributed
    // this exact mistake category.
    const trimmedNoteMistake = n.mistake?.trim();
    const duplicatedFromSession =
      Boolean(n.sourceEventId) &&
      Boolean(trimmedNoteMistake) &&
      countedSessionMistakes.get(n.sourceEventId!) === trimmedNoteMistake;

    if (!duplicatedFromSession) {
      // Never date legacy notes by `due`; only use explicit `mistakeAt` or review timestamp.
      const latestReviewAt = reviews.reduce((max, r) => Math.max(max, r.at), 0);
      const observedAt = n.mistakeAt ?? latestReviewAt;
      if (
        observedAt > 0 &&
        nowMs - observedAt >= 0 &&
        nowMs - observedAt <= thirtyDaysMs &&
        trimmedNoteMistake &&
        trimmedNoteMistake !== "Unclassified" &&
        trimmedNoteMistake !== "Other"
      ) {
        mistakeCounts[trimmedNoteMistake] =
          (mistakeCounts[trimmedNoteMistake] ?? 0) + 1;
      }
    }
  }

  const exclusions: PracticeExclusions = {
    completedIds: [...completed].sort(),
    openIds: [...open].sort(),
    attemptedIds: [...attempted].sort(),
  };
  assertExclusionBudget(exclusions);

  // Filter out any stuck candidate that was subsequently completed
  const stuckItems = [...stuckCandidates.entries()]
    .filter(([pid]) => !completed.has(pid))
    .map(([pid, at]) => ({ id: pid, at }))
    .sort((a, b) => b.at - a.at || a.id.localeCompare(b.id))
    .slice(0, MAX_STUCK_ITEMS);

  // Apply §7 recency decay (21d half-life) and cap per-problem weight at 1.5
  sessionSignals.sort((a, b) => b.at - a.at);
  reviewSignals.sort((a, b) => b.at - a.at);
  const chosenEvents = [
    ...sessionSignals.slice(0, 24),
    ...reviewSignals.slice(0, 12),
  ];

  const perProblemUsed = new Map<string, number>();
  let globalNum = 0;
  let globalDen = 0;
  const tagAcc = new Map<string, { num: number; den: number }>();

  for (const ev of chosenEvents) {
    const ageDays = Math.max(0, (nowMs - ev.at) / 86_400_000);
    const rawW = 2 ** (-ageDays / 21);
    const used = perProblemUsed.get(ev.problemKey) ?? 0;
    const w = Math.min(rawW, Math.max(0, 1.5 - used));
    if (w <= 1e-6) continue;
    perProblemUsed.set(ev.problemKey, used + w);

    globalNum += w * ev.score;
    globalDen += w;

    const uniqueTags = [...new Set(ev.tags.filter(Boolean))];
    if (!uniqueTags.length) continue;
    const share = w / uniqueTags.length;
    for (const tag of uniqueTags) {
      const cur = tagAcc.get(tag) ?? { num: 0, den: 0 };
      cur.num += share * ev.score;
      cur.den += share;
      tagAcc.set(tag, cur);
    }
  }

  // Shrink both global and per-tag signals toward 0 (+2.0 prior mass)
  const global = globalDen > 0 ? globalNum / (globalDen + 2) : 0;
  const rankedTags = [...tagAcc.entries()]
    .sort((a, b) => b[1].den - a[1].den || a[0].localeCompare(b[0]))
    .slice(0, MAX_FEEDBACK_TAGS);
  const byTag: Record<string, number> = {};
  const byTagSupport: Record<string, number> = {};
  for (const [tag, acc] of rankedTags) {
    byTag[tag] = acc.num / (acc.den + 2);
    byTagSupport[tag] = acc.den;
  }

  const recentExposure = [...exposureById.values()]
    .sort((a, b) => b.at - a.at || a.id.localeCompare(b.id))
    .slice(0, MAX_RECENT_EXPOSURE)
    .map(({ id: pid, ageDays, open: isOpen, stuck }) => ({
      id: pid,
      ageDays,
      open: isOpen,
      stuck,
    }));

  // RV-15: Sort top 12 categories by exact counts, then saturate wire ranking
  // summary counts to the validator ceiling while preserving full analytics counts
  // in computeMistakeIntelligence and complete exclusions.
  const trimmedMistakes = Object.fromEntries(
    Object.entries(mistakeCounts)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 12)
      .map(([cat, count]) => [
        cat,
        Math.min(MAX_FEEDBACK_MISTAKE_COUNT, count),
      ]),
  );

  return {
    exclusions,
    feedbackProfile: {
      global: Math.max(-1, Math.min(1, global)),
      globalSupport: globalDen,
      byTag,
      byTagSupport,
      mistakeCounts: trimmedMistakes,
      stuckItems,
      recentExposure,
    },
    legacyFeedback: computeFeedback(doc),
  };
}

export const MAX_PRACTICE_BYTES = 65_536;

// Only ranking hints are optional. Never shorten exclusions or stuck evidence
// to fit the HTTP body budget, even when every workspace quota is full.
export function practiceRequestBody(
  options: Options,
  signals: ReturnType<typeof buildPracticeSignals>,
): string {
  const { exclusions, legacyFeedback: feedback } = signals;
  const feedbackProfile = { ...signals.feedbackProfile };
  const encode = () => JSON.stringify({ options, feedback, feedbackProfile, exclusions });
  const encoder = new TextEncoder();
  const full = encode();
  let excess = encoder.encode(full).length - MAX_PRACTICE_BYTES;
  if (excess <= 0) return full;

  const recent = feedbackProfile.recentExposure ?? [];
  let keep = recent.length;
  while (excess > 0 && keep > 0) {
    excess -= encoder.encode(JSON.stringify(recent[--keep])).length + (keep ? 1 : 0);
  }
  feedbackProfile.recentExposure = recent.slice(0, keep);
  if (excess > 0) {
    // Long multi-byte tag names can exhaust the remaining optional budget.
    feedbackProfile.byTag = {};
    delete feedbackProfile.byTagSupport;
  }
  return encode();
}
