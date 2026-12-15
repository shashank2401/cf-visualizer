// Run after pnpm build with 9ed9261 available locally. No server or database needed.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempDisposableSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, expect, type Page } from "@playwright/test";

const origin = "http://127.0.0.1:3196";
const main = "9ed926121425450d021a7b96da72b3048e8ee892";
using archive = mkdtempDisposableSync(join(tmpdir(), "cf-main-"));
execFileSync("tar", ["-x", "-C", archive.path], {
  input: execFileSync("git", ["archive", main], { maxBuffer: 32 << 20 }),
});
symlinkSync(resolve("node_modules"), join(archive.path, "node_modules"), "dir");
execFileSync(resolve("node_modules/.bin/vite"), ["build"], {
  cwd: archive.path,
});

async function serve(page: Page, dist: string) {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/auth/session")
      return route.fulfill({
        json: {
          enabled: false,
          user: null,
          workspaceSchema: { readerVersion: 2, writerVersion: 2 },
        },
      });
    if (url.pathname.startsWith("/api/")) {
      const status = {
        state: "complete",
        progress: 1,
        updated: "2026-01-01",
        info: { handle: "sample", rating: 1400 },
      };
      return route.fulfill({
        json: url.pathname.endsWith("/overview")
          ? { status, stats: {}, events: [], ratings: [] }
          : status,
      });
    }
    const file =
      url.pathname.startsWith("/assets/") || url.pathname.endsWith(".svg")
        ? url.pathname
        : "/index.html";
    return route.fulfill({ path: join(dist, file) });
  });
}

const browser = await chromium.launch({
  executablePath: existsSync("/usr/bin/chromium")
    ? "/usr/bin/chromium"
    : undefined,
});
try {
  for (const legacyFirst of [false, true]) {
    const context = await browser.newContext({ baseURL: origin });
    const old = await context.newPage();
    const current = await context.newPage();
    await serve(old, join(archive.path, "dist"));
    await serve(current, "dist");
    await old.goto("/");
    await old.evaluate(() => {
      localStorage["cf-training-handle"] = "sample";
      localStorage["cf-work:sample"] = JSON.stringify({
        sessions: [],
        notes: {
          "1/A": {
            p: { contestId: 1, index: "A", name: "Square", tags: ["math"] },
            note: "original",
            mistake: "Other",
            assisted: false,
            stage: 0,
            due: 0,
          },
        },
      });
    });
    await old.goto("/u/sample/revision");
    await current.goto("/training/revision");
    const journal = (p: Page) => p.getByLabel("Mistake journal");
    for (const p of [old, current])
      await expect(journal(p)).toHaveValue("original");
    async function editLegacy() {
      await journal(old).fill("main edit");
      await old.getByRole("button", { name: "Save note" }).click();
      await expect(
        old.getByRole("button", { name: "Save note" }),
      ).toBeDisabled();
    }
    const good = current.getByRole("button", { name: /^Good \(/ });
    const readV2 = () =>
      current.evaluate(() => localStorage.getItem("cf-work-v2:sample"));
    if (legacyFirst) {
      await editLegacy();
      await good.click();
      await expect(current.getByText(/another tab/)).toBeVisible();
      assert.equal(await readV2(), null);
      await current.reload();
      await expect(journal(current)).toHaveValue("main edit");
    }
    await good.click();
    await expect(current.getByText("Review history (1)")).toBeVisible();
    const before = await readV2();
    assert.ok(before);
    const doc = JSON.parse(before);
    assert.equal(doc.schemaVersion, 2);
    const n = doc.notes["1/A"];
    assert.deepEqual(
      [n.stage, n.ease, n.intervalDays, n.reviews[0].grade],
      [1, 2.15, 2, "good"],
    );
    if (!legacyFirst) await editLegacy();
    await old.reload();
    await current.reload();
    await expect(journal(old)).toHaveValue("main edit");
    await expect(journal(current)).toHaveValue(
      legacyFirst ? "main edit" : "original",
    );
    await expect(current.getByText("Review history (1)")).toBeVisible();
    if (!legacyFirst)
      await expect(current.getByText(/Conflicting notes: 1\/A/)).toBeVisible();
    assert.equal(await readV2(), before);
    await context.close();
    console.log(legacyFirst ? "main first passed" : "candidate first passed");
  }
} finally {
  await browser.close();
}
