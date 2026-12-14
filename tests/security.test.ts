import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { app, beat, setCooldown } from "../server/api.ts";
import {
  MAX_ACCOUNT_STORAGE_BYTES,
  MAX_WORKSPACES_PER_ACCOUNT,
} from "../server/auth.ts";
import {
  client,
  CooldownError,
  parseRetryAfter,
  profile,
  sleep,
} from "../server/cf.ts";
import { parseTrustProxy, sql } from "../server/db.ts";
import {
  enqueue,
  getCooldownUntil,
  runJob,
  setCooldownUntil,
} from "../server/sync.ts";
import { normalizeZone, zones } from "../src/calendar.ts";
import { testProvider } from "./provider.ts";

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
  await sql`delete from upstream_state`;
  await sql.end();
});

describe("AUD-01 reverse proxy trust and rate limiting", () => {
  it("validates TRUST_PROXY safely and rejects indiscriminate true", () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy("false")).toBe(false);
    expect(parseTrustProxy("0")).toBe(false);
    const oneHop = parseTrustProxy("1");
    expect(typeof oneHop).toBe("function");
    if (typeof oneHop === "function") {
      expect(oneHop("127.0.0.1", 0)).toBe(true);
      expect(oneHop("203.0.113.1", 1)).toBe(false);
    }
    expect(parseTrustProxy("loopback, 10.0.0.0/8, 127.0.0.1")).toEqual([
      "loopback",
      "10.0.0.0/8",
      "127.0.0.1",
    ]);
    expect(() => parseTrustProxy("true")).toThrow(/TRUST_PROXY/);
    expect(() => parseTrustProxy("99")).toThrow(/TRUST_PROXY/);
    expect(() => parseTrustProxy("not-an-ip")).toThrow(/TRUST_PROXY/);
    expect(() => parseTrustProxy("10.0.0.0/33")).toThrow(/TRUST_PROXY/);
  });

  it("isolates client buckets only via trusted proxies and blocks XFF spoofing", async () => {
    const { config } = await testProvider();

    // 1. Default trustProxy=false ignores X-Forwarded-For
    const directApp = await app(false, config, false);
    try {
      const statuses: number[] = [];
      for (let i = 1; i <= 13; i++) {
        const res = await directApp.inject({
          url: "/api/auth/google",
          headers: { "x-forwarded-for": `203.0.113.${i}` },
        });
        statuses.push(res.statusCode);
      }
      expect(statuses.slice(0, 12).every((s) => s === 302)).toBe(true);
      expect(statuses[12]).toBe(429);
    } finally {
      await directApp.close();
    }

    // 2. Trusted loopback proxy gives distinct client IPs independent buckets
    //    AND blocks attackers prepending spoofed IPs to X-Forwarded-For
    const proxiedApp = await app(false, config, ["127.0.0.1"]);
    try {
      for (let i = 1; i <= 15; i++) {
        const res = await proxiedApp.inject({
          url: "/api/auth/google",
          remoteAddress: "127.0.0.1",
          headers: { "x-forwarded-for": `203.0.113.${i}` },
        });
        expect(res.statusCode).toBe(302);
      }
      // Same real client (203.0.113.50) prepending rotating spoofed IPs still hits 429 on #13
      const spoofStatuses: number[] = [];
      for (let i = 1; i <= 13; i++) {
        const res = await proxiedApp.inject({
          url: "/api/auth/google",
          remoteAddress: "127.0.0.1",
          headers: {
            "x-forwarded-for": `198.51.100.${i}, 203.0.113.50`,
          },
        });
        spoofStatuses.push(res.statusCode);
      }
      expect(spoofStatuses.slice(0, 12).every((s) => s === 302)).toBe(true);
      expect(spoofStatuses[12]).toBe(429);

      // Untrusted remoteAddress cannot spoof X-Forwarded-For
      const untrustedStatuses: number[] = [];
      for (let i = 1; i <= 13; i++) {
        const res = await proxiedApp.inject({
          url: "/api/auth/google",
          remoteAddress: "198.51.100.9",
          headers: { "x-forwarded-for": `203.0.113.${100 + i}` },
        });
        untrustedStatuses.push(res.statusCode);
      }
      expect(untrustedStatuses[12]).toBe(429);
    } finally {
      await proxiedApp.close();
    }
  });
});

