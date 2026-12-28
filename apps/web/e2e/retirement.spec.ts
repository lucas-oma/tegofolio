// SPDX-License-Identifier: AGPL-3.0-only
import { expect, signUp, test, uniqueEmail } from "./fixtures";

/** How much covers a year's spending and when it's reached, without sending what's typed (ADR-0041 §5). */
test("retirement calculator", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("retirement", testInfo.project.name) });
  await page.goto(`${page.url().replace(/\/$/, "")}/retirement`);
  await expect(page.getByText(t("projection.empty"))).toBeVisible();

  await page.getByRole("link", { name: t("shell.home"), exact: true }).click();
  await page.getByRole("link", { name: t("accounts.add") }).click();
  await page
    .getByLabel(t("accounts.new.institution"))
    .selectOption({ label: t("accounts.new.noInstitutionOption") });
  await page.getByLabel(t("accounts.new.name")).fill("Home");
  await page.getByRole("button", { name: t("accounts.new.submit") }).click();
  await page.getByRole("radio", { name: t("deposits.modeUnits") }).click();
  await page.getByLabel(t("investments.type")).selectOption({ label: t("instrumentTypes.stock") });
  await page.getByLabel(t("investments.name"), { exact: true }).fill("Example shares");
  await page.getByLabel(t("investments.currency")).selectOption("PYG");
  await page.getByLabel(t("investments.quantity")).fill(fmt.number("10"));
  await page.getByLabel(t("investments.priceToday")).fill(fmt.number("100000"));
  await page.getByLabel(t("investments.since")).fill("2026-01-02");
  await page.getByRole("button", { name: t("investments.submit") }).click();
  await expect(page.getByRole("link", { name: "Example shares" })).toBeVisible();

  await page.getByRole("link", { name: t("shell.home"), exact: true }).click();
  await page.getByRole("link", { name: t("retirement.view") }).click();
  await expect(page.getByRole("heading", { level: 1, name: t("retirement.title") })).toBeVisible();
  await expect(page.getByText(t("retirement.missing"))).toBeVisible();

  const requests: string[] = [];
  page.on("request", (request) => requests.push(`${request.url()} ${request.postData() ?? ""}`));
  const spending = page.getByLabel(t("retirement.spending", { currency: "PYG" }));
  await spending.fill(fmt.number("123456"));
  await page.getByLabel(t("retirement.withdrawalRate")).fill(fmt.number("5"));
  // 123,456 is 5% of 2,469,120, and there's 1,000,000.
  await expect(page.getByText(fmt.money("2469120", "PYG"), { exact: true })).toBeVisible();
  await expect(page.getByText(t("retirement.notReached", { count: 50 }))).toBeVisible();
  // The 1,469,120 missing take 15 months of 100,000: a year and three months.
  await page.getByLabel(t("projection.saving", { currency: "PYG" })).fill(fmt.number("100000"));
  const [, duration = ""] = t("retirement.reachedOn", { date: "|", years: 1, months: 3 }).split("|");
  await expect(page.getByText(duration)).toBeVisible();
  await expect(page.getByRole("img", { name: t("retirement.chart") })).toBeVisible();
  // The menu may load its pages ahead, but nothing carries what was typed.
  expect(requests.filter((request) => /123\D?456/.test(request))).toEqual([]);

  await page.getByLabel(t("retirement.income", { currency: "PYG" })).fill(fmt.number("100000"));
  await expect(page.getByText(t("retirement.alreadyReached"))).toBeVisible();
  await page.getByLabel(t("retirement.withdrawalRate")).fill("0");
  await expect(page.getByText(t("retirement.missing"))).toBeVisible();
});
