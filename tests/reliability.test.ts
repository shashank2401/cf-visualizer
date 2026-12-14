import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { analyze } from "../server/analytics.ts";
import {
  app,
  beat,
  clearPublicCaches,
  setCooldown,
  setWorkerEnabled,
} from "../server/api.ts";
import { BoundedCache } from "../server/cache.ts";
import { client, pages, type Sub } from "../server/cf.ts";
import { sql } from "../server/db.ts";
import { peers } from "../server/peers.ts";
import {
  MAX_QUEUED_PER_CLIENT,
  nextCatalogDelay,
  runJob,
} from "../server/sync.ts";

beforeAll(async () => {
  await sql`create schema if not exists cf_test`;
  for (const file of [
    "schema",
    "002-private",
    "003-sync",
    "004-reliability",
    "005-reliability-perf",
    "006-hardening",
  ])
    await sql.file("server/" + file + ".sql");
});

afterAll(async () => {
  clearPublicCaches();
  beat(0);
  setCooldown(0);
  setWorkerEnabled(false);
  await sql.end();
});

describe("AUD-05 & AUD-06 catalog backoff and health readiness", () => {
  it("computes bounded exponential backoff for transient catalog failures", () => {
    expect(nextCatalogDelay(0)).toBe(3_600_000);
    expect(nextCatalogDelay(1)).toBe(30_000);
    expect(nextCatalogDelay(2)).toBe(60_000);
    expect(nextCatalogDelay(3)).toBe(120_000);
    expect(nextCatalogDelay(10)).toBe(900_000);
  });

  it("reports db, live, ready, cooldown, and returns 503 when an active worker is delayed", async () => {
    const api = await app(false);
    try {
      setWorkerEnabled(true);
      beat(Date.now());
      setCooldown(0);
      const healthy = await api.inject("/api/health");
      expect(healthy.statusCode).toBe(200);
      expect(healthy.json()).toMatchObject({
        ok: true,
        db: "ok",
        live: true,
        ready: true,
        worker: "running",
      });

      beat(Date.now() - 120_000);
      const delayed = await api.inject("/api/health");
      expect(delayed.statusCode).toBe(503);
      expect(delayed.json()).toMatchObject({
        ok: false,
        db: "ok",
        live: true,
        ready: false,
        worker: "delayed",
      });

      beat(Date.now());
      setCooldown(Date.now() + 60_000);
      const cool = await api.inject("/api/health");
      expect(cool.statusCode).toBe(200);
      expect(cool.json()).toMatchObject({
        ok: true,
        ready: true,
        worker: "cooldown",
      });
    } finally {
      beat(0);
      setCooldown(0);
      setWorkerEnabled(false);
      await api.close();
    }
  });
});

describe("AUD-07 per-client sync queue admission and coalescing", () => {
  it("caps queued jobs per client IP, coalesces duplicates, and keeps other clients unblocked", async () => {
    const api = await app(false, undefined, ["127.0.0.1"]);
    const pfx = "qa" + randomUUID().slice(0, 6);
    const post = (h: string, ip: string) =>
      api.inject({
        method: "POST",
        url: `/api/${h}/sync`,
        remoteAddress: "127.0.0.1",
        headers: { "x-forwarded-for": ip },
      });
    try {
      // Concurrent burst of 5 distinct handles from one client -> only MAX_QUEUED_PER_CLIENT admitted
      const burst = await Promise.all(
        Array.from({ length: 5 }, (_, i) => post(`${pfx}_${i}`, "203.0.113.10")),
      );
      expect(burst.filter((r) => r.statusCode === 202)).toHaveLength(
        MAX_QUEUED_PER_CLIENT,
      );
      expect(burst.filter((r) => r.statusCode === 429)).toHaveLength(
        5 - MAX_QUEUED_PER_CLIENT,
      );
      expect(burst.find((r) => r.statusCode === 429)!.json().error).toMatch(
        /Too many profiles queued/,
      );

      // Duplicate request for an already-queued handle still coalesces to 202
      const queuedHandle = (
        await sql`select handle from profiles where handle like ${pfx + "_%"} and state='queued' limit 1`
      )[0].handle as string;
      expect((await post(queuedHandle, "203.0.113.10")).statusCode).toBe(202);

      // A second distinct client IP can still queue its own handles
      expect((await post(`${pfx}_other1`, "203.0.113.20")).statusCode).toBe(
        202,
      );
      expect((await post(`${pfx}_other2`, "203.0.113.20")).statusCode).toBe(
        202,
      );
    } finally {
      await sql`delete from profiles where handle like ${pfx + "_%"}`;
      await api.close();
    }
  });
});

