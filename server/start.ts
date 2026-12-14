import {
  app,
  beat,
  invalidateCatalogCache,
  setCooldown,
  setWorkerEnabled,
} from "./api.ts";
import { client, CooldownError, sleep } from "./cf.ts";
import { config, sql } from "./db.ts";
import {
  recover,
  catalog,
  runJob,
  getCooldownUntil,
  setCooldownUntil,
  nextCatalogDelay,
} from "./sync.ts";
const enabled = process.env.DISABLE_WORKER !== "1";
setWorkerEnabled(enabled);
const api = await app(true);
await api.listen({ port: config.PORT, host: config.HOST });
const ac = new AbortController();
let cooldownUntil = 0;
const cf = client(fetch, {
  signal: ac.signal,
  onCooldown: async (until) => {
    cooldownUntil = Math.max(cooldownUntil, until);
    setCooldown(cooldownUntil);
    await setCooldownUntil(cooldownUntil);
  },
});
async function worker() {
  let reset = true,
    check = 0,
    catalogFailures = 0;
  try {
    cooldownUntil = await getCooldownUntil();
    setCooldown(cooldownUntil);
    cf.setNext(Math.max(Date.now() + 2150, cooldownUntil));
    beat();
    await sleep(2150, ac.signal);
  } catch {
    if (ac.signal.aborted) return;
  }
  while (!ac.signal.aborted) {
    try {
      beat();
      if (reset) {
        await recover();
        cooldownUntil = Math.max(cooldownUntil, await getCooldownUntil());
        setCooldown(cooldownUntil);
        cf.setNext(cooldownUntil);
        reset = false;
      }
      if (Date.now() < cooldownUntil) {
        await sleep(Math.min(1000, cooldownUntil - Date.now()), ac.signal);
        continue;
      }
      if (cooldownUntil) {
        cooldownUntil = 0;
        setCooldown(0);
      }
      if (await runJob(cf, ac.signal)) continue;
      if (Date.now() > check) {
        try {
          await sql`delete from signins where expires<=now()`;
          await sql`delete from sessions where expires<=now()`;
          const [fresh] =
            await sql`select updated from catalog_sync where updated>now()-interval '24 hours'`;
          if (!fresh) {
            await catalog(cf);
            invalidateCatalogCache();
          }
          catalogFailures = 0;
          check = Date.now() + nextCatalogDelay(0);
        } catch (ce) {
          if (ce instanceof CooldownError || ac.signal.aborted) throw ce;
          catalogFailures++;
          check = Date.now() + nextCatalogDelay(catalogFailures);
          api.log.error("Catalog refresh failed");
        }
      }
    } catch (e) {
      if (ac.signal.aborted) break;
      if (e instanceof CooldownError) {
        cooldownUntil = Math.max(cooldownUntil, e.until);
        setCooldown(cooldownUntil);
        await setCooldownUntil(cooldownUntil).catch(() => {});
        continue;
      }
      reset = true;
      api.log.error("Worker operation failed");
      await sleep(5000, ac.signal).catch(() => {});
    }
    await sleep(1000, ac.signal).catch(() => {});
  }
}
const done = enabled ? worker() : Promise.resolve();
async function stop() {
  ac.abort();
  await api.close();
  await done;
  await sql.end();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
