import { openJournalEntry } from "./journal";
import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

const sampleProblem = {
  contestId: 1,
  index: "A",
  name: "Theatre Square",
  rating: 1200,
  tags: ["math"],
};

const sampleProblemB = {
  contestId: 1,
  index: "B",
  name: "Spreadsheets",
  rating: 1600,
  tags: ["implementation"],
};

const baseSettings = {
  mode: "Balanced",
  min: 0,
  max: 5000,
  target: 1400,
  count: 2,
  minutes: 90,
  topic: "",
  fresh: false,
};

async function routeBuiltAssets(page: Page) {
  await page.route(/\/assets\/[\w.-]+\.(?:js|css|woff2)$/, (route) =>
    route.fulfill({ path: "dist" + new URL(route.request().url()).pathname }),
  );
  await page.route(/\/(?:favicon|vite)\.svg$/, (route) =>
    route.fulfill({ path: "dist" + new URL(route.request().url()).pathname }),
  );
  await page.route(
    (url) =>
      url.origin === "http://127.0.0.1:3187" &&
      !url.pathname.startsWith("/api/") &&
      !url.pathname.startsWith("/fixture/") &&
      !url.pathname.startsWith("/assets/") &&
      !url.pathname.endsWith(".svg"),
    (route) => route.fulfill({ path: "dist/index.html" }),
  );
}

async function routeMockPublicProfile(page: Page, handle: string) {
  await page.route(`**/api/${handle}/*`, (route) => {
    const url = route.request().url();
    const status = {
      state: "complete",
      progress: 1,
      info: { handle, rating: 1400 },
      updated: "2026-01-01",
      cooldown: 0,
    };
    if (url.endsWith("/acceptances")) return route.fulfill({ json: {} });
    if (url.endsWith("/practice")) {
      return route.fulfill({
        json: {
          catalog: 2,
          items: [
            {
              p: sampleProblem,
              role: "Warmup",
              summary: "Warmup match",
              why: "Calibrated warmup",
            },
          ],
        },
      });
    }
    return route.fulfill({
      json: url.includes("/overview")
        ? { status, stats: {}, events: [], ratings: [] }
        : status,
    });
  });
}

async function setServerV2Writes(page: Page, mode: "0" | "1" | "unset") {
  const res = await page.request.post(`/fixture/v2-writes/${mode}`);
  expect(res.ok()).toBe(true);
}

async function loginAndConfirmHandle(page: Page, subject: string, handle: string) {
  // Share the fixture cookie without loading the unrelated settings page.
  const login = await page.request.get(`/fixture/session/${subject}`, {
    maxRedirects: 0,
  });
  expect(login.status()).toBe(302);
  await page.goto(`/u/${handle}/revision`);
  await page.getByRole("button", { name: "Confirm training handle" }).click();
  await page.waitForURL("**/training/revision");
}

test.afterEach(async ({ page }) => {
  await setServerV2Writes(page, "1");
});

