import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, afterEach, expect, it, vi } from "vitest";
import { app, setWorkerEnabled, setCooldown } from "../server/api.ts";
import {
  client,
  CooldownError,
  profile,
  RemoteError,
  TransientUpstreamError,
  type CFRequest,
  type Sub,
} from "../server/cf.ts";
import { sql } from "../server/db.ts";
import { enqueue, getCooldownUntil, runJob } from "../server/sync.ts";
import { createWorker, scheduler } from "../server/worker.ts";
import { pollInterval, syncMessage } from "../src/data.ts";

const h = "retry" + randomUUID().slice(0, 8);
const other = h + "b";
const rows: Sub[] = Array.from({ length: 501 }, (_, i) => ({
  id: 501 - i,
  creationTimeSeconds: 501 - i,
  problem: { contestId: 8, index: "D", name: "Test", tags: [] },
  author: { participantType: "PRACTICE" },
  programmingLanguage: "C++",
  verdict: "OK",
}));
const current = async () =>
  (
    await sql`select *,extract(epoch from next_retry_at-now())::float8 delay from profiles where handle=${h}`
  )[0];
const expire = () =>
  sql`update profiles set next_retry_at=now()-interval '1 second' where handle=${h}`;
beforeAll(async () => {
  await sql`create schema if not exists cf_test`;
  for (const name of [
    "schema",
    "002-private",
    "003-sync",
    "004-reliability",
    "005-reliability-perf",
    "006-hardening",
    "007-sync-retry",
    "008-training-identity",
  ])
    await sql.file("server/" + name + ".sql");
});
afterEach(async () => {
  vi.useRealTimers();
  setCooldown(0);
  setWorkerEnabled(false);
  await sql`delete from profiles where handle in (${h},${other})`;
  await sql`delete from upstream_state`;
});
afterAll(async () => {
  await sql.end();
});

it("closes the worker after a partial initial scan, survives restart, admits another job and resumes on its timer", async () => {
  const offsets: number[] = [];
  let errors = 0;
  const send: typeof fetch = async (url) => {
    const u = new URL(String(url));
    const who = u.searchParams.get("handles") ?? u.searchParams.get("handle");
    let result: unknown = [];
    if (u.pathname.endsWith("user.info")) result = [{ handle: who }];
    if (u.pathname.endsWith("user.status") && who === h) {
      const from = Number(u.searchParams.get("from"));
      offsets.push(from);
      if (from === 451 && errors++ < 3)
        return new Response("sensitive", { status: 502 });
      result = rows.slice(from - 1, from + 499);
    }
    return Response.json({ status: "OK", result });
  };
  const report = vi.fn();
  let worker = createWorker(report, send);
  const api = await app(false, undefined, false, () => worker.wake());
  setWorkerEnabled(true);
  const parked = async (phase: string) => {
    expect((await api.inject("/api/health")).json()).toMatchObject({
      ready: true,
      worker: phase,
    });
    expect(
      await sql`select pid from pg_stat_activity where application_name=${"cfi-worker-" + process.pid}`,
    ).toHaveLength(0);
    expect(
      await sql`select pid from pg_locks where database=(select oid from pg_database where datname=current_database()) and locktype='advisory' and objid=74362`,
    ).toHaveLength(0);
  };
  try {
    await sql`insert into catalog_sync values(true,now()) on conflict(singleton) do update set updated=now()`;
    await enqueue(h);
    worker.start();
    await vi.waitFor(() => parked("backoff"), {
      timeout: 23000,
      interval: 200,
    });
    const saved = await current();
    expect(saved).toMatchObject({
      progress: 500,
      cursor_page: 451,
      retry_count: 1,
      state: "queued",
    });
    const status = (await api.inject("/api/" + h + "/status")).json();
    expect(status).toMatchObject({
      partial: true,
      retryCount: 1,
      nextRetryAt: saved.next_retry_at.toISOString(),
      error: null,
    });
    expect(syncMessage(status)).toContain("Automatic retry 1 of 4");
    expect(pollInterval(status)).toBeGreaterThan(10000);
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({ event: "job-retry", attempt: 1 }),
    );
    expect(JSON.stringify(report.mock.calls)).not.toContain(h);
    expect(JSON.stringify(report.mock.calls)).not.toContain("sensitive");
    await worker.stop();
    worker = createWorker(report, send);
    worker.start();
    await vi.waitFor(() => parked("backoff"));
    expect((await api.inject("/api/health")).json().nextRetryAt).toBe(
      status.nextRetryAt,
    );
    await api.inject({ method: "POST", url: "/api/" + other + "/sync" });
    await vi.waitFor(
      async () => {
        expect(
          (await sql`select state from profiles where handle=${other}`)[0]
            .state,
        ).toBe("complete");
        await parked("backoff");
      },
      { timeout: 11500, interval: 200 },
    );
    expect(offsets).toEqual([1, 451, 451, 451]);
    // No status reads or admission wakes for the delayed job.
    await vi.waitFor(
      async () => {
        expect(await current()).toMatchObject({
          state: "complete",
          progress: 501,
          cursor_page: 1,
          retry_count: 0,
          next_retry_at: null,
        });
        await parked("idle");
      },
      { timeout: 26000, interval: 250 },
    );
    expect(offsets).toEqual([1, 451, 451, 451, 451, 1]);
  } finally {
    await worker.stop();
    await api.close();
  }
}, 65000);

