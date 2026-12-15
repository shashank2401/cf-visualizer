import { openJournalEntry } from "./journal";
import { test, expect, type Page } from "@playwright/test";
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
    type: "PROGRAMMING",
    rating: 900,
    tags: ["math"],
  },
  author: { participantType: "CONTESTANT" },
  programmingLanguage: "Rust",
  verdict: "WRONG_ANSWER",
};
async function enterPractice(page: Page) {
  await page
    .getByRole("navigation", { name: "Explore navigation" })
    .getByRole("link", { name: /My Training/ })
    .click();
  await page.getByRole("button", { name: "Confirm training handle" }).click();
  await page.getByRole("link", { name: "Practice", exact: true }).click();
}
test.beforeEach(async ({ page }) => {
  // Routing disables Chromium's HTTP cache. Reuse built assets and the SPA
  // shell locally so repeated fixture navigations cannot exhaust the shared
  // loopback rate limit (180 req/min) alongside e2e/account.spec.ts.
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
      !url.pathname.startsWith("/assets/") &&
      !url.pathname.endsWith(".svg"),
    (route) => route.fulfill({ path: "dist/index.html" }),
  );
  await page.route("**/api/**", (route) => {
    const [, , h, action] = new URL(route.request().url()).pathname.split("/");
    if (h === "auth")
      return route.fulfill({
        json: {
          enabled: false,
          user: null,
          workspaceSchema: { readerVersion: 2, writerVersion: 2 },
        },
      });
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
  await page.getByRole("link", { name: "Skill Map", exact: true }).click();
  await expect(page.getByText("Low evidence", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Contests", exact: true }).click();
  await expect(page.getByText(/1 failed/)).toBeVisible();
  await enterPractice(page);
  await page.getByText("Generate session").click();
  await page.getByText("+ Bookmark").click();
  await page.getByRole("link", { name: "Revision & Journal" }).click();
  await openJournalEntry(page, true);
  await page.getByLabel("Mistake journal").fill("Check bounds");
  await page.getByRole("button", { name: /^Recalled/ }).click();
  await page.reload();
  await openJournalEntry(page);
  await expect(page.getByLabel("Mistake journal")).toHaveValue("Check bounds");
  await page.getByRole("link", { name: "Explore", exact: true }).click();
  await page.getByRole("link", { name: "Compare", exact: true }).click();
  await page.getByLabel("Peer handle").fill("second");
  await page.getByText("Compare profiles").click();
  await expect(page.getByText("0 shared rated contests")).toBeVisible();
});
test("mobile history and theme", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/u/sample/submissions");
  await expect(
    page.locator("td").filter({ hasText: "Wrong Answer" }),
  ).toBeAttached();
  await page.getByLabel("Open navigation").click();
  await page.getByRole("dialog").getByLabel("Toggle theme").click();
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
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByLabel("Timezone").click();
  await page.getByLabel("Search timezone").fill("Kolkata");
  await page.getByRole("option", { name: /Kolkata/ }).click();
  await page.getByLabel("From", { exact: true }).fill("2024-01-01");
  await page.getByLabel("To", { exact: true }).fill("2024-01-31");
  await expect(page.getByText(/Inclusive dates in Asia/)).toBeVisible();
  await enterPractice(page);
  await page.getByText("Generate session").click();
  await expect(page.getByText("math", { exact: false })).toHaveCount(0);
  await page.getByText("Reveal tags & evidence").click();
  await expect(page.getByText(/math ·/)).toBeVisible();
  await page.getByText("Save session").click();
  await page.getByText("Start practice").click();
  await page.reload();
  await page.getByText("Solved solo").click();
  await page.getByText("Finish without wrap-up").click();
  await expect(page.getByText("1 / 1 complete")).toBeVisible();
});
test("redesigned controls: handle switcher, skill details, session delete dialog and revision filters", async ({
  page,
}) => {
  await page.goto("/u/sample/skills");
  await page.getByRole("button", { name: "How estimates work" }).click();
  await expect(page.getByText(/shrinkage with 8 neutral/)).toBeVisible();
  await page.getByRole("button", { name: /math/i }).click();
  await expect(page.getByText(/Official vs Practice/i)).toBeVisible();

  // Ctrl+K HandleSwitcher opens a single dialog and switches handle cleanly
  await page.keyboard.press("Control+k");
  await expect(page.getByLabel("Enter Codeforces handle")).toHaveCount(1);
  await page.getByLabel("Enter Codeforces handle").fill("second");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/u\/second/);

  // Practice session deletion uses accessible Radix confirmation dialog (no window.confirm)
  await enterPractice(page);
  await page.getByText("Generate session").click();
  await page.getByText("+ Bookmark").click();
  await page.getByText("Save session").click();
  await page.getByRole("button", { name: "Delete session" }).click();
  await expect(
    page.getByRole("dialog", { name: "Delete this training session?" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Confirm delete" }).click();
  await expect(page.getByRole("button", { name: "Saved sessions" })).toHaveCount(0);

  // Untouched bookmarks must appear in Bookmarks, never as overdue revision tasks
  await page.getByRole("link", { name: "Revision & Journal" }).click();
  await expect(
    page.getByRole("button", { name: /Due now \(0\)/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Bookmarks \(1\)/ }),
  ).toBeVisible();
  const upcoming = page.getByRole("button", { name: /Upcoming \(0\)/ });
  await upcoming.click();
  await expect(upcoming).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: /Upcoming \(0\)/ }).click();
  await expect(upcoming.locator("..").getByText("Nothing here yet.")).toBeVisible();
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
  await expect(
    page.getByText(/first · Queued. Waiting for another sync worker/),
  ).toBeVisible();
  blocked = false;
  await expect(page.getByText(/second · Sync stalled/)).toBeVisible({
    timeout: 8000,
  });
  stalled = false;
  await expect(
    page.getByText(/second · Codeforces cooldown until/),
  ).toBeVisible({
    timeout: 8000,
  });
});

test("shows partial retries on mobile and keeps comparison snapshots usable through manual recovery", async ({
  page,
}) => {
  const pending = {
    state: "queued",
    info: { handle: "sample" },
    progress: 500,
    partial: true,
    retryCount: 2,
    nextRetryAt: new Date(Date.now() + 45000).toISOString(),
    worker: "backoff",
  };
  await page.route("**/api/sample/{sync,status}", (route) =>
    route.fulfill({ json: pending }),
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/u/sample");
  await expect(page.getByText(/Automatic retry 2 of 4/)).toBeVisible();
  await expect(page.getByText(/Partial history/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );

  await page.setViewportSize({ width: 1200, height: 850 });
  let retried = false;
  await page.route("**/api/second/sync?force=1", (route) => {
    retried = true;
    return route.fulfill({ json: pending });
  });
  await page.route("**/api/second/{sync,status}", (route) =>
    route.fulfill({
      json: {
        info: { handle: "second" },
        progress: 1,
        updated: "2026-01-01",
        cooldown: 0,
        state: retried ? "complete" : "failed",
        error: retried ? null : "Automatic retries exhausted.",
      },
    }),
  );
  await page.goto("/compare/sample/second");
  await expect(page.getByText(/Automatic retry 2 of 4/)).toBeVisible();
  await expect(
    page.getByText(/Automatic retries exhausted.*last successful snapshot/),
  ).toBeVisible();
  await expect(page.getByText("0 shared rated contests")).toBeVisible();
  await page.getByRole("button", { name: "Retry sync for second" }).click();
  await expect(page.getByText(/Automatic retries exhausted/)).toHaveCount(0);
  expect(retried).toBe(true);
});

test("shows structured recommendation diagnostics with one-click recovery and per-item spoiler reveal", async ({
  page,
}) => {
  await page.route("**/api/sample/practice", async (route) => {
    const body = route.request().postDataJSON() as {
      options?: { mode?: string; fresh?: boolean };
    };
    const opts = body?.options;
    if (opts?.mode === "Retry" && opts?.fresh) {
      return route.fulfill({
        json: {
          version: 2,
          catalog: 1,
          target: 1000,
          effectiveRating: null,
          fallbackApplied: null,
          diagnostics: {
            catalogSize: 1,
            legacyUntypedCatalogCount: 0,
            requestedCount: 4,
            timeBudgetSlots: 4,
            effectiveSlotCount: 4,
            poolSize: 1,
            afterFormatSafety: 1,
            afterCompletionExclusion: 1,
            afterFreshFilter: 0,
            afterTopicFilter: 0,
            afterRangeFilter: 0,
            afterModeEligibility: 0,
            afterDifficultyWindow: 0,
            insufficientSkillEvidence: true,
            noConfirmedWeaknesses: true,
            bottleneck: "conflict_fresh_retry",
            explanation:
              'Retry targets previously attempted problems, which conflicts with "Fresh only".',
            suggestedActions: [
              { label: "Turn off Fresh only", patch: { fresh: false } },
            ],
          },
          items: [],
        },
      });
    }
    return route.fulfill({
      json: {
        version: 2,
        catalog: 1,
        target: 1000,
        effectiveRating: null,
        fallbackApplied: null,
        diagnostics: {
          catalogSize: 1,
          legacyUntypedCatalogCount: 0,
          requestedCount: 4,
          timeBudgetSlots: 4,
          effectiveSlotCount: 4,
          poolSize: 1,
          afterFormatSafety: 1,
          afterCompletionExclusion: 1,
          afterFreshFilter: 1,
          afterTopicFilter: 1,
          afterRangeFilter: 1,
          afterModeEligibility: 1,
          afterDifficultyWindow: 1,
          insufficientSkillEvidence: true,
          noConfirmedWeaknesses: true,
          bottleneck: "partial_pool",
          explanation:
            "Found 1 of 4 matching problems under your active constraints.",
          suggestedActions: [],
        },
        items: recommend([sub], [], undefined, "Retry"),
      },
    });
  });

  await page.goto("/u/sample/practice");
  await page.getByRole("button", { name: "Confirm training handle" }).click();
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await page.getByText("Fine-tune difficulty").click();
  await page.getByLabel("Fresh only").check();
  await page.getByRole("button", { name: "Generate session" }).click();
  await expect(page.getByText(/conflicts with "Fresh only"/)).toBeVisible();

  await page.getByRole("button", { name: "Turn off Fresh only" }).click();
  await expect(page.getByText("Fixture")).toBeVisible();
  // Tags stay hidden by default
  await expect(page.getByText("math", { exact: false })).toHaveCount(0);
  // Per-item reveal exposes tags and rationale
  await page.getByLabel("Reveal tags for problem 1").click();
  await expect(page.getByText(/math ·/)).toBeVisible();
});

test("keeps public scouting out of guest training and requires an explicit per-item acceptance", async ({
  page,
}) => {
  const trainingCalls: string[] = [];
  page.on("request", (r) => {
    if (
      /\/(acceptances|practice)$|\/api\/private\//.test(r.url()) &&
      r.url().includes("/api/")
    )
      trainingCalls.push(new URL(r.url()).pathname);
  });
  await page.goto("/training");
  await page.getByLabel("Codeforces training handle").fill("bad/name");
  await page.getByRole("button", { name: "Confirm training handle" }).click();
  await expect(page.getByRole("alert")).toContainText("letters");
  await page.getByLabel("Codeforces training handle").fill("Sample");
  await page.getByRole("button", { name: "Confirm training handle" }).click();
  await expect(page.getByText("Training with", { exact: false })).toContainText(
    "sample",
  );
  await page.goto("/u/second/skills");
  await expect(page.getByText("Low evidence", { exact: true })).toBeVisible();
  expect(trainingCalls).toEqual([]);
  expect(
    await page.evaluate(() => localStorage.getItem("cf-training-handle")),
  ).toBe("sample");
  await page.goto("/u/second/practice?topic=math&mode=Speed&extra=ignore");
  await expect(page.getByRole("alert")).toContainText(
    "This link is for second",
  );
  await page.getByRole("link", { name: "Continue with sample" }).click();
  await expect(page).toHaveURL(/\/training\/practice\?topic=math&mode=Speed$/);
  await expect(page.getByPlaceholder("Any tag")).toHaveValue("math");
  const request = page.waitForRequest("**/api/sample/practice");
  await page.getByText("Generate session").click();
  expect((await request).postDataJSON().options).toMatchObject({
    topic: "math",
    mode: "Speed",
  });
  await page.getByText("Save session").click();
  await page.route("**/api/sample/acceptances", (route) => {
    const t = Date.now() + 1000;
    return route.fulfill({ json: { "1/A": [t, t] } });
  });
  await page.getByText("Start practice").click();
  await expect(
    page.getByText("Accepted on Codeforces!", { exact: false }),
  ).toBeVisible();
  await expect(page.getByText("0 / 1 complete")).toBeVisible();
  await page.getByLabel("More options 1").click();
  await page.getByLabel("Difficulty feedback 1").getByText("Hard").click();
  await page.getByRole("link", { name: "Today" }).click();
  await expect(page.getByText("Resume session")).toBeVisible();
  await page.getByText("Resume session").click();
  await page.getByText("Finish without wrap-up").click();
  await expect(page.getByText("0 / 1 complete")).toBeVisible();
  expect(trainingCalls).toEqual([
    "/api/sample/practice",
    "/api/sample/acceptances",
  ]);
  await page.getByRole("link", { name: "Progress & History" }).click();
  await expect(page.getByText("Completed", { exact: true })).toBeVisible();
});

test("switches guest workspaces on mobile and preserves legacy notes and drafts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.setItem(
      "cf-plan:sample",
      JSON.stringify({
        "1/A": {
          p: { contestId: 1, index: "A", name: "Legacy", tags: [] },
          note: "A only",
          mistake: "Other",
          assisted: false,
          stage: 0,
          due: 0,
        },
      }),
    );
  });
  await page.goto("/u/sample/revision");
  await expect(page.getByLabel("Mistake journal")).toHaveCount(0);
  await page.getByRole("button", { name: "Confirm training handle" }).click();
  await openJournalEntry(page);
  await expect(page.getByLabel("Mistake journal")).toHaveValue("A only");
  await page.getByLabel("Mistake journal").fill("An unsaved draft");
  await page.getByRole("link", { name: "Today" }).click();
  await page.getByText("Review due problems").click();
  await openJournalEntry(page);
  await expect(page.getByLabel("Mistake journal")).toHaveValue(
    "An unsaved draft",
  );
  await page.getByText("Save note").click();
  await expect(page.getByText("Save note")).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await page.getByLabel("Open navigation").click();
  await page.getByRole("link", { name: "Switch handle" }).click();
  await page.getByLabel("Codeforces training handle").fill("second");
  await page.getByRole("button", { name: "Confirm switch" }).click();
  await expect(
    page.getByText("No saved problems in revision yet"),
  ).toBeVisible();
  await page.goto("/u/sample/revision");
  await page.getByRole("button", { name: "Confirm switch" }).click();
  await page.waitForURL("**/training/revision");
  await page.reload();
  await openJournalEntry(page);
  await expect(page.getByLabel("Mistake journal")).toHaveValue(
    "An unsaved draft",
  );
  await page.goto("/u/sample/practice?mode=unknown&topic=%3Cinvalid%3E");
  await expect(page).toHaveURL(/\/training\/practice$/);
  await expect(page.getByPlaceholder("Any tag")).toHaveValue("");
});

