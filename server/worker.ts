import { beat, invalidateCatalogCache, setCooldown, setPhase } from "./api.ts";
import {
  client,
  CooldownError,
  RemoteError,
  TransientUpstreamError,
  sleep,
} from "./cf.ts";
import { workerSession } from "./db.ts";
import {
  catalog,
  getCooldownUntil,
  nextCatalogDelay,
  recover,
  runJob,
  setCooldownUntil,
} from "./sync.ts";

// New demand can preempt a profile wait, never a shared cooldown or DB retry.
type ProfileWait = { retryAt: number };
export function scheduler(
  pass: () => Promise<number | ProfileWait | undefined>,
  report: (attempt: number, error: unknown) => void,
) {
  let active: Promise<void> | undefined,
    pending = false,
    stopped = false,
    failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let interruptible = false;
  function wake() {
    if (stopped) return;
    pending = true;
    if (timer && interruptible) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (active || timer) return;
    active = drain().finally(() => {
      active = undefined;
      if (pending && !timer) wake();
    });
  }
  async function drain() {
    while (pending && !stopped) {
      pending = false;
      let delay: number | undefined;
      try {
        const result = await pass();
        failures = 0;
        interruptible = typeof result === "object";
        if (typeof result === "object") {
          // A commit may have arrived between the last query and db.end().
          if (pending) continue;
          delay = result.retryAt - Date.now();
        } else delay = result;
      } catch (error) {
        if (stopped) return;
        interruptible = false;
        report(++failures, error);
        if (failures <= 3) delay = 5000 * failures;
      }
      if (delay != null && !stopped) {
        if (delay <= 0) pending = true;
        else {
          timer = setTimeout(
            () => {
              timer = undefined;
              wake();
            },
            Math.min(delay, 2_147_000_000),
          );
          return;
        }
      }
    }
  }
  return {
    wake,
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await active;
    },
  };
}

