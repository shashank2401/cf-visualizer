// A subprocess intentionally terminates itself inside a test-only transaction.
import { sql } from "../server/db.ts";
import { persist } from "../server/sync.ts";
const h = process.argv[2];
if (!process.env.VITEST || !h) throw Error();
await sql`update profiles set state='syncing' where handle=${h}`;
const batch = Array.from({ length: 500 }, (_, i) => ({
  id: i + 1,
  creationTimeSeconds: i + 1,
  problem: { name: h, index: "Z", tags: [] },
  author: { participantType: "PRACTICE" },
  programmingLanguage: "C",
  verdict: "TESTING",
}));
await persist(h, batch, 451);
await sql.begin(async (tx) => {
  await tx`update profiles set cursor_page=901 where handle=${h}`;
  process.kill(process.pid, "SIGKILL");
});
