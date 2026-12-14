import { z } from "zod";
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
  avatar: z
    .string()
    .optional()
    .transform((v) =>
      v && v.startsWith("https://userpic.codeforces.org/") ? v : undefined,
    ),
  country: z.string().optional(),
  city: z.string().optional(),
  organization: z.string().optional(),
});
export const problem = z.object({
  contestId: int.optional(),
  problemsetName: z.string().optional(),
  index: z.string(),
  name: z.string(),
  type: z.string().optional(),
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
const PROBLEM_ID_RE = /^(\d{1,5})\/([A-Za-z0-9]{1,10})$/;
export function problemId(p: Problem): string | null {
  if (
    p.contestId == null ||
    !Number.isInteger(p.contestId) ||
    p.contestId < 1 ||
    p.contestId >= 100000 ||
    !/^[A-Za-z0-9]{1,10}$/.test(p.index)
  )
    return null;
  return `${p.contestId}/${p.index}`;
}
export function parseProblemId(raw: string): [number, string] | null {
  const m = PROBLEM_ID_RE.exec(raw);
  if (!m) return null;
  const contestId = Number(m[1]);
  if (!Number.isInteger(contestId) || contestId < 1 || contestId >= 100000)
    return null;
  return [contestId, m[2]];
}
export function canonicalKeyFromId(raw: string): string | null {
  const parsed = parseProblemId(raw);
  return parsed ? JSON.stringify(parsed) : null;
}
export const INLINE_RETRY_CAP_MS = 15_000;
const MAX_DATE_MS = 8_640_000_000_000_000;
export function sleep(ms: number, signal?: AbortSignal) {
  if (ms <= 0) return Promise.resolve();
  if (signal?.aborted)
    return Promise.reject(
      signal.reason ?? new DOMException("Aborted", "AbortError"),
    );
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
export function parseRetryAfter(raw: string | null, now = Date.now()): number {
  const value = (raw ?? "").trim();
  if (!value) return 0;
  if (/^-?\d+(\.\d+)?$/.test(value)) {
    const seconds = Number(value);
    if (!Number.isFinite(seconds) || seconds <= 0) return 0;
    const delayMs = Math.ceil(seconds * 1000);
    if (!Number.isFinite(delayMs) || now + delayMs > MAX_DATE_MS) return 0;
    return delayMs;
  }
  const dateMs = Date.parse(value);
  if (!Number.isFinite(dateMs) || dateMs <= now || dateMs > MAX_DATE_MS)
    return 0;
  return Math.round(dateMs - now);
}
export class RemoteError extends Error {}
export class TransientUpstreamError extends Error {
  readonly status?: number;
  constructor(status?: number) {
    super("Codeforces temporarily unavailable. Retry later.");
    this.status = status;
  }
}
export class CooldownError extends Error {
  readonly until: number;
  constructor(until: number) {
    super("Codeforces rate limit active. Retrying after cooldown.");
    this.until = until;
  }
}
const envelope = z.discriminatedUnion("status", [
  z.object({ status: z.literal("OK"), result: z.unknown() }),
  z.object({ status: z.literal("FAILED"), comment: z.string() }),
]);
export type CFRequest = <T>(
  method: "user.info" | "user.status" | "user.rating" | "problemset.problems",
  params: Record<string, string>,
  schema: z.ZodType<T>,
) => Promise<T>;
export type CFClient = CFRequest & {
  setNext(untilMs: number): void;
  getNext(): number;
};
export function client(
  send = fetch,
  opts: {
    signal?: AbortSignal;
    onCooldown?: (until: number) => void | Promise<void>;
  } = {},
): CFClient {
  let tail = Promise.resolve(),
    next = 0;
  const pending = new Map<string, Promise<unknown>>();
  function schedule(url: string) {
    const run = tail.then(async () => {
      const wait = next - Date.now();
      if (wait > INLINE_RETRY_CAP_MS) throw new CooldownError(next);
      if (wait > 0) await sleep(wait, opts.signal);
      if (opts.signal?.aborted)
        throw opts.signal.reason ?? new DOMException("Aborted", "AbortError");
      next = Date.now() + 2150;
      const timeout = AbortSignal.timeout(20000);
      const signal = opts.signal
        ? AbortSignal.any([timeout, opts.signal])
        : timeout;
      let res: Response;
      try {
        res = await send(url, { signal, redirect: "error" });
      } catch {
        opts.signal?.throwIfAborted();
        throw new TransientUpstreamError();
      }
      if (!res.ok) {
        void res.body?.cancel().catch(() => {});
        if (res.status !== 429 && res.status < 500)
          throw new RemoteError(
            "Codeforces declined the request (" + res.status + ").",
          );
        const delayMs = parseRetryAfter(res.headers.get("retry-after"));
        if (delayMs > 0) {
          next = Math.max(next, Date.now() + delayMs);
          await opts.onCooldown?.(next);
          if (delayMs > INLINE_RETRY_CAP_MS) throw new CooldownError(next);
        }
        throw new TransientUpstreamError(res.status);
      }
      let payload: unknown;
      try {
        payload = await res.json();
      } catch {
        opts.signal?.throwIfAborted();
        throw new TransientUpstreamError();
      }
      const parsed = envelope.safeParse(payload);
      if (!parsed.success)
        throw new RemoteError("Unexpected Codeforces response.");
      const data = parsed.data;
      if (data.status === "FAILED") {
        if (/not found|invalid handle/i.test(data.comment))
          throw new RemoteError("Handle not found.");
        if (
          /limit|temporar|try again|internal error|unavailable/i.test(
            data.comment,
          )
        )
          throw new TransientUpstreamError();
        throw new RemoteError("Codeforces rejected this query.");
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
    // A refresh can issue info and status back-to-back between SQL writes.
    // Move slow retries to the durable queue before hitting the session timeout.
    const limit = Date.now() + 45_000;
    for (let i = 0; ; i++) {
      try {
        return await schedule(url);
      } catch (e) {
        if (
          !(e instanceof TransientUpstreamError) ||
          opts.signal?.aborted ||
          i >= 2
        )
          throw e;
        const delay = 2200 * 2 ** i + Math.random() * 400;
        if (Math.max(next, Date.now() + delay) + 20_000 > limit) throw e;
        await sleep(delay, opts.signal);
      }
    }
  }
  const request = function request<T>(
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
    return pending.get(url)!.then((data) => {
      const parsed = schema.safeParse(data);
      if (!parsed.success)
        throw new RemoteError("Unexpected Codeforces response.");
      return parsed.data;
    });
  } as CFClient;
  request.setNext = (untilMs: number) => {
    next = Math.max(next, untilMs);
  };
  request.getNext = () => next;
  return request;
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
  signal?: AbortSignal,
) {
  let first = previousHead;
  let from = start;
  let prevIds = new Set<number>();
  let backsteps = 0;
  for (let page = 0; page < 10; page++) {
    if (signal?.aborted)
      throw signal.reason ?? new DOMException("Aborted", "AbortError");
    const rows = await get(from);
    if (!page && start === 1) first = rows[0]?.id;
    const end = rows.length < size;
    const next = from + size - 50;
    let hitStop = rows.some((r) => r.id === stopAt);
    if (
      page > 0 &&
      prevIds.size > 0 &&
      rows.length > 0 &&
      !rows.some((r) => prevIds.has(r.id))
    ) {
      let backFrom = Math.max(1, from - (size - 50));
      while (backsteps < 3) {
        if (signal?.aborted)
          throw signal.reason ?? new DOMException("Aborted", "AbortError");
        backsteps++;
        const bridge = await get(backFrom);
        await save(bridge, from);
        if (bridge.some((r) => r.id === stopAt)) hitStop = true;
        if (
          !bridge.length ||
          backFrom === 1 ||
          bridge.some((r) => prevIds.has(r.id))
        )
          break;
        backFrom = Math.max(1, backFrom - (size - 50));
      }
    }
    // Repeat the terminal page if head verification or ratings fail.
    await save(rows, end || hitStop ? from : next);
    prevIds = new Set(rows.map((r) => r.id));
    if (end || hitStop) {
      if (start > 1 || page > 0) {
        if (signal?.aborted)
          throw signal.reason ?? new DOMException("Aborted", "AbortError");
        const head = await get(1);
        const moved = first !== undefined && !head.some((r) => r.id === first);
        await save(head, moved ? 1 : from);
        if (moved) return 1;
      }
      return 0;
    }
    from = next;
  }
  return from;
}
