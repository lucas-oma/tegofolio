// SPDX-License-Identifier: AGPL-3.0-only
import { expect, signUp, test, uniqueEmail } from "./fixtures";

/** What's owned is divided five ways, and a house counts under the country chosen for it. */
test("breakdown", async ({ page, t, fmt, lang }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("breakdown", testInfo.project.name) });
  await page.getByRole("link", { name: t("assets.add") }).click();
  await page.getByLabel(t("assets.type")).selectOption({ label: t("instrumentTypes.real_estate") });
  await page.getByLabel(t("assets.name"), { exact: true }).fill("Lake house");
  await page.getByLabel(t("assets.value")).fill(fmt.number("900000000"));
  await page.getByLabel(t("assets.date")).fill("2026-01-15");
  await page.getByRole("button", { name: t("assets.submit") }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Lake house" })).toBeVisible();

  const country = new Intl.DisplayNames([lang], { type: "region" }).of("UY") ?? "UY";
  await page.getByText(t("assets.manage"), { exact: true }).click();
  await page.getByLabel(t("products.country")).selectOption({ label: country });
  await page.getByRole("button", { name: t("products.saveCountry") }).click();
  await expect(page.getByRole("button", { name: t("products.saveCountry") })).toBeEnabled();

  await page.getByRole("link", { name: t("shell.home"), exact: true }).click();
  await page.getByRole("link", { name: t("breakdown.view") }).click();
  await expect(page.getByRole("heading", { level: 1, name: t("breakdown.title") })).toBeVisible();
  await expect(page.getByRole("row", { name: t("instrumentTypes.real_estate") })).toContainText(
    fmt.money("900000000", "PYG"),
  );
  await page.getByRole("radio", { name: t("breakdown.dimensions.country") }).click();
  await expect(page).toHaveURL(/by=country/);
  await expect(page.getByRole("row", { name: country })).toContainText(fmt.money("900000000", "PYG"));
  await page.getByRole("radio", { name: t("breakdown.dimensions.coverage") }).click();
  await expect(page.getByRole("row", { name: t("breakdown.coverageParts.not_applicable") })).toBeVisible();
});

/** A dividend shows in its year; a household without income is told what will appear. */
test("income", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("income", testInfo.project.name) });
  await page.getByRole("link", { name: t("accounts.add") }).click();
  await page
    .getByLabel(t("accounts.new.institution"))
    .selectOption({ label: t("accounts.new.noInstitutionOption") });
  await page.getByLabel(t("accounts.new.name")).fill("Broker");
  await page.getByRole("button", { name: t("accounts.new.submit") }).click();
  await page.getByRole("radio", { name: t("deposits.modeUnits") }).click();
  await page.getByLabel(t("investments.type")).selectOption({ label: t("instrumentTypes.stock") });
  await page.getByLabel(t("investments.name"), { exact: true }).fill("Example shares");
  await page.getByLabel(t("investments.currency")).selectOption("USD");
  await page.getByLabel(t("investments.quantity")).fill(fmt.number("10"));
  await page.getByLabel(t("investments.since")).fill("2026-01-02");
  await page.getByRole("button", { name: t("investments.submit") }).click();
  await page.getByRole("link", { name: "Example shares" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Example shares" })).toBeVisible();
  const investment = page.url();

  await page.getByRole("link", { name: t("shell.home"), exact: true }).click();
  await page.getByRole("link", { name: t("income.view") }).click();
  await expect(page.getByText(t("income.empty"))).toBeVisible();

  await page.goto(investment);
  await page.getByLabel(t("investments.entryType")).selectOption("dividend");
  await page.getByLabel(t("investments.entryDate")).fill("2026-02-02");
  await page.getByLabel(t("investments.amounts.dividend")).fill(fmt.number("25"));
  await page.getByRole("button", { name: t("investments.saveEntry") }).click();
  await expect(page.getByText(fmt.money("25", "USD")).first()).toBeVisible();

  await page.getByRole("link", { name: t("shell.home"), exact: true }).click();
  await page.getByRole("link", { name: t("income.view") }).click();
  await expect(page.getByRole("img", { name: t("income.chart", { currency: "USD" }) })).toBeVisible();
  await expect(page.getByRole("row", { name: "2026" })).toContainText(fmt.money("25", "USD"));
});