describe("AUD-02 private workspace quotas and bounded exports", () => {
  it("enforces per-account handle cap transactionally, aggregate storage cap, and streamed export", async () => {
    const { config, authorize } = await testProvider();
    const api = await app(false, config, ["127.0.0.1"]);
    const subject = "quota-" + randomUUID();
    const origin = "http://localhost:3001";
    const ip = "203.0.113.77";

    async function login() {
      const a = await api.inject({
        url: "/api/auth/google",
        remoteAddress: "127.0.0.1",
        headers: { "x-forwarded-for": ip },
      });
      const flow = a.cookies.find((c) => c.name === "flow")!.value;
      const cb = authorize(String(a.headers.location), subject);
      const res = await api.inject({
        url: cb,
        remoteAddress: "127.0.0.1",
        headers: { "x-forwarded-for": ip },
        cookies: { flow },
      });
      return res.cookies.find((c) => c.name === "cfi")!.value;
    }

    const tinyDoc = {
      notes: {
        "1/A": {
          p: { contestId: 1, index: "A", name: "P", tags: [] },
          note: "ok",
          mistake: "",
          assisted: false,
          stage: 0,
          due: 0,
        },
      },
      sessions: [],
    };

    try {
      const sid = await login();
      const csrf = (
        await api.inject({
          url: "/api/auth/session",
          cookies: { cfi: sid },
          remoteAddress: "127.0.0.1",
          headers: { "x-forwarded-for": ip },
        })
      ).json().user.csrf;

      const put = (handleName: string, document: object, version = 0) =>
        api.inject({
          method: "PUT",
          url: "/api/private/workspace/" + handleName,
          remoteAddress: "127.0.0.1",
          cookies: { cfi: sid },
          headers: {
            origin,
            "x-csrf": csrf,
            "x-forwarded-for": ip,
          },
          payload: { version, document },
        });

      // Fill up to MAX_WORKSPACES_PER_ACCOUNT - 1
      for (let i = 0; i < MAX_WORKSPACES_PER_ACCOUNT - 1; i++) {
        expect((await put("qh" + i, tinyDoc)).statusCode).toBe(200);
      }

      // Concurrent race for the last 1 slot: 3 simultaneous new handles -> exactly 1 succeeds, 2 hit 413
      const race = await Promise.all([
        put("qrace1", tinyDoc),
        put("qrace2", tinyDoc),
        put("qrace3", tinyDoc),
      ]);
      expect(race.filter((r) => r.statusCode === 200)).toHaveLength(1);
      expect(race.filter((r) => r.statusCode === 413)).toHaveLength(2);
      expect(
        race.find((r) => r.statusCode === 413)!.json().error,
      ).toMatch(/Workspace limit reached/);

      // Updating an existing workspace still succeeds even at max handle count
      expect((await put("qh0", tinyDoc, 1)).statusCode).toBe(200);

      // Streamed export returns valid JSON with all 25 workspaces
      const exp = await api.inject({
        url: "/api/private/export",
        cookies: { cfi: sid },
        remoteAddress: "127.0.0.1",
        headers: { "x-forwarded-for": ip },
      });
      expect(exp.statusCode).toBe(200);
      expect(exp.headers["content-disposition"]).toContain(
        "cf-intelligence.json",
      );
      const parsed = exp.json();
      expect(parsed.workspaces).toHaveLength(MAX_WORKSPACES_PER_ACCOUNT);

      // Aggregate storage cap (5 MB): fill 5 existing workspaces with ~950 KB each, 6th should hit 413
      const bigNotes: Record<string, unknown> = {};
      const chunk = "a".repeat(3800);
      for (let i = 1; i <= 235; i++) {
        bigNotes[`${i}/A`] = {
          p: { contestId: i, index: "A", name: "Big", tags: [] },
          note: chunk,
          mistake: "",
          assisted: false,
          stage: 0,
          due: 0,
        };
      }
      const bigDoc = { notes: bigNotes, sessions: [] };
      const bigSize = Buffer.byteLength(JSON.stringify(bigDoc));
      expect(bigSize).toBeGreaterThan(900_000);
      expect(bigSize).toBeLessThan(1_000_000);
      const maxFitting = Math.floor(MAX_ACCOUNT_STORAGE_BYTES / bigSize);
      for (let i = 1; i <= maxFitting; i++) {
        expect((await put("qh" + i, bigDoc, 1)).statusCode).toBe(200);
      }
      const overflowRes = await put("qh" + (maxFitting + 1), bigDoc, 1);
      expect(overflowRes.statusCode).toBe(413);
      expect(overflowRes.json().error).toMatch(/Account storage limit reached/);
    } finally {
      await sql`delete from accounts where id in (select account from identities where subject=${subject})`;
      await api.close();
    }
  }, 20000);
});