function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test("drops late workspace responses across account changes, even on the same handle", async ({
  page,
}) => {
  let user: {
    csrf: string;
    trainingHandle: string;
    trainingVersion: number;
    zone: string;
    preferred: null;
  } | null = {
    csrf: "first",
    trainingHandle: "sample",
    trainingVersion: 1,
    zone: "UTC",
    preferred: null,
  };
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { user, enabled: true } }),
  );
  const first = gate();
  const release = gate();
  const finished = gate();
  await page.route("**/api/private/workspace/sample", async (route) => {
    const old = route.request().headers()["x-csrf"] === "first";
    if (old) {
      first.resolve();
      await release.promise;
    }
    await route.fulfill({
      json: {
        version: 1,
        document: {
          sessions: [],
          notes: {
            "1/A": {
              p: { contestId: 1, index: "A", name: "Test", tags: [] },
              note: old ? "Old account" : "Current account",
              mistake: "Other",
              assisted: false,
              stage: 0,
              due: 0,
            },
          },
        },
      },
    });
    if (old) finished.resolve();
  });
  const notify = () =>
    page.evaluate(() => {
      const c = new BroadcastChannel("cf-account");
      c.postMessage("changed");
      c.close();
    });
  await page.goto("/training/revision");
  await first.promise;
  user = { ...user, csrf: "second" };
  await notify();
  await openJournalEntry(page);
  await expect(page.getByLabel("Mistake journal")).toHaveValue(
    "Current account",
  );
  release.resolve();
  await finished.promise;
  await expect(page.getByLabel("Mistake journal")).toHaveValue(
    "Current account",
  );
  user = null;
  await notify();
  await expect(page.getByText("Choose your training handle")).toBeVisible();
  await expect(page.getByLabel("Mistake journal")).toHaveCount(0);
});

