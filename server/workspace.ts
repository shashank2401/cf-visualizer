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
const note = z
  .object({
    p: saved,
    note: z.string().max(4000),
    mistake: z.string().max(80),
    assisted: z.boolean(),
    stage: z.int().min(0),
    due: time,
    reviews: z
      .array(z.object({ at: time, ok: z.boolean() }))
      .max(500)
      .optional(),
  })
  .strict();
const assignment = z
  .object({
    p: saved,
    role: z.string().max(40),
    done: time.optional(),
    method: z.enum(["Manual", "Public AC", "Editorial"]).optional(),
    feedback: z.enum(["Hard", "Right", "Easy"]).optional(),
  })
  .strict();
const session = z
  .object({
    id: z.uuid(),
    created: time,
    started: time.optional(),
    ended: time.optional(),
    state: z.enum(["Planned", "Active", "Completed", "Abandoned"]),
    settings,
    items: z.array(assignment).min(1).max(12),
  })
  .strict();
export const workspace = z
  .object({
    notes: z
      .record(id, note)
      .refine(
        (v) =>
          Object.keys(v).length <= 500 &&
          Object.entries(v).every(
            ([k, n]) => k === n.p.contestId + "/" + n.p.index,
          ),
      ),
    sessions: z
      .array(session)
      .max(150)
      .refine((v) => new Set(v.map((s) => s.id)).size === v.length),
    settings: settings.optional(),
  })
  .strict();
export type Workspace = z.infer<typeof workspace>;
export type Options = z.infer<typeof settings>;
export const MAX_NOTES = 500;
export const MAX_SESSIONS = 150;
export class MergeLimitError extends Error {
  readonly statusCode = 422;
}
export function computeFeedback(doc: Workspace): number {
  const signals = doc.sessions
    .flatMap((s) => s.items)
    .flatMap((i) =>
      i.feedback === "Hard" || i.method === "Editorial"
        ? [-1]
        : i.feedback === "Easy"
          ? [1]
          : i.feedback === "Right"
            ? [0]
            : [],
    )
    .slice(0, 12);
  const reviews = Object.values(doc.notes)
    .flatMap((n) => n.reviews ?? [])
    .sort((a, b) => b.at - a.at)
    .slice(0, 5);
  for (const review of reviews) signals.push(review.ok ? 0.5 : -1);
  return signals.reduce((sum, x) => sum + x, 0) / Math.max(1, signals.length);
}
export function mergeGuest(existing: Workspace, incoming: Workspace) {
  const ids = new Set(existing.sessions.map((s) => s.id));
  const notes = { ...incoming.notes, ...existing.notes };
  const sessions = [
    ...existing.sessions,
    ...incoming.sessions.filter((s) => !ids.has(s.id)),
  ];
  const noteCount = Object.keys(notes).length;
  if (noteCount > MAX_NOTES)
    throw new MergeLimitError(
      `Cannot import guest data: combined notes (${noteCount}) exceed the ${MAX_NOTES}-note limit. Remove at least ${noteCount - MAX_NOTES} notes before importing.`,
    );
  if (sessions.length > MAX_SESSIONS)
    throw new MergeLimitError(
      `Cannot import guest data: combined sessions (${sessions.length}) exceed the ${MAX_SESSIONS}-session limit. Delete at least ${sessions.length - MAX_SESSIONS} older sessions before importing.`,
    );
  return workspace.parse({
    notes,
    sessions,
    settings: existing.settings ?? incoming.settings,
  });
}