it("retains staged data across a failed page and failed ratings, then publishes once", async () => {
  await sql`insert into profiles(handle,state,updated,info) values(${h},'queued',now(),${sql.json({ handle: h, rating: 900 })})`;
  let round = 0;
  const offsets: number[] = [];
  const mock: CFRequest = async (method, params, schema) => {
    if (method === "user.info")
      return schema.parse([{ handle: h, rating: 1000 }]);
    if (method === "user.rating") {
      if (round === 1) throw new TransientUpstreamError();
      return schema.parse([]);
    }
    const from = Number(params.from);
    offsets.push(from);
    if (!round && from === 451) throw new TransientUpstreamError(502);
    return schema.parse(rows.slice(from - 1, from + 499));
  };
  for (; round < 2; round++) {
    await runJob(mock);
    expect(await current()).toMatchObject({
      state: "queued",
      info: { rating: 900 },
      cursor_page: 451,
      retry_count: round + 1,
    });
    expect(
      await sql`select id from refresh_rows where handle=${h}`,
    ).toHaveLength(500 + round);
    expect(
      await sql`select id from submissions where handle=${h}`,
    ).toHaveLength(0);
    expect(await runJob(mock)).toBe(false);
    await expire();
  }
  await runJob(mock);
  expect(offsets).toEqual([1, 451, 451, 1, 451, 1]);
  expect(await current()).toMatchObject({
    state: "complete",
    info: { rating: 1000 },
    progress: 501,
    retry_count: 0,
  });
  expect(await sql`select id from refresh_rows where handle=${h}`).toHaveLength(
    0,
  );
});

it("bounds retries despite new committed pages, preserves the published snapshot and requires explicit recovery", async () => {
  const mock: CFRequest = async (method, _params, schema) => {
    if (method === "user.info") return schema.parse([{ handle: h }]);
    return schema.parse(method === "user.status" ? rows.slice(0, 1) : []);
  };
  await enqueue(h);
  await runJob(mock);
  const original = await current();
  await sql`update profiles set state='queued',queued_by='test' where handle=${h}`;
  const delays = [15, 45, 120, 300];
  for (let i = 0; i <= 4; i++) {
    let saved = false;
    await runJob(async (method, _params, schema) => {
      if (method === "user.info") return schema.parse([{ handle: h }]);
      if (saved) throw new TransientUpstreamError();
      saved = true;
      return schema.parse(
        rows.slice(0, 500).map((r) => ({ ...r, id: r.id + 500 * i })),
      );
    });
    const row = await current();
    expect(row.updated).toEqual(original.updated);
    expect(row.progress).toBe(1);
    if (i < 4) {
      expect(row).toMatchObject({
        retry_count: i + 1,
        cursor_page: 451 + 450 * i,
        queued_by: "test",
      });
      expect(row.delay).toBeGreaterThan(delays[i] - 2);
      expect(row.delay).toBeLessThanOrEqual(delays[i]);
      await enqueue(h, true);
      expect((await current()).retry_count).toBe(i + 1);
      await expire();
    }
  }
  expect(await current()).toMatchObject({
    state: "failed",
    retry_count: 4,
    next_retry_at: null,
    queued_by: null,
    cursor_page: 1,
  });
  expect(await sql`select id from refresh_rows where handle=${h}`).toHaveLength(
    0,
  );
  expect(await sql`select id from submissions where handle=${h}`).toHaveLength(
    1,
  );
  await sql`update profiles set requested=now()-interval '2 minutes' where handle=${h}`;
  await enqueue(h);
  expect((await current()).state).toBe("failed");
  await enqueue(h, true);
  expect(await current()).toMatchObject({
    state: "queued",
    retry_count: 0,
    error: null,
  });
  await runJob(mock);
  expect((await current()).state).toBe("complete");
});

