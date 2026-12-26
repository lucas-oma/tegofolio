// SPDX-License-Identifier: AGPL-3.0-only
import { expect, signUp, test, uniqueEmail } from "./fixtures";

/** Shares bought, split, sold and priced: units, cost and gains follow what's recorded, and can be undone. */
test("shares in units", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("investments", testInfo.project.name) });
  await page.getByRole("link", { name: t("accounts.add") }).click();
  await page
    .getByLabel(t("accounts.new.institution"))
    .selectOption({ label: t("accounts.new.noInstitutionOption") });
  await page.getByLabel(t("accounts.new.name")).fill("Broker");
  await page.getByRole("button", { name: t("accounts.new.submit") }).click();
  await expect(page.getByRole("heading", { name: "Broker" })).toBeVisible();

  // Cash the purchases can come from.
  await page.getByRole("radio", { name: t("deposits.modeBalance") }).click();
  await page.getByLabel(t("balances.product")).selectOption({ label: t("instrumentTypes.cash") });
  await page.getByLabel(t("balances.name"), { exact: true }).fill("Dollars");
  await page.getByLabel(t("balances.currency")).selectOption("USD");
  await page.getByLabel(t("balances.amount")).fill(fmt.number("5000"));
  await page.getByLabel(t("balances.asOf")).fill("2026-01-02");
  await page.getByRole("button", { name: t("balances.submit") }).click();
  await expect(page.getByText(fmt.money("5000", "USD"))).toBeVisible();

  await page.getByRole("radio", { name: t("deposits.modeUnits") }).click();
  await page.getByLabel(t("investments.type")).selectOption({ label: t("instrumentTypes.stock") });
  await page.getByLabel(t("investments.name"), { exact: true }).fill("Example shares");
  await page.getByLabel(t("investments.currency")).selectOption("USD");
  await page.getByLabel(t("investments.quantity")).fill(fmt.number("10"));
  await page.getByLabel(t("investments.since")).fill("2026-01-02");
  await page.getByLabel(t("investments.cost")).fill(fmt.number("1000"));
  await page.getByRole("button", { name: t("investments.submit") }).click();

  // Without a price there's no value, and it says so.
  await page.getByRole("link", { name: "Example shares" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Example shares" })).toBeVisible();
  await expect(page.getByText(t("investments.noPrice")).first()).toBeVisible();
  // Automatic prices are off unless whoever runs Tego turns them on, so nothing offers them.
  await expect(page.getByText(t("investments.automaticPrice.title"))).toHaveCount(0);
  await page.getByLabel(t("investments.newPrice")).fill(fmt.number("120.5"));
  await page.getByRole("button", { name: t("investments.savePrice") }).click();
  await expect(page.getByText(fmt.money("1205", "USD"), { exact: true })).toBeVisible();

  const save = page.getByRole("button", { name: t("investments.saveEntry") });
  const typeField = page.getByLabel(t("investments.entryType"));
  await page.getByLabel(t("investments.entryDate")).fill("2026-02-02");
  await page.getByLabel(t("investments.entryQuantity")).fill(fmt.number("10"));
  await page.getByLabel(t("investments.amounts.buy")).fill(fmt.number("1190"));
  await page.getByLabel(t("investments.fee")).fill(fmt.number("10"));
  await page.getByLabel(t("investments.moneyFrom")).selectOption({ label: "Dollars · Broker" });
  await save.click();
  const bought = t("investments.entries.buy", { quantity: "10" });
  await expect(page.getByText(bought)).toBeVisible();
  await expect(page.getByText(t("investments.moneyCameFrom", { product: "Dollars" }))).toBeVisible();

  await typeField.selectOption("split");
  await page.getByLabel(t("investments.entryDate")).fill("2026-03-02");
  await page.getByLabel(t("investments.ratio")).fill("2");
  await save.click();
  await expect(page.getByText(t("investments.entries.split", { ratio: "2" }))).toBeVisible();

  // 41 of the 40 held: refused. Then 20, which cost 1,100.
  await typeField.selectOption("sell");
  await page.getByLabel(t("investments.entryDate")).fill("2026-04-02");
  await page.getByLabel(t("investments.entryQuantity")).fill("41");
  await page.getByLabel(t("investments.amounts.sell")).fill(fmt.number("1500"));
  await save.click();
  await expect(page.getByText(t("errors.units_not_held"))).toBeVisible();
  await typeField.selectOption("sell");
  await page.getByLabel(t("investments.entryDate")).fill("2026-04-02");
  await page.getByLabel(t("investments.entryQuantity")).fill("20");
  await page.getByLabel(t("investments.amounts.sell")).fill(fmt.number("1500"));
  await save.click();
  await expect(page.getByText(t("investments.entries.sell", { quantity: "20" }))).toBeVisible();
  // 20 units × 120.50, and 1,500 − 1,100 earned on those sold.
  await expect(page.getByText(fmt.money("2410", "USD"), { exact: true })).toBeVisible();
  await expect(page.getByText(fmt.money("400", "USD", { isSigned: true }))).toBeVisible();

  // The purchase can't be undone while that sale needs its units.
  const undo = (entry: string, date: string) =>
    page.getByRole("button", {
      name: t("investments.undoEntry", { entry: `${entry}, ${fmt.date(date)}` }),
    });
  await undo(t("investments.entries.sell", { quantity: "20" }), "2026-04-02").click();
  await expect(page.getByText(t("investments.entries.sell", { quantity: "20" }))).toHaveCount(0);
  await undo(bought, "2026-02-02").click();
  await expect(page.getByText(bought)).toHaveCount(0);

  // The money went back to the product it came from.
  await page.getByRole("link", { name: t("deposits.back", { account: "Broker" }) }).click();
  await expect(page.getByText(fmt.money("5000", "USD"))).toBeVisible();
});