export const MAX_EXCLUSION_BYTES = 48_000;
export const MAX_COMPLETED_EXCLUSIONS = 2500;
export const MAX_OPEN_EXCLUSIONS = 1800;
export const MAX_ATTEMPTED_EXCLUSIONS = 2500;
export const MAX_RECENT_EXPOSURE = 200;
export const MAX_FEEDBACK_TAGS = 40;
export const MAX_STUCK_ITEMS = 100;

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
      .record(z.string().min(1).max(80), z.int().min(0).max(500))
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
 * Pure Milestone 3 adapter that derives complete fail-closed exclusions and
 * bounded recommendation feedback signals from the existing V1 Workspace schema.
 *
 * Integration boundary (deferred to Milestone 5):
 * - Legacy Manual / Public AC completions preserve unknown assistance status
 *   (only explicit "Editorial" is treated as assisted; no independence ratio
 *   is inferred from legacy Manual/Public AC items).
 * - Legacy notes without review timestamps are never dated by `due`.
 * - Explicit `attempted_stuck` outcomes do not exist in V1 documents yet, so
 *   `stuckItems` defaults cleanly to `[]` until Milestone 5 persists them.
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

  for (const s of doc.sessions) {
    const isOpen = s.state === "Planned" || s.state === "Active";
    const sessionTime = s.ended ?? s.started ?? s.created;
    for (const item of s.items) {
      const pid = item.p.contestId + "/" + item.p.index;
      if (item.done) {
        completed.add(pid);
        attempted.add(pid);
      } else if (isOpen) {
        open.add(pid);
      }
      if (s.state !== "Planned" || item.done || item.feedback) {
        attempted.add(pid);
      }

      const itemTime = item.done ?? sessionTime;
      const ageDays = Math.floor(Math.max(0, (nowMs - itemTime) / 86_400_000));
      const existingExp = exposureById.get(pid);
      if (!existingExp || itemTime > existingExp.at) {
        exposureById.set(pid, {
          id: pid,
          ageDays,
          open: isOpen && !item.done,
          stuck: false,
          at: itemTime,
        });
      } else if (isOpen && !item.done) {
        existingExp.open = true;
      }

      // Preserve explicit Editorial / Hard / Right / Easy perception signals.
      let signal: number | null = null;
      if (item.method === "Editorial") signal = -0.85;
      else if (item.feedback === "Hard") signal = -0.6;
      else if (item.feedback === "Easy") signal = 0.85;
      else if (item.feedback === "Right") signal = 0;

      if (signal !== null) {
        sessionSignals.push({
          problemKey: pid,
          at: itemTime,
          score: signal,
          tags: item.p.tags,
        });
      }
    }
  }

  const reviewSignals: SignalEvent[] = [];
  const mistakeCounts: Record<string, number> = {};
  const thirtyDaysMs = 30 * 86_400_000;

  for (const [pid, n] of Object.entries(doc.notes)) {
    const reviews = n.reviews ?? [];
    if (n.stage > 0 || reviews.some((r) => r.ok)) {
      completed.add(pid);
      attempted.add(pid);
    } else if (n.assisted || reviews.length > 0 || n.note.trim().length > 0) {
      attempted.add(pid);
    }

    for (const r of reviews) {
      reviewSignals.push({
        problemKey: pid,
        at: r.at,
        score: r.ok ? 0.35 : -1.0,
        tags: n.p.tags,
      });
    }

    // Reviewed §5: never date legacy notes by `due`; only count mistakes with an
    // observed review timestamp inside the 30-day window.
    const latestReviewAt = reviews.reduce((max, r) => Math.max(max, r.at), 0);
    if (
      latestReviewAt > 0 &&
      nowMs - latestReviewAt <= thirtyDaysMs &&
      n.mistake &&
      n.mistake !== "Unclassified" &&
      n.mistake !== "Other"
    ) {
      mistakeCounts[n.mistake] = (mistakeCounts[n.mistake] ?? 0) + 1;
    }
  }

  const exclusions: PracticeExclusions = {
    completedIds: [...completed].sort(),
    openIds: [...open].sort(),
    attemptedIds: [...attempted].sort(),
  };
  assertExclusionBudget(exclusions);

  // Filter then apply §7 recency decay (21d half-life) and cap per-problem weight at 1.5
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

  const trimmedMistakes = Object.fromEntries(
    Object.entries(mistakeCounts)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 12),
  );

  return {
    exclusions,
    feedbackProfile: {
      global: Math.max(-1, Math.min(1, global)),
      globalSupport: globalDen,
      byTag,
      byTagSupport,
      mistakeCounts: trimmedMistakes,
      stuckItems: [],
      recentExposure,
    },
    legacyFeedback: computeFeedback(doc),
  };
}
