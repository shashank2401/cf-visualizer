import { describe, it, expect } from "vitest";
import {
  DAY_MS,
  FOCUS_BATCH_LIMIT,
  MAX_EASE,
  MIN_EASE,
  SessionConflictError,
  abandonSession,
  abandonV1Session,
  addBookmark,
  applyReview,
  applyV1Review,
  canGraduateMastered,
  canStartSession,
  clearAssignmentOutcome,
  clearV1Assignment,
  computeMistakeIntelligence,
  computeNextSchedule,
  computeTrainingProgress,
  defaultEnqueueChoice,
  detectPublicAcCandidate,
  dismissPublicAc,
  finishSessionWithWrapUp,
  finishV1Session,
  partitionRevisionQueue,
  patchV1AssignmentFeedback,
  postponeNote,
  postponeV1Note,
  reactivateNote,
  recordAssignmentOutcome,
  recordV1Assignment,
  retireAsMastered,
  startSession,
  startV1Session,
  updateV1NoteMeta,
} from "../server/learning.ts";
import {
  MAX_REVIEWS,
  SessionLifecycleError,
  WorkspaceLimitError,
  buildPracticeSignals,
  classifyAssignment,
  documentSchemaVersion,
  isAssignmentCompleted,
  normalizeNote,
  workspace,
  workspaceV1,
  type Workspace,
  type WorkspaceAssignment,
  type WorkspaceV1,
  type WorkspaceV2,
} from "../server/workspace.ts";
import { recommendV2 } from "../server/recommend.ts";
import { randomUUID } from "node:crypto";

const T0 = 1_750_000_000_000;
const S1 = "00000000-0000-4000-8000-000000000011";
const S2 = "00000000-0000-4000-8000-000000000022";

const mkProblem = (contestId: number, index: string, rating = 1400, tags = ["dp"]) => ({
  contestId,
  index,
  name: `Problem ${contestId}${index}`,
  rating,
  tags,
});

const baseSettings = {
  mode: "Balanced" as const,
  min: 1100,
  max: 1700,
  target: 1400,
  count: 4,
  minutes: 90,
  topic: "",
  fresh: true,
};

function makePlannedDoc(): Workspace {
  return {
    schemaVersion: 2,
    notes: {},
    sessions: [
      {
        id: S1,
        state: "Planned",
        created: T0,
        settings: baseSettings,
        items: [
          { p: mkProblem(1900, "A", 1200, ["greedy"]), role: "Warmup" },
          { p: mkProblem(1900, "B", 1400, ["dp"]), role: "Core" },
          { p: mkProblem(1900, "C", 1500, ["graphs"]), role: "Core" },
          { p: mkProblem(1900, "D", 1600, ["trees", "dp"]), role: "Stretch" },
          { p: mkProblem(1900, "E", 1700, ["math"]), role: "Bonus" },
        ],
      },
      {
        id: S2,
        state: "Planned",
        created: T0 + 1000,
        settings: baseSettings,
        items: [{ p: mkProblem(1901, "A", 1300, ["strings"]), role: "Warmup" }],
      },
    ],
  };
}

