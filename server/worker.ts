import { beat, invalidateCatalogCache, setCooldown, setPhase } from "./api.ts";
import { client, CooldownError, RemoteError, sleep } from "./cf.ts";
import { workerSession } from "./db.ts";
import {
  catalog,
  getCooldownUntil,
  nextCatalogDelay,
  recover,
  runJob,
  setCooldownUntil,
} from "./sync.ts";

// A wake during the final empty query must trigger one more pass. Only a
// cooldown or bounded failure retry can arm a timer while the worker is parked.
export function scheduler(
  pass: () => Promise<number | undefined>,
  report: (attempt: number, error: unknown) => void,
) {
  let active: Promise<void> | undefined,
    pending = false,
    stopped = false,
    failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function wake() {
    if (stopped) return;
    pending = true;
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
        delay = await pass();
        failures = 0;
      } catch (error) {
        if (stopped) return;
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
      if (deadline > Date.now()) return deadline - Date.now();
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
        deadline = await getCooldownUntil(db);
        setCooldown(deadline);
        if (deadline > Date.now()) return deadline - Date.now();
        while (!signal.aborted) {
          stage = "queue";
          const [work] =
            await db`select exists(select 1 from profiles where state='queued') as queued`;
          if (!work.queued) break;
          requested = true;
          stage = "profile";
          // Leave a full spacing interval when ownership may have changed.
          await sleep(2150, signal);
          await runJob(cf, signal, db, (error) =>
            report({
              event:
                error instanceof RemoteError ? "upstream-failed" : "job-failed",
              stage,
            }),
          );
        }
        signal.throwIfAborted();
        if (requested && Date.now() >= check) {
          requested = false;
          stage = "maintenance";
          await db`delete from signins where expires<=now()`;
          await db`delete from sessions where expires<=now()`;
          const [fresh] =
            await db`select updated from catalog_sync where updated>now()-interval '24 hours'`;
          if (!fresh) {
            stage = "catalog";
            try {
              await sleep(2150, signal);
              await catalog(cf, db);
              invalidateCatalogCache();
              failures = 0;
            } catch (e) {
              if (e instanceof CooldownError || signal.aborted) {
                requested = true;
                throw e;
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
        return deadline - Date.now();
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
