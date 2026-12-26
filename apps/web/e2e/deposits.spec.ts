// SPDX-License-Identifier: AGPL-3.0-only
import { type Page } from "@playwright/test";

import {
  createBankAccount,
  expect,
  signUp,
  test,
  uniqueEmail,
  type Formatters,
  type Translate,
} from "./fixtures";

/** Fills and saves the "with terms" form for a CDA (the pack's local product). */
async function addCda(
  page: Page,
  t: Translate,
  fmt: Formatters,
  deposit: {
    name: string;
    principal: string;
    ratePercent: string;
    start: string;
    maturity: string;
    frequency?: string;
  },
): Promise<void> {
  await page.getByLabel(t("deposits.product")).selectOption({ label: fmt.product("py", "cda") });
  if (deposit.frequency !== undefined)
    await page.getByLabel(t("deposits.couponFrequency")).selectOption(deposit.frequency);
  await page.getByLabel(t("deposits.name"), { exact: true }).fill(deposit.name);
  await page.getByLabel(t("deposits.principal"), { exact: true }).fill(fmt.number(deposit.principal));
  await page.getByLabel(t("deposits.rate")).fill(fmt.number(deposit.ratePercent));
  await page.getByLabel(t("deposits.startDate")).fill(deposit.start);
  await page.getByLabel(t("deposits.maturityDate"), { exact: true }).fill(deposit.maturity);
  await page.getByRole("button", { name: t("deposits.submit") }).click();
}

/** The part of a message after a placeholder, e.g. " a year, after taxes" from "{rate} a year, after taxes". */
function textAfter(t: Translate, key: string, placeholder: string): RegExp {
  const marker = "\u0000";
  const after = t(key, { [placeholder]: marker }).split(marker)[1] ?? "";
  return new RegExp(after.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
}

/**
 * A deposit with full terms: the product prefills the advanced conditions, saving opens the deposit's page
 * with its payment calendar (dates moved off weekends), returns, a payment recorded and undone, the calendar
 * page, and the late-payments notice at home.
 */
test("deposit with terms up to its payment calendar", async ({ page, t, fmt, matchCount }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("deposits", testInfo.project.name) });
  await createBankAccount(page, t, "Cuenta principal");

  // Choosing the local product prefills its usual conditions from the pack.
  await page.getByLabel(t("deposits.product")).selectOption({ label: fmt.product("py", "cda") });
  await expect(page.getByLabel(t("deposits.couponFrequency"))).toHaveValue("monthly");
  await page.getByText(t("deposits.advanced")).click();
  await expect(page.getByLabel(t("glossary.dayCount.term"), { exact: true })).toHaveValue("act_365_fixed");
  await expect(page.getByLabel(t("glossary.earlyRedemption.term"), { exact: true })).toHaveValue(
    "not_allowed",
  );

  await addCda(page, t, fmt, {
    name: "CDA mensual",
    principal: "100000000",
    ratePercent: "9.5",
    start: "2026-01-15",
    maturity: "2027-01-15",
  });
  await expect(page.getByRole("heading", { name: "CDA mensual" })).toBeVisible();
  await expect(page.getByText(fmt.money("100000000", "PYG")).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: t("deposits.payments") })).toBeVisible();
  // 15 February 2026 is a Sunday: the coupon is due on Monday 16.
  await expect(
    page.getByText(t("deposits.movedFrom", { date: fmt.date("2026-02-15") })).first(),
  ).toBeVisible();
  // 31 days of 9.5% on 100,000,000, rounded to whole guaraníes.
  await expect(page.getByText(fmt.money("806849", "PYG")).first()).toBeVisible();
  // Nothing was recorded as received for payments long past due.
  await expect(page.getByText(t("deposits.statuses.missed")).first()).toBeVisible();

  // Its return, net of taxes, with the technical terms explained.
  await expect(page.getByRole("heading", { name: t("deposits.returns") })).toBeVisible();
  await expect(page.getByText(textAfter(t, "deposits.xirrValue", "rate"))).toBeVisible();
  await expect(
    page.getByRole("button", { name: t("glossary.showDefinition", { term: t("glossary.xirr.term") }) }),
  ).toBeVisible();

  // Record the first coupon as received (amount prefilled), then undo it.
  await page.getByText(t("deposits.recordReceipt")).first().click();
  await expect(page.getByLabel(t("deposits.receivedAmount")).first()).toHaveValue(fmt.number("806849"));
  await page
    .getByRole("button", { name: t("deposits.saveReceipt") })
    .first()
    .click();
  await expect(page.getByText(t("deposits.statuses.paid"), { exact: true })).toBeVisible();
  await page.getByRole("button", { name: t("deposits.undoReceipt") }).click();
  await expect(page.getByText(t("deposits.statuses.paid"), { exact: true })).toHaveCount(0);

  // The calendar lists its payments and the maturity ladder shows when the capital comes back.
  await page
    .getByRole("link", { name: t("shell.calendar") })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: t("calendar.income") })).toBeVisible();
  await expect(page.getByRole("link", { name: "CDA mensual" }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: t("calendar.ladder") })).toBeVisible();
  await expect(
    page.getByRole("table", { name: t("calendar.ladderTable", { currency: "PYG" }) }),
  ).toContainText(fmt.month("2027-01"));
  await page.getByRole("link", { name: "CDA mensual" }).first().click();

  await page.getByRole("link", { name: t("deposits.back", { account: "Cuenta principal" }) }).click();
  await page
    .getByRole("link", { name: t("accounts.back") })
    .first()
    .click();
  await expect(page.getByText(matchCount("deposits.lateNotice"))).toBeVisible();
});

