import { beat, invalidateCatalogCache, setCooldown, setIdle } from "./api.ts";
import { client, CooldownError, sleep } from "./cf.ts";
import { sql } from "./db.ts";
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
  report: () => void,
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
      } catch {
        if (stopped) return;
        report();
        if (++failures <= 3) delay = 5000 * failures;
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

export function createWorker(report: () => void, send = fetch) {
  const ac = new AbortController();
  let check = 0,
    failures = 0,
    requested = false,
    deadline = 0;
  const cf = client(send, {
    signal: ac.signal,
    onCooldown: async (until) => {
      deadline = Math.max(deadline, until);
      setCooldown(deadline);
      await setCooldownUntil(deadline);
    },
  });
  const runner = scheduler(async () => {
    if (deadline > Date.now()) return deadline - Date.now();
    setIdle(false);
    beat();
    // A direct Postgres session also fences brief old/new process overlap
    // during a deploy. Never use a transaction-mode pooler here.
    const lock = await sql.reserve();
    let held = false;
    try {
      const [row] = await lock`select pg_try_advisory_lock(74362) as acquired`;
      held = row.acquired;
      if (!held) return 5000;
      await recover();
      deadline = await getCooldownUntil();
      setCooldown(deadline);
      if (deadline > Date.now()) return deadline - Date.now();
      const [work] =
        await lock`select exists(select 1 from profiles where state='queued') as queued`;
      if (work.queued) {
        requested = true;
        // Leave a full spacing interval when ownership may have changed.
        await sleep(2150, ac.signal);
        await runJob(cf, ac.signal);
        return 0;
      }
      if (requested && Date.now() >= check && !ac.signal.aborted) {
        requested = false;
        await lock`delete from signins where expires<=now()`;
        await lock`delete from sessions where expires<=now()`;
        const [fresh] =
          await lock`select updated from catalog_sync where updated>now()-interval '24 hours'`;
        try {
          if (!fresh) {
            await sleep(2150, ac.signal);
            await catalog(cf);
            invalidateCatalogCache();
          }
          failures = 0;
        } catch (e) {
          if (e instanceof CooldownError) {
            requested = true;
            throw e;
          }
          if (!ac.signal.aborted) {
            failures++;
            report();
          }
        }
        check = Date.now() + nextCatalogDelay(failures);
      }
      return undefined;
    } catch (e) {
      if (!(e instanceof CooldownError)) throw e;
      deadline = Math.max(deadline, e.until);
      setCooldown(deadline);
      return deadline - Date.now();
    } finally {
      try {
        if (held) await lock`select pg_advisory_unlock(74362)`;
      } finally {
        lock.release();
        setIdle(true);
      }
    }
  }, report);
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