type Diagnostic = {
  event:
    | "job-failed"
    | "job-retry"
    | "retry-exhausted"
    | "upstream-failed"
    | "lock-busy"
    | "session-lost"
    | "pass-failed"
    | "catalog-failed"
    | "cooldown"
    | "upstream-http";
  stage: string;
  attempt?: number;
  status?: number;
  until?: number;
  sqlState?: string;
};
export function createWorker(
  report: (event: Diagnostic) => void,
  send = fetch,
) {
  const ac = new AbortController();
  let check = 0,
    failures = 0,
    requested = false,
    deadline = 0;
  let stage = "startup",
    blocked = 0,
    disconnected = false;

  const runner = scheduler(
    async () => {
      const loss = new AbortController();
      const signal = AbortSignal.any([ac.signal, loss.signal]);
      disconnected = false;
      let closing = false;
      const db = workerSession(() => {
        if (closing) return;
        disconnected = true;
        loss.abort();
      });
      const cf = client(
        async (url, init) => {
          beat();
          const res = await send(url, init);
          if (!res.ok)
            report({ event: "upstream-http", stage, status: res.status });
          return res;
        },
        {
          signal,
          onCooldown: async (until) => {
            deadline = Math.max(deadline, until);
            setCooldown(deadline);
            report({ event: "cooldown", stage, until: deadline });
            await setCooldownUntil(deadline, db);
          },
        },
      );
      setPhase("running");
      beat();
      stage = "lock";
      try {
        // A disconnected or frozen owner cannot retain a session lock indefinitely.
        // The longest idle stretch between job writes is bounded by CF request retries.
        await db`set idle_session_timeout = '120s'`;
        const [row] = await db`select pg_try_advisory_lock(74362) as acquired`;
        if (!row.acquired) {
          const [work] =
            await db`select exists(select 1 from profiles where state in ('queued','syncing')) as pending`;
          if (!work.pending) {
            setPhase("idle");
            return;
          }
          if (!blocked) report({ event: "lock-busy", stage });
          // Retry beyond the server-side idle deadline, then park until demand.
          if (++blocked > 26) {
            setPhase("stalled");
            blocked = 0;
            return;
          }
          setPhase("waiting-lock");
          return 5000;
        }
        blocked = 0;
        stage = "recover";
        await recover(db);
        deadline = Math.max(deadline, await getCooldownUntil(db));
        setCooldown(deadline);
        if (deadline > Date.now()) throw new CooldownError(deadline);
        while (!signal.aborted) {
          stage = "queue";
          const [work] =
            await db`select ceil(extract(epoch from next_retry_at-now())*1000)::int as wait_ms
            from profiles where state='queued'
            order by coalesce(next_retry_at,requested),requested,handle limit 1`;
          if (!work) break;
          requested = true;
          if (work.wait_ms > 0) {
            setPhase("backoff");
            return { retryAt: Date.now() + work.wait_ms };
          }
          stage = "profile";
          // Leave a full spacing interval when ownership may have changed.
          await sleep(2150, signal);
          await runJob(cf, signal, db, (error, retry) =>
            report({
              event: retry
                ? "job-retry"
                : error instanceof TransientUpstreamError ||
                    error instanceof CooldownError
                  ? "retry-exhausted"
                  : error instanceof RemoteError
                    ? "upstream-failed"
                    : "job-failed",
              stage,
              ...retry,
            }),
          );
        }
        signal.throwIfAborted();
        if (requested && Date.now() >= check) {
          requested = false;
          stage = "maintenance";
          await db`delete from refresh_rows r using profiles p where p.handle=r.handle and p.state in ('complete','failed')`;
          await db`delete from signins where expires<=now()`;
          await db`delete from sessions where expires<=now()`;
          const [fresh] = await db`
            select updated from catalog_sync
            where updated>now()-interval '24 hours'
              and not exists (
                select 1 from problems
                where catalog = true
                  and (data->>'type') is null
                  and (data->>'rating') is not null
                limit 1
              )`;
          if (!fresh) {
            stage = "catalog";
            try {
              await sleep(2150, signal);
              await catalog(cf, db);
              invalidateCatalogCache();
              failures = 0;
            } catch (e) {
              if (signal.aborted) throw e;
              // A failing catalog must not schedule itself indefinitely.
              if (e instanceof CooldownError) {
                const pause = Math.max(
                  deadline,
                  await getCooldownUntil(db),
                  e.until,
                );
                await setCooldownUntil(pause, db);
                check = Date.now() + nextCatalogDelay(++failures);
                throw new CooldownError(pause);
              }
              if (
                e instanceof TransientUpstreamError &&
                (e.status === 429 || e.status === 503)
              ) {
                // RV-14: Apply the same monotone persisted 10s minimum shared cooldown
                // as profile retries, preserving any longer upstream deadline and
                // parking without holding the DB connection.
                const pause = Math.max(
                  deadline,
                  await getCooldownUntil(db),
                  Date.now() + 10_000,
                );
                await setCooldownUntil(pause, db);
                report({
                  event: "cooldown",
                  stage,
                  status: e.status,
                  until: pause,
                });
                report({
                  event: "catalog-failed",
                  stage,
                  status: e.status,
                  attempt: ++failures,
                });
                check = Date.now() + nextCatalogDelay(failures);
                throw new CooldownError(pause);
              }
              report({ event: "catalog-failed", stage, attempt: ++failures });
            }
          } else failures = 0;
          check = Date.now() + nextCatalogDelay(failures);
        }
        signal.throwIfAborted();
        setPhase("idle");
      } catch (e) {
        if (!(e instanceof CooldownError)) throw e;
        deadline = Math.max(deadline, e.until);
        setCooldown(deadline);
        const [work] =
          await db`select exists(select 1 from profiles where state='queued') as pending`;
        if (work.pending) return deadline - Date.now();
        setPhase("idle");
      } finally {
        closing = true;
        // Ending the physical session releases the lock even on an exception.
        await db.end({ timeout: 1 });
      }
    },
    (attempt, error) => {
      setPhase(attempt <= 3 ? "retrying" : "stalled");
      const code =
        error instanceof Error && "code" in error ? String(error.code) : "";
      report({
        event: disconnected ? "session-lost" : "pass-failed",
        stage,
        attempt,
        sqlState: /^[0-9A-Z]{5}$/.test(code) ? code : undefined,
      });
    },
  );
  return {
    start: runner.wake,
    wake() {
      requested = true;
      runner.wake();
    },
    async stop() {
      ac.abort();
      await runner.stop();
    },
  };
}