/** A matured deposit is renewed with the new receipt's conditions; both deposits link to each other. */
test("renewing a matured deposit", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("renew", testInfo.project.name) });
  await createBankAccount(page, t, "Cuenta principal");

  // 100,000,000 at 8% for a year, paid at maturity on Saturday 15 August 2026 (a holiday too).
  await addCda(page, t, fmt, {
    name: "CDA anual",
    principal: "100000000",
    ratePercent: "8",
    start: "2025-08-15",
    maturity: "2026-08-15",
    frequency: "at_maturity",
  });

  // Matured: the renewal form is prefilled with principal plus the final interest.
  await expect(page.getByRole("heading", { name: t("deposits.renew") })).toBeVisible();
  await expect(page.getByLabel(t("deposits.renewPrincipal"))).toHaveValue(fmt.number("108000000"));
  await page.getByLabel(t("deposits.renewReinvest")).uncheck();
  await expect(page.getByLabel(t("deposits.renewPrincipal"))).toHaveValue(fmt.number("100000000"));
  await page.getByLabel(t("deposits.renewReinvest")).check();
  // The form that corrects the terms has the same fields.
  const renewal = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: t("deposits.renewSubmit") }) });
  await renewal.getByLabel(t("deposits.rate")).fill(fmt.number("7.5"));
  await renewal.getByLabel(t("deposits.maturityDate"), { exact: true }).fill("2027-08-17");
  await page.getByRole("button", { name: t("deposits.renewSubmit") }).click();

  // The new deposit: starts on the payment date with 108,000,000, linked to the old one.
  await expect(page.getByText(t("deposits.renewalOf", { name: "CDA anual" }))).toBeVisible();
  await expect(page.getByText(fmt.money("108000000", "PYG")).first()).toBeVisible();
  await expect(page.getByText(t("deposits.returnsChainNote"))).toBeVisible();
  await page.getByRole("link", { name: t("deposits.viewPrevious") }).click();
  await expect(page.getByText(t("deposits.renewedOn", { date: fmt.date("2026-08-17") }))).toBeVisible();
  await expect(page.getByRole("heading", { name: t("deposits.renew") })).toHaveCount(0);

  // Undone from the new deposit, the old one can be renewed again.
  await page.getByRole("link", { name: t("deposits.viewRenewal") }).click();
  await expect(page.getByText(t("deposits.renewalOf", { name: "CDA anual" }))).toBeVisible();
  await page.getByText(t("products.changes"), { exact: true }).click();
  await page.getByText(t("deposits.undoRenewal"), { exact: true }).click();
  await page.getByRole("button", { name: t("deposits.confirmUndoRenewal") }).click();
  await expect(page.getByRole("heading", { name: t("deposits.renew") })).toBeVisible();
  await expect(page.getByLabel(t("deposits.renewPrincipal"))).toHaveValue(fmt.number("108000000"));
});

/** A rate typed wrong is corrected, a recorded payment has to be undone first, and then it's all deleted. */
test("correct, rename and delete a deposit and its account", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("changes", testInfo.project.name) });
  await createBankAccount(page, t, "Main");
  await addCda(page, t, fmt, {
    name: "House",
    principal: "100000000",
    ratePercent: "95",
    start: "2026-01-15",
    maturity: "2027-01-15",
  });
  await expect(page.getByText(fmt.money("8068493", "PYG")).first()).toBeVisible();

  const changes = page.locator("details").filter({
    has: page.getByRole("button", { name: t("products.saveTerms") }),
  });
  await page.getByText(t("products.changes"), { exact: true }).click();
  await expect(changes.getByLabel(t("deposits.principal"), { exact: true })).toHaveValue(
    fmt.number("100000000"),
  );
  await changes.getByLabel(t("deposits.rate")).fill(fmt.number("9.5"));
  await changes.getByRole("button", { name: t("products.saveTerms") }).click();
  await expect(page.getByRole("status")).toHaveText(t("products.termsSaved"));
  await expect(page.getByText(fmt.money("806849", "PYG")).first()).toBeVisible();
  await expect(page.getByText(fmt.money("8068493", "PYG"))).toHaveCount(0);

  await changes.getByLabel(t("products.rename"), { exact: true }).fill("New house");
  await changes.getByRole("button", { name: t("products.saveName") }).click();
  await expect(page.getByRole("heading", { name: "New house", level: 1 })).toBeVisible();

  // With a payment recorded, it says what to undo.
  await page.getByText(t("deposits.recordReceipt"), { exact: true }).first().click();
  await page
    .getByRole("button", { name: t("deposits.saveReceipt") })
    .first()
    .click();
  await expect(page.getByText(t("deposits.statuses.paid"), { exact: true }).first()).toBeVisible();
  await page.getByText(t("products.delete"), { exact: true }).click();
  await page.getByRole("button", { name: t("products.confirmDelete") }).click();
  await expect(page.getByText(t("errors.product_has_payments"))).toBeVisible();
  await page
    .getByRole("button", { name: t("deposits.undoReceipt") })
    .first()
    .click();
  await expect(page.getByText(t("deposits.statuses.paid"), { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: t("products.confirmDelete") }).click();
  await expect(page.getByRole("heading", { name: "Main", level: 1 })).toBeVisible();
  await expect(page.getByText(t("balances.empty"))).toBeVisible();

  await page.getByText(t("accounts.manage"), { exact: true }).click();
  await page.getByText(t("accounts.delete"), { exact: true }).click();
  await page.getByRole("button", { name: t("accounts.confirmDelete") }).click();
  await expect(page.getByRole("heading", { name: t("home.title") })).toBeVisible();
  await expect(page.getByRole("link", { name: "Main" })).toHaveCount(0);
});