describe("M5B session lifecycle and per-problem outcomes", () => {
  it("enforces single active session guard and preserves outcomes on abandon", () => {
    const d0 = makePlannedDoc();
    expect(canStartSession(d0, S1).allowed).toBe(true);

    const d1 = startSession(d0, S1, T0 + 60_000);
    expect(d1.sessions[0].state).toBe("Active");
    expect(d1.sessions[0].started).toBe(T0 + 60_000);

    // Starting S2 while S1 is active must be rejected
    const guard = canStartSession(d1, S2);
    expect(guard.allowed).toBe(false);
    expect(guard.conflictingSession?.id).toBe(S1);
    expect(() => startSession(d1, S2, T0 + 120_000)).toThrow(
      SessionConflictError,
    );

    // Record an outcome, then abandon S1 — outcome must be preserved!
    const d2 = recordAssignmentOutcome(
      d1,
      S1,
      0,
      { outcome: "solved_independent", feedback: "Right", solveMinutes: 18 },
      T0 + 90_000,
    );
    const d3 = abandonSession(d2, S1, T0 + 180_000);
    expect(d3.sessions[0].state).toBe("Abandoned");
    expect(d3.sessions[0].items[0].outcome).toBe("solved_independent");
    expect(d3.sessions[0].items[0].done).toBe(T0 + 90_000);

    // Now S2 can be started cleanly
    expect(canStartSession(d3, S2).allowed).toBe(true);
    const d4 = startSession(d3, S2, T0 + 200_000);
    expect(d4.sessions[1].state).toBe("Active");
    expect(workspace.safeParse(d4).success).toBe(true);
  });

  it("records all 5 outcomes with stable eventId on edits and supports clean undo", () => {
    let doc = startSession(makePlannedDoc(), S1, T0 + 10_000);

    doc = recordAssignmentOutcome(
      doc,
      S1,
      0,
      { outcome: "solved_independent", feedback: "Easy", solveMinutes: 12 },
      T0 + 20_000,
    );
    doc = recordAssignmentOutcome(
      doc,
      S1,
      1,
      { outcome: "solved_hint", feedback: "Right", mistake: "Missed observation" },
      T0 + 30_000,
    );
    doc = recordAssignmentOutcome(
      doc,
      S1,
      2,
      { outcome: "solved_editorial", feedback: "Hard", mistake: "Incorrect algorithm" },
      T0 + 40_000,
    );
    doc = recordAssignmentOutcome(
      doc,
      S1,
      3,
      { outcome: "attempted_stuck", feedback: "Hard", mistake: "Edge case" },
      T0 + 50_000,
    );
    doc = recordAssignmentOutcome(
      doc,
      S1,
      4,
      { outcome: "skipped" },
      T0 + 60_000,
    );

    const items = doc.sessions[0].items;
    expect(classifyAssignment(items[0])).toBe("independent");
    expect(classifyAssignment(items[1])).toBe("hint");
    expect(classifyAssignment(items[2])).toBe("editorial");
    expect(classifyAssignment(items[3])).toBe("stuck");
    expect(classifyAssignment(items[4])).toBe("skipped");

    expect(isAssignmentCompleted(items[0])).toBe(true);
    expect(isAssignmentCompleted(items[1])).toBe(true);
    expect(isAssignmentCompleted(items[2])).toBe(true);
    expect(isAssignmentCompleted(items[3])).toBe(false);
    expect(isAssignmentCompleted(items[4])).toBe(false);
    expect(items[2].method).toBe("Editorial");
    expect(items[3].done).toBeUndefined();

    // Editing item 2 keeps its exact same stable eventId & original recordedAt
    const originalEventId = items[2].eventId;
    const originalRecordedAt = items[2].recordedAt;
    doc = recordAssignmentOutcome(
      doc,
      S1,
      2,
      { outcome: "attempted_stuck", mistake: "Complexity" },
      T0 + 99_000,
    );
    expect(doc.sessions[0].items[2].eventId).toBe(originalEventId);
    expect(doc.sessions[0].items[2].recordedAt).toBe(originalRecordedAt);
    expect(doc.sessions[0].items[2].outcome).toBe("attempted_stuck");
    expect(doc.sessions[0].items[2].done).toBeUndefined();

    // Undo clears outcome, done, method, feedback, mistake cleanly
    doc = clearAssignmentOutcome(doc, S1, 2);
    expect(doc.sessions[0].items[2].outcome).toBeUndefined();
    expect(doc.sessions[0].items[2].done).toBeUndefined();
    expect(classifyAssignment(doc.sessions[0].items[2])).toBe("pending");
    expect(workspace.safeParse(doc).success).toBe(true);
  });

  it("handles Public AC detection, explicit confirmation, dismissal, and repeated ACs", () => {
    let doc = startSession(makePlannedDoc(), S1, T0 + 10_000);
    const session = doc.sessions[0];
    const item0 = session.items[0];
    const item1 = session.items[1];

    // Pre-start AC is NOT a candidate
    expect(
      detectPublicAcCandidate(session, item0, {
        "1900/A": [T0 - 5000, T0 + 5000],
      }),
    ).toBeUndefined();

    // Post-start AC IS detected, and only for that problem
    const ac1 = T0 + 25_000;
    expect(
      detectPublicAcCandidate(session, item0, {
        "1900/A": [T0 - 5000, ac1],
      }),
    ).toBe(ac1);
    expect(
      detectPublicAcCandidate(session, item1, {
        "1900/A": [T0 - 5000, ac1],
      }),
    ).toBeUndefined();

    // Dismissing ac1 silences ac1, but a strictly newer repeat AC ac2 still surfaces
    doc = dismissPublicAc(doc, S1, 0, ac1);
    expect(
      detectPublicAcCandidate(doc.sessions[0], doc.sessions[0].items[0], {
        "1900/A": [T0 - 5000, ac1],
      }),
    ).toBeUndefined();

    const ac2 = T0 + 45_000;
    expect(
      detectPublicAcCandidate(doc.sessions[0], doc.sessions[0].items[0], {
        "1900/A": [ac1, ac2],
      }),
    ).toBe(ac2);

    // Explicitly confirming with hint sets outcome=solved_hint & stops prompting
    doc = recordAssignmentOutcome(
      doc,
      S1,
      0,
      { outcome: "solved_hint", publicAcAt: ac2 },
      T0 + 50_000,
    );
    expect(doc.sessions[0].items[0].method).toBe("Public AC");
    expect(doc.sessions[0].items[0].outcome).toBe("solved_hint");
    expect(
      detectPublicAcCandidate(doc.sessions[0], doc.sessions[0].items[0], {
        "1900/A": [ac1, ac2 + 10_000],
      }),
    ).toBeUndefined();

    // Stuck item later receiving a newer post-stuck AC re-surfaces a prompt
    doc = recordAssignmentOutcome(
      doc,
      S1,
      1,
      { outcome: "attempted_stuck" },
      T0 + 60_000,
    );
    expect(
      detectPublicAcCandidate(doc.sessions[0], doc.sessions[0].items[1], {
        "1900/B": [T0 + 55_000, T0 + 55_000],
      }),
    ).toBeUndefined();
    expect(
      detectPublicAcCandidate(doc.sessions[0], doc.sessions[0].items[1], {
        "1900/B": [T0 + 55_000, T0 + 75_000],
      }),
    ).toBe(T0 + 75_000);
  });
});