describe("AUD-08 bounded cache, precomputed peers, and offset gap recovery", () => {
  it("enforces entry count and byte ceilings in BoundedCache", () => {
    const c = new BoundedCache<string>(2, 100);
    c.set("a", "1", 40);
    c.set("b", "2", 40);
    expect(c.get("a")).toBe("1"); // promote "a", "b" becomes LRU
    c.set("c", "3", 40); // exceeds 100 bytes and 2 entries -> evicts "b"
    expect(c.get("b")).toBeUndefined();
    expect(c.get("a")).toBe("1");
    expect(c.get("c")).toBe("3");
    c.set("huge", "x", 200); // exceeds maxBytes -> ignored
    expect(c.get("huge")).toBeUndefined();
  });

  it("invalidates cached overview on sync updates, isolates filters, and computes exact precomputed peer means", async () => {
    clearPublicCaches();
    const api = await app(false);
    const pfx = "pr" + randomUUID().slice(0, 6);
    const handles = [0, 1, 2, 3].map((i) => `${pfx}_${i}`);
    const makeSub = (id: number, tags: string[], t: number): Sub => ({
      id,
      creationTimeSeconds: t,
      problem: {
        contestId: id,
        index: "A",
        name: "P" + id,
        rating: 1500,
        tags,
      },
      author: { participantType: "PRACTICE" },
      programmingLanguage: "C++",
      verdict: "OK",
    });

    try {
      const subsByHandle: Record<string, Sub[]> = {
        [handles[0]]: [makeSub(1, ["dp"], 1700000000)],
        [handles[1]]: [
          makeSub(2, ["dp", "math"], 1700000000),
          makeSub(3, ["graphs"], 1700086400),
        ],
        [handles[2]]: [makeSub(4, ["dp"], 1700000000)],
        [handles[3]]: [
          makeSub(5, ["math"], 1700000000),
          makeSub(6, ["math"], 1700086400),
          makeSub(7, ["dp"], 1700172800),
        ],
      };

      for (const h of handles) {
        await sql`insert into profiles(handle,state) values(${h},'queued')`;
        const mock = client(async (url) =>
          Response.json({
            status: "OK",
            result: String(url).includes("user.info")
              ? [{ handle: h, rating: 1500 }]
              : String(url).includes("user.status")
                ? subsByHandle[h]
                : [],
          }),
        );
        await runJob(mock);
      }

      // Overview cache serves zone-specific data and invalidates when updated changes
      const ovUtc = (
        await api.inject(`/api/${handles[0]}/overview?zone=UTC`)
      ).json();
      const ovIst = (
        await api.inject(`/api/${handles[0]}/overview?zone=Asia%2FKolkata`)
      ).json();
      expect(ovUtc.stats.zone).toBe("UTC");
      expect(ovIst.stats.zone).toBe("Asia/Kolkata");
      expect(ovUtc.stats.solved).toBe(1);

      // Update profile submissions + updated timestamp -> overview cache must reflect new data
      const extra = makeSub(99, ["greedy"], 1700200000);
      await sql`insert into problems(key,data) values(${JSON.stringify([99, "A"])},${sql.json(extra.problem)}) on conflict do nothing`;
      await sql`insert into submissions(handle,id,problem,sent,data) values(${handles[0]},99,${JSON.stringify([99, "A"])},to_timestamp(1700200000),${sql.json(extra)})`;
      await sql`update profiles set progress=2,updated=now()+interval '1 second' where handle=${handles[0]}`;
      const ovUpdated = (
        await api.inject(`/api/${handles[0]}/overview?zone=UTC`)
      ).json();
      expect(ovUpdated.stats.solved).toBe(2);

      // Compare precomputed peers() output against direct analyze() ground truth
      const peerRes = await peers(handles[0], "UTC");
      const expectedSamples = handles
        .slice(1)
        .map((h) => analyze(subsByHandle[h], 1500, undefined, { zone: "UTC" }));
      const avg = (vals: number[]) =>
        Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
      expect(peerRes.size).toBe(3);
      expect(peerRes.means?.solved).toBe(
        avg(expectedSamples.map((s) => s.solved)),
      );
      expect(peerRes.means?.days).toBe(
        avg(expectedSamples.map((s) => Object.keys(s.activity).length)),
      );
      expect(peerRes.means?.tags.dp).toBe(
        avg(expectedSamples.map((s) => s.tags.dp ?? 0)),
      );
      expect(peerRes.means?.tags.math).toBe(
        avg(expectedSamples.map((s) => s.tags.math ?? 0)),
      );
    } finally {
      await sql`delete from profiles where handle like ${pfx + "_%"}`;
      await api.close();
    }
  }, 20000);

  it("recovers skipped records via gap backstep when >50 upstream deletions shift offsets mid-scan", async () => {
    const up: Sub[] = Array.from({ length: 1500 }, (_, i) => ({
      id: 1500 - i,
      creationTimeSeconds: 1500 - i,
      problem: {
        contestId: 1500 - i,
        index: "A",
        name: "P",
        rating: 1200,
        tags: ["math"],
      },
      author: { participantType: "PRACTICE" },
      programmingLanguage: "C++",
      verdict: "OK",
    }));
    const got: Sub[] = [];
    let deleted = false;
    await pages(
      1,
      async (from) => {
        if (from === 901 && !deleted) {
          deleted = true;
          up.splice(0, 60);
        }
        return up.slice(from - 1, from - 1 + 500);
      },
      async (batch) => {
        got.push(...batch);
      },
    );
    const seen = new Set(got.map((s) => s.id));
    expect(up.filter((s) => !seen.has(s.id))).toHaveLength(0);
  });
});
