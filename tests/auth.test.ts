import { it, expect } from "vitest";
import { app } from "../server/api.ts";
import { sql } from "../server/db.ts";
import { testProvider } from "./provider.ts";
import { randomUUID } from "node:crypto";
it("verifies signed OIDC claims, rotates sessions, isolates accounts and revokes access", async () => {
  await sql`create schema if not exists cf_test`;
  await sql.file("server/002-private.sql");
  await sql.file("server/008-training-identity.sql");
  const { config, authorize } = await testProvider();
  const api = await app(false, config);
  const alice = randomUUID(),
    bob = randomUUID();
  async function login(code: string, previous = "") {
    const auth = await api.inject("/api/auth/google");
    const callback = authorize(String(auth.headers.location), code);
    const flow = auth.cookies.find((c) => c.name === "flow")!.value;
    const res = await api.inject({
      url: callback + (code === "state" ? "x" : ""),
      cookies: { flow, cfi: previous },
    });
    return res.cookies.find((c) => c.name === "cfi")?.value;
  }
  const get = (id: string, url = "/api/auth/session") =>
    api.inject({ url, cookies: { cfi: id } });
  const path = "/api/private/workspace/public";
  try {
    for (const bad of [
      "state",
      "nonce",
      "issuer",
      "audience",
      "expired",
      "unverified",
      "signature",
    ])
      expect(await login(bad)).toBeUndefined();
    const old = (await login(alice))!;
    expect(old).toBeTruthy();
    const a = (await login(alice, old))!,
      b = (await login(bob))!;
    expect((await get(old)).json().user).toBeNull();
    expect((await api.inject(path)).statusCode).toBe(401);
    const csrf = (await get(a)).json().user.csrf;
    const write = (
      id: string,
      csrf: string,
      payload: object,
      url = path,
      method: "PUT" | "DELETE" | "POST" = "PUT",
    ) =>
      api.inject({
        url,
        method,
        payload,
        cookies: { cfi: id },
        headers: { origin: "http://localhost:3001", "x-csrf": csrf },
      });
    const p = { contestId: 1, index: "A", name: "Fixture", tags: [] };
    const doc = {
      notes: {
        "1/A": {
          p,
          note: "private",
          assisted: false,
          due: 0,
          stage: 0,
          mistake: "",
        },
      },
      sessions: [],
    };
    const body = { document: doc, version: 0 };
    expect((await write(a, "wrong", body)).statusCode).toBe(403);
    expect((await write(a, csrf, { ...body, account: bob })).statusCode).toBe(
      400,
    );
    expect((await write(a, csrf, body)).statusCode).toBe(200);
    expect((await write(a, csrf, body)).statusCode).toBe(409);
    doc.notes["1/A"].note = "guest";
    for (const version of [1, 2])
      expect(
        (await write(a, csrf, { ...body, version, importGuest: true })).json()
          .document.notes["1/A"].note,
      ).toBe("private");
    expect((await get(b, path)).json().version).toBe(0);
    expect((await get(b, "/api/private/export")).body).not.toContain("private");
    expect((await write(b, csrf, body)).statusCode).toBe(403);

    const choose = "/api/private/training-handle";
    const list = "/api/private/workspaces";
    expect((await api.inject(list)).statusCode).toBe(401);
    const mine = await get(a, list);
    expect(mine.headers["cache-control"]).toContain("no-store");
    expect(mine.json().workspaces).toEqual([
      expect.objectContaining({
        handle: "public",
        notes: 1,
        sessions: 0,
        active: 0,
      }),
    ]);
    expect(mine.body).not.toContain("private");
    expect((await get(b, list)).json().workspaces).toEqual([]);
    await write(
      a,
      csrf,
      { preferred: "Public", zone: "UTC" },
      "/api/private/settings",
    );
    expect((await get(a)).json().user).toMatchObject({
      preferred: "public",
      trainingHandle: null,
      trainingVersion: 0,
    });
    const choice = { handle: "Public", version: 0 };
    expect((await write(a, "wrong", choice, choose)).statusCode).toBe(403);
    expect(
      (
        await api.inject({
          url: choose,
          method: "PUT",
          payload: choice,
          cookies: { cfi: a },
          headers: { "x-csrf": csrf, origin: "https://example.org" },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await write(a, csrf, { ...choice, handle: "bad/path" }, choose))
        .statusCode,
    ).toBe(400);
    expect((await write(a, csrf, choice, choose)).json()).toEqual({
      trainingHandle: "public",
      trainingVersion: 1,
    });
    expect(
      (await write(a, csrf, { handle: "alt", version: 1 }, choose)).statusCode,
    ).toBe(200);
    expect((await get(a, path)).statusCode).toBe(409);
    expect((await write(a, csrf, { ...body, version: 3 })).statusCode).toBe(
      409,
    );
    expect((await write(a, csrf, choice, choose)).statusCode).toBe(409);
    expect((await get(a, list)).json().workspaces).toHaveLength(1);
    expect((await get(a, "/api/private/export")).json().trainingHandle).toBe(
      "alt",
    );
    expect((await get(b)).json().user.trainingHandle).toBeNull();
    expect(
      (await write(a, csrf, { ...choice, version: 2 }, choose)).statusCode,
    ).toBe(200);
    expect(
      (
        await api.inject({
          url: path,
          method: "PUT",
          cookies: { cfi: a },
          headers: {
            origin: "http://localhost:3001",
            "x-csrf": csrf,
            "x-training-version": "1",
          },
          payload: { ...body, version: 3 },
        })
      ).statusCode,
    ).toBe(409);
    expect((await get(a, path)).json().document.notes["1/A"].note).toBe(
      "private",
    );
    expect(
      (
        await write(
          a,
          csrf,
          { confirm: "DELETE" },
          "/api/private/account",
          "DELETE",
        )
      ).statusCode,
    ).toBe(200);
    expect((await get(a, path)).statusCode).toBe(401);
    const bc = (await get(b)).json().user.csrf;
    expect(
      (await write(b, bc, {}, "/api/private/logout", "POST")).statusCode,
    ).toBe(200);
    expect((await get(b, path)).statusCode).toBe(401);
    const c = (await login(bob))!;
    await sql`update sessions set expires=now()-interval '1 second' where csrf=${(await get(c)).json().user.csrf}`;
    expect((await get(c, path)).statusCode).toBe(401);
  } finally {
    await sql`delete from accounts where id in (select account from identities where subject in (${alice},${bob}))`;
    await api.close();
    await sql.end();
  }
}, 20000);