test("switching away from an active guest session cancels the old generation and preserves private exclusions", async ({
  page,
}) => {
  const generating = gate();
  const release = gate();
  let calls = 0;
  await page.route("**/api/sample/practice", async (route) => {
    if (++calls !== 2) return route.fallback();
    generating.resolve();
    await release.promise;
    await route.fallback();
  });
  await page.goto("/u/sample/practice");
  await page.getByRole("button", { name: "Confirm training handle" }).click();
  await page.getByText("Generate session").click();
  await page.getByText("Save session").click();
  await page.getByText("Start practice").click();
  await page.getByText("Generate session").click();
  await generating.promise;
  const tab = await page.context().newPage();
  await tab.route("**/api/**", (route) =>
    route.fulfill({ json: { user: null } }),
  );
  await tab.goto("/training?switch=1");
  await tab.getByLabel("Codeforces training handle").fill("second");
  await tab.getByRole("button", { name: "Confirm switch" }).click();
  await expect(page.getByText(/Training with second/)).toBeVisible();
  release.resolve();
  await tab.close();
  await expect(page.getByRole("button", { name: "Saved sessions" })).toHaveCount(0);
  const request = page.waitForRequest("**/api/second/practice");
  await page.getByText("Generate session").click();
  expect((await request).postDataJSON().exclusions.openIds).toEqual([]);
  await page.goto("/u/sample/practice");
  await page.getByRole("button", { name: "Confirm switch" }).click();
  await expect(page.getByText("Solved solo")).toBeVisible();
  const retry = page.waitForRequest("**/api/sample/practice");
  await page.getByText("Generate session").click();
  expect((await retry).postDataJSON().exclusions.openIds).toEqual(["1/A"]);
  // A previously solved item may also have a new OK during this session.
  await page.route("**/api/sample/acceptances", (route) =>
    route.fulfill({ json: { "1/A": [1000, Date.now()] } }),
  );
  await page.reload();
  await expect(page.getByText("Previously solved")).toBeVisible();
  await expect(page.getByText("0 / 1 complete")).toBeVisible();
  await page.getByRole("button", { name: "Solo" }).click();
  await page.reload();
  await expect(page.getByText("1 / 1 complete")).toBeVisible();
  await expect(page.getByText("Independent", { exact: true })).toBeVisible();
});

