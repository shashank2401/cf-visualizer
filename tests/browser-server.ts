// Loopback-only Playwright fixture. Never loaded by the application entry point.
import { app } from "../server/api.ts";
import { testProvider } from "./provider.ts";
import { sql } from "../server/db.ts";
if (
  process.env.VITEST !== "1" ||
  process.env.NODE_ENV !== "test" ||
  process.env.APP_ORIGIN !== "http://127.0.0.1:3187"
)
  throw Error("Test environment required");
await sql`create schema if not exists cf_test`;
for (const file of [
  "schema",
  "002-private",
  "003-sync",
  "004-reliability",
  "005-reliability-perf",
  "006-hardening",
  "007-sync-retry",
  "008-training-identity",
])
  await sql.file("server/" + file + ".sql");
const { config, authorize } = await testProvider();
const api = await app(true, config);
api.get("/fixture/:subject", async (req, reply) => {
  const subject = (req.params as { subject: string }).subject;
  const auth = await api.inject("/api/auth/google");
  const flow = auth.cookies.find((c) => c.name === "flow")!.value;
  return reply
    .header("set-cookie", "flow=" + flow + "; Path=/; HttpOnly; SameSite=Lax")
    .redirect(authorize(String(auth.headers.location), subject));
});
api.post("/fixture/v2-writes/:mode", async (req) => {
  const mode = (req.params as { mode: string }).mode;
  if (mode === "0" || mode === "1") process.env.WORKSPACE_V2_WRITES = mode;
  else if (mode === "unset") delete process.env.WORKSPACE_V2_WRITES;
  else throw Error("Unsupported fixture mode");
  return { ok: true, mode };
});
await api.listen({ host: "127.0.0.1", port: 3187 });
