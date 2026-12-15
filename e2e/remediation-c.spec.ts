import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

const problem10B = {
  contestId: 10,
  index: "B",
  name: "Cinema Cashier",
  rating: 1500,
  tags: ["implementation"],
};

const problem10C = {
  contestId: 10,
  index: "C",
  name: "Digital Root",
  rating: 1600,
  tags: ["math"],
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

async function loginAndConfirmHandle(page: Page, subject: string, handle: string) {
  // Share the fixture cookie without loading the unrelated settings page.
  const login = await page.request.get(`/fixture/session/${subject}`, {
    maxRedirects: 0,
  });
  expect(login.status()).toBe(302);
  await page.goto(`/u/${handle}/practice`);
  await page.getByRole("button", { name: "Confirm training handle" }).click();
  await page.waitForURL("**/training/practice");
}

test("RV-11: invalidates recommendation preview on guest import, drops delayed responses after import, and invalidates on public snapshot refresh", async ({
  page,
}) => {
  await routeBuiltAssets(page);

  let statusProgress = 1;
  let updatedStamp = "2026-01-01";
  let practiceCallCount = 0;
  const gate: { release: (() => void) | null } = { release: null };
  let delayNextPractice = false;
  const statusGate: { release: (() => void) | null } = { release: null };
  let delayNextStatus = false;

  await page.route("**/api/sample/*", async (route) => {
    const url = route.request().url();
    if (url.endsWith("/status") && delayNextStatus) {
      delayNextStatus = false;
      await new Promise<void>((resolve) => {
        statusGate.release = resolve;
      });
    }
    const status = {
      state: "complete",
      progress: statusProgress,
      info: { handle: "sample", rating: 1500 },
      updated: updatedStamp,
      cooldown: 0,
    };
    if (url.endsWith("/acceptances")) return route.fulfill({ json: {} });
    if (url.endsWith("/practice")) {
      practiceCallCount += 1;
      const body = route.request().postDataJSON() as {
        exclusions?: { completedIds?: string[]; openIds?: string[] };
      } | null;
      if (delayNextPractice) {
        delayNextPractice = false;
        await new Promise<void>((resolve) => {
          gate.release = resolve;
        });
      }
      const completed = new Set(body?.exclusions?.completedIds ?? []);
      const candidates = [problem10B, problem10C].filter(
        (p) => !completed.has(`${p.contestId}/${p.index}`),
      );
      return route.fulfill({
        json: {
          catalog: 2,
          items: candidates.map((p) => ({
            p,
            role: "Core",
            summary: "Calibrated core",
            why: "Calibrated core",
          })),
        },
      });
    }
    return route.fulfill({
      json: url.includes("/overview")
        ? { status, stats: {}, events: [], ratings: [] }
        : status,
    });
  });

  const subject = `rv11-${randomUUID()}`;
  await loginAndConfirmHandle(page, subject, "sample");

  // Seed a local guest workspace marking 10/B completed in a finished session
  await page.evaluate(
    ({ p, settings }) => {
      localStorage.setItem(
        "cf-work-v2:sample",
        JSON.stringify({
          schemaVersion: 2,
          notes: {},
          sessions: [
            {
              id: "00000000-0000-4000-8000-000000001111",
              state: "Completed",
              created: Date.now() - 3_600_000,
              started: Date.now() - 3_500_000,
              ended: Date.now() - 1_800_000,
              settings,
              items: [
                {
                  p,
                  role: "Core",
                  eventId: "evt-10b",
                  outcome: "solved_independent",
                  done: Date.now() - 1_800_000,
                  method: "Manual",
                  recordedAt: Date.now() - 1_800_000,
                },
              ],
            },
          ],
        }),
      );
    },
    { p: problem10B, settings: baseSettings },
  );
  await page.reload();

  // 1. Generate preview on empty cloud account -> contains 10/B and 10/C
  await page.getByRole("button", { name: "Generate session" }).click();
  await expect(page.getByText("Cinema Cashier")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save session" })).toBeVisible();

  // Import guest revision marking 10/B completed -> stale preview MUST be cleared immediately!
  await page.getByRole("button", { name: "Import guest data" }).click();
  await expect(page.getByRole("button", { name: "Save session" })).toHaveCount(0);
  await expect(
    page.getByText(/previous preview was cleared/i),
  ).toBeVisible();

  // Regenerating now excludes 10/B and returns only 10/C
  await page.getByRole("button", { name: "Generate session" }).click();
  await expect(page.getByText("Digital Root")).toBeVisible();
  await expect(page.getByText("Cinema Cashier")).toHaveCount(1); // Only in completed history, not preview

  // 2. Delayed generation response arriving AFTER a workspace mutation (open assignment) is dropped!
  const subject2 = `rv11-delayed-${randomUUID()}`;
  await loginAndConfirmHandle(page, subject2, "sample");
  await page.evaluate(
    ({ p, settings }) => {
      localStorage.setItem(
        "cf-work-v2:sample",
        JSON.stringify({
          schemaVersion: 2,
          notes: {},
          sessions: [
            {
              id: "00000000-0000-4000-8000-000000002222",
              state: "Planned",
              created: Date.now() - 60_000,
              settings,
              items: [{ p, role: "Core" }],
            },
          ],
        }),
      );
    },
    { p: problem10B, settings: baseSettings },
  );
  await page.reload();

  delayNextPractice = true;
  const countBefore = practiceCallCount;
  await page.getByRole("button", { name: "Generate session" }).click();
  await expect.poll(() => practiceCallCount).toBeGreaterThan(countBefore);

  // Import guest open session containing 10/B while generation is still in flight
  await page.getByRole("button", { name: "Import guest data" }).click();
  await expect(page.getByText("Cinema Cashier")).toBeVisible();

  // Now release the delayed pre-import generation response -> MUST be ignored (no Save session button!)
  gate.release?.();
  await page.waitForTimeout(300);
  await expect(page.getByRole("button", { name: "Save session" })).toHaveCount(0);

  // 3. Same-handle public snapshot refresh clears an existing preview:
  // Reload with /sync returning the older snapshot while /status is in flight;
  // generate a preview, then let /status resolve with the newer public snapshot!
  statusProgress = 1;
  updatedStamp = "2026-01-01";
  delayNextStatus = true;
  await page.reload();
  await page.getByRole("button", { name: "Generate session" }).click();
  await expect(page.getByRole("button", { name: "Save session" })).toBeVisible();
  await expect(page.getByText("Digital Root")).toBeVisible();

  statusProgress = 2;
  updatedStamp = "2026-01-02";
  statusGate.release?.();
  await expect(page.getByRole("button", { name: "Save session" })).toHaveCount(0);
  await expect(
    page.getByText(/previous preview was cleared/i),
  ).toBeVisible();
});
