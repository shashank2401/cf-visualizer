import { it, expect } from "vitest";
import { app } from "../server/api.ts";
import { sql } from "../server/db.ts";
import { recover, persist, runJob } from "../server/sync.ts";
import { randomUUID } from "node:crypto";
import { client, type Sub } from "../server/cf.ts";
it("queues once, resumes, persists rejudges and compares unrated profiles", async () => {
  await sql`create schema if not exists cf_test`;
  await sql.file("server/schema.sql");
  const api = await app();
  const h = randomUUID().slice(0, 12);
  const p = { index: "Z", name: h, tags: [] };
  const s: Sub = {
    id: 1,
    creationTimeSeconds: 1,
    problem: p,
    author: { participantType: "PRACTICE" },
    programmingLanguage: "C",
    verdict: "TESTING",
  };
  const post = () => api.inject({ method: "POST", url: "/api/" + h + "/sync" });
  try {
    expect(
      (await Promise.all([post(), post()])).map((r) => r.statusCode),
    ).toEqual([202, 202]);
    expect(
      await sql`select handle from profiles where handle=${h}`,
    ).toHaveLength(1);
    await sql`update profiles set state='syncing' where handle=${h}`;
    await persist(h, [s], 1);
    await recover();
    const mock = client(async (url) =>
      Response.json({
        status: "OK",
        result: String(url).includes("user.info")
          ? [{ handle: h }]
          : String(url).includes("user.status")
            ? [{ ...s, verdict: "OK" }]
            : [],
      }),
    );
    await runJob(mock);
    const r = await api.inject("/api/" + h + "/compare/empty");
    expect(r.json()[0].stats).toMatchObject({ total: 1, solved: 1 });
    expect(r.json()[1].stats.total).toBe(0);
    expect(
      (await api.inject("/api/" + h + "/submissions?q=ok")).json().rows,
    ).toHaveLength(1);
  } finally {
    await sql`delete from profiles where handle=${h}`;
    await sql`delete from problems where data->>'name'=${h}`;
    await api.close();
    await sql.end();
  }
}, 15000);
it("hides tiny cohorts and averages over all members including zero exposure", async () => {
  const { summarize } = await import("../server/peers.ts");
  const { analyze } = await import("../server/analytics.ts");
  const a = analyze([]);
  expect(summarize([a, a]).means).toBeNull();
  expect(
    summarize([a, a, { ...a, tags: { implementation: 9 } }]).means?.tags
      .implementation,
  ).toBe(3);
});
