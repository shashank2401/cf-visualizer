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
