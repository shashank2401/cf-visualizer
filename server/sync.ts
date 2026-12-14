import { z } from "zod";
import { sql } from "./db.ts";
import {
  CooldownError,
  key,
  pages,
  request,
  problem,
  profile,
  rating,
  submission,
  RemoteError,
  TransientUpstreamError,
  type CFRequest,
  type Sub,
  type Problem,
} from "./cf.ts";

const retryDelays = [15, 45, 120, 300];
export const MAX_QUEUED_GLOBAL = 24;
export const MAX_QUEUED_PER_CLIENT = 3;
export function nextCatalogDelay(failures: number): number {
  if (failures <= 0) return 3_600_000;
  return Math.min(15 * 60_000, 30_000 * 2 ** (failures - 1));
}
export async function getCooldownUntil(db = sql): Promise<number> {
  const [row] =
    await db`select extract(epoch from cooldown_until)::float8 ms from upstream_state where singleton and cooldown_until>now()`;
  return row ? Math.ceil(row.ms * 1000) : 0;
}
export async function setCooldownUntil(untilMs: number, db = sql) {
  const until = new Date(untilMs);
  await db`insert into upstream_state(singleton,cooldown_until,updated) values(true,${until},now())
    on conflict(singleton) do update set cooldown_until=greatest(upstream_state.cooldown_until,excluded.cooldown_until),updated=now()`;
}
export type EnqueueOutcome =
  | { ok: true; delayed: boolean }
  | { ok: false; reason: "queue_full" | "client_limit" };
