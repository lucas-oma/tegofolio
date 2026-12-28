// SPDX-License-Identifier: AGPL-3.0-only
import { createBankAccount, expect, signUp, test, uniqueEmail } from "./fixtures";

/** A plan is saved, tried on the household's money, corrected and deleted (ADR-0041 §5). */
test("retirement simulator", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("simulator", testInfo.project.name) });
  const home = page.url().replace(/\/$/, "");
  await createBankAccount(page, t, "Savings bank");
  await page.getByRole("radio", { name: t("deposits.modeBalance") }).click();
  await page.getByLabel(t("balances.product")).selectOption({ label: t("instrumentTypes.savings_account") });
  await page.getByLabel(t("balances.name"), { exact: true }).fill("Everyday savings");
  await page.getByLabel(t("balances.amount")).fill(fmt.number("1000000"));
  await page.getByRole("button", { name: t("balances.submit") }).click();
  await expect(page.getByText("Everyday savings", { exact: true })).toBeVisible();

  await page.goto(`${home}/retirement`);
  await page.getByRole("link", { name: t("retirementPlan.view") }).click();
  await expect(page.getByRole("heading", { level: 1, name: t("retirementPlan.title") })).toBeVisible();

  const year = new Date().getFullYear();
  const spending = page.getByLabel(t("retirementPlan.fields.yearlySpending", { currency: "PYG" }));
  const lastYear = page.getByLabel(t("retirementPlan.fields.lastYear"));
  const submit = page.getByRole("button", { name: t("retirementPlan.submit") });
  await page.getByLabel(t("retirementPlan.fields.retirementYear")).fill(String(year));
  await lastYear.fill(String(year - 1));
  await spending.fill(fmt.number("1000"));
  await submit.click();
  // Nothing typed is lost.
  await expect(page.getByText(t("retirementPlan.invalid"))).toBeVisible();
  await expect(spending).toHaveValue(fmt.number("1000"));

  const lasts = (count: string) =>
    page.getByText(t("retirementPlan.lasts", { count: fmt.number(count), runs: fmt.number("1000") }), {
      exact: true,
    });
  await lastYear.fill(String(year + 5));
  await submit.click();
  await expect(lasts("1000")).toBeVisible();
  await expect(page.getByRole("img", { name: t("retirementPlan.chart") })).toBeVisible();

  // Spending all of it every year can't last six.
  await spending.fill(fmt.number("1000000"));
  await page.getByLabel(t("retirementPlan.fields.annualVolatility")).fill(fmt.number("12"));
  const [explained = ""] = t("retirementPlan.volatilityExample", { low: "|", high: "|" }).split("|");
  await expect(page.getByText(explained)).toBeVisible();
  await submit.click();
  await expect(lasts("0")).toBeVisible();

  await page.reload();
  await expect(spending).toHaveValue(fmt.number("1000000"));
  await page.getByText(t("retirementPlan.delete"), { exact: true }).click();
  await page.getByRole("button", { name: t("retirementPlan.deleteSubmit") }).click();
  await expect(lasts("0")).toBeHidden();
  await expect(spending).toHaveValue("");
});
