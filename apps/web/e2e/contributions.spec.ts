// SPDX-License-Identifier: AGPL-3.0-only
import { getContributionLabel } from "@tego/jurisdictions-loader/catalog";

import { createBankAccount, expect, signUp, test, uniqueEmail } from "./fixtures";

/** An account gets a yearly limit, and what's put in uses it up (ADR-0041 §6). */
test("contribution limits", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("contributions", testInfo.project.name) });
  const home = page.url().replace(/\/$/, "");
  await createBankAccount(page, t, "My plan");
  await page.goto(`${home}/retirement`);
  await page.getByRole("link", { name: t("contributions.view") }).click();
  await expect(page.getByText(t("contributions.empty"))).toBeVisible();

  const label = getContributionLabel({ kind: "planTypes", id: "roth_ira_us", language: "en" }) ?? "";
  await page.getByLabel(t("contributions.markAccount")).selectOption({ label: "My plan" });
  await page.getByLabel(t("contributions.planType")).selectOption({ label });
  await page.getByRole("button", { name: t("contributions.mark") }).click();
  await expect(page.getByText(t("contributions.ageNeeded"))).toBeVisible();

  const amount = page.getByRole("textbox", { name: t("contributions.amount") });
  await amount.fill("0");
  await page.getByRole("button", { name: t("contributions.submit") }).click();
  await expect(page.getByText(t("contributions.invalid"))).toBeVisible();
  await amount.fill(fmt.number("100000"));
  await page.getByRole("button", { name: t("contributions.submit") }).click();
  // Far over any year's limit.
  await expect(page.getByText(fmt.money("100000", "USD"), { exact: true })).toBeVisible();
  const [before = "", after = ""] = t("contributions.excess", { amount: "|" }).split("|");
  const excess = page.getByText(before === "" ? after : before);
  await expect(excess).toBeVisible();
  await expect(amount).toHaveValue("");

  await page.getByRole("textbox", { name: "Ana" }).fill("1950");
  await page.getByRole("button", { name: t("contributions.saveBirthYear", { name: "Ana" }) }).click();
  await expect(page.getByText(t("contributions.ageNeeded"))).toBeHidden();

  await page.getByRole("button", { name: t("contributions.delete"), exact: false }).click();
  await expect(excess).toBeHidden();
  await page.getByRole("button", { name: t("contributions.unmarkLabel", { account: "My plan" }) }).click();
  await expect(page.getByText(t("contributions.empty"))).toBeVisible();
});
