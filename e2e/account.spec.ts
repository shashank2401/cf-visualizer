import { openJournalEntry } from "./journal";
import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
test("real session cookies, guest import, switching, restored notes and deletion", async ({
  page,
}) => {
  const alice = randomUUID(),
    bob = randomUUID();
  await page.route(/\/assets\/[\w.-]+\.(?:js|css|woff2)$/, (route) =>
    route.fulfill({ path: "dist" + new URL(route.request().url()).pathname }),
  );
  // Serve only static files locally. Keep every OAuth redirect and API call real.
  await page.route("**/favicon.svg", (route) =>
    route.fulfill({ path: "dist/favicon.svg" }),
  );
  await page.route(
    (url) => url.origin === "http://127.0.0.1:3187" &&
      (url.pathname === "/" || /^\/(training|u)\//.test(url.pathname)),
    (route) => route.fulfill({ path: "dist/index.html" }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Guest" }).click();
  await expect(page.getByText("Continue with Google")).toHaveAttribute(
    "href",
    /auth\/google/,
  );
  await page.evaluate(() =>
    localStorage.setItem(
      "cf-plan:sample",
      JSON.stringify({
        "1/A": {
          p: { contestId: 1, index: "A", name: "Demo", tags: [] },
          note: "Private draft",
          mistake: "Other",
          stage: 0,
          due: 0,
          assisted: false,
        },
      }),
    ),
  );
  await page.route("**/api/{sample,alt}/*", (route) => {
    const status = {
      state: "complete",
      progress: 0,
      info: { handle: new URL(route.request().url()).pathname.split("/")[2] },
      updated: "2026-01-01",
    };
    return route.fulfill({
      json: route.request().url().includes("overview")
        ? { status, stats: {}, events: [], ratings: [] }
        : status,
    });
  });
  async function login(subject: string, returning = false) {
    await page.goto("/fixture/" + subject);
    await page.getByLabel("Preferred handle").fill("sample");
    await page.getByText("Save settings").click();
    await page.waitForURL("http://127.0.0.1:3187/");
    await page.goto("/u/sample/revision");
    if (!returning) {
      await expect(page.getByLabel("Codeforces training handle")).toHaveValue(
        "sample",
      );
      await expect(page.getByText("Import guest data")).toHaveCount(0);
      await page
        .getByRole("button", { name: "Confirm training handle" })
        .click();
    }
    await page.waitForURL("**/training/revision");
  }
  async function remove() {
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByText("Delete account", { exact: true }).click();
    await page.getByLabel("Confirm deletion").fill("DELETE");
    await page.getByRole("button", { name: "Permanently delete" }).click();
    await page.waitForURL("http://127.0.0.1:3187/");
    await expect(page.getByRole("button", { name: "Guest" })).toBeVisible();
  }
  await login(alice);
  await expect(page.getByLabel("Mistake journal")).toHaveCount(0);
  await page.getByText("Import guest data").click();
  await openJournalEntry(page);
  await expect(page.getByLabel("Mistake journal")).toHaveValue("Private draft");
  await page.getByLabel("Mistake journal").fill("Cloud only");
  await page.getByRole("button", { name: "Account" }).click();
  await page.getByText("Sign out", { exact: true }).click();
  await expect(page.getByText(/Finish saving or discard/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Mistake journal")).toHaveValue("Cloud only");
  await page.getByText("Save note").click();
  await expect(page.getByText("Save note")).toBeDisabled();
  await page.getByRole("link", { name: "Switch handle" }).click();
  await expect(
    page.getByRole("heading", { name: "Your saved workspaces" }),
  ).toBeVisible();
  await page.getByLabel("Codeforces training handle").fill("alt");
  await page.getByRole("button", { name: "Confirm switch" }).click();
  await expect(
    page.getByText("No saved problems in revision yet"),
  ).toBeVisible();
  await expect(page.getByText("Import guest data")).toHaveCount(0);
  await page.getByRole("link", { name: "Switch handle" }).click();
  await page.getByRole("button", { name: /sample.*1 note/ }).click();
  await page.getByRole("button", { name: "Confirm switch" }).click();
  await openJournalEntry(page);
  await expect(page.getByLabel("Mistake journal")).toHaveValue("Cloud only");
  await page.getByRole("button", { name: "Account" }).click();
  await page.getByText("Sign out", { exact: true }).click();
  await page.waitForURL("http://127.0.0.1:3187/");
  await expect(page.getByRole("button", { name: "Guest" })).toBeVisible();
  await login(bob);
  await expect(page.getByText("Import guest data")).toBeVisible();
  await expect(page.getByLabel("Mistake journal")).toHaveCount(0);
  await remove();
  await login(alice, true);
  await openJournalEntry(page);
  await expect(page.getByLabel("Mistake journal")).toHaveValue("Cloud only");
  await remove();
});
