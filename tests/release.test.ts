import { randomUUID, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { it, expect, vi, beforeAll, afterAll } from "vitest";
import { app, setWorkerEnabled } from "../server/api.ts";
import { createWorker, scheduler } from "../server/worker.ts";
import { sql } from "../server/db.ts";
import { github } from "../server/github.ts";
import { testProvider } from "./provider.ts";
import { setCooldownUntil } from "../server/sync.ts";

beforeAll(async () => {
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
});
afterAll(async () => {
  await sql.end();
});

it("parks after draining, coalesces wakes during an empty check and cancels a deferred timer", async () => {
  vi.useFakeTimers();
  try {
    const pass = vi
      .fn<() => Promise<number | undefined>>()
      .mockResolvedValue(undefined);
    const runner = scheduler(pass, () => {
      throw Error("unexpected failure");
    });
    runner.wake();
    runner.wake();
    runner.wake();
    await vi.advanceTimersByTimeAsync(3600000);
    expect(pass).toHaveBeenCalledTimes(2);
    pass.mockResolvedValueOnce(60000);
    runner.wake();
    await vi.advanceTimersByTimeAsync(1);
    runner.wake();
    await vi.advanceTimersByTimeAsync(59998);
    expect(pass).toHaveBeenCalledTimes(3);
    await runner.stop();
    await vi.advanceTimersByTimeAsync(60000);
    expect(pass).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps liveness independent of database readiness", () => {
  const result = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
  import {app} from "./server/api.ts";
  const api=await app();
  console.log((await api.inject("/api/live")).statusCode,(await api.inject("/api/health")).statusCode);
  await api.close();`,
    ],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        DATABASE_URL: "postgres://127.0.0.1:5999/offline",
      },
    },
  );
  expect(result.trim()).toBe("200 503");
});

it("recovers a stopped job, parks through a stored deadline and wakes on admission", async () => {
  const h = randomUUID().slice(0, 10),
    next = h + "b";
  const upstream = vi.fn(async () =>
    Response.json({ status: "FAILED", comment: "Handle not found" }),
  );
  const errors = vi.fn();
  const worker = createWorker(errors, upstream);
  setWorkerEnabled(true);
  const api = await app(false, undefined, false, worker.wake);
  try {
    await sql`insert into profiles(handle,state) values(${h},'syncing')`;
    await sql`insert into catalog_sync values(true,now()) on conflict(singleton) do update set updated=now()`;
    await setCooldownUntil(Date.now() + 1500);
    worker.start();
    await vi.waitFor(async () =>
      expect((await api.inject("/api/health")).json().worker).toBe("cooldown"),
    );
    expect(
      (await sql`select state from profiles where handle=${h}`)[0].state,
    ).toBe("queued");
    expect(upstream).not.toHaveBeenCalled();
    const idle = async () =>
      expect((await api.inject("/api/health")).json().worker).toBe("idle");
    await vi.waitFor(idle, { timeout: 7000, interval: 150 });
    expect(upstream).toHaveBeenCalledTimes(1);
    const post = () =>
      api.inject({ method: "POST", url: "/api/" + next + "/sync" });
    expect(
      (await Promise.all([post(), post()])).map((x) => x.statusCode),
    ).toEqual([202, 202]);
    await vi.waitFor(
      async () => {
        expect(upstream).toHaveBeenCalledTimes(2);
        await idle();
      },
      { timeout: 6000, interval: 150 },
    );
    // Both controlled "Handle not found" responses are expected upstream failures.
    expect(errors.mock.calls).toEqual([
      [{ event: "upstream-failed", stage: "profile" }],
      [{ event: "upstream-failed", stage: "profile" }],
    ]);
    expect(sql.options.idle_timeout).toBe(20);
  } finally {
    await worker.stop();
    setWorkerEnabled(false);
    await sql`delete from profiles where handle in (${h},${next})`;
    await sql`delete from upstream_state`;
    await api.close();
  }
}, 18000);

it("binds GitHub PKCE to a one-use state and a provider-specific numeric identity", async () => {
  const { config } = await testProvider();
  const subject = Math.floor(Math.random() * 1e8) + 1;
  let challenge = "",
    code = "",
    exchanges = 0;
  const send: typeof fetch = async (url, opts) => {
    if (opts?.redirect !== "error") throw Error();
    if (String(url) === "https://github.com/login/oauth/access_token") {
      exchanges++;
      const body = opts.body as URLSearchParams;
      if (
        createHash("sha256")
          .update(body.get("code_verifier")!)
          .digest("base64url") !== challenge
      )
        throw Error();
      code = body.get("code")!;
      if (code === "down") return new Response(null, { status: 500 });
      return Response.json({
        access_token: "test-only",
        scope: code === "scope" ? "repo" : "",
        token_type: "bearer",
      });
    }
    if (
      String(url) !== "https://api.github.com/user" ||
      new Headers(opts.headers).get("Authorization") !== "Bearer test-only"
    )
      throw Error();
    return Response.json({
      id: code === "bad" ? "username" : subject,
      login: code,
    });
  };
  const api = await app(
    false,
    config,
    false,
    undefined,
    github("fixture", "fixture", send),
  );
  async function begin(code: string) {
    const start = await api.inject("/api/auth/github");
    const u = new URL(String(start.headers.location));
    expect(u.searchParams.get("scope")).toBe("");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    challenge = u.searchParams.get("code_challenge")!;
    const path =
      new URL(u.searchParams.get("redirect_uri")!).pathname +
      "?state=" +
      u.searchParams.get("state") +
      "&code=" +
      code;
    return (suffix = "", cfi = "") =>
      api.inject({
        url: path + suffix,
        cookies: {
          flow: start.cookies.find((c) => c.name === "flow")!.value,
          cfi,
        },
      });
  }
  try {
    expect((await api.inject("/api/auth/session")).json()).toMatchObject({
      github: true,
      google: true,
    });
    const invalid = await begin("invalid");
    expect((await invalid("&state=other")).headers.location).toBe(
      "/?signin=failed",
    );
    expect((await invalid()).headers.location).toBe("/?signin=failed");
    expect(
      (await (await begin("deny"))("&error=access_denied")).headers.location,
    ).toBe("/?signin=failed");
    expect(exchanges).toBe(0);
    for (const c of ["down", "bad", "scope"])
      expect((await (await begin(c))()).headers.location).toBe(
        "/?signin=failed",
      );
    const [other] = await sql`insert into accounts default values returning id`;
    await sql`insert into identities values('https://accounts.google.com',${String(subject)},${other.id})`;
    const success = await begin("first");
    const first = await success();
    expect(first.headers.location).toBe("/?account=1");
    const cookie = first.cookies.find((c) => c.name === "cfi")!;
    expect(cookie.httpOnly).toBe(true);
    expect((await success()).headers.location).toBe("/?signin=failed");
    const again = await (await begin("renamed"))("", cookie.value);
    expect(again.headers.location).toBe("/?account=1");
    expect(
      (
        await api.inject({
          url: "/api/auth/session",
          cookies: { cfi: cookie.value },
        })
      ).json().user,
    ).toBeNull();
    const rows =
      await sql`select distinct account from identities where subject=${String(subject)}`;
    expect(rows).toHaveLength(2);
    expect(again.body).not.toContain("test-only");
  } finally {
    await sql`delete from accounts where id in (select account from identities where subject=${String(subject)})`;
    await api.close();
  }
});

it("drains successful jobs, wakes after pool closure, fences a competing owner and recovers a dropped session", async () => {
  const h = "wake" + randomUUID().slice(0, 8);
  const next = h + "b";
  const events = vi.fn();
  const upstream = vi.fn(async (url: Parameters<typeof fetch>[0]) => {
    const u = new URL(String(url));
    const result = u.pathname.endsWith("user.info")
      ? [{ handle: u.searchParams.get("handles") }]
      : u.pathname.endsWith("user.status")
        ? [
            {
              id: 7,
              creationTimeSeconds: 1700000000,
              problem: { contestId: 1, index: "A", name: "Test", tags: [] },
              author: { participantType: "PRACTICE" },
              programmingLanguage: "C++",
              verdict: "OK",
            },
          ]
        : [];
    return Response.json({ status: "OK", result });
  });
  const worker = createWorker(events, upstream);
  const api = await app(false, undefined, false, worker.wake);
  setWorkerEnabled(true);
  const health = () => api.inject("/api/health");
  const post = (handle: string) =>
    api.inject({ method: "POST", url: "/api/" + handle + "/sync" });
  const complete = (handle: string) =>
    vi.waitFor(
      async () => {
        expect(
          (
            await sql`select state,progress from profiles where handle=${handle}`
          )[0],
        ).toMatchObject({ state: "complete", progress: 1 });
        expect((await health()).json()).toMatchObject({
          worker: "idle",
          queue: 0,
          ready: true,
        });
        expect(
          await sql`select pid from pg_locks where database=(select oid from pg_database where datname=current_database()) and locktype='advisory' and objid=74362`,
        ).toHaveLength(0);
      },
      { timeout: 18000, interval: 150 },
    );
  try {
    await sql`insert into catalog_sync values(true,now()) on conflict(singleton) do update set updated=now()`;
    worker.start();
    expect((await post(h)).statusCode).toBe(202);
    await complete(h);
    expect(upstream).toHaveBeenCalledTimes(3);
    // Exercise the real 20-second pool timeout without status or readiness probes.
    await new Promise((resolve) => setTimeout(resolve, 21000));
    // A separate transaction owns the worker lock, as during a deploy.
    await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(74362)`;
      expect((await post(next)).statusCode).toBe(202);
      await vi.waitFor(async () => {
        const res = await health();
        expect(res.statusCode).toBe(503);
        expect(res.json()).toMatchObject({
          ready: false,
          worker: "waiting-lock",
          queue: 1,
        });
      });
      expect(
        (await api.inject("/api/" + next + "/status")).json(),
      ).toMatchObject({ state: "queued", worker: "waiting-lock" });
      expect(upstream).toHaveBeenCalledTimes(3);
    });
    // No status wake after unlocking. Interrupt only this test process's
    // lock-holding backend during the first post-claim request interval.
    await vi.waitFor(
      async () => {
        expect(
          (await sql`select state from profiles where handle=${next}`)[0].state,
        ).toBe("syncing");
      },
      { timeout: 12000, interval: 100 },
    );
    const killed =
      await sql`select pg_terminate_backend(a.pid) as ok from pg_stat_activity a
      join pg_locks l on l.pid=a.pid where a.datname=current_database()
      and a.application_name=${"cfi-worker-" + process.pid}
      and l.locktype='advisory' and l.objid=74362 and l.granted and a.pid<>pg_backend_pid()`;
    expect(killed).toMatchObject([{ ok: true }]);
    await vi.waitFor(
      () =>
        expect(events).toHaveBeenCalledWith(
          expect.objectContaining({ event: "session-lost" }),
        ),
      { timeout: 3000 },
    );
    await complete(next);
    expect(events.mock.calls.map(([e]) => e.event)).toEqual([
      "lock-busy",
      "session-lost",
    ]);
    expect(
      (
        await sql`select count(*)::int n from submissions where handle=${next}`
      )[0].n,
    ).toBe(1);
  } finally {
    await worker.stop();
    await api.close();
    setWorkerEnabled(false);
    await sql`delete from profiles where handle in (${h},${next})`;
  }
}, 75000);
