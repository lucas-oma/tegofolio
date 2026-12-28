// SPDX-License-Identifier: AGPL-3.0-only
import { createBankAccount, expect, signUp, test, uniqueEmail } from "./fixtures";

/** A goal is added, shows its progress, is corrected and deleted; accounts can't count twice (ADR-0041 §4). */
test("goals", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("goals", testInfo.project.name) });
  const home = page.url().replace(/\/$/, "");
  await createBankAccount(page, t, "Savings bank");
  await page.getByRole("radio", { name: t("deposits.modeBalance") }).click();
  await page.getByLabel(t("balances.product")).selectOption({ label: t("instrumentTypes.savings_account") });
  await page.getByLabel(t("balances.name"), { exact: true }).fill("Everyday savings");
  await page.getByLabel(t("balances.amount")).fill(fmt.number("300000"));
  await page.getByRole("button", { name: t("balances.submit") }).click();
  await expect(page.getByText("Everyday savings", { exact: true })).toBeVisible();

  await page.goto(home);
  await page.getByRole("link", { name: t("goals.view") }).click();
  await expect(page.getByText(t("goals.empty"))).toBeVisible();
  await page.getByRole("link", { name: t("goals.add") }).click();

  const addGoal = async (name: string, percent: string) => {
    await page.getByLabel(t("goals.name"), { exact: true }).fill(name);
    await page.getByLabel(t("goals.targetDate")).fill("2060-01-31");
    await page.getByLabel(t("goals.targetAmount")).fill(fmt.number("1000000"));
    await page.getByRole("textbox", { name: "Savings bank" }).fill(percent);
    await page.getByRole("button", { name: t("goals.submit") }).click();
  };
  await addGoal("House", "50");
  await expect(page.getByRole("heading", { name: "House" })).toBeVisible();
  const saved = (amount: string) =>
    page.getByText(
      t("goals.savedOf", { saved: fmt.money(amount, "PYG"), target: fmt.money("1000000", "PYG") }),
      { exact: true },
    );
  await expect(saved("150000")).toBeVisible();

  // Between goals, an account can't pass 100%, and nothing typed is lost.
  await page.getByRole("link", { name: t("goals.add") }).click();
  await addGoal("Trip", "60");
  await expect(page.getByText(t("errors.account_over_assigned"))).toBeVisible();
  await expect(page.getByLabel(t("goals.name"), { exact: true })).toHaveValue("Trip");
  await page.getByRole("link", { name: t("goals.back") }).click();

  await page.getByRole("link", { name: t("goals.edit"), exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Savings bank" })).toHaveValue("50");
  await page.getByRole("textbox", { name: "Savings bank" }).fill("100");
  await page.getByLabel(t("goals.annualReturn")).fill(fmt.number("99.5"));
  await page.getByRole("button", { name: t("goals.submit") }).click();
  await expect(saved("300000")).toBeVisible();
  // At that rate, what's there gets to the goal on its own.
  const onTrack = t("goals.onTrack", { remaining: fmt.money("700000", "PYG"), rate: "|" }).split("|");
  await expect(page.getByText(onTrack[0] ?? "")).toContainText(onTrack[1] ?? "");

  await page.getByText(t("goals.delete"), { exact: true }).click();
  await page.getByRole("button", { name: t("goals.deleteSubmit") }).click();
  await expect(page.getByText(t("goals.empty"))).toBeVisible();
});
