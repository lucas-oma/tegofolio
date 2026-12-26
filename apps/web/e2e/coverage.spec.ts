// SPDX-License-Identifier: AGPL-3.0-only
import { createBankAccount, expect, signUp, test, uniqueEmail } from "./fixtures";

/**
 * Deposits above the cap at one bank, a loan and a deposit in dollars: the coverage page nets the loan,
 * applies the cap, asks for the missing exchange rate and then counts the dollars (ADR-0027).
 */
test("coverage by institution, with its reasons and sources", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("coverage", testInfo.project.name) });
  await createBankAccount(page, t, "Savings", { name: "Citibank N.A.", type: "bank" });

  const addBalance = async (name: string, amount: string, currency: string) => {
    await page.getByRole("radio", { name: t("deposits.modeBalance") }).click();
    await page.getByLabel(t("balances.product")).selectOption({ label: fmt.product("py", "cda") });
    await page.getByLabel(t("balances.name"), { exact: true }).fill(name);
    await page.getByLabel(t("balances.currency")).selectOption(currency);
    await page.getByLabel(t("balances.amount")).fill(fmt.number(amount));
    await page.getByRole("button", { name: t("balances.submit") }).click();
    await expect(page.getByText(name, { exact: true })).toBeVisible();
  };
  await addBalance("House deposit", "300000000", "PYG");
  await addBalance("Dollar deposit", "1000", "USD");
  await page.getByRole("radio", { name: t("deposits.modeDebt") }).click();
  await page.getByLabel(t("debts.name"), { exact: true }).fill("Car loan");
  await page.getByLabel(t("debts.amount")).fill(fmt.number("50000000"));
  await page.getByRole("button", { name: t("debts.submit") }).click();
  await expect(page.getByText("Car loan")).toBeVisible();

  await page.getByRole("link", { name: t("shell.coverage") }).click();
  await expect(page.getByRole("heading", { name: t("coverage.title"), level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Citibank N.A." })).toBeVisible();

  // 300M − 50M owed = 250M, of which the cap covers 228.3M. The dollars can't be worked out yet.
  await expect(page.locator("dl").getByText(fmt.money("50000000", "PYG"), { exact: true })).toBeVisible();
  await expect(page.getByText(fmt.money("21700000", "PYG"), { exact: true }).first()).toBeVisible();
  await expect(page.getByText(t("coverage.reasons.over_cap"))).toBeVisible();
  await expect(page.getByText(t("coverage.undetermined.missing_fx_rate"), { exact: true })).toBeVisible();
  await expect(page.getByText(t("coverage.incomplete"))).toBeVisible();

  // With a rate, the USD 1,000 add 7M above the cap.
  await page
    .getByLabel(t("netWorth.setRate.label", { currency: "USD", base: "PYG" }))
    .fill(fmt.number("7000"));
  await page.getByRole("button", { name: t("netWorth.setRate.submit") }).click();
  await expect(page.getByText(fmt.money("28700000", "PYG"), { exact: true }).first()).toBeVisible();
  await expect(page.getByText(t("coverage.undeterminedTitle"))).toBeHidden();
  await expect(page.getByText(t("coverage.incomplete"))).toBeHidden();

  // The loan is up to date: if only overdue debts were deducted, 78.7M would be left uncovered.
  await expect(page.getByText(fmt.money("78700000", "PYG"), { exact: true })).toBeVisible();

  // Every rule can be traced to its source.
  await page.getByText(t("coverage.showRules")).click();
  await expect(
    page.getByRole("link", { name: `${t("coverage.viewSource")}: ${t("coverage.rules.debtNetting")}` }),
  ).toHaveAttribute("href", /^https:/);

  // The public API gives the same answer.
  const response = await page.request.get("/api/v1/coverage");
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({
    totals: [
      {
        covered: { amount: "228300000", currency: "PYG" },
        netted: { amount: "50000000", currency: "PYG" },
        uncovered: { amount: "28700000", currency: "PYG" },
      },
    ],
    undetermined: [],
  });
});

/** A deposit kept at one institution but issued by another uses the issuer's insurance (ADR-0031). */
test("a deposit follows the institution that issued it", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("issuer", testInfo.project.name) });
  await createBankAccount(page, t, "Kept elsewhere");
  await page.getByRole("radio", { name: t("deposits.modeBalance") }).click();
  await page.getByLabel(t("balances.product")).selectOption({ label: fmt.product("py", "cda") });
  await page.getByLabel(t("balances.name"), { exact: true }).fill("House deposit");
  await page.getByLabel(t("balances.amount")).fill(fmt.number("300000000"));
  const citibank = `Citibank N.A. · ${t("institutionTypes.bank")}`;
  await page.getByLabel(t("products.issuer")).selectOption({ label: citibank });
  await page.getByRole("button", { name: t("balances.submit") }).click();
  await expect(page.getByText(t("products.issuedBy", { institution: "Citibank N.A." }))).toBeVisible();

  await page.getByRole("link", { name: t("shell.coverage") }).click();
  await expect(page.getByRole("heading", { name: "Citibank N.A." })).toBeVisible();
  await expect(page.getByText(fmt.money("71700000", "PYG"), { exact: true }).first()).toBeVisible();

  // It was the bank that keeps it after all.
  await page.goBack();
  await page.getByText(t("balances.edit"), { exact: true }).click();
  const form = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: t("products.saveIssuer") }) });
  await form.getByLabel(t("products.issuer")).selectOption("");
  await form.getByRole("button", { name: t("products.saveIssuer") }).click();
  await expect(page.getByText(t("products.issuedBy", { institution: "Citibank N.A." }))).toBeHidden();
});