test("M5 full adaptive learning loop: Generate -> Save -> Start -> Outcome -> Wrap-up -> Revise -> Next session with updated feedback", async ({
  page,
}) => {
  await page.goto("/u/sample/practice");
  await page.getByRole("button", { name: "Confirm training handle" }).click();

  // 1. Generate & Save session
  await page.getByText("Generate session").click();
  await page.getByText("Save session").click();

  // 2. Start session & record editorial outcome
  await page.getByText("Start practice").click();
  await page.getByRole("button", { name: "Used editorial" }).click();
  await expect(page.getByText("Editorial", { exact: true })).toBeVisible();

  // 3. Open lightweight wrap-up dialog, tag mistake & takeaway, keep Revision queued
  await page.getByRole("button", { name: "Wrap up & finish" }).click();
  await expect(
    page.getByRole("dialog", { name: "Session wrap-up" }),
  ).toBeVisible();
  await page
    .getByLabel("Wrap-up mistake 1")
    .selectOption("Incorrect algorithm");
  await page.getByLabel("Wrap-up takeaway 1").fill("Check base case");
  await page.getByRole("button", { name: "Confirm & complete" }).click();
  await expect(page.getByText("Completed", { exact: true })).toBeVisible();

  // 4. Open Revision & Journal, verify queued revision & grade with SM-2 "Good"
  await page.getByRole("link", { name: "Revision & Journal" }).click();
  await expect(
    page.getByRole("button", { name: /Upcoming \(1\)/ }),
  ).toBeVisible();
  await openJournalEntry(page);
  await expect(page.getByLabel("Mistake journal")).toHaveValue(
    "Check base case",
  );
  await page.getByRole("button", { name: /^Recalled/ }).click();
  await expect(page.getByText(/Review history \(1\)/)).toBeVisible();

  // 5. Check Progress & History displays recorded editorial solve & 30d recall activity
  await page.getByRole("link", { name: "Progress & History" }).click();
  await expect(page.getByText(/0 hint · 1 editorial/)).toBeVisible();
  await expect(page.getByText(/1 review in 30d/)).toBeVisible();

  // 6. Generate another session and verify updated feedbackProfile & completedIds exclusion!
  await page.getByRole("link", { name: "Practice" }).click();
  const nextReq = page.waitForRequest("**/api/sample/practice");
  await page.getByText("Generate session").click();
  const body = (await nextReq).postDataJSON();
  expect(body.exclusions.completedIds).toContain("1/A");
  expect(body.feedbackProfile.mistakeCounts).toMatchObject({
    "Incorrect algorithm": 1,
  });
  expect(body.feedbackProfile.global).toBeLessThan(0);
});