it("honors the later global deadline, consumes long responses and never charges for waiting", async () => {
  const api = await app();
  try {
    await enqueue(h);
    const until = Date.now() + 60000;
    await expect(
      runJob(async () => {
        throw new CooldownError(until);
      }),
    ).rejects.toBeInstanceOf(CooldownError);
    await enqueue(other);
    expect(
      await runJob(async () => {
        throw Error("blocked");
      }),
    ).toBe(false);
    expect(await current()).toMatchObject({ retry_count: 1, state: "queued" });
    const s = (await api.inject("/api/" + h + "/status")).json();
    expect(Date.parse(s.deferredUntil)).toBe(until);
    expect(pollInterval(s, until - 60000)).toBe(60000);
    await sql`delete from upstream_state`;
    await expect(
      runJob(async () => {
        throw new TransientUpstreamError(503);
      }),
    ).rejects.toBeInstanceOf(CooldownError);
    expect(await getCooldownUntil()).toBeGreaterThan(Date.now() + 8000);
    expect((await current()).retry_count).toBe(1);
  } finally {
    await api.close();
  }
});

it("classifies refused and malformed responses immediately and retries only temporary failures", async () => {
  vi.useFakeTimers();
  for (const [index, response] of [
    () => new Response(null, { status: 403 }),
    () => Response.json({ status: "FAILED", comment: "Invalid handle" }),
    () => Response.json({ status: "OK", result: [{}] }),
    () => Response.json({ status: "unknown" }),
    () => new Response("<html>gateway</html>"),
    () => Response.json({ status: "FAILED", comment: "Service unavailable" }),
    () => {
      throw Error("connection reset");
    },
  ].entries()) {
    const upstream = vi.fn(async () => response());
    const failure = expect(
      client(upstream)("user.info", {}, profile.array()),
    ).rejects.toBeInstanceOf(index < 4 ? RemoteError : TransientUpstreamError);
    await vi.runAllTimersAsync();
    await failure;
    expect(upstream).toHaveBeenCalledTimes(index < 4 ? 1 : 3);
  }
});

it("keeps a wake during parking and cancels the stale local timer", async () => {
  vi.useFakeTimers();
  const wait = { retryAt: Date.now() + 300000 };
  const pass = vi
    .fn<() => Promise<typeof wait | undefined>>()
    .mockResolvedValueOnce(wait)
    .mockResolvedValueOnce(wait)
    .mockResolvedValue(undefined);
  const runner = scheduler(pass, () => {
    throw Error("unexpected failure");
  });
  runner.wake();
  runner.wake();
  await vi.advanceTimersByTimeAsync(1);
  expect(pass).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(1);
  runner.wake();
  await vi.advanceTimersByTimeAsync(300000);
  expect(pass).toHaveBeenCalledTimes(3);
  expect(vi.getTimerCount()).toBe(0);
  await runner.stop();
});

it("releases the owner throughout a restored global cooldown even with ready work", async () => {
  await enqueue(h);
  await sql`insert into upstream_state(singleton,cooldown_until) values(true,now()+interval '2 minutes')
    on conflict(singleton) do update set cooldown_until=excluded.cooldown_until`;
  const send = vi.fn(async () => Response.json({}));
  const worker = createWorker(vi.fn(), send);
  const api = await app(false, undefined, false, worker.wake);
  setWorkerEnabled(true);
  try {
    worker.start();
    await vi.waitFor(async () => {
      expect((await api.inject("/api/health")).json()).toMatchObject({
        worker: "cooldown",
        ready: true,
      });
      expect(
        await sql`select pid from pg_stat_activity where application_name=${"cfi-worker-" + process.pid}`,
      ).toHaveLength(0);
    });
    await api.inject({ method: "POST", url: "/api/" + other + "/sync" });
    expect((await current()).retry_count).toBe(0);
    expect(send).not.toHaveBeenCalled();
  } finally {
    await worker.stop();
    await api.close();
  }
});

