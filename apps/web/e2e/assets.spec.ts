// SPDX-License-Identifier: AGPL-3.0-only
import { expect, signUp, test, uniqueEmail } from "./fixtures";

/** A house counts in net worth with its latest value, only for the household's part, until it's deleted. */
test("property and valuables", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("assets", testInfo.project.name) });
  await page.getByRole("link", { name: t("assets.add") }).click();
  await page.getByLabel(t("assets.type")).selectOption({ label: t("instrumentTypes.real_estate") });
  await page.getByLabel(t("assets.name"), { exact: true }).fill("Lake house");
  await page.getByLabel(t("assets.value")).fill(fmt.number("900000000"));
  await page.getByLabel(t("assets.date")).fill("2026-01-15");
  await page.getByRole("button", { name: t("assets.submit") }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Lake house" })).toBeVisible();
  await expect(page.getByText(t("assets.valueOn", { date: fmt.date("2026-01-15") }))).toBeVisible();

  // The new value replaces the one shown, and the old one stays in the history.
  await page.getByLabel(t("assets.newValue")).fill(fmt.number("950000000"));
  await page.getByRole("button", { name: t("assets.update") }).click();
  await expect(page.getByRole("heading", { name: t("assets.history") })).toBeVisible();
  await expect(page.getByText(fmt.money("950000000", "PYG"))).toHaveCount(2);
  await expect(page.getByText(fmt.money("900000000", "PYG"))).toBeVisible();

  await page.getByText(t("owners.add"), { exact: true }).click();
  await page.getByLabel(t("owners.ownerName")).fill("Sofía");
  await page.getByRole("button", { name: t("owners.submit") }).click();
  await expect(page.getByText("Sofía", { exact: true })).toBeVisible();

  // Half of it is Sofía's.
  await page.getByRole("link", { name: t("accounts.back") }).click();
  await expect(page.getByText(fmt.money("475000000", "PYG"))).toBeVisible();
  await expect(page.getByText(t("accounts.empty"))).toBeVisible();

  // Insurance has nothing to say about a house.
  await page.getByRole("link", { name: t("shell.coverage"), exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: t("coverage.title") })).toBeVisible();
  await expect(page.getByText(t("coverage.outsideTitle"))).toHaveCount(0);

  await page.getByRole("link", { name: t("shell.home"), exact: true }).click();
  await page.getByRole("link", { name: "Lake house" }).click();
  // Sold, it stops counting; undone, it counts again.
  await page.getByText(t("assets.sell"), { exact: true }).click();
  await page.getByLabel(t("assets.saleAmount")).fill(fmt.number("980000000"));
  await page.getByRole("button", { name: t("assets.saveSale") }).click();
  await expect(page.getByText(fmt.money("980000000", "PYG"))).toBeVisible();
  await expect(page.getByLabel(t("assets.newValue"))).toHaveCount(0);
  await page.getByRole("link", { name: t("accounts.back") }).click();
  await expect(page.getByText(t("assets.empty"))).toBeVisible();
  await page.getByText(t("assets.soldTitle"), { exact: true }).click();
  await page.getByRole("link", { name: "Lake house" }).click();
  await page.getByRole("button", { name: t("assets.undoSale") }).click();
  await expect(page.getByLabel(t("assets.newValue"))).toBeVisible();

  await page.getByText(t("assets.manage"), { exact: true }).click();
  await page.getByText(t("assets.delete"), { exact: true }).click();
  await page.getByRole("button", { name: t("assets.confirmDelete") }).click();
  await expect(page.getByText(t("assets.empty"))).toBeVisible();
});