test("RV-01: isolates V2 guest data under cf-work-v2, survives legacy cf-work overwrites, detects concurrent tabs, and stays V1 in Stage 1", async ({
  context,
}) => {
  const tabA = await context.newPage();
  const tabB = await context.newPage();
  await routeBuiltAssets(tabA);
  await routeBuiltAssets(tabB);
  await routeMockPublicProfile(tabA, "sample");
  await routeMockPublicProfile(tabB, "sample");

  await setServerV2Writes(tabA, "1");
  await tabA.goto("/");

  // Seed legacy V1 note in cf-work:sample
  const seedV1 = {
    notes: {
      "1/A": {
        p: sampleProblem,
        note: "Original V1 note",
        mistake: "Other",
        assisted: false,
        stage: 0,
        due: 0,
      },
    },
    sessions: [],
  };
  await tabA.evaluate((doc) => {
    localStorage.setItem("cf-training-handle", "sample");
    localStorage.setItem("cf-work:sample", JSON.stringify(doc));
  }, seedV1);

  // Write order 1: V2 upgrades & grades Good -> legacy writer overwrites cf-work:sample
  await tabA.goto("/training/revision");
  await openJournalEntry(tabA);
  await expect(tabA.getByLabel("Mistake journal")).toHaveValue("Original V1 note");
  await tabA.getByRole("button", { name: /^Recalled/ }).click();
  await expect(tabA.getByText(/Review history \(1\)/)).toBeVisible();

  const storedAfterUpgrade = await tabA.evaluate(() => ({
    v2: JSON.parse(localStorage.getItem("cf-work-v2:sample") || "null"),
    v1: JSON.parse(localStorage.getItem("cf-work:sample") || "null"),
  }));
  expect(storedAfterUpgrade.v2.schemaVersion).toBe(2);
  expect(storedAfterUpgrade.v2.notes["1/A"].stage).toBe(1);
  expect(storedAfterUpgrade.v2.notes["1/A"].ease).toBe(2.15);
  expect(storedAfterUpgrade.v2.notes["1/A"].intervalDays).toBe(2);
  // Original V1 copy was preserved untouched
  expect(storedAfterUpgrade.v1.notes["1/A"].note).toBe("Original V1 note");
  expect(storedAfterUpgrade.v1.schemaVersion).toBeUndefined();

  // Simulate an open production-main tab overwriting cf-work:sample with a V1 edit + new legacy note
  await tabB.goto("/");
  await tabB.evaluate((probB) => {
    const legacy = JSON.parse(localStorage.getItem("cf-work:sample")!);
    legacy.notes["1/A"].note = "Edited in old main tab";
    legacy.notes["1/B"] = {
      p: probB,
      note: "Legacy-only from main",
      mistake: "Other",
      assisted: false,
      stage: 0,
      due: 0,
    };
    localStorage.setItem("cf-work:sample", JSON.stringify(legacy));
  }, sampleProblemB);

  // Reload V2 tab: upgraded V2 record MUST survive intact and surface explicit reconciliation
  await tabA.reload();
  await expect(tabA.getByText(/Legacy browser storage has divergent edits/)).toBeVisible();
  await expect(tabA.getByText(/Conflicting notes: 1\/A/)).toBeVisible();
  await openJournalEntry(tabA);
  await expect(tabA.getByText(/Review history \(1\)/)).toBeVisible();

  // Import non-conflicting legacy items only (adds 1/B, keeps V2 1/A intact!)
  await tabA.getByRole("button", { name: "Import non-conflicting legacy items" }).click();
  await expect(tabA.getByText(/Legacy browser storage has divergent edits/)).toHaveCount(0);
  const afterReconcile = await tabA.evaluate(() =>
    JSON.parse(localStorage.getItem("cf-work-v2:sample")!),
  );
  expect(afterReconcile.notes["1/A"].stage).toBe(1);
  expect(afterReconcile.notes["1/A"].note).toBe("Original V1 note");
  expect(afterReconcile.notes["1/B"].note).toBe("Legacy-only from main");

  // Two current-generation V2 tabs editing concurrently: second tab must NOT silently overwrite
  await tabB.goto("/training/revision");
  await openJournalEntry(tabB);
  await expect(tabB.getByLabel("Mistake journal").first()).toBeVisible();
  await openJournalEntry(tabA);
  // Edit in tabA and save
  await tabA.getByLabel("Mistake journal").first().fill("Tab A saved edit");
  await tabA.getByRole("button", { name: "Save note" }).first().click();
  await expect(tabA.getByRole("button", { name: "Save note" }).first()).toBeDisabled();

  await expect.poll(() => tabA.evaluate(() =>
    JSON.parse(localStorage["cf-work-v2:sample"]).notes["1/B"].note,
  )).toBe("Tab A saved edit");

  // Tab B tries to save stale state -> rejected cleanly without overwriting Tab A!
  await tabB.getByLabel("Mistake journal").first().fill("Tab B stale overwrite");
  await tabB.getByRole("button", { name: "Save note" }).first().click();
  await expect(tabB.getByText(/Guest workspace changed in another tab/)).toBeVisible();
  const afterConflict = await tabA.evaluate(() =>
    JSON.parse(localStorage.getItem("cf-work-v2:sample")!),
  );
  // 1/B (due now) is ordered before 1/A (upcoming +2d) in All view
  expect(afterConflict.notes["1/B"].note).toBe("Tab A saved edit");
  expect(afterConflict.notes["1/A"].note).toBe("Original V1 note");

  // Close tabB before changing cf-training-handle so tabB does not react via storage events
  // and issue an unmocked POST /api/stage1g/sync against cf_test.profiles.
  await tabB.close();

  // Stage 1 guest writes stay strictly V1 in cf-work:stage1g and never create cf-work-v2:stage1g
  await setServerV2Writes(tabA, "0");
  await routeMockPublicProfile(tabA, "stage1g");
  await tabA.evaluate((doc) => {
    localStorage.setItem("cf-training-handle", "stage1g");
    localStorage.setItem("cf-work:stage1g", JSON.stringify(doc));
  }, seedV1);
  await tabA.goto("/training/revision");
  await expect(tabA.getByText(/V1 compatibility mode/)).toBeVisible();
  await openJournalEntry(tabA);
  await tabA.getByLabel("Mistake journal").fill("Stage 1 guest note");
  await tabA.getByRole("button", { name: "Save note" }).click();
  await expect(tabA.getByRole("button", { name: "Save note" })).toBeDisabled();
  // Busy also disables Save. Wait for the actual commit before asserting.
  await expect.poll(() => tabA.evaluate(() => ({
    v2: localStorage.getItem("cf-work-v2:stage1g"),
    v1: JSON.parse(localStorage.getItem("cf-work:stage1g") || "null"),
  }))).toEqual({
    v2: null,
    v1: {
      ...seedV1,
      notes: { "1/A": { ...seedV1.notes["1/A"], note: "Stage 1 guest note" } },
    },
  });
});