it(
  "RV-14: persists shared minimum 10s cooldown on exhausted catalog 503s, preserves longer deadlines, and defers fresh admission & restart without charging profile retries",
  async () => {
    const calls: Array<{ path: string; at: number }> = [];
    let catalogHits = 0;
    const send: typeof fetch = async (url) => {
      const u = new URL(String(url));
      calls.push({ path: u.pathname, at: Date.now() });
      if (u.pathname.endsWith("problemset.problems")) {
        catalogHits += 1;
        return new Response("upstream busy", { status: 503 });
      }
      return Response.json({ status: "OK", result: [] });
    };

    const report = vi.fn();
    // Expire catalog_sync so demand triggers catalog maintenance
    await sql`insert into catalog_sync(singleton,updated) values(true,now()-interval '25 hours')
      on conflict(singleton) do update set updated=excluded.updated`;

    let worker = createWorker(report, send);
    const api = await app(false, undefined, false, () => worker.wake());
    setWorkerEnabled(true);

    try {
      const beforeStart = Date.now();
      worker.wake();

      // Wait until the 3 inline catalog 503 retries exhaust and worker parks without DB connection
      await vi.waitFor(
        async () => {
          expect(catalogHits).toBe(3);
          const cd = await getCooldownUntil();
          expect(cd).toBeGreaterThanOrEqual(beforeStart + 9_000);
          expect(
            await sql`select pid from pg_stat_activity where application_name=${"cfi-worker-" + process.pid}`,
          ).toHaveLength(0);
        },
        { timeout: 20_000, interval: 200 },
      );

      const persistedCooldown = await getCooldownUntil();
      expect(persistedCooldown - Date.now()).toBeGreaterThan(5_000);
      expect(report).toHaveBeenCalledWith(
        expect.objectContaining({
          event: "cooldown",
          stage: "catalog",
          status: 503,
        }),
      );

      // Admit a fresh profile during the shared cooldown and simulate a worker restart:
      // neither the original worker nor the restarted worker may call user.info early
      // or charge a profile retry!
      await worker.stop();
      await enqueue(h);
      worker = createWorker(report, send);
      worker.start();

      await vi.waitFor(
        async () => {
          expect((await api.inject("/api/health")).json()).toMatchObject({
            worker: "cooldown",
            ready: true,
          });
          expect(
            await sql`select pid from pg_stat_activity where application_name=${"cfi-worker-" + process.pid}`,
          ).toHaveLength(0);
        },
        { timeout: 5_000, interval: 150 },
      );

      expect(calls.some((c) => c.path.endsWith("user.info"))).toBe(false);
      expect((await current()).retry_count).toBe(0);

      // Verify monotone preservation when a longer Retry-After deadline is already persisted
      const longer = Date.now() + 90_000;
      await sql`insert into upstream_state(singleton,cooldown_until) values(true,${new Date(longer)})
        on conflict(singleton) do update set cooldown_until=excluded.cooldown_until`;
      const readBack = await getCooldownUntil();
      expect(readBack).toBeGreaterThanOrEqual(longer - 1000);
    } finally {
      await worker.stop();
      await api.close();
      await sql`insert into catalog_sync(singleton,updated) values(true,now())
        on conflict(singleton) do update set updated=now()`;
    }
  },
  30_000,
);

it(
  "RV-13: automatically refreshes a legacy untyped catalog on demand even when catalog_sync is within 24 hours",
  async () => {
    const legacyKey = JSON.stringify([9876, "A"]);
    await sql`insert into catalog_sync(singleton,updated) values(true,now())
      on conflict(singleton) do update set updated=now()`;
    await sql`insert into problems(key,data,catalog) values(
      ${legacyKey},
      ${sql.json({ contestId: 9876, index: "A", name: "Legacy Untyped", rating: 1400, tags: ["math"] })},
      true
    ) on conflict(key) do update set data=excluded.data,catalog=true`;

    let catalogFetched = false;
    const send: typeof fetch = async (url) => {
      const u = new URL(String(url));
      if (u.pathname.endsWith("problemset.problems")) {
        catalogFetched = true;
        return Response.json({
          status: "OK",
          result: {
            problems: [
              {
                contestId: 9876,
                index: "A",
                name: "Legacy Untyped",
                type: "PROGRAMMING",
                rating: 1400,
                tags: ["math"],
              },
            ],
          },
        });
      }
      return Response.json({ status: "OK", result: [] });
    };

    const worker = createWorker(vi.fn(), send);
    setWorkerEnabled(true);
    try {
      worker.wake();
      await vi.waitFor(
        async () => {
          expect(catalogFetched).toBe(true);
          const [row] =
            await sql`select data from problems where key=${legacyKey}`;
          expect((row.data as { type?: string }).type).toBe("PROGRAMMING");
        },
        { timeout: 10_000, interval: 150 },
      );
    } finally {
      await worker.stop();
      await sql`delete from problems where key=${legacyKey}`;
    }
  },
  15_000,
);
