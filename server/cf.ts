import { z } from "zod";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export const handle = z
  .string()
  .regex(/^[a-zA-Z0-9_.-]{1,24}$/)
  .refine((h) => /[a-z0-9]/i.test(h))
  .transform((h) => h.toLowerCase());
const int = z.int();
export const profile = z.object({
  handle: z.string(),
  rating: int.optional(),
  maxRating: int.optional(),
  rank: z.string().optional(),
  maxRank: z.string().optional(),
  avatar: z.string().optional(),
  country: z.string().optional(),
  city: z.string().optional(),
  organization: z.string().optional(),
});
export const problem = z.object({
  contestId: int.optional(),
  problemsetName: z.string().optional(),
  index: z.string(),
  name: z.string(),
  rating: int.optional(),
  tags: z.array(z.string()),
});
export const submission = z.object({
  id: int,
  creationTimeSeconds: int,
  relativeTimeSeconds: int.optional(),
  problem,
  author: z.object({ participantType: z.string() }),
  programmingLanguage: z.string(),
  verdict: z.string().optional(),
});
export const rating = z.object({
  contestId: int,
  contestName: z.string(),
  rank: int,
  oldRating: int,
  newRating: int,
  ratingUpdateTimeSeconds: int,
});
export type Problem = z.infer<typeof problem>;
export type Sub = z.infer<typeof submission>;
export type Info = z.infer<typeof profile>;
export type Rating = z.infer<typeof rating>;
export function key(p: Problem) {
  return JSON.stringify(
    p.contestId == null
      ? [p.problemsetName ?? "", p.index, p.name]
      : [p.contestId, p.index],
  );
}
export class RemoteError extends Error {}
const envelope = z.discriminatedUnion("status", [
  z.object({ status: z.literal("OK"), result: z.unknown() }),
  z.object({ status: z.literal("FAILED"), comment: z.string() }),
]);
export function client(send = fetch) {
  let tail = Promise.resolve(),
    next = 0;
  const pending = new Map<string, Promise<unknown>>();
  function schedule(url: string) {
    const run = tail.then(async () => {
      if (next > Date.now()) await sleep(next - Date.now());
      next = Date.now() + 2150;
      const res = await send(url, {
        signal: AbortSignal.timeout(20000),
        redirect: "error",
      });
      if (res.status === 429 || res.status >= 500) {
        const raw = res.headers.get("retry-after");
        const retry =
          Number(raw) || (raw ? (Date.parse(raw) - Date.now()) / 1000 : 0);
        if (retry > 0) next = Math.max(next, Date.now() + retry * 1000);
        throw Error("busy");
      }
      if (!res.ok)
        throw new RemoteError(
          "Codeforces declined the request (" + res.status + ").",
        );
      const data = envelope.parse(await res.json());
      if (data.status === "FAILED") {
        if (/limit|temporar|try again|internal error/i.test(data.comment))
          throw Error("busy");
        throw new RemoteError(
          /not found|invalid handle/i.test(data.comment)
            ? "Handle not found."
            : "Codeforces rejected this query.",
        );
      }
      return data.result;
    });
    tail = run.then(
      () => {},
      () => {},
    );
    return run;
  }
  async function retry(url: string) {
    for (let i = 0; ; i++) {
      try {
        return await schedule(url);
      } catch (e) {
        if (e instanceof RemoteError) throw e;
        if (i >= 2)
          throw new RemoteError(
            "Codeforces temporarily unavailable. Retry later.",
          );
        await sleep(2200 * 2 ** i + Math.random() * 400);
      }
    }
  }
  return function request<T>(
    method: "user.info" | "user.status" | "user.rating" | "problemset.problems",
    params: Record<string, string>,
    schema: z.ZodType<T>,
  ) {
    const url =
      "https://codeforces.com/api/" +
      method +
      "?" +
      new URLSearchParams(params);
    if (!pending.has(url))
      pending.set(
        url,
        retry(url).finally(() => pending.delete(url)),
      );
    return pending.get(url)!.then((data) => schema.parse(data));
  };
}
export const request = client();
export const size = 500;
// Resume with overlap and refresh the head if offsets moved.
export async function pages(
  start: number,
  get: (from: number) => Promise<Sub[]>,
  save: (batch: Sub[], next: number) => Promise<void>,
  stopAt?: number,
  previousHead?: number,
) {
  let first = previousHead;
  let from = start;
  for (let page = 0; page < 10; page++) {
    const rows = await get(from);
    if (!page && start === 1) first = rows[0]?.id;
    const end = rows.length < size;
    const next = from + size - 50;
    await save(rows, next);
    if (end || rows.some((r) => r.id === stopAt)) {
      if (start > 1 || page > 0) {
        const head = await get(1);
        await save(head, next);
        if (first !== undefined && !head.some((r) => r.id === first)) return 1;
      }
      return 0;
    }
    from = next;
  }
  return from;
}
