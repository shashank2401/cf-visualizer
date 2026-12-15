import type { Page } from "@playwright/test";

export async function openJournalEntry(page: Page, bookmark = false) {
  await page
    .getByRole("button", {
      name: bookmark ? /Bookmarks \(/ : "List view",
    })
    .click();
  await page
    .getByRole("button", { name: /Journal entry/ })
    .first()
    .click();
}