test("Save & Start persists one active practice session", async ({ page }) => {
  await page.goto("/u/sample/practice");
  await page.getByRole("button", { name: "Confirm training handle" }).click();
  await page.getByText("Generate session").click();
  await page.getByRole("button", { name: "Save & Start" }).click();
  await expect(page.getByText("0 / 1 complete")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Solved solo" })).toBeVisible();
  const sessions = await page.evaluate(() =>
    JSON.parse(localStorage["cf-work-v2:sample"]).sessions,
  );
  expect(sessions).toHaveLength(1);
  expect(sessions[0].state).toBe("Active");
});

test("focus review hides notes and honors shortcuts outside the editor", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.setItem("cf-training-handle", "sample");
    localStorage.setItem("cf-work:sample", JSON.stringify({
      notes: {
        "1/A": {
          p: { contestId: 1, index: "A", name: "Demo", tags: [] },
          note: "Recall the invariant",
          mistake: "Edge case",
          assisted: false,
          stage: 0,
          due: 0,
        },
      },
      sessions: [],
    }));
  });
  await page.goto("/training/revision");
  await expect(page.getByRole("button", { name: /Reveal my notes/ })).toBeVisible();
  await expect(page.getByText("Recall the invariant")).toHaveCount(0);
  await page.keyboard.press("Space");
  await expect(page.getByText("Recall the invariant")).toBeVisible();
  await page.getByRole("button", { name: "Edit note" }).click();
  const journal = page.getByLabel("Mistake journal");
  await journal.fill("Case ");
  await journal.press("3");
  await expect(journal).toHaveValue("Case 3");
  await journal.blur();
  await page.keyboard.press("3");
  await expect(page.getByText("All caught up")).toBeVisible();
  const note = await page.evaluate(() =>
    JSON.parse(localStorage["cf-work-v2:sample"]).notes["1/A"],
  );
  expect(note.note).toBe("Case 3");
  expect(note.reviews[0].grade).toBe("good");
});
