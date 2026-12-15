import { openJournalEntry } from "./journal";
import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

const problemA = {
  contestId: 1,
  index: "A",
  name: "Theatre Square",
  rating: 1200,
  tags: ["math"],
};

const problemB = {
  contestId: 1,
  index: "B",
  name: "Spreadsheets",
  rating: 1600,
  tags: ["implementation"],
};

const problemC = {
  contestId: 1,
  index: "C",
  name: "Ancient Berland Circus",
  rating: 1800,
  tags: ["geometry"],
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
          catalog: 3,
          items: [
            {
              p: problemB,
              role: "Core",
              summary: "Core match",
              why: "Calibrated core",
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

async function putWorkspaceViaApi(
  page: Page,
  handle: string,
  document: unknown,
) {
  const origin = new URL(page.url()).origin;
  const meRes = await page.request.get("/api/auth/session");
  expect(meRes.ok()).toBe(true);
  const me = await meRes.json();
  const headers = {
    "x-csrf": me.user.csrf,
    "x-training-version": String(me.user.trainingVersion),
    origin,
  };
  const getRes = await page.request.get(`/api/private/workspace/${handle}`, {
    headers,
  });
  expect(getRes.ok()).toBe(true);
  const snap = await getRes.json();
  const putRes = await page.request.put(`/api/private/workspace/${handle}`, {
    headers,
    data: { document, version: snap.version, importGuest: false },
  });
  expect(putRes.ok()).toBe(true);
  return putRes.json();
}

test.afterEach(async ({ page }) => {
  await page.request.post("/fixture/v2-writes/1");
});

test("RV-06: preserves unknown legacy assistance in session edit dropdown, review history, progress, and mastery gating", async ({
  page,
}) => {
  await routeBuiltAssets(page);
  await routeMockPublicProfile(page, "sample");
  const subject = `rv06-${randomUUID()}`;
  await loginAndConfirmHandle(page, subject, "sample");

  const now = Date.now();
  const sid = randomUUID();
  await putWorkspaceViaApi(page, "sample", {
    notes: {
      "1/A": {
        p: problemA,
        note: "Legacy binary note",
        mistake: "Edge case",
        assisted: false,
        stage: 5,
        due: now - 3_600_000,
        reviews: [
          { at: now - 1 * 86_400_000, ok: true },
          { at: now - 2 * 86_400_000, ok: true },
          { at: now - 3 * 86_400_000, ok: true },
          { at: now - 4 * 86_400_000, ok: true },
        ],
      },
    },
    sessions: [
      {
        id: sid,
        state: "Active",
        created: now - 7_200_000,
        started: now - 3_600_000,
        settings: baseSettings,
        items: [
          {
            p: problemA,
            role: "Warmup",
            done: now - 1_800_000,
            method: "Manual",
          },
        ],
      },
    ],
  });

  // 1. Practice view: legacy Manual item edit dropdown must NOT pre-select solved_independent
  await page.goto("/training/practice");
  await page.getByRole("button", { name: "Edit" }).click();
  const outcomeSelect = page.getByLabel("Outcome select 1");
  await expect(outcomeSelect).toHaveValue("");
  await expect(
    outcomeSelect.locator('option[value=""]'),
  ).toHaveText("Legacy completion (unknown assistance)");

  // 2. Revision view: binary legacy reviews render as "Success (legacy)" and mastery button is hidden
  await page.goto("/training/revision");
  await openJournalEntry(page);
  await page.getByRole("button", { name: /Review history/i }).click();
  await expect(page.getByText("Success (legacy)").first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Retire as Mastered/i }),
  ).toHaveCount(0);

  // 3. Progress view: 30d recall rate is not inflated by legacy binary reviews
  await page.goto("/training/progress");
  await expect(page.getByText(/4 legacy binary reviews/i)).toBeVisible();
  await expect(page.getByText("100%")).toHaveCount(0);
});

test("RV-07: reconciles disjoint cf-work and cf-plan keys on import, preserves originals, and handles malformed keys", async ({
  page,
}) => {
  await routeBuiltAssets(page);
  await routeMockPublicProfile(page, "sample");

  const workRaw = JSON.stringify({
    notes: {
      "1/B": {
        p: problemB,
        note: "Note from cf-work",
        mistake: "Other",
        assisted: false,
        stage: 0,
        due: 0,
      },
    },
    sessions: [],
  });
  const planRaw = JSON.stringify({
    "1/C": {
      p: problemC,
      note: "Note from cf-plan",
      mistake: "Edge case",
      assisted: false,
      stage: 0,
      due: 0,
    },
  });

  // 1. Import BOTH keys into an empty signed-in account
  const subject1 = `rv07-both-${randomUUID()}`;
  await loginAndConfirmHandle(page, subject1, "sample");
  await page.evaluate(
    ({ w, p }) => {
      localStorage.setItem("cf-work:sample", w);
      localStorage.setItem("cf-plan:sample", p);
    },
    { w: workRaw, p: planRaw },
  );
  await page.reload();

  await expect(
    page.getByText(/Include 1 legacy-only note\(s\) from cf-plan:sample/i),
  ).toBeVisible();
  await page.getByRole("button", { name: "Import guest data" }).click();

  await page.getByRole("button", { name: "List view" }).click();
  await expect(page.getByText("Note from cf-work")).toBeVisible();
  await expect(page.getByText("Note from cf-plan")).toBeVisible();

  // Verify originals in localStorage were preserved untouched
  const stored = await page.evaluate(() => ({
    work: localStorage.getItem("cf-work:sample"),
    plan: localStorage.getItem("cf-plan:sample"),
  }));
  expect(stored.work).toBe(workRaw);
  expect(stored.plan).toBe(planRaw);

  // 2. Unchecking legacy-only imports only cf-work
  const subject2 = `rv07-primary-${randomUUID()}`;
  await loginAndConfirmHandle(page, subject2, "sample");
  await page.evaluate(
    ({ w, p }) => {
      localStorage.setItem("cf-work:sample", w);
      localStorage.setItem("cf-plan:sample", p);
    },
    { w: workRaw, p: planRaw },
  );
  await page.reload();

  const checkbox = page.getByRole("checkbox");
  await checkbox.uncheck();
  await page.getByRole("button", { name: "Import guest data" }).click();

  await page.getByRole("button", { name: "List view" }).click();
  await expect(page.getByText("Note from cf-work")).toBeVisible();
  await expect(page.getByText("Note from cf-plan")).toHaveCount(0);

  // 3. Malformed-only local storage shows non-destructive warning banner
  const subject3 = `rv07-malformed-${randomUUID()}`;
  await loginAndConfirmHandle(page, subject3, "sample");
  await page.evaluate(() => {
    localStorage.setItem("cf-work:sample", "{corrupt");
    localStorage.removeItem("cf-plan:sample");
    localStorage.removeItem("cf-work-v2:sample");
  });
  await page.reload();
  await expect(
    page.getByText(/Unable to read local guest storage for/i),
  ).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("cf-work:sample")),
  ).toBe("{corrupt");
});