describe("M5B selective enqueue defaults, bookmarks, and adaptive SM-2 revision", () => {
  it("applies reviewed selective enqueue defaults and preserves existing note/review history on wrap-up", () => {
    expect(
      defaultEnqueueChoice({
        p: mkProblem(1, "A"),
        role: "Core",
        outcome: "solved_editorial",
      } as WorkspaceAssignment),
    ).toMatchObject({ kind: "revision", delayDays: 1, defaultOn: true });

    expect(
      defaultEnqueueChoice({
        p: mkProblem(1, "A"),
        role: "Core",
        outcome: "solved_hint",
      } as WorkspaceAssignment),
    ).toMatchObject({ kind: "revision", delayDays: 2, defaultOn: true });

    expect(
      defaultEnqueueChoice({
        p: mkProblem(1, "A"),
        role: "Core",
        outcome: "attempted_stuck",
      } as WorkspaceAssignment),
    ).toMatchObject({ kind: "retry", delayDays: 2, defaultOn: true });

    expect(
      defaultEnqueueChoice({
        p: mkProblem(1, "A"),
        role: "Core",
        outcome: "solved_independent",
        feedback: "Hard",
      } as WorkspaceAssignment),
    ).toMatchObject({ kind: "revision", delayDays: 3, defaultOn: true });

    expect(
      defaultEnqueueChoice({
        p: mkProblem(1, "A"),
        role: "Core",
        outcome: "solved_independent",
        feedback: "Right",
      } as WorkspaceAssignment),
    ).toMatchObject({ kind: "none", defaultOn: false });

    expect(
      defaultEnqueueChoice({
        p: mkProblem(1, "A"),
        role: "Core",
        outcome: "skipped",
      } as WorkspaceAssignment),
    ).toMatchObject({ kind: "none", defaultOn: false });

    // Pre-existing note on 1900/B must keep its text & review history after wrap-up
    let doc = startSession(makePlannedDoc(), S1, T0 + 1000);
    doc = {
      ...doc,
      notes: {
        "1900/B": {
          p: mkProblem(1900, "B", 1400, ["dp"]),
          note: "Existing invariant note",
          mistake: "Edge case",
          assisted: false,
          stage: 2,
          due: T0,
          kind: "revision",
          state: "active",
          ease: 2.1,
          intervalDays: 5,
          lapses: 0,
          everCompleted: true,
          createdAt: T0 - 10 * DAY_MS,
          reviews: [{ id: "r0", at: T0 - 5 * DAY_MS, ok: true, grade: "good" }],
        },
      },
    };
    // 0: comfortable independent (not queued)
    doc = recordAssignmentOutcome(
      doc,
      S1,
      0,
      { outcome: "solved_independent", feedback: "Easy" },
      T0 + 2000,
    );
    // 1: editorial (queued revision +1d, preserving existing note & reviews)
    doc = recordAssignmentOutcome(
      doc,
      S1,
      1,
      {
        outcome: "solved_editorial",
        mistake: "Incorrect algorithm",
        reflection: "Needed prefix min optimization",
      },
      T0 + 3000,
    );
    // 2: stuck (queued retry +2d)
    doc = recordAssignmentOutcome(
      doc,
      S1,
      2,
      { outcome: "attempted_stuck", mistake: "Missed observation" },
      T0 + 4000,
    );
    // 3: difficult independent (queued revision +3d)
    doc = recordAssignmentOutcome(
      doc,
      S1,
      3,
      { outcome: "solved_independent", feedback: "Hard" },
      T0 + 5000,
    );
    // 4: skipped (not queued)
    doc = recordAssignmentOutcome(doc, S1, 4, { outcome: "skipped" }, T0 + 6000);

    const wrapTime = T0 + 10_000;
    const finished = finishSessionWithWrapUp(doc, S1, undefined, wrapTime);
    expect(finished.sessions[0].state).toBe("Completed");
    expect(finished.sessions[0].wrappedUpAt).toBe(wrapTime);
    expect(finished.notes["1900/A"]).toBeUndefined(); // comfortable independent not auto-queued
    expect(finished.notes["1900/E"]).toBeUndefined(); // skipped not auto-queued

    // 1900/B preserved existing note text + reviews + linked sourceEventId
    const b = finished.notes["1900/B"];
    expect(b.kind).toBe("revision");
    expect(b.note).toContain("Existing invariant note");
    expect(b.note).toContain("Needed prefix min optimization");
    expect(b.reviews).toHaveLength(1);
    expect(b.sourceEventId).toBe(finished.sessions[0].items[1].eventId);
    expect(b.due).toBe(wrapTime + 1 * DAY_MS);

    // 1900/C queued as retry reminder +2d, NOT everCompleted
    const c = finished.notes["1900/C"];
    expect(c.kind).toBe("retry");
    expect(c.everCompleted).toBe(false);
    expect(c.due).toBe(wrapTime + 2 * DAY_MS);

    // 1900/D queued as revision +3d, everCompleted=true
    const d = finished.notes["1900/D"];
    expect(d.kind).toBe("revision");
    expect(d.everCompleted).toBe(true);
    expect(d.due).toBe(wrapTime + 3 * DAY_MS);

    expect(workspace.safeParse(finished).success).toBe(true);
  });

  it("implements 4-grade CP-calibrated SM-2 bounds, non-advancing Hard streak, non-overdue Forgot, and Mastered retirement", () => {
    let doc: WorkspaceV2 = {
      schemaVersion: 2,
      notes: {
        "1900/B": {
          p: mkProblem(1900, "B", 1500, ["dp"]),
          note: "State transition",
          mistake: "Incorrect algorithm",
          assisted: true,
          stage: 0,
          due: T0,
          kind: "revision",
          state: "active",
          ease: 1.7,
          intervalDays: 1,
          lapses: 0,
          everCompleted: true,
          createdAt: T0 - DAY_MS,
        },
      },
      sessions: [],
    };

    // Grade 1: Hard (assisted recall) MUST NOT advance independent stage!
    const hardSched = computeNextSchedule(doc.notes["1900/B"], "hard", T0);
    expect(hardSched.nextStage).toBe(0);
    expect(hardSched.assisted).toBe(true);
    expect(hardSched.nextEase).toBeGreaterThanOrEqual(MIN_EASE);
    expect(hardSched.nextIntervalDays).toBeGreaterThanOrEqual(1);
    expect(hardSched.nextIntervalDays).toBeLessThanOrEqual(21);
    doc = applyReview(doc, "1900/B", "hard", T0);
    expect(doc.notes["1900/B"].stage).toBe(0);

    // Grade 2..5: 4 independent Good/Easy recalls reach stage 4 and interval >= 30d
    doc = applyReview(doc, "1900/B", "good", T0 + 2 * DAY_MS); // stage 1, 1d
    expect(doc.notes["1900/B"].stage).toBe(1);
    doc = applyReview(doc, "1900/B", "good", T0 + 4 * DAY_MS); // stage 2, 5d
    expect(doc.notes["1900/B"].stage).toBe(2);
    doc = applyReview(doc, "1900/B", "easy", T0 + 10 * DAY_MS); // stage 3
    expect(doc.notes["1900/B"].stage).toBe(3);
    doc = applyReview(doc, "1900/B", "easy", T0 + 25 * DAY_MS); // stage 4
    expect(doc.notes["1900/B"].stage).toBe(4);
    expect(doc.notes["1900/B"].intervalDays).toBeGreaterThanOrEqual(30);
    expect(doc.notes["1900/B"].ease).toBeLessThanOrEqual(MAX_EASE);

    // Eligible for explicit Mastered retirement — never auto-retired!
    expect(doc.notes["1900/B"].state).toBe("active");
    expect(canGraduateMastered(doc.notes["1900/B"])).toBe(true);

    // Explicit retirement & reactivation
    doc = retireAsMastered(doc, "1900/B", T0 + 26 * DAY_MS);
    expect(doc.notes["1900/B"].state).toBe("mastered");
    expect(doc.notes["1900/B"].retiredAt).toBe(T0 + 26 * DAY_MS);

    doc = reactivateNote(doc, "1900/B", T0 + 40 * DAY_MS);
    expect(doc.notes["1900/B"].state).toBe("active");
    expect(doc.notes["1900/B"].due).toBe(T0 + 40 * DAY_MS);

    // Failed recall (`forgot`): resets stage to 0, increments lapses, schedules +1d (NOT due=0),
    // and PRESERVES everCompleted = true!
    const tFail = T0 + 41 * DAY_MS;
    doc = applyReview(doc, "1900/B", "forgot", tFail);
    const afterFail = doc.notes["1900/B"];
    expect(afterFail.stage).toBe(0);
    expect(afterFail.lapses).toBe(1);
    expect(afterFail.due).toBe(tFail + DAY_MS);
    expect(afterFail.intervalDays).toBe(1);
    expect(afterFail.everCompleted).toBe(true);
    expect(canGraduateMastered(afterFail)).toBe(false);

    // Repeated forgets clamp ease cleanly at MIN_EASE = 1.3
    for (let k = 0; k < 10; k++) {
      doc = applyReview(doc, "1900/B", "forgot", tFail + (k + 2) * DAY_MS);
    }
    expect(doc.notes["1900/B"].ease).toBe(MIN_EASE);
    expect(workspace.safeParse(doc).success).toBe(true);
  });

  it("separates bookmarks, retry reminders, due focus batch, upcoming, mastered, and preserves legacy V1 notes", () => {
    let doc: Workspace = {
      schemaVersion: 2,
      notes: {},
      sessions: [],
    };
    // Add 7 due revisions so focusBatch caps at 5 while remainingDue keeps 2
    for (let i = 0; i < 7; i++) {
      doc.notes[`${1800 + i}/A`] = {
        p: mkProblem(1800 + i, "A", 1200 + i * 100),
        note: "",
        mistake: "Unclassified",
        assisted: false,
        stage: 1,
        due: T0 - (i + 1) * DAY_MS,
        kind: "revision",
        state: "active",
        ease: 2.1,
        intervalDays: 2,
        lapses: 0,
        everCompleted: true,
      };
    }
    // Add a bookmark — MUST NOT appear as due revision!
    doc = addBookmark(doc, mkProblem(1999, "Z", 1600), T0);
    // Add a retry reminder
    doc.notes["1950/C"] = {
      p: mkProblem(1950, "C", 1500),
      note: "Got stuck on casework",
      mistake: "Edge case",
      assisted: false,
      stage: 0,
      due: T0 - DAY_MS,
      kind: "retry",
      state: "active",
      ease: 1.7,
      intervalDays: 2,
      lapses: 0,
      everCompleted: false,
    };

    const q = partitionRevisionQueue(doc, T0);
    expect(q.counts.dueRevisions).toBe(7);
    expect(q.focusBatch).toHaveLength(FOCUS_BATCH_LIMIT);
    expect(q.remainingDue).toHaveLength(2);
    expect(q.counts.bookmarks).toBe(1);
    expect(q.dueRevisions.some((x) => x.id === "1999/Z")).toBe(false);
    expect(q.counts.retryReminders).toBe(1);
    expect(q.counts.dueRetries).toBe(1);

    // Postpone pushes due forward cleanly
    const postponed = postponeNote(doc, "1800/A", 3, T0);
    expect(postponed.notes["1800/A"].due).toBe(T0 + 3 * DAY_MS);

    // Legacy V1 note with due=0 still surfaces in dueRevisions cleanly
    const legacyV1: WorkspaceV1 = {
      notes: {
        "1700/A": {
          p: mkProblem(1700, "A", 1100),
          note: "Legacy note",
          mistake: "Other",
          assisted: false,
          stage: 0,
          due: 0,
        },
      },
      sessions: [],
    };
    const legacyQ = partitionRevisionQueue(legacyV1, T0);
    expect(legacyQ.counts.dueRevisions).toBe(1);
    expect(legacyQ.dueRevisions[0].kind).toBe("legacy");
    expect(normalizeNote(legacyV1.notes["1700/A"]).kind).toBe("legacy");
  });
});