test("RV-02: refuses 501st review before mutation, preserving history, due date, version, draft and export for V1 and V2", async ({
  page,
}) => {
  await routeBuiltAssets(page);
  await routeMockPublicProfile(page, "revlim");
  const subject = randomUUID();
  const baseReviews = Array.from({ length: 499 }, (_, i) => ({
    at: 1700000000000 + i * 60_000,
    ok: true,
  }));
  const seedGuest = {
    notes: {
      "1/A": {
        p: sampleProblem,
        note: "Initial note",
        mistake: "Other",
        assisted: false,
        stage: 2,
        due: 1700086400000,
        reviews: baseReviews,
      },
    },
    sessions: [],
  };

  // Start in Stage 2 (V2) as authenticated user
  await setServerV2Writes(page, "1");
  await page.goto("/");
  await page.evaluate((doc) => {
    localStorage.setItem("cf-work:revlim", JSON.stringify(doc));
  }, seedGuest);

  await loginAndConfirmHandle(page, subject, "revlim");
  await page.getByRole("button", { name: "Import guest data" }).click();
  await openJournalEntry(page);
  await expect(page.getByText("Review history (499)")).toBeVisible();

  // 499 -> 500 succeeds
  await page.getByRole("button", { name: /^Needed hint/ }).click();
  await expect(page.getByText("Review history (500)")).toBeVisible();

  const before501Export = await (await page.request.get("/api/private/export")).json();
  const note500 = before501Export.workspaces[0].data.notes["1/A"];
  expect(note500.reviews).toHaveLength(500);
  const oldestAt = note500.reviews[499].at;
  const dueAt500 = note500.due;

  // Type an unsaved draft, then attempt 501st review -> must refuse without PUT, preserving draft & history
  let putCount = 0;
  page.on("request", (req) => {
    if (req.method() === "PUT" && req.url().includes("/api/private/workspace/")) {
      putCount++;
    }
  });
  await page.getByLabel("Mistake journal").fill("Keep this unsaved draft");
  await page.getByRole("button", { name: /^Needed hint/ }).click();
  await expect(page.getByText(/500-review history limit/)).toBeVisible();
  await expect(page.getByLabel("Mistake journal")).toHaveValue("Keep this unsaved draft");
  expect(putCount).toBe(0);

  const after501Export = await (await page.request.get("/api/private/export")).json();
  const noteAfter = after501Export.workspaces[0].data.notes["1/A"];
  expect(noteAfter.reviews).toHaveLength(500);
  expect(noteAfter.reviews[499].at).toBe(oldestAt);
  expect(noteAfter.due).toBe(dueAt500);

  // Also verify Stage 1 V1 guest 499 -> 500 -> refused 501st
  await setServerV2Writes(page, "0");
  const guestPage = await page.context().newPage();
  await routeBuiltAssets(guestPage);
  await routeMockPublicProfile(guestPage, "revv1");
  // Sign out or use clean context for guest V1
  const cleanCtx = await page.context().browser()!.newContext({
    baseURL: "http://127.0.0.1:3187",
  });
  const gPage = await cleanCtx.newPage();
  await routeBuiltAssets(gPage);
  await routeMockPublicProfile(gPage, "revv1");
  await gPage.goto("/");
  await gPage.evaluate((doc) => {
    localStorage.setItem("cf-training-handle", "revv1");
    localStorage.setItem("cf-work:revv1", JSON.stringify(doc));
  }, seedGuest);
  await gPage.goto("/training/revision");
  await openJournalEntry(gPage);
  await expect(gPage.getByText("Review history (499)")).toBeVisible();
  await gPage.getByRole("button", { name: "Mark reviewed (V1)" }).click();
  await expect(gPage.getByText("Review history (500)")).toBeVisible();
  const v1Before = await gPage.evaluate(() => localStorage.getItem("cf-work:revv1"));
  await gPage.getByLabel("Mistake journal").fill("Unsaved V1 draft");
  await gPage.getByRole("button", { name: "Mark reviewed (V1)" }).click();
  await expect(gPage.getByText(/500-review history limit/)).toBeVisible();
  await expect(gPage.getByLabel("Mistake journal")).toHaveValue("Unsaved V1 draft");
  expect(await gPage.evaluate(() => localStorage.getItem("cf-work:revv1"))).toBe(v1Before);
  await cleanCtx.close();
  await guestPage.close();
});

