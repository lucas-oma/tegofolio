// SPDX-License-Identifier: AGPL-3.0-only
import { createBankAccount, expect, signUp, test, uniqueEmail } from "./fixtures";

/**
 * Money above the cap at one bank gives two alerts; they can be read, switched off and solved, and the
 * coverage page shows how much of net worth is there (ADR-0027 §4).
 */
test("alerts for money above the cap", async ({ page, t, fmt, matchCount }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("alerts", testInfo.project.name) });
  await expect(page.getByText(matchCount("alerts.unreadNotice"))).toBeHidden();
  await createBankAccount(page, t, "Savings", { name: "Citibank N.A.", type: "bank" });
  await page.getByRole("radio", { name: t("deposits.modeBalance") }).click();
  await page.getByLabel(t("balances.product")).selectOption({ label: fmt.product("py", "cda") });
  await page.getByLabel(t("balances.name"), { exact: true }).fill("House deposit");
  await page.getByLabel(t("balances.amount")).fill(fmt.number("300000000"));
  await page.getByRole("button", { name: t("balances.submit") }).click();
  await expect(page.getByText("House deposit")).toBeVisible();

  await page
    .getByRole("link", { name: t("accounts.back") })
    .first()
    .click();
  await expect(page.getByText(t("alerts.unreadNotice", { count: 2 }))).toBeVisible();
  await expect(page.getByRole("link", { name: t("alerts.view") })).toBeVisible();
  await page.getByRole("link", { name: t("shell.alerts"), exact: true }).click();
  const overCap = page.getByRole("heading", {
    name: t("alerts.rules.over_cap", { institution: "Citibank N.A." }),
  });
  const concentration = page.getByRole("heading", {
    name: t("alerts.rules.institution_concentration", { institution: "Citibank N.A." }),
  });
  await expect(overCap).toBeVisible();
  await expect(concentration).toBeVisible();
  await expect(page.getByText(fmt.money("71700000", "PYG"))).toBeVisible();

  await page.getByRole("button", { name: t("alertSettings.markRead") }).click();
  await expect(page.getByText(t("alerts.new"), { exact: true })).toHaveCount(0);

  // Switching the concentration alert off solves it; the cap alert stays.
  await page.getByLabel(t("alertSettings.concentration")).fill("");
  await page.getByRole("button", { name: t("alertSettings.submit") }).click();
  await expect(page.getByRole("heading", { name: t("alerts.resolvedTitle") })).toBeVisible();
  await expect(page.getByLabel(t("alertSettings.concentration"))).toHaveValue("");
  await expect(overCap).toBeVisible();

  await page.getByRole("link", { name: t("alerts.seeCoverage") }).click();
  await expect(page.getByRole("heading", { name: t("exposure.title") })).toBeVisible();
  // 71.7M of 300M
  await expect(page.getByText(fmt.number("23.9"))).toBeVisible();

  const response = await page.request.get("/api/v1/alerts");
  expect(await response.json()).toMatchObject({
    data: [{ rule: "over_cap", details: { amount: { amount: "71700000", currency: "PYG" } }, isRead: true }],
  });
});