test("RV-08: keeps WrapUpDialog open with drafts intact on rejected/failed saves and succeeds on retry", async ({
  page,
}) => {
  await routeBuiltAssets(page);
  await routeMockPublicProfile(page, "sample");
  const subject = `rv08-${randomUUID()}`;
  await loginAndConfirmHandle(page, subject, "sample");

  const now = Date.now();
  const sid = randomUUID();
  await putWorkspaceViaApi(page, "sample", {
    schemaVersion: 2,
    notes: {},
    sessions: [
      {
        id: sid,
        state: "Active",
        created: now - 3_600_000,
        started: now - 1_800_000,
        settings: baseSettings,
        items: [
          {
            p: problemA,
            role: "Warmup",
            eventId: "evt-rv08",
            outcome: "solved_editorial",
            done: now - 600_000,
            method: "Editorial",
            recordedAt: now - 600_000,
          },
        ],
      },
    ],
  });

  // Reject with 400, 500 and 409 before allowing a retry
  let putAttempts = 0;
  await page.route("**/api/private/workspace/sample", async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    putAttempts += 1;
    if (putAttempts === 1) {
      return route.fulfill({
        status: 400,
        json: { error: "Validation rejected by server" },
      });
    }
    if (putAttempts === 2) {
      return route.fulfill({
        status: 500,
        json: { error: "Transient server failure" },
      });
    }
    if (putAttempts === 3) {
      return route.fulfill({
        status: 409,
        json: { error: "Workspace conflict" },
      });
    }
    return route.continue();
  });

  await page.goto("/training/practice");
  await page.getByRole("button", { name: "Wrap up & finish" }).click();
  const dialog = page.getByRole("dialog", { name: "Session wrap-up" });
  await expect(dialog).toBeVisible();

  const takeaway500 = "A".repeat(500);
  const input = dialog.getByLabel("Wrap-up takeaway 1");
  await expect(input).toHaveAttribute("maxlength", "500");
  await input.fill(takeaway500);
  await expect(input).toHaveValue(takeaway500);

  // Attempt 1 -> 400 rejected: dialog stays open, error shown, draft preserved
  await dialog.getByRole("button", { name: "Confirm & complete" }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText("Validation rejected");
  await expect(input).toHaveValue(takeaway500);

  // Attempt 2 -> 500 transient error: dialog still open, draft preserved
  await dialog.getByRole("button", { name: "Confirm & complete" }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText("Transient server failure");
  await expect(input).toHaveValue(takeaway500);

  await dialog.getByRole("button", { name: "Confirm & complete" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Workspace conflict");
  await expect(input).toHaveValue(takeaway500);

  // Attempt 4 -> succeeds without retyping!
  await dialog.getByRole("button", { name: "Confirm & complete" }).click();
  await expect(dialog).toHaveCount(0);

  const res = await page.request.get("/api/private/workspace/sample");
  const snap = await res.json();
  expect(snap.document.sessions[0].state).toBe("Completed");
  expect(snap.document.sessions[0].items[0].reflection).toBe(takeaway500);
});

test("RV-09: completing a stuck problem in a later session clears its retry reminder cleanly", async ({
  page,
}) => {
  await routeBuiltAssets(page);
  await routeMockPublicProfile(page, "sample");
  const subject = `rv09-${randomUUID()}`;
  await loginAndConfirmHandle(page, subject, "sample");

  const now = Date.now();
  const s1 = randomUUID();
  const s2 = randomUUID();
  // Seed workspace with an active retry reminder (from earlier stuck S1) and a new active retry session S2
  await putWorkspaceViaApi(page, "sample", {
    schemaVersion: 2,
    notes: {
      "1/B": {
        p: problemB,
        note: "Got stuck on coordinate conversion",
        mistake: "Edge case",
        assisted: false,
        stage: 0,
        due: now - 3_600_000,
        kind: "retry",
        state: "active",
        ease: 2.1,
        intervalDays: 2,
        lapses: 0,
        everCompleted: false,
        createdAt: now - 3 * 86_400_000,
      },
    },
    sessions: [
      {
        id: s2,
        state: "Active",
        created: now - 1_800_000,
        started: now - 900_000,
        settings: { ...baseSettings, mode: "Retry", count: 1 },
        items: [{ p: problemB, role: "Retry" }],
      },
      {
        id: s1,
        state: "Completed",
        created: now - 3 * 86_400_000,
        started: now - 3 * 86_400_000,
        ended: now - 3 * 86_400_000 + 3600_000,
        settings: baseSettings,
        items: [
          {
            p: problemB,
            role: "Core",
            outcome: "attempted_stuck",
            mistake: "Edge case",
            recordedAt: now - 3 * 86_400_000 + 1800_000,
          },
        ],
      },
    ],
  });

  // Mark problem solved independently and finish session without re-queuing
  await page.goto("/training/practice");
  await page.getByRole("button", { name: "Solved solo" }).click();
  await page.getByRole("button", { name: "Wrap up & finish" }).click();
  const dialog = page.getByRole("dialog", { name: "Session wrap-up" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Confirm & complete" }).click();
  await expect(dialog).toHaveCount(0);

  // Verify backend record is resolved bookmark with due=0 and everCompleted=true
  const res = await page.request.get("/api/private/workspace/sample");
  const snap = await res.json();
  expect(snap.document.notes["1/B"].kind).toBe("bookmark");
  expect(snap.document.notes["1/B"].due).toBe(0);
  expect(snap.document.notes["1/B"].everCompleted).toBe(true);
  expect(snap.document.notes["1/B"].note).toContain(
    "Got stuck on coordinate conversion",
  );

  // Revision view shows 0 Retry Reminders and 1 Bookmark
  await page.goto("/training/revision");
  await expect(page.getByText(/Retry Reminders \(0\)/i)).toBeVisible();
  await expect(page.getByText(/Bookmarks \(1\)/i)).toBeVisible();
});

test("RV-16: handles 500-note capacity cleanly on bookmark and wrap-up without uncaught page errors", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  await routeBuiltAssets(page);
  await routeMockPublicProfile(page, "sample");
  const subject = `rv16-${randomUUID()}`;
  await loginAndConfirmHandle(page, subject, "sample");

  const now = Date.now();
  const notes: Record<string, unknown> = {};
  for (let i = 0; i < 500; i++) {
    notes[`${5000 + i}/A`] = {
      p: {
        contestId: 5000 + i,
        index: "A",
        name: `Seed ${i}`,
        rating: 1200,
        tags: ["math"],
      },
      note: "",
      mistake: "Unclassified",
      assisted: false,
      stage: 0,
      due: 0,
      kind: "bookmark",
      state: "active",
    };
  }
  const sid = randomUUID();
  await putWorkspaceViaApi(page, "sample", {
    schemaVersion: 2,
    notes,
    sessions: [
      {
        id: sid,
        state: "Active",
        created: now - 3_600_000,
        started: now - 1_800_000,
        settings: baseSettings,
        items: [
          {
            p: problemC,
            role: "Core",
            outcome: "attempted_stuck",
            recordedAt: now - 600_000,
          },
        ],
      },
    ],
  });

  await page.goto("/training/practice");

  // 1. Generating and clicking + Bookmark at 500 notes surfaces clear error with zero pageerror
  await page.getByRole("button", { name: "Generate" }).click();
  await page.getByRole("button", { name: "+ Bookmark" }).click();
  await expect(page.getByText(/500-problem limit/i).first()).toBeVisible();
  expect(pageErrors).toEqual([]);

  // 2. Wrap-up trying to queue new retry note 1/C keeps dialog open with limit error
  await page.getByRole("button", { name: "Wrap up & finish" }).click();
  const dialog = page.getByRole("dialog", { name: "Session wrap-up" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Confirm & complete" }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText(/500-problem limit/i);
  expect(pageErrors).toEqual([]);

  // 3. Deselecting queue action (Do not queue) succeeds cleanly
  await dialog.getByLabel("Queue action 1").getByText("Skip queue").click();
  await dialog.getByRole("button", { name: "Confirm & complete" }).click();
  await expect(dialog).toHaveCount(0);

  const res = await page.request.get("/api/private/workspace/sample");
  const snap = await res.json();
  expect(snap.document.sessions[0].state).toBe("Completed");
  expect(Object.keys(snap.document.notes)).toHaveLength(500);
  expect(snap.document.notes["1/C"]).toBeUndefined();
  expect(pageErrors).toEqual([]);
});