test("RV-03 & RV-04: disables incompatible controls in Stage 1, preserves lossless V1 saves, rejects stale tabs across activation, and treats missing capability conservatively", async ({
  page,
}) => {
  await routeBuiltAssets(page);
  await routeMockPublicProfile(page, "stage1u");
  const subject = randomUUID();

  // Stage 1 with WORKSPACE_V2_WRITES unset (RV-04 safe default!)
  await setServerV2Writes(page, "unset");
  const v1Guest = {
    notes: {
      "1/B": {
        p: sampleProblemB,
        note: "Legacy B",
        mistake: "Other",
        assisted: false,
        stage: 0,
        due: 0,
      },
    },
    sessions: [
      {
        id: randomUUID(),
        created: 1700000000000,
        started: 1700000100000,
        state: "Active",
        settings: baseSettings,
        items: [
          { p: sampleProblem, role: "Warmup" },
          { p: sampleProblemB, role: "Core" },
        ],
      },
    ],
  };
  await page.goto("/");
  await page.evaluate((doc) => {
    localStorage.setItem("cf-work:stage1u", JSON.stringify(doc));
  }, v1Guest);

  await loginAndConfirmHandle(page, subject, "stage1u");
  await expect(page.getByText(/V1 compatibility mode/)).toBeVisible();
  await page.getByRole("button", { name: "Import guest data" }).click();

  // Revision: 4-grade SM-2 controls disabled; V1 binary review works losslessly
  await openJournalEntry(page);
  await expect(page.getByRole("button", { name: /^Hard \(/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: /^Good \(/ })).toBeDisabled();
  await page.getByRole("button", { name: "Mark reviewed (V1)" }).click();
  await expect(page.getByText("Review history (1)")).toBeVisible();

  // Practice: V2 controls disabled, lossless V1 controls enabled
  await page.getByRole("link", { name: "Practice", exact: true }).click();
  await expect(page.getByRole("button", { name: "Hint" }).first()).toBeDisabled();
  await expect(page.getByRole("button", { name: "Stuck" }).first()).toBeDisabled();
  await expect(page.getByRole("button", { name: "Skip" }).first()).toBeDisabled();
  await expect(page.getByRole("button", { name: "Wrap up & finish" })).toBeDisabled();

  // Generate session: + Bookmark is disabled in Stage 1 V1 mode
  await page.getByRole("button", { name: "Generate session" }).click();
  await expect(page.getByRole("button", { name: "+ Bookmark" })).toBeDisabled();

  // Lossless V1 outcomes & finish persist accurately as strict V1 in export
  await page.getByRole("button", { name: "Mark completed (V1)" }).first().click();
  await page.getByRole("button", { name: "Used editorial" }).first().click();
  await page.getByRole("button", { name: "Finish session" }).click();
  await expect(page.getByText("Completed", { exact: true })).toBeVisible();

  const exportedV1 = await (await page.request.get("/api/private/export")).json();
  const savedDoc = exportedV1.workspaces[0].data;
  expect(savedDoc.schemaVersion).toBeUndefined();
  expect(savedDoc.sessions[0].state).toBe("Completed");
  expect(savedDoc.sessions[0].items[0].method).toBe("Manual");
  expect(savedDoc.sessions[0].items[1].method).toBe("Editorial");
  expect(savedDoc.notes["1/B"].reviews).toHaveLength(1);
  expect(savedDoc.notes["1/B"].reviews[0].grade).toBeUndefined();

  // Stale tab across activation: load under Stage 2, then switch server back to Stage 1 before write -> 409!
  await setServerV2Writes(page, "1");
  await page.reload();
  await page.getByRole("button", { name: "Generate session" }).click();
  await setServerV2Writes(page, "0");
  const putPromise = page.waitForResponse(
    (r) => r.url().includes("/api/private/workspace/") && r.request().method() === "PUT",
  );
  await page.getByRole("button", { name: "+ Bookmark" }).click();
  const putRes = await putPromise;
  expect(putRes.status()).toBe(409);
  await expect(page.getByText(/V2 writes are not enabled/)).toBeVisible();

  // Missing server capability metadata (older server omitting workspaceSchema) -> conservative Stage 1
  const olderCtx = await page.context().browser()!.newContext({
    baseURL: "http://127.0.0.1:3187",
  });
  const olderPage = await olderCtx.newPage();
  await routeBuiltAssets(olderPage);
  await routeMockPublicProfile(olderPage, "older");
  await olderPage.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { enabled: false, user: null } }),
  );
  await olderPage.goto("/");
  await olderPage.evaluate(() => {
    localStorage.setItem("cf-training-handle", "older");
  });
  await olderPage.goto("/training/practice");
  await expect(olderPage.getByText(/V1 compatibility mode/)).toBeVisible();
  await olderCtx.close();
});