describe("M5C closed feedback loop, mistake intelligence, and progress analytics", () => {
  it("feeds topic-specific feedback, private stuck items into Retry, preserves everCompleted after forgot, and deduplicates linked reflections", () => {
    let doc = startSession(makePlannedDoc(), S1, T0 - 2 * DAY_MS);

    // 0: greedy independent Easy -> positive greedy feedback
    doc = recordAssignmentOutcome(
      doc,
      S1,
      0,
      { outcome: "solved_independent", feedback: "Easy" },
      T0 - 2 * DAY_MS + 1000,
    );
    // 1: dp editorial Hard + mistake -> negative dp feedback, stays in completedIds
    doc = recordAssignmentOutcome(
      doc,
      S1,
      1,
      {
        outcome: "solved_editorial",
        feedback: "Hard",
        mistake: "Incorrect algorithm",
        reflection: "Missed state compression",
      },
      T0 - 2 * DAY_MS + 2000,
    );
    // 2: graphs stuck + mistake -> enters stuckItems & Retry mode
    doc = recordAssignmentOutcome(
      doc,
      S1,
      2,
      {
        outcome: "attempted_stuck",
        feedback: "Hard",
        mistake: "Missed observation",
      },
      T0 - 2 * DAY_MS + 3000,
    );
    // Finish with wrap-up: links 1900/B (revision) & 1900/C (retry) via sourceEventId
    doc = finishSessionWithWrapUp(doc, S1, undefined, T0 - 2 * DAY_MS + 5000);
    // Add an untouched bookmark -> must NOT pollute attemptedIds or completedIds
    doc = addBookmark(doc, mkProblem(1999, "X", 1500, ["strings"]), T0 - DAY_MS);
    // Simulate a later failed recall (`forgot`) on 1900/B -> MUST remain in completedIds!
    doc = applyReview(doc, "1900/B", "forgot", T0 - 6 * 3600_000);

    const signals = buildPracticeSignals(doc, T0);

    // Editorial solve stays excluded even after a later failed recall
    expect(signals.exclusions.completedIds).toContain("1900/B");
    expect(signals.exclusions.completedIds).toContain("1900/A");
    expect(signals.exclusions.completedIds).not.toContain("1900/C");
    // Untouched bookmark does not pollute attemptedIds
    expect(signals.exclusions.attemptedIds).not.toContain("1999/X");

    // Topic-specific feedback separates greedy (+) from dp (-) and graphs (-)
    expect(signals.feedbackProfile.byTag["greedy"]).toBeGreaterThan(0);
    expect(signals.feedbackProfile.byTag["dp"]).toBeLessThan(0);
    expect(signals.feedbackProfile.byTag["graphs"]).toBeLessThan(0);
    expect(signals.feedbackProfile.byTag["strings"]).toBeUndefined();

    // Linked reflections are NOT double-counted in mistakeCounts!
    expect(signals.feedbackProfile.mistakeCounts?.["Incorrect algorithm"]).toBe(
      1,
    );
    expect(signals.feedbackProfile.mistakeCounts?.["Missed observation"]).toBe(
      1,
    );

    // Private stuck item populates stuckItems AND is surfaced by recommendV2 in Retry mode
    expect(signals.feedbackProfile.stuckItems).toEqual([
      { id: "1900/C", at: T0 - 2 * DAY_MS + 3000 },
    ]);

    const retryRec = recommendV2(
      [],
      [
        {
          contestId: 1900,
          index: "C",
          name: "Problem 1900C",
          rating: 1500,
          tags: ["graphs"],
        },
        {
          contestId: 1900,
          index: "B",
          name: "Problem 1900B",
          rating: 1400,
          tags: ["dp"],
        },
      ],
      1400,
      "Retry",
      T0 / 1000,
      {
        options: {
          mode: "Retry",
          min: 800,
          max: 2400,
          target: 1400,
          count: 3,
          minutes: 60,
          topic: "",
          fresh: false,
        },
        feedback: signals.legacyFeedback,
        feedbackProfile: signals.feedbackProfile,
        exclusions: signals.exclusions,
      },
    );
    expect(retryRec.items.map((x) => `${x.p.contestId}/${x.p.index}`)).toEqual([
      "1900/C",
    ]);
  });

  it("computes Mistake Intelligence with insufficient-evidence gating, 30d vs prior-30d deltas, fractional tags, and no due-date fabrication", () => {
    // 1. Fewer than 3 events -> insufficientEvidence = false
    const sparse: WorkspaceV2 = {
      schemaVersion: 2,
      notes: {
        // Legacy undated note with due in recent window MUST NOT be dated by `due`!
        "1800/A": {
          p: mkProblem(1800, "A", 1300, ["dp"]),
          note: "Legacy without timestamp",
          mistake: "Edge case",
          assisted: false,
          stage: 0,
          due: T0 - DAY_MS,
        },
      },
      sessions: [],
    };
    const sparseIntel = computeMistakeIntelligence(sparse, T0);
    expect(sparseIntel.sufficientEvidence).toBe(false);
    expect(sparseIntel.totalClassifiedRecent).toBe(0);
    expect(sparseIntel.undatedLegacyCount).toBe(1);
    expect(sparseIntel.topDrill).toBeNull();

    // 2. Rich workspace with recent 30d, prior 30d, linked note deduplication, and multi-tag split
    const rich: WorkspaceV2 = {
      schemaVersion: 2,
      notes: {
        // Linked to evt-linked -> MUST NOT be double counted!
        "1900/A": {
          p: mkProblem(1900, "A", 1400, ["dp", "trees"]),
          note: "Linked note",
          mistake: "Incorrect algorithm",
          assisted: true,
          stage: 1,
          due: T0 + DAY_MS,
          kind: "revision",
          state: "active",
          mistakeAt: T0 - 5 * DAY_MS,
          sourceEventId: "evt-linked",
        },
        // Unlinked note with explicit mistakeAt in prior 30d window
        "1905/B": {
          p: mkProblem(1905, "B", 1500, ["dp"]),
          note: "Standalone prior mistake",
          mistake: "Incorrect algorithm",
          assisted: false,
          stage: 1,
          due: T0 + 10 * DAY_MS,
          kind: "revision",
          state: "active",
          mistakeAt: T0 - 40 * DAY_MS,
        },
      },
      sessions: [
        {
          id: S1,
          state: "Completed",
          created: T0 - 10 * DAY_MS,
          started: T0 - 10 * DAY_MS,
          ended: T0 - 10 * DAY_MS + 3600_000,
          settings: baseSettings,
          items: [
            {
              p: mkProblem(1900, "A", 1400, ["dp", "trees"]),
              role: "Core",
              eventId: "evt-linked",
              outcome: "solved_editorial",
              done: T0 - 5 * DAY_MS,
              recordedAt: T0 - 5 * DAY_MS,
              mistake: "Incorrect algorithm",
            },
            {
              p: mkProblem(1900, "B", 1400, ["dp"]),
              role: "Core",
              eventId: "evt-2",
              outcome: "attempted_stuck",
              recordedAt: T0 - 4 * DAY_MS,
              mistake: "Incorrect algorithm",
            },
            {
              p: mkProblem(1900, "C", 1300, ["greedy"]),
              role: "Warmup",
              eventId: "evt-3",
              outcome: "solved_hint",
              done: T0 - 3 * DAY_MS,
              recordedAt: T0 - 3 * DAY_MS,
              mistake: "Time management",
            },
          ],
        },
      ],
    };

    const intel = computeMistakeIntelligence(rich, T0);
    expect(intel.sufficientEvidence).toBe(true);
    expect(intel.totalClassifiedRecent).toBe(3);
    expect(intel.totalClassifiedPrior).toBe(1);

    const algo = intel.byCategory.find(
      (c) => c.category === "Incorrect algorithm",
    )!;
    // Linked note was NOT double-counted: 2 in recent (evt-linked + evt-2), 1 in prior (1905/B)
    expect(algo.recentCount).toBe(2);
    expect(algo.priorCount).toBe(1);
    expect(algo.delta).toBe(1);

    // Fractional tag mass for dp + Incorrect algorithm: 0.5 (1900/A) + 1.0 (1900/B) + 1.0 (1905/B) = 2.5
    const dpPair = intel.byTopic.find(
      (p) => p.topic === "dp" && p.category === "Incorrect algorithm",
    )!;
    expect(dpPair.weightedCount).toBe(2.5);
    expect(dpPair.drillPath).toBe("/training/practice?mode=Weak+topics&topic=dp");
    expect(intel.topDrill?.topic).toBe("dp");
  });

  it("computes Training Progress honestly by excluding legacy unknown-assistance records from independentRate", () => {
    const doc: WorkspaceV2 = {
      schemaVersion: 2,
      notes: {
        "1900/B": {
          p: mkProblem(1900, "B", 1400, ["dp"]),
          note: "",
          mistake: "Unclassified",
          assisted: false,
          stage: 4,
          due: T0 + 40 * DAY_MS,
          kind: "revision",
          state: "mastered",
          retiredAt: T0 - DAY_MS,
          reviews: [
            { id: "r1", at: T0 - 1 * DAY_MS, ok: true, grade: "good" },
            { id: "r2", at: T0 - 5 * DAY_MS, ok: true, grade: "hard", assisted: true },
            { id: "r3", at: T0 - 10 * DAY_MS, ok: false, grade: "forgot" },
          ],
        },
      },
      sessions: [
        {
          id: S1,
          state: "Completed",
          created: T0 - 2 * DAY_MS,
          settings: baseSettings,
          items: [
            // Legacy unknown-assistance solve -> MUST NOT count as independent!
            {
              p: mkProblem(1800, "A", 1200),
              role: "Warmup",
              done: T0 - 2 * DAY_MS,
              method: "Manual",
            },
            {
              p: mkProblem(1900, "A", 1300),
              role: "Warmup",
              outcome: "solved_independent",
              done: T0 - 2 * DAY_MS,
              recordedAt: T0 - 2 * DAY_MS,
            },
            {
              p: mkProblem(1900, "B", 1400),
              role: "Core",
              outcome: "solved_independent",
              done: T0 - 2 * DAY_MS,
              recordedAt: T0 - 2 * DAY_MS,
            },
            {
              p: mkProblem(1900, "C", 1500),
              role: "Core",
              outcome: "solved_editorial",
              done: T0 - 2 * DAY_MS,
              recordedAt: T0 - 2 * DAY_MS,
            },
          ],
        },
      ],
    };

    const progress = computeTrainingProgress(doc, T0, "UTC");
    expect(progress.outcomes.unknownLegacy).toBe(1);
    expect(progress.outcomes.knownCompleted).toBe(3);
    // 2 independent / 3 knownCompleted = 0.6667 (legacy Manual excluded!)
    expect(progress.outcomes.independentRate).toBeCloseTo(2 / 3, 5);
    expect(progress.revision.reviews30d).toBe(3);
    expect(progress.revision.independentRecall30d).toBe(1);
    expect(progress.revision.assistedRecall30d).toBe(1);
    expect(progress.revision.forgot30d).toBe(1);
    expect(progress.revision.recallRate30d).toBeCloseTo(1 / 3, 5);
    expect(progress.revision.mastered).toBe(1);
  });

  it("benchmarks max-scale V2 workspace (150 sessions x 12 items + 500 notes x 50 reviews) well within Render Free bounds", () => {
    const sessions: WorkspaceV2["sessions"] = [];
    const notes: WorkspaceV2["notes"] = {};

    for (let s = 0; s < 150; s++) {
      const items: WorkspaceV2["sessions"][number]["items"] = [];
      for (let i = 0; i < 12; i++) {
        const cid = 1000 + s;
        const idx = String.fromCharCode(65 + i);
        items.push({
          p: mkProblem(cid, idx, 1000 + i * 100, ["dp", "greedy"]),
          role: "Core",
          eventId: `e-${s}-${i}`,
          outcome:
            i % 5 === 0
              ? "attempted_stuck"
              : i % 3 === 0
                ? "solved_editorial"
                : "solved_independent",
          ...(i % 5 !== 0 ? { done: T0 - s * DAY_MS } : {}),
          recordedAt: T0 - s * DAY_MS,
          feedback: i % 2 === 0 ? "Right" : "Hard",
          mistake: i % 4 === 0 ? "Edge case" : "Unclassified",
        });
      }
      sessions.push({
        id: randomUUID(),
        state: "Completed",
        created: T0 - s * DAY_MS,
        started: T0 - s * DAY_MS,
        ended: T0 - s * DAY_MS + 3600_000,
        settings: baseSettings,
        items,
      });
    }

    for (let n = 0; n < 500; n++) {
      const cid = 2000 + n;
      const reviews = Array.from({ length: 50 }, (_, r) => ({
        id: `r-${n}-${r}`,
        at: T0 - (r + 1) * DAY_MS,
        ok: r % 4 !== 0,
        grade: (r % 4 === 0 ? "forgot" : "good") as "forgot" | "good",
      }));
      notes[`${cid}/A`] = {
        p: mkProblem(cid, "A", 1400, ["graphs", "dp"]),
        note: "Compact reflection",
        mistake: n % 3 === 0 ? "Missed observation" : "Unclassified",
        assisted: n % 2 === 0,
        stage: 2,
        due: T0 + (n - 250) * DAY_MS,
        kind: n % 10 === 0 ? "bookmark" : n % 7 === 0 ? "retry" : "revision",
        state: n % 20 === 0 ? "mastered" : "active",
        ease: 2.0,
        intervalDays: 5,
        lapses: 1,
        everCompleted: n % 7 !== 0 && n % 10 !== 0,
        createdAt: T0 - 60 * DAY_MS,
        mistakeAt: T0 - (n % 45) * DAY_MS,
        reviews,
      };
    }

    const hugeDoc: WorkspaceV2 = { schemaVersion: 2, notes, sessions };

    const tStart = performance.now();
    const parsed = workspace.parse(hugeDoc);
    const tParse = performance.now() - tStart;

    const tSig0 = performance.now();
    const signals = buildPracticeSignals(parsed, T0);
    const tSignals = performance.now() - tSig0;

    const tLearn0 = performance.now();
    const queue = partitionRevisionQueue(parsed, T0);
    const mistakes = computeMistakeIntelligence(parsed, T0);
    const progress = computeTrainingProgress(parsed, T0, "UTC");
    const tLearning = performance.now() - tLearn0;

    expect(signals.exclusions.completedIds.length).toBeGreaterThan(1000);
    expect(queue.counts.total).toBe(500);
    expect(mistakes.sufficientEvidence).toBe(true);
    expect(progress.sessions.completed).toBe(150);

    // Keep total compute well within Render Free single-thread budget
    expect(tParse).toBeLessThan(1500);
    expect(tSignals).toBeLessThan(250);
    expect(tLearning).toBeLessThan(250);
  });
});