export async function enqueueResult(
  h: string,
  force = false,
  requester?: string,
): Promise<EnqueueOutcome> {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(74361)`;
    const [row] =
      await tx`select state,next_retry_at,updated>now()-interval '15 minutes' fresh,requested>now()-interval '1 minute' recent from profiles where handle=${h}`;
    if (
      row &&
      (["queued", "syncing"].includes(row.state) ||
        row.recent ||
        (!force && (row.fresh || row.state === "failed")))
    )
      return { ok: true as const, delayed: !!row.next_retry_at };
    const [q] =
      await tx`select count(*)::int n from profiles where state='queued'`;
    if (q.n >= MAX_QUEUED_GLOBAL)
      return { ok: false as const, reason: "queue_full" as const };
    if (requester) {
      const [mine] =
        await tx`select count(*)::int n from profiles where state in ('queued','syncing') and queued_by=${requester}`;
      if (mine.n >= MAX_QUEUED_PER_CLIENT)
        return { ok: false as const, reason: "client_limit" as const };
    }
    await tx`insert into profiles(handle,state,queued_by) values(${h},'queued',${requester ?? null}) on conflict(handle) do update set state='queued',requested=now(),error=null,retry_count=0,next_retry_at=null,queued_by=${requester ?? null}`;
    return { ok: true as const, delayed: false };
  });
}
export async function enqueue(
  h: string,
  force = false,
  requester?: string,
): Promise<boolean> {
  return (await enqueueResult(h, force, requester)).ok;
}
function problems(list: Problem[]) {
  return [
    ...new Map(list.map((p) => [key(p), { key: key(p), data: p }])).values(),
  ];
}
export async function persist(
  h: string,
  batch: Sub[],
  next: number,
  stage = false,
  db = sql,
) {
  const rows = [...new Map(batch.map((s) => [s.id, s])).values()];
  await db.begin(async (tx) => {
    const table = tx(stage ? "refresh_rows" : "submissions");
    if (rows.length) {
      await tx`insert into problems ${tx(problems(rows.map((s) => s.problem)), "key", "data")} on conflict(key) do update set data=excluded.data where not problems.catalog`;
      await tx`insert into ${table} ${tx(
        rows.map((s) => ({
          handle: h,
          id: s.id,
          problem: key(s.problem),
          sent: new Date(s.creationTimeSeconds * 1000),
          data: s,
        })),
        "handle",
        "id",
        "problem",
        "sent",
        "data",
      )} on conflict(handle,id) do update set data=excluded.data,problem=excluded.problem`;
    }
    await tx`update profiles set progress=case when updated is null then (select count(*) from submissions where handle=${h}) else progress end,cursor_page=${next} where handle=${h}`;
  });
}
export async function computePeerStats(
  h: string,
  tx: typeof sql = sql,
): Promise<{ solved: number; tags: Record<string, number> }> {
  const [row] = await tx`
    with solved as (
      select distinct on (problem) data->'problem'->'tags' tags
      from submissions
      where handle=${h} and data->>'verdict'='OK'
      order by problem, sent asc, id asc
    ),
    tag_counts as (
      select tag, count(*)::int n
      from solved, jsonb_array_elements_text(coalesce(tags, '[]'::jsonb)) tag
      group by tag
    )
    select (select count(*)::int from solved) solved,
           coalesce((select jsonb_object_agg(tag, n) from tag_counts), '{}'::jsonb) tags`;
  return {
    solved: Number(row?.solved ?? 0),
    tags: (row?.tags as Record<string, number>) ?? {},
  };
}
export async function runJob(
  fetchCF: CFRequest = request,
  signal?: AbortSignal,
  db = sql,
  report?: (error: unknown, retry?: { attempt: number; until: number }) => void,
) {
  if (signal?.aborted) return false;
  const [job] =
    await db`update profiles set state='syncing',next_retry_at=null where handle=(
      select handle from profiles where state='queued'
      and (next_retry_at is null or next_retry_at<=now())
      and not exists(select 1 from upstream_state where cooldown_until>now())
      order by coalesce(next_retry_at,requested),requested,handle limit 1 for update skip locked
    ) returning *,reconciled>now()-interval '7 days' incremental`;
  if (!job) return false;
  const h = job.handle as string;
  try {
    const [info] = await fetchCF(
      "user.info",
      { handles: h },
      profile.array().min(1),
    );
    if (info.handle.toLowerCase() !== h)
      throw new RemoteError("Handle changed. Search the current handle.");
    if (!job.updated)
      await db`update profiles set info=${db.json(info)} where handle=${h}`;
    const [anchor] =
      job.incremental && job.cursor_page === 1
        ? await db`select id from submissions where handle=${h} order by sent desc,id desc offset 99 limit 1`
        : [];
    const [prior] =
      job.cursor_page > 1
        ? await db`select id from ${db(job.updated ? "refresh_rows" : "submissions")} where handle=${h} order by sent desc,id desc limit 1`
        : [];
    const cursor = await pages(
      job.cursor_page,
      (from) =>
        fetchCF(
          "user.status",
          { handle: h, from: String(from), count: "500" },
          submission.array(),
        ),
      (batch, next) => persist(h, batch, next, !!job.updated, db),
      anchor ? Number(anchor.id) : undefined,
      prior ? Number(prior.id) : undefined,
      signal,
    );
    if (cursor)
      await db`update profiles set state='queued',requested=now(),cursor_page=${cursor} where handle=${h}`;
    else {
      const changes = await fetchCF(
        "user.rating",
        { handle: h },
        rating.array(),
      );
      await db.begin(async (tx) => {
        if (job.updated) {
          await tx`insert into submissions(handle,id,problem,sent,data) select handle,id,problem,sent,data from refresh_rows where handle=${h} on conflict(handle,id) do update set data=excluded.data,sent=excluded.sent,problem=excluded.problem`;
          await tx`delete from refresh_rows where handle=${h}`;
        }
        await tx`delete from ratings where handle=${h}`;
        if (changes.length) {
          await tx`insert into contests ${tx(
            changes.map((c) => ({ id: c.contestId, name: c.contestName })),
            "id",
            "name",
          )} on conflict(id) do update set name=excluded.name`;
          await tx`insert into ratings ${tx(
            changes.map((c) => ({
              handle: h,
              contest: c.contestId,
              changed: new Date(c.ratingUpdateTimeSeconds * 1000),
              data: c,
            })),
            "handle",
            "contest",
            "changed",
            "data",
          )}`;
        }
        const peerStats = await computePeerStats(
          h,
          tx as unknown as typeof sql,
        );
        await tx`update profiles set info=${tx.json(info)},peer_stats=${tx.json(peerStats)},queued_by=null,progress=(select count(*) from submissions where handle=${h}),state='complete',retry_count=0,next_retry_at=null,error=null,updated=now(),cursor_page=1,reconciled=case when ${!!anchor} then reconciled else now() end where handle=${h}`;
      });
    }
  } catch (e) {
    // Never attempt a write from a lost owner. Recovery under the next
    // advisory lock requeues syncing rows, including their consumed budget.
    if (signal?.aborted || (e instanceof Error && "code" in e)) throw e;
    const transient =
      e instanceof TransientUpstreamError || e instanceof CooldownError;
    const pause =
      e instanceof CooldownError
        ? e.until
        : e instanceof TransientUpstreamError &&
            (e.status === 429 || e.status === 503)
          ? Date.now() + 10_000
          : 0;
    if (pause) await setCooldownUntil(pause, db);
    const delay = retryDelays[job.retry_count];
    if (transient && delay !== undefined) {
      const [row] = await db`update profiles set state='queued',
        retry_count=retry_count+1,next_retry_at=now()+${delay}*interval '1 second'
        where handle=${h} returning retry_count,next_retry_at`;
      report?.(e, {
        attempt: row.retry_count,
        until: row.next_retry_at.getTime(),
      });
    } else {
      const message = transient
        ? "Automatic retries exhausted. Retry sync to try again."
        : e instanceof RemoteError
          ? e.message
          : "Unable to synchronize this profile.";
      await db.begin(async (tx) => {
        await tx`delete from refresh_rows where handle=${h}`;
        await tx`update profiles set cursor_page=case when updated is null then cursor_page else 1 end,
          queued_by=null,state='failed',next_retry_at=null,error=${message} where handle=${h}`;
      });
      report?.(e);
    }
    if (pause) throw new CooldownError(pause);
  }
  return true;
}
export async function catalog(fetchCF: CFRequest = request, db = sql) {
  const { problems: list } = await fetchCF(
    "problemset.problems",
    {},
    z.object({ problems: problem.array().min(1) }),
  );
  await db.begin(async (tx) => {
    await tx`update problems set catalog=false where catalog`;
    for (let i = 0; i < list.length; i += 2000) {
      await tx`insert into problems ${tx(
        problems(list.slice(i, i + 2000)).map((p) => ({ ...p, catalog: true })),
        "key",
        "data",
        "catalog",
      )} on conflict(key) do update set data=excluded.data,catalog=true`;
    }
    await tx`insert into catalog_sync values(true,now()) on conflict(singleton) do update set updated=now()`;
  });
}
export async function recover(db = sql) {
  await db`update profiles set state='queued' where state='syncing'`;
}
