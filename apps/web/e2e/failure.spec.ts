// SPDX-License-Identifier: AGPL-3.0-only
import { createBankAccount, expect, signUp, test, uniqueEmail } from "./fixtures";

/** Marking a real failure freezes the money there, and undoing it restores everything (ADR-0028 §3). */
test("marking a bank's failure, and undoing it", async ({ page, t, fmt }, testInfo) => {
  const bank = "Citibank N.A.";
  await signUp(page, t, { name: "Ana", email: uniqueEmail("failure", testInfo.project.name) });
  await createBankAccount(page, t, "Savings", { name: bank, type: "bank" });
  await page.getByRole("radio", { name: t("deposits.modeBalance") }).click();
  await page.getByLabel(t("balances.product")).selectOption({ label: fmt.product("py", "cda") });
  await page.getByLabel(t("balances.name"), { exact: true }).fill("House deposit");
  await page.getByLabel(t("balances.amount")).fill(fmt.number("300000000"));
  await page.getByRole("button", { name: t("balances.submit") }).click();
  await expect(page.getByText("House deposit", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: t("shell.coverage") }).click();
  await page.getByRole("link", { name: t("whatIf.open") }).click();
  await page.getByRole("link", { name: t("resolutions.open", { institution: bank }) }).click();
  await expect(page.getByRole("heading", { name: bank })).toBeVisible();
  await page.getByRole("button", { name: t("resolutions.form.submit") }).click();
  await expect(page.getByRole("heading", { name: t("resolutions.history") })).toBeVisible();

  // Net worth counts what's insured; the rest is shown apart.
  await page.getByRole("link", { name: t("shell.home") }).click();
  const insured = page.getByText(fmt.money("228300000", "PYG"), { exact: true });
  await expect(insured).toHaveCount(2);
  await expect(page.getByText(fmt.money("71700000", "PYG"), { exact: true })).toBeVisible();

  await page.getByRole("link", { name: t("resolutions.notice.open") }).click();
  await page.getByRole("button", { name: t("resolutions.undo") }).click();
  await expect(page.getByRole("heading", { name: t("resolutions.history") })).toBeHidden();
  await page.getByRole("link", { name: t("shell.home") }).click();
  await expect(page.getByRole("heading", { name: t("home.title") })).toBeVisible();
  await expect(insured).toHaveCount(0);
});
