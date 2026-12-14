import type { FastifyInstance } from "fastify";
import { app, setWorkerEnabled } from "./api.ts";
import { config, sql } from "./db.ts";
import { createWorker } from "./worker.ts";

const enabled = process.env.DISABLE_WORKER !== "1";
setWorkerEnabled(enabled);
const worker = createWorker(() => api.log.error("Worker operation failed"));
const api: FastifyInstance = await app(
  true,
  undefined,
  config.TRUST_PROXY,
  enabled ? worker.wake : undefined,
);
await api.listen({ port: config.PORT, host: config.HOST });
if (enabled) worker.start();
async function stop() {
  await Promise.all([api.close(), worker.stop()]);
  await sql.end({ timeout: 5 });
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