test("RV-05: detects distinct active sessions on import and lets user resolve explicitly without losing outcomes", async ({
  page,
}) => {
  await routeBuiltAssets(page);
  await routeMockPublicProfile(page, "conflictu");
  await setServerV2Writes(page, "1");
  const subject = randomUUID();

  const guestSessionId = randomUUID();

  // Login and create an active cloud session with a recorded outcome
  await loginAndConfirmHandle(page, subject, "conflictu");
  await page.getByRole("link", { name: "Practice", exact: true }).click();
  await page.getByRole("button", { name: "Generate session" }).click();
  await page.getByRole("button", { name: "Save session" }).click();
  await page.getByRole("button", { name: "Start practice" }).click();
  await page.getByRole("button", { name: "Solved solo" }).click();
  await expect(page.getByText("1 / 1 complete")).toBeVisible();

  // Seed a distinct active guest session with its own recorded outcome in cf-work-v2:conflictu
  const guestDoc = {
    schemaVersion: 2,
    notes: {},
    sessions: [
      {
        id: guestSessionId,
        created: 1700000000000,
        started: 1700000100000,
        state: "Active",
        settings: { ...baseSettings, mode: "Speed" },
        items: [
          {
            p: sampleProblemB,
            role: "Speed",
            eventId: "evt-guest-1",
            outcome: "attempted_stuck",
            recordedAt: 1700000200000,
          },
        ],
      },
    ],
  };
  // The opposite resolution must not abandon the cloud session if the merge fails.
  const oversized = {
    ...guestDoc,
    sessions: [
      ...guestDoc.sessions,
      ...Array.from({ length: 149 }, () => ({
        ...guestDoc.sessions[0], id: randomUUID(), state: "Completed",
      })),
    ],
  };
  await page.evaluate((doc) => {
    localStorage.setItem("cf-work-v2:conflictu", JSON.stringify(doc));
  }, oversized);
  const snapshot = async () =>
    (await page.request.get("/api/private/workspace/conflictu")).json();
  const before = await snapshot();
  expect(before.document.sessions[0].state).toBe("Active");
  await page.reload();
  await page.getByRole("button", { name: "Import guest data" }).click();
  await page.getByRole("button", { name: /Abandon cloud session/ }).click();
  await expect(page.getByRole("alert")).toContainText("150-session limit");
  expect(await snapshot()).toEqual(before);

  await page.evaluate((doc) => {
    localStorage.setItem("cf-work-v2:conflictu", JSON.stringify(doc));
  }, guestDoc);

  await page.reload();
  await page.getByRole("button", { name: "Import guest data" }).click();

  // Conflict resolution dialog appears instead of committing two active sessions
  await expect(
    page.getByRole("dialog", { name: "Choose which active session to keep" }),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: /Keep cloud session active & import guest session as Abandoned/,
    })
    .click();

  // Verify export: 1 Active cloud session + 1 Abandoned guest session, BOTH outcomes preserved!
  await expect(page.getByRole("button", { name: "Import guest data" })).toHaveCount(0);
  const exported = await (await page.request.get("/api/private/export")).json();
  const sessions = exported.workspaces[0].data.sessions as Array<{
    id: string;
    state: string;
    items: Array<{ outcome?: string }>;
  }>;
  expect(sessions).toHaveLength(2);
  expect(sessions.filter((s) => s.state === "Active")).toHaveLength(1);
  const abandonedGuest = sessions.find((s) => s.id === guestSessionId)!;
  expect(abandonedGuest.state).toBe("Abandoned");
  expect(abandonedGuest.items[0].outcome).toBe("attempted_stuck");
  const cloudActive = sessions.find((s) => s.state === "Active")!;
  expect(cloudActive.items[0].outcome).toBe("solved_independent");
});

