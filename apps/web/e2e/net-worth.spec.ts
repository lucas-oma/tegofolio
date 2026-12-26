// SPDX-License-Identifier: AGPL-3.0-only
import { expect, signUp, test, uniqueEmail } from "./fixtures";

/** Net worth over time says what's missing, and a rate typed for a past date fills it in. */
test("net worth over time", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("net-worth", testInfo.project.name) });
  await page.getByRole("link", { name: t("assets.add") }).click();
  await page.getByLabel(t("assets.type")).selectOption({ label: t("instrumentTypes.real_estate") });
  await page.getByLabel(t("assets.name"), { exact: true }).fill("Lake house");
  await page.getByLabel(t("assets.currency")).selectOption("EUR");
  await page.getByLabel(t("assets.value")).fill(fmt.number("1000"));
  await page.getByLabel(t("assets.date")).fill("2026-01-15");
  await page.getByRole("button", { name: t("assets.submit") }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Lake house" })).toBeVisible();

  await page.getByRole("link", { name: t("shell.home"), exact: true }).click();
  await page.getByRole("link", { name: t("netWorth.history.view") }).click();
  await expect(page.getByRole("heading", { level: 1, name: t("netWorth.history.title") })).toBeVisible();
  const rowOf = (date: string) => page.getByRole("row").filter({ hasText: fmt.date(date) });
  await expect(rowOf("2026-01-31")).toContainText(t("netWorth.history.unknown"));
  await expect(rowOf("2026-01-31")).toContainText(t("netWorth.history.missingRate", { currencies: "EUR" }));

  await page
    .getByLabel(t("netWorth.setRate.label", { currency: "EUR", base: "PYG" }))
    .fill(fmt.number("8000"));
  await page.getByLabel(t("netWorth.setRate.date")).fill("2026-01-20");
  await page.getByRole("button", { name: t("netWorth.setRate.submit") }).click();
  await expect(rowOf("2026-01-31")).toContainText(fmt.money("8000000", "PYG"));
  // Months later, that rate is old, and it says so.
  await expect(rowOf("2026-03-31")).toContainText(t("netWorth.history.oldRate"));
  await expect(page.getByRole("img", { name: t("netWorth.history.chart") })).toBeVisible();

  await page.getByRole("radio", { name: t("ranges.fiveYears") }).click();
  await expect(page).toHaveURL(/range=fiveYears/);
  await expect(rowOf("2026-01-31")).toContainText(fmt.money("8000000", "PYG"));
});
