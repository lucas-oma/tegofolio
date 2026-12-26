// SPDX-License-Identifier: AGPL-3.0-only
import { createBankAccount, expect, signUp, test, uniqueEmail } from "./fixtures";

/** Marking a real failure freezes the money there; confirming the split closes it; both can be undone (ADR-0028). */
test("marking a bank's failure, confirming the amounts, and undoing both", async ({
  page,
  t,
  fmt,
}, testInfo) => {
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
  // The person corrects the split with the authority's figures and confirms it.
  await expect(page.getByLabel(t("settlement.fields.insured"))).toHaveValue(fmt.number("228300000"));
  await page.getByLabel(t("settlement.fields.insured")).fill(fmt.number("200000000"));
  await page.getByLabel(t("settlement.fields.claim")).fill(fmt.number("100000000"));
  await page.getByRole("button", { name: t("settlement.submit") }).click();
  await expect(page.getByRole("heading", { name: t("settlement.settledTitle") })).toBeVisible();
  await expect(page.getByText("House deposit", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: t("shell.home") }).click();
  await expect(page.getByText(fmt.money("200000000", "PYG"), { exact: true }).first()).toBeVisible();
  await expect(page.getByText(fmt.money("100000000", "PYG"), { exact: true })).toBeVisible();

  await expect(page.getByText(t("settlement.names.uncovered"), { exact: true })).toBeVisible();

  await page.getByRole("link", { name: t("settlement.open") }).click();
  // The authority pays in stages, and the first payment arrives.
  await page.getByText(t("settlement.stages.add"), { exact: true }).click();
  await page.getByLabel(t("settlement.stages.ceiling", { currency: "PYG" })).fill(fmt.number("121760000"));
  await page.getByRole("button", { name: t("settlement.stages.submit") }).click();
  await expect(page.getByText(t("settlement.stages.payout", { name: "Ana" }))).toBeVisible();
  await expect(page.getByText(fmt.money("121760000", "PYG"), { exact: true })).toBeVisible();

  await page.getByText(t("settlement.payments.record"), { exact: true }).click();
  await page.getByLabel(t("settlement.payments.amount", { currency: "PYG" })).fill(fmt.number("121760000"));
  await page.getByRole("button", { name: t("settlement.payments.submit") }).click();
  // 200,000,000 − 121,760,000
  await expect(page.getByText(fmt.money("78240000", "PYG"), { exact: true })).toBeVisible();

  await page.getByText(t("settlement.estimate.open"), { exact: true }).click();
  await page.getByLabel(t("settlement.estimate.amount", { currency: "PYG" })).fill(fmt.number("40000000"));
  await page.getByRole("button", { name: t("settlement.estimate.submit") }).click();
  await expect(page.getByText(fmt.money("40000000", "PYG"), { exact: true })).toBeVisible();
  await page.getByRole("link", { name: t("shell.home") }).click();
  // Net worth: 78,240,000 still owed + 40,000,000 expected.
  await expect(page.getByText(fmt.money("118240000", "PYG"), { exact: true }).first()).toBeVisible();

  await page.getByRole("link", { name: t("settlement.open") }).click();
  await page.getByRole("button", { name: t("settlement.undo") }).click();
  await expect(page.getByText(t("errors.settlement_has_payments"))).toBeVisible();
  await page.getByRole("button", { name: t("settlement.payments.undo") }).click();
  await expect(page.getByRole("button", { name: t("settlement.payments.undo") })).toBeHidden();
  await page.getByRole("button", { name: t("settlement.stages.remove") }).click();
  await expect(page.getByRole("button", { name: t("settlement.stages.remove") })).toBeHidden();
  await page.getByRole("button", { name: t("settlement.undo") }).click();
  await expect(page.getByRole("heading", { name: t("settlement.title") })).toBeVisible();
  await page.getByRole("button", { name: t("resolutions.undo"), exact: true }).click();
  await expect(page.getByRole("heading", { name: t("resolutions.history") })).toBeHidden();
  await page.getByRole("link", { name: t("shell.home") }).click();
  await expect(page.getByRole("heading", { name: t("home.title") })).toBeVisible();
  await expect(insured).toHaveCount(0);
});