describe("Checkpoint A regressions (RV-02, RV-03, RV-05)", () => {
  it("RV-02: allows 499->500 review and rejects 501st review without mutating state for V1 and V2", () => {
    const baseReviewsV2 = Array.from({ length: MAX_REVIEWS - 1 }, (_, i) => ({
      id: `rev-seed-${i}`,
      at: T0 - (MAX_REVIEWS - i) * 60_000,
      ok: true,
      grade: "good" as const,
      assisted: false,
    }));
    const v2Doc: WorkspaceV2 = {
      schemaVersion: 2,
      notes: {
        "1900/A": {
          p: mkProblem(1900, "A"),
          note: "Existing note",
          mistake: "Edge case",
          assisted: false,
          stage: 3,
          due: T0 + DAY_MS,
          kind: "revision",
          state: "active",
          ease: 2.15,
          intervalDays: 5,
          lapses: 0,
          everCompleted: true,
          reviews: baseReviewsV2,
        },
      },
      sessions: [],
    };
    const at500V2 = applyReview(v2Doc, "1900/A", "hard", T0 + 1000);
    expect(at500V2.notes["1900/A"].reviews).toHaveLength(MAX_REVIEWS);
    const snapshotV2 = JSON.stringify(at500V2);
    const oldestAtV2 = at500V2.notes["1900/A"].reviews![MAX_REVIEWS - 1].at;

    // 501st review must throw before mutating anything
    expect(() =>
      applyReview(at500V2, "1900/A", "hard", T0 + 2000, {
        noteDraft: "Unsaved draft",
      }),
    ).toThrow(WorkspaceLimitError);
    expect(JSON.stringify(at500V2)).toBe(snapshotV2);
    expect(at500V2.notes["1900/A"].reviews![MAX_REVIEWS - 1].at).toBe(
      oldestAtV2,
    );

    // Same for V1 binary reviews
    const baseReviewsV1 = Array.from({ length: MAX_REVIEWS - 1 }, (_, i) => ({
      at: T0 - (MAX_REVIEWS - i) * 60_000,
      ok: true,
    }));
    const v1Doc: WorkspaceV1 = {
      notes: {
        "1900/A": {
          p: mkProblem(1900, "A"),
          note: "Legacy note",
          mistake: "Other",
          assisted: false,
          stage: 2,
          due: T0 + DAY_MS,
          reviews: baseReviewsV1,
        },
      },
      sessions: [],
    };
    const at500V1 = applyV1Review(v1Doc, "1900/A", true, T0 + 1000);
    expect(documentSchemaVersion(at500V1)).toBe(1);
    expect(at500V1.notes["1900/A"].reviews).toHaveLength(MAX_REVIEWS);
    const snapshotV1 = JSON.stringify(at500V1);
    const oldestAtV1 = at500V1.notes["1900/A"].reviews![MAX_REVIEWS - 1].at;

    expect(() =>
      applyV1Review(at500V1, "1900/A", true, T0 + 2000, "Unsaved V1 draft"),
    ).toThrow(WorkspaceLimitError);
    expect(JSON.stringify(at500V1)).toBe(snapshotV1);
    expect(at500V1.notes["1900/A"].reviews![MAX_REVIEWS - 1].at).toBe(
      oldestAtV1,
    );
  });

  it("RV-03: Stage 1 V1 helpers produce strictly lossless V1 documents with zero V2 fields", () => {
    const v1Doc: WorkspaceV1 = {
      notes: {
        "1900/A": {
          p: mkProblem(1900, "A"),
          note: "Initial",
          mistake: "Other",
          assisted: false,
          stage: 0,
          due: 0,
        },
      },
      sessions: [
        {
          id: S1,
          state: "Planned",
          created: T0,
          settings: baseSettings,
          items: [
            { p: mkProblem(1900, "A"), role: "Warmup" },
            { p: mkProblem(1900, "B"), role: "Core" },
          ],
        },
      ],
    };

    let d = startV1Session(v1Doc, S1, T0 + 1000);
    d = recordV1Assignment(d, S1, 0, "Manual", T0 + 2000);
    d = patchV1AssignmentFeedback(d, S1, 0, "Right");
    d = recordV1Assignment(d, S1, 1, "Editorial", T0 + 3000);
    d = clearV1Assignment(d, S1, 1);
    d = recordV1Assignment(d, S1, 1, "Public AC", T0 + 4000);
    d = finishV1Session(d, S1, T0 + 5000);
    d = updateV1NoteMeta(d, "1900/A", {
      note: "Updated V1",
      mistake: "Edge case",
      assisted: true,
    });
    d = postponeV1Note(d, "1900/A", 2, T0 + 6000);
    d = applyV1Review(d, "1900/A", true, T0 + 7000, "Reviewed V1");

    expect(documentSchemaVersion(d)).toBe(1);
    expect(workspaceV1.safeParse(d).success).toBe(true);
    expect(d.sessions[0].state).toBe("Completed");
    expect(d.sessions[0].items[0]).toMatchObject({
      method: "Manual",
      feedback: "Right",
      done: T0 + 2000,
    });
    expect(d.sessions[0].items[1]).toMatchObject({
      method: "Public AC",
      done: T0 + 4000,
    });
    expect(d.notes["1900/A"].note).toBe("Reviewed V1");
    expect(d.notes["1900/A"].reviews).toEqual([{ at: T0 + 7000, ok: true }]);
  });

  it("RV-05: guards terminal transitions, restarting closed sessions, and duplicate finalization", () => {
    const planned = makePlannedDoc();
    // Cannot finalize a Planned session before starting
    expect(() => finishSessionWithWrapUp(planned, S1, undefined, T0 + 1000)).toThrow(
      SessionLifecycleError,
    );
    expect(() =>
      recordAssignmentOutcome(
        planned,
        S1,
        0,
        { outcome: "solved_independent" },
        T0 + 1000,
      ),
    ).toThrow(SessionLifecycleError);

    const active = startSession(planned, S1, T0 + 1000);
    // Starting an already-active session throws
    expect(() => startSession(active, S1, T0 + 2000)).toThrow(
      SessionLifecycleError,
    );
    const completed = finishSessionWithWrapUp(active, S1, undefined, T0 + 3000);

    // Cannot restart, re-finalize, abandon, or edit a Completed session
    expect(canStartSession(completed, S1).allowed).toBe(false);
    expect(() => startSession(completed, S1, T0 + 4000)).toThrow(
      SessionLifecycleError,
    );
    expect(() =>
      finishSessionWithWrapUp(completed, S1, undefined, T0 + 4000),
    ).toThrow(SessionLifecycleError);
    expect(() => abandonSession(completed, S1, T0 + 4000)).toThrow(
      SessionLifecycleError,
    );
    expect(() =>
      recordAssignmentOutcome(
        completed,
        S1,
        0,
        { outcome: "solved_independent" },
        T0 + 4000,
      ),
    ).toThrow(SessionLifecycleError);

    // Same for Abandoned session & V1 helpers
    const abandoned = abandonSession(completed, S2, T0 + 5000);
    expect(() => startSession(abandoned, S2, T0 + 6000)).toThrow(
      SessionLifecycleError,
    );
    expect(() => abandonSession(abandoned, S2, T0 + 6000)).toThrow(
      SessionLifecycleError,
    );
    expect(() =>
      finishSessionWithWrapUp(abandoned, S2, undefined, T0 + 6000),
    ).toThrow(SessionLifecycleError);

    const v1Planned: WorkspaceV1 = {
      notes: {},
      sessions: [
        {
          id: S1,
          state: "Planned",
          created: T0,
          settings: baseSettings,
          items: [{ p: mkProblem(1900, "A"), role: "Warmup" }],
        },
      ],
    };
    const v1Active = startV1Session(v1Planned, S1, T0 + 1000);
    const v1Done = finishV1Session(v1Active, S1, T0 + 2000);
    expect(() => startV1Session(v1Done, S1, T0 + 3000)).toThrow(
      SessionLifecycleError,
    );
    expect(() => finishV1Session(v1Done, S1, T0 + 3000)).toThrow(
      SessionLifecycleError,
    );
    expect(() => abandonV1Session(v1Done, S1, T0 + 3000)).toThrow(
      SessionLifecycleError,
    );
  });
});