describe("AUD-03 PostgreSQL 16 timezone compatibility", () => {
  it("accepts every zone in zones inside PostgreSQL AT TIME ZONE and normalizes legacy aliases", async () => {
    for (const z of zones) {
      await sql`select (now() at time zone ${z})::date`;
    }
    expect(normalizeZone("Asia/Calcutta")).toBe("Asia/Kolkata");
    expect(normalizeZone("Europe/Kiev")).toBe("Europe/Kyiv");
    expect(normalizeZone("America/Buenos_Aires")).toBe(
      "America/Argentina/Buenos_Aires",
    );
    expect(normalizeZone("Mars/Olympus")).toBeNull();

    const api = await app(false);
    const h = "tz" + randomUUID().slice(0, 8);
    try {
      await sql`insert into profiles(handle,state,updated) values(${h},'complete',now())`;
      await sql`insert into problems(key,data) values(${JSON.stringify([1, "A"])},${sql.json({ contestId: 1, index: "A", name: "TZ", tags: [] })}) on conflict do nothing`;
      await sql`insert into submissions(handle,id,problem,sent,data) values(${h},1,${JSON.stringify([1, "A"])},'2024-03-10T05:30:00Z',${sql.json({ id: 1, creationTimeSeconds: Date.parse("2024-03-10T05:30:00Z") / 1000, problem: { contestId: 1, index: "A", name: "TZ", tags: [] }, author: { participantType: "PRACTICE" }, programmingLanguage: "C++", verdict: "OK" })})`;

      const calcutta = await api.inject(
        `/api/${h}/submissions?zone=Asia%2FCalcutta&since=2024-03-10`,
      );
      expect(calcutta.statusCode).toBe(200);
      expect(calcutta.json().rows).toHaveLength(1);

      const kiev = await api.inject(
        `/api/${h}/submissions?zone=Europe%2FKiev&since=2024-03-10`,
      );
      expect(kiev.statusCode).toBe(200);

      const ovCalcutta = await api.inject(
        `/api/${h}/overview?zone=Asia%2FCalcutta`,
      );
      expect(ovCalcutta.statusCode).toBe(200);
      expect(ovCalcutta.json().stats.zone).toBe("Asia/Kolkata");

      const invalid = await api.inject(
        `/api/${h}/submissions?zone=Mars%2FOlympus&since=2024-03-10`,
      );
      expect(invalid.statusCode).toBe(400);
      expect(invalid.json().error).toMatch(/Unsupported timezone/);
    } finally {
      await sql`delete from profiles where handle=${h}`;
      await api.close();
    }
  });
});

describe("AUD-04 Retry-After parsing, deferred cooldown, and responsive abort", () => {
  it("preserves exact valid >1h Retry-After deadlines and rejects negative, malformed, or overflowing values", () => {
    const now = Date.parse("2026-12-14T00:00:00Z");
    expect(parseRetryAfter("60", now)).toBe(60_000);
    expect(parseRetryAfter("7200", now)).toBe(7_200_000);
    expect(parseRetryAfter("86400", now)).toBe(86_400_000);
    expect(parseRetryAfter("-10", now)).toBe(0);
    expect(parseRetryAfter("0", now)).toBe(0);
    expect(parseRetryAfter("not-a-date", now)).toBe(0);
    expect(parseRetryAfter("9999999999999999", now)).toBe(0);
    expect(parseRetryAfter(null, now)).toBe(0);
    expect(parseRetryAfter("Mon, 14 Dec 2026 03:30:00 GMT", now)).toBe(
      12_600_000,
    );
    expect(parseRetryAfter("Sun, 13 Dec 2026 23:00:00 GMT", now)).toBe(0);
  });

  it("defers 24h Retry-After without shortening, blocks premature calls, persists across restarts, and aborts quickly", async () => {
    const h = "cd" + randomUUID().slice(0, 8);
    let recordedUntil = 0;
    let calls = 0;
    const ac = new AbortController();
    const mock = client(
      async () => {
        calls++;
        return new Response(null, {
          status: 429,
          headers: { "Retry-After": "86400" },
        });
      },
      {
        signal: ac.signal,
        onCooldown: (u) => {
          recordedUntil = u;
        },
      },
    );
    try {
      await sql`delete from upstream_state`;
      await enqueue(h);
      const t0 = Date.now();
      await expect(runJob(mock, ac.signal)).rejects.toBeInstanceOf(
        CooldownError,
      );
      // Must NOT block sleeping 24h (completes immediately)
      expect(Date.now() - t0).toBeLessThan(2000);
      // Full 24h cooldown preserved (not truncated to 1 hour)
      expect(recordedUntil).toBeGreaterThanOrEqual(t0 + 86_395_000);
      // Subsequent call before deadline must throw CooldownError without hitting upstream
      await expect(
        mock("user.info", { handles: h }, profile.array()),
      ).rejects.toBeInstanceOf(CooldownError);
      expect(calls).toBe(1);
      // Cooldown persisted in PostgreSQL for restarts
      const persisted = await getCooldownUntil();
      expect(persisted).toBeGreaterThanOrEqual(t0 + 86_395_000);
      // Profile was requeued cleanly rather than marked failed
      const [row] =
        await sql`select state,error from profiles where handle=${h}`;
      expect(row).toEqual({ state: "queued", error: null });

      // Health endpoint reports worker="cooldown" while heartbeat is fresh
      beat();
      setCooldown(persisted);
      const api = await app(false);
      try {
        const health = (await api.inject("/api/health")).json();
        expect(health.worker).toBe("cooldown");
        expect(health.cooldownUntil).toBeTruthy();
      } finally {
        setCooldown(0);
        await api.close();
      }

      // AbortController interrupts sleep immediately during cooldown
      const tAbort = Date.now();
      const waiting = sleep(60_000, ac.signal);
      ac.abort();
      await expect(waiting).rejects.toThrow();
      expect(Date.now() - tAbort).toBeLessThan(500);

      // setCooldownUntil is monotonic
      const later = Date.now() + 172_800_000;
      await setCooldownUntil(later);
      expect(await getCooldownUntil()).toBeGreaterThanOrEqual(later - 1000);
    } finally {
      await sql`delete from profiles where handle=${h}`;
      await sql`delete from upstream_state`;
    }
  });
});
