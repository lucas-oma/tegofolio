// SPDX-License-Identifier: AGPL-3.0-only
import { createBankAccount, expect, signUp, test, uniqueEmail } from "./fixtures";

/** Today in the business time zone, as the app's date fields default to it. */
function businessToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Asuncion" }).format(new Date());
}

/**
 * Balances-only flow: a new household adds an account at an official bank, a term deposit (local name)
 * and a USD savings balance, is asked for an exchange rate, and sees its net worth in guaraníes.
 */
test("balances-only flow up to net worth", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Bruno", email: uniqueEmail("balances", testInfo.project.name) });
  await createBankAccount(page, t, "Cuenta principal");

  // A term deposit under its local name, amounts typed in the user's language, balance only.
  await page.getByRole("radio", { name: t("deposits.modeBalance") }).click();
  await page.getByLabel(t("balances.product")).selectOption({ label: fmt.product("py", "cda") });
  await page.getByLabel(t("balances.name"), { exact: true }).fill("CDA 360");
  await page.getByLabel(t("balances.amount")).fill(fmt.number("300000000"));
  await page.getByLabel(t("balances.accrued")).fill(fmt.number("8000000"));
  await page.getByRole("button", { name: t("balances.submit") }).click();
  await expect(page.getByText("CDA 360")).toBeVisible();

  // A USD savings balance.
  await page.getByLabel(t("balances.product")).selectOption({ label: fmt.product("py", "caja_de_ahorro") });
  await page.getByLabel(t("balances.name"), { exact: true }).fill("USD savings");
  await page.getByLabel(t("balances.currency")).selectOption("USD");
  await page.getByLabel(t("balances.amount")).fill(fmt.number("50000"));
  await page.getByRole("button", { name: t("balances.submit") }).click();
  await expect(page.getByText("USD savings")).toBeVisible();

  // Net worth needs a USD rate: Tego asks instead of guessing.
  await page
    .getByRole("link", { name: t("accounts.back") })
    .first()
    .click();
  await expect(page.getByText(t("netWorth.missingRate", { currencies: "USD" }))).toBeVisible();
  await page
    .getByLabel(t("netWorth.setRate.label", { currency: "USD", base: "PYG" }))
    .fill(fmt.number("6060.86"));
  await page.getByRole("button", { name: t("netWorth.setRate.submit") }).click();

  // 300,000,000 + 8,000,000 + 50,000 × 6,060.86 = 611,043,000
  await expect(page.getByText(fmt.money("611043000", "PYG"))).toBeVisible();
  await expect(
    page.getByText(
      t("netWorth.rateLine", {
        base: "USD",
        rate: fmt.number("6060.86"),
        quote: "PYG",
        origin: "manual",
        source: "",
        date: fmt.date(businessToday()),
      }),
    ),
  ).toBeVisible();
  await expect(page.getByText("Cuenta principal")).toBeVisible();
});

test("a wrongly written amount shows a translated hint", async ({ page, t }, testInfo) => {
  await signUp(page, t, { name: "Carla", email: uniqueEmail("amount", testInfo.project.name) });
  await page.getByRole("link", { name: t("accounts.add") }).click();
  await page
    .getByLabel(t("accounts.new.institution"))
    .selectOption({ label: t("accounts.new.noInstitutionOption") });
  await page.getByLabel(t("accounts.new.name")).fill("Cash");
  await page.getByLabel(t("accounts.new.kind")).selectOption({ label: t("accountKinds.cash") });
  await page.getByRole("button", { name: t("accounts.new.submit") }).click();
  await page.getByRole("radio", { name: t("deposits.modeBalance") }).click();
  await page.getByLabel(t("balances.product")).selectOption({ label: t("instrumentTypes.cash") });
  await page.getByLabel(t("balances.name"), { exact: true }).fill("Safe");
  await page.getByLabel(t("balances.amount")).fill("one million");
  await page.getByRole("button", { name: t("balances.submit") }).click();
  await expect(page.getByRole("alert").filter({ hasText: t("errors.invalid_amount") })).toBeVisible();
});
