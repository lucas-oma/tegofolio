// SPDX-License-Identifier: AGPL-3.0-only
import { createBankAccount, expect, signUp, test, uniqueEmail } from "./fixtures";

/**
 * A deposit shared with someone outside the household and a loan at the same bank: net worth counts the
 * household's half and subtracts the debt. Coverage details are saved and shown again (ADR-0027).
 */
test("shared account, debt and coverage details", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("joint", testInfo.project.name) });
  await createBankAccount(page, t, "Shared account");

  await page.getByRole("radio", { name: t("deposits.modeBalance") }).click();
  await page.getByLabel(t("balances.product")).selectOption({ label: fmt.product("py", "cda") });
  await page.getByLabel(t("balances.name"), { exact: true }).fill("House deposit");
  await page.getByLabel(t("balances.amount")).fill(fmt.number("400000000"));
  await page.getByRole("button", { name: t("balances.submit") }).click();
  await expect(page.getByText("House deposit")).toBeVisible();

  // A co-owner known only by name.
  await page.getByText(t("owners.add"), { exact: true }).click();
  await page.getByLabel(t("owners.ownerName")).fill("Sofía");
  await page.getByRole("button", { name: t("owners.submit") }).click();
  await expect(page.getByText("Sofía", { exact: true })).toBeVisible();
  await expect(page.getByText(t("owners.outside"), { exact: true })).toBeVisible();

  // A second time is refused with a clear message.
  await page.getByLabel(t("owners.ownerName")).fill("Sofía");
  await page.getByRole("button", { name: t("owners.submit") }).click();
  await expect(page.getByText(t("errors.owner_already_added"))).toBeVisible();

  // The loan is shared like the account, and shown as money owed.
  await page.getByRole("radio", { name: t("deposits.modeDebt") }).click();
  await page.getByLabel(t("debts.name"), { exact: true }).fill("Car loan");
  await page.getByLabel(t("debts.amount"), { exact: false }).fill(fmt.number("50000000"));
  await page.getByRole("button", { name: t("debts.submit") }).click();
  await expect(page.getByText("Car loan")).toBeVisible();
  await expect(page.getByText(fmt.money("-50000000", "PYG"))).toBeVisible();

  // Pay part of it: the new balance replaces the one shown.
  const edit = page.getByText(t("balances.edit"), { exact: true });
  await edit.nth(1).click();
  await page.getByLabel(t("balances.update.owed")).fill(fmt.number("40000000"));
  await page
    .getByRole("button", { name: t("balances.update.submit") })
    .last()
    .click();
  await expect(page.getByText(fmt.money("-40000000", "PYG"))).toBeVisible();

  // Coverage details survive a reload.
  await edit.first().click();
  await page
    .getByLabel(t("coverageDetails.purpose"))
    .selectOption({ label: t("coverageDetails.purposes.foreign_trade_guarantee") });
  const purposeSaved = page.waitForResponse((response) => response.request().method() === "POST");
  await page.getByRole("button", { name: t("coverageDetails.savePurpose") }).click();
  await purposeSaved;
  await page.getByText(t("coverageDetails.links"), { exact: true }).click();
  await page.getByLabel(t("coverageDetails.exclusions.managers_and_directors")).check();
  await page.getByRole("button", { name: t("coverageDetails.saveLinks") }).click();
  await expect(page.getByText(t("coverageDetails.saved"))).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(t("coverageDetails.purpose"))).toHaveValue("foreign_trade_guarantee");
  await expect(page.getByLabel(t("coverageDetails.exclusions.managers_and_directors"))).toBeChecked();

  // (400M − 40M) ÷ 2
  await page
    .getByRole("link", { name: t("accounts.back") })
    .first()
    .click();
  await expect(page.getByText(fmt.money("180000000", "PYG"))).toBeVisible();
});
