import { spawnSync } from "node:child_process";
import { it, expect } from "vitest";
import { app } from "../server/api.ts";
import { sql } from "../server/db.ts";
import { recover, persist, runJob } from "../server/sync.ts";
import { randomUUID } from "node:crypto";
import { client, type Sub } from "../server/cf.ts";
it("queues once, resumes, persists rejudges and compares unrated profiles", async () => {
  await sql`create schema if not exists cf_test`;
  await sql.file("server/schema.sql");
  await sql.file("server/003-sync.sql");
  await sql.file("server/004-reliability.sql");
  await sql.file("server/005-reliability-perf.sql");
  await sql.file("server/007-sync-retry.sql");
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
    const child = spawnSync(process.execPath, ["tests/interrupt.ts", h], {
      timeout: 8000,
    });
    expect(child.signal, child.stderr?.toString()).toBe("SIGKILL");
    expect(
      (
        await sql`select progress,cursor_page from profiles where handle=${h}`
      )[0],
    ).toMatchObject({ progress: 500, cursor_page: 451 });
    await persist(h, [s, s], 451);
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
    const r = await api.inject(
      "/api/" + h + "/compare/empty?zone=Asia%2FKolkata",
    );
    expect(
      r.json().map((d: { stats: { zone: string } }) => d.stats.zone),
    ).toEqual(["Asia/Kolkata", "Asia/Kolkata"]);
    expect(r.json()[0].stats).toMatchObject({ total: 500, solved: 1 });
    await sql`update profiles set state='queued' where handle=${h}`;
    await persist(h, [{ ...s, verdict: "WRONG_ANSWER" }], 451, true);
    await runJob(async () => {
      throw Error("fixture outage");
    });
    const cached = (await api.inject("/api/" + h + "/overview")).json();
    expect(cached.status).toMatchObject({ state: "failed", stale: true });
    expect(cached.stats.solved).toBe(1);
    await sql`insert into profiles(handle,state) select ${h}::text||i,'queued' from generate_series(1,24)i`;
    expect(
      (await api.inject({ method: "POST", url: "/api/" + h + "z/sync" }))
        .statusCode,
    ).toBe(429);
    expect(r.json()[1].stats.total).toBe(0);
    expect(
      (await api.inject("/api/" + h + "/submissions?q=ok")).json().rows,
    ).toHaveLength(1);
  } finally {
    await sql`delete from profiles where handle like ${h + "%"}`;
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
