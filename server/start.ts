import { app, beat, setCooldown } from "./api.ts";
import { client, CooldownError, sleep } from "./cf.ts";
import { config, sql } from "./db.ts";
import {
  recover,
  catalog,
  runJob,
  getCooldownUntil,
  setCooldownUntil,
} from "./sync.ts";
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
    check = 0;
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
        check = Date.now() + 3600000;
        const [fresh] =
          await sql`select updated from catalog_sync where updated>now()-interval '24 hours'`;
        if (!fresh) await catalog(cf);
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
const done = process.env.DISABLE_WORKER === "1" ? Promise.resolve() : worker();
async function stop() {
  ac.abort();
  await api.close();
  await done;
  await sql.end();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
