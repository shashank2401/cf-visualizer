import { app, beat } from "./api.ts";
import { config, sql } from "./db.ts";
import { recover, catalog, runJob } from "./sync.ts";
import { setTimeout as sleep } from "node:timers/promises";
const api = await app(true);
await api.listen({ port: config.PORT, host: config.HOST });
let stopping = false;
async function worker() {
  await sleep(2150);
  let reset = true,
    check = 0;
  while (!stopping) {
    try {
      beat();
      if (reset) {
        await recover();
        reset = false;
      }
      if (await runJob()) continue;
      if (Date.now() > check) {
        check = Date.now() + 3600000;
        const [fresh] =
          await sql`select updated from catalog_sync where updated>now()-interval '24 hours'`;
        if (!fresh) await catalog();
      }
    } catch {
      reset = true;
      api.log.error("Worker operation failed");
      await sleep(5000);
    }
    await sleep(1000);
  }
}
const done = process.env.DISABLE_WORKER === "1" ? Promise.resolve() : worker();
async function stop() {
  stopping = true;
  await api.close();
  await done;
  await sql.end();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