test("RV-01: guest saves without Web Locks preserve storage and the draft", async ({ page }) => {
  await routeBuiltAssets(page);
  await routeMockPublicProfile(page, "lockless");
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "locks", { value: undefined });
  });
  await page.goto("/");
  const before = await page.evaluate((p) => {
    localStorage["cf-training-handle"] = "lockless";
    localStorage["cf-work:lockless"] = JSON.stringify({
      notes: { "1/A": { p, note: "original", mistake: "Other", assisted: false, stage: 0, due: 0 } },
      sessions: [],
    });
    return localStorage["cf-work:lockless"];
  }, sampleProblem);
  await page.goto("/training/revision");
  await openJournalEntry(page);
  const journal = page.getByLabel("Mistake journal");
  await journal.fill("unsaved");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByRole("alert")).toContainText("Web Locks");
  await expect(journal).toHaveValue("unsaved");
  expect(await page.evaluate(() => [
    localStorage.getItem("cf-work:lockless"),
    localStorage.getItem("cf-work-v2:lockless"),
    localStorage.getItem("cf-work-v2-meta:lockless"),
  ])).toEqual([before, null, null]);
});

test("RV-04: first guest upgrade rechecks activation and existing V2 stays editable", async ({ page }) => {
  await routeBuiltAssets(page);
  await routeMockPublicProfile(page, "gate");
  await page.goto("/u/gate/practice");
  await page.getByRole("button", { name: "Confirm training handle" }).click();
  await page.getByRole("button", { name: "Generate session" }).click();
  const bookmark = page.getByRole("button", { name: "+ Bookmark" });
  await expect(bookmark).toBeEnabled();
  await setServerV2Writes(page, "0");
  await bookmark.click();
  await expect(page.getByRole("alert")).toContainText("upgrades");
  const stored = () => page.evaluate(() => localStorage.getItem("cf-work-v2:gate"));
  expect(await stored()).toBeNull();
  await setServerV2Writes(page, "1");
  await bookmark.click();
  await expect.poll(stored).not.toBeNull();
  await setServerV2Writes(page, "0");
  await page.goto("/training/revision");
  await openJournalEntry(page, true);
  await page.getByLabel("Mistake journal").fill("still editable");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect.poll(async () => JSON.parse((await stored())!).notes["1/A"].note)
    .toBe("still editable");
});

test("RV-04: a workspace writer alone cannot activate upgrades without a session capability", async ({ page }) => {
  await routeBuiltAssets(page);
  await routeMockPublicProfile(page, "partial");
  await page.route("**/api/auth/session", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    delete json.workspaceSchema;
    await route.fulfill({ response, json });
  });
  await loginAndConfirmHandle(page, randomUUID(), "partial");
  await expect(page.getByText(/V1 compatibility mode/)).toBeVisible();
});
