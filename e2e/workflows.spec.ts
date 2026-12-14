import { test, expect } from "@playwright/test";
import { analyze, forensic, recommend } from "../server/analytics";
import type { Sub } from "../server/cf";
// Isolated fixtures. No live API requests during CI.
const sub: Sub = {
  id: 3,
  creationTimeSeconds: 1234,
  relativeTimeSeconds: 60,
  problem: {
    contestId: 1,
    index: "A",
    name: "Fixture",
    rating: 900,
    tags: ["math"],
  },
  author: { participantType: "CONTESTANT" },
  programmingLanguage: "Rust",
  verdict: "WRONG_ANSWER",
};
test.beforeEach(async ({ page }) => {
  await page.route("**/api/**", (route) => {
    const [, , h, action] = new URL(route.request().url()).pathname.split("/");
    if (h === "auth")
      return route.fulfill({ json: { enabled: false, user: null } });
    const status = {
      state: "complete",
      info: { handle: h },
      updated: "2026-01-01",
      progress: 1,
      cooldown: 0,
    };
    const overview = {
      status,
      ratings: [],
      stats: analyze([sub]),
      events: [1],
    };
    const fixtures: Record<string, unknown> = {
      acceptances: {},
      peers: { size: 0, means: null },
      sync: status,
      status,
      overview,
      practice: {
        catalog: 1,
        items: recommend([sub], [], undefined, "Balanced"),
      },
      contest: forensic([sub]),
      submissions: { rows: [sub], more: false },
    };
    return route.fulfill({ json: fixtures[action] });
  });
});
test("lookup, skills, contest, save, review and compare unrated handles", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Codeforces handle").fill("sample");
  await page.getByRole("button", { name: "Analyze" }).click();
  await expect(page.getByText("Unique solves", { exact: true })).toBeVisible();
  await page.locator("nav").getByText("skills").click();
  await expect(page.getByText("Low evidence", { exact: true })).toBeVisible();
  await page.locator("nav").getByText("contests").click();
  await expect(page.getByText(/1 failed/)).toBeVisible();
  await page.locator("nav").getByText("practice").click();
  await page.getByText("Generate session").click();
  await page.getByText("+ Save").click();
  await page.locator("nav").getByText("revision").click();
  await page.getByLabel("Mistake journal").fill("Check bounds");
  await page.getByRole("button", { name: "Complete" }).click();
  await page.reload();
  await expect(page.getByLabel("Mistake journal")).toHaveValue("Check bounds");
  await page.locator("nav").getByText("compare").click();
  await page.getByLabel("Peer handle").fill("second");
  await page.getByText("Compare profiles").click();
  await expect(page.getByText("0 shared rated contests")).toBeVisible();
});
test("mobile history and theme", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/u/sample/submissions");
  await expect(
    page.locator("td").filter({ hasText: "WRONG_ANSWER" }),
  ).toBeAttached();
  await page.getByLabel("Toggle theme").click();
  await expect(page.locator("[data-theme]")).toHaveAttribute(
    "data-theme",
    "dark",
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
});
test("queued and failed sync", async ({ page }) => {
  await page.route("**/api/sample/sync", (r) =>
    r.fulfill({ json: { state: "queued", progress: 0 } }),
  );
  await page.route("**/api/sample/status", async (r) => {
    await new Promise((done) => setTimeout(done, 500));
    await r.fulfill({
      json: { state: "failed", error: "Handle not found.", progress: 0 },
    });
  });
  await page.goto("/u/sample");
  await expect(page.getByText(/queued/)).toBeVisible();
  await expect(page.getByText(/Handle not found/)).toBeVisible();
});
test("uses date boundaries, hides tags and resumes training", async ({
  page,
}) => {
  await page.goto("/u/sample");
  await page.getByLabel("Timezone").click();
  await page.getByLabel("Search timezone").fill("Kolkata");
  await page.getByRole("option", { name: /Kolkata/ }).click();
  await page.getByLabel("From", { exact: true }).fill("2024-01-01");
  await page.getByLabel("To", { exact: true }).fill("2024-01-31");
  await expect(page.getByText(/Inclusive dates in Asia/)).toBeVisible();
  await page.locator("nav").getByText("practice").click();
  await page.getByText("Generate session").click();
  await expect(page.getByText("math", { exact: false })).toHaveCount(0);
  await page.getByText("Reveal tags & evidence").click();
  await expect(page.getByText(/math ·/)).toBeVisible();
  await page.getByText("Save session").click();
  await page.getByText("Start practice").click();
  await page.reload();
  await page.getByText("Mark solved").click();
  await page.getByText("Finish session").click();
  await expect(page.getByText("1 / 1 complete")).toBeVisible();
});
test("redesigned controls: handle switcher, skill details, session delete dialog and revision filters", async ({
  page,
}) => {
  await page.goto("/u/sample/skills");
  await page.getByRole("button", { name: "Read the model" }).click();
  await expect(page.getByText(/shrinkage with 8 neutral/)).toBeVisible();
  await page.getByRole("button", { name: /math/ }).click();
  await expect(page.getByText(/Official vs Practice/i)).toBeVisible();

  // Ctrl+K HandleSwitcher opens a single dialog and switches handle cleanly
  await page.keyboard.press("Control+k");
  await expect(page.getByLabel("Enter Codeforces handle")).toHaveCount(1);
  await page.getByLabel("Enter Codeforces handle").fill("second");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/u\/second/);

  // Practice session deletion uses accessible Radix confirmation dialog (no window.confirm)
  await page.locator("nav").getByText("practice").click();
  await page.getByText("Generate session").click();
  await page.getByText("+ Save").click();
  await page.getByText("Save session").click();
  await page.getByRole("button", { name: "Delete session" }).click();
  await expect(
    page.getByRole("dialog", { name: "Delete this training session?" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Confirm delete" }).click();
  await expect(page.getByText("My sessions")).toHaveCount(0);

  // Revision Due / Upcoming filter buttons work without errors
  await page.locator("nav").getByText("revision").click();
  await expect(
    page.getByRole("button", { name: /Due now \(1\)/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Upcoming \(0\)/ }).click();
  await expect(page.getByText("No problems in this view")).toBeVisible();
});

test("shows a blocked worker, stalled sync and Codeforces deadline on both lookup paths", async ({
  page,
}) => {
  const queued = { state: "queued", progress: 0, worker: "waiting-lock" };
  await page.route("**/api/first/sync", (r) => r.fulfill({ json: queued }));
  let blocked = true;
  await page.route("**/api/first/status", (r) =>
    blocked ? r.fulfill({ json: queued }) : r.fallback(),
  );
  await page.route("**/api/second/sync", (r) => r.fulfill({ json: queued }));
  let stalled = true;
  await page.route("**/api/second/status", (r) =>
    r.fulfill({
      json: stalled
        ? { ...queued, worker: "stalled" }
        : {
            ...queued,
            worker: "cooldown",
            deferredUntil: new Date(Date.now() + 60000).toISOString(),
          },
    }),
  );
  await page.goto("/compare/first/second");
  await expect(page.getByText(/Waiting for another sync worker/)).toBeVisible();
  blocked = false;
  await expect(page.getByText(/Sync stalled/)).toBeVisible({ timeout: 8000 });
  stalled = false;
  await expect(page.getByText(/Codeforces cooldown until/)).toBeVisible({
    timeout: 8000,
  });
});
