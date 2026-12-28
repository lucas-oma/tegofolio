// SPDX-License-Identifier: AGPL-3.0-only
import { createBankAccount, expect, signUp, test, uniqueEmail } from "./fixtures";

/** Renews the household's deposits at the rate typed, without sending it anywhere (ADR-0041 §3). */
test("what deposits become when they're renewed", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("rollovers", testInfo.project.name) });
  const home = page.url().replace(/\/$/, "");
  await page.goto(`${home}/calendar`);
  await page.getByRole("link", { name: t("rollovers.view") }).click();
  await expect(page.getByText(t("rollovers.empty"))).toBeVisible();

  await page.goto(home);
  await createBankAccount(page, t, "Savings bank");
  // Starts and ends far enough ahead for the same payments to be due whenever the test runs.
  const start = new Date();
  const maturity = new Date(Date.UTC(start.getUTCFullYear() + 1, start.getUTCMonth(), 1));
  const isoDate = (date: Date) => date.toISOString().slice(0, 10);
  await page.getByLabel(t("deposits.product")).selectOption({ label: fmt.product("py", "cda") });
  await page.getByLabel(t("deposits.name"), { exact: true }).fill("Example deposit");
  await page.getByLabel(t("deposits.principal"), { exact: true }).fill(fmt.number("100000000"));
  await page.getByLabel(t("deposits.rate")).fill(fmt.number("8"));
  await page
    .getByLabel(t("deposits.startDate"))
    .fill(isoDate(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1))));
  await page.getByLabel(t("deposits.maturityDate"), { exact: true }).fill(isoDate(maturity));
  await page.getByRole("button", { name: t("deposits.submit") }).click();
  await expect(page.getByRole("heading", { name: t("deposits.payments") })).toBeVisible();

  await page.goto(`${home}/rollovers`);
  await expect(page.getByRole("heading", { level: 1, name: t("rollovers.title") })).toBeVisible();
  // What today's deposits pay is mentioned next to the field.
  const [beforeRate = ""] = t("rollovers.averageRate", { rate: "|", currency: "PYG" }).split("|");
  await expect(page.getByText(beforeRate)).toContainText(`${beforeRate}${fmt.number("8")}`);
  const part = (name: string) =>
    page
      .locator("dl > div")
      .filter({ hasText: t(`rollovers.sourceParts.${name}`) })
      .locator("dd");
  // Nothing assumed: renewals earn nothing.
  const nothing = fmt.money("0", "PYG", { isSigned: true });
  await expect(part("rolloverInterest")).toHaveText(nothing);

  const requests: string[] = [];
  page.on("request", (request) => requests.push(`${request.url()} ${request.postData() ?? ""}`));
  const rate = page.getByLabel(t("rollovers.rate", { currency: "PYG" }));
  await rate.fill(fmt.number("7.123"));
  await expect(part("rolloverInterest")).not.toHaveText(nothing);
  const yearly = await part("rolloverInterest").textContent();
  // Interest is reinvested sooner with shorter renewals.
  const term = page.getByLabel(t("rollovers.term"));
  await expect(term).toHaveValue("12");
  await term.fill("6");
  await expect(part("rolloverInterest")).not.toHaveText(yearly ?? "");
  const reinvested = await part("rolloverInterest").textContent();
  await page.getByRole("radio", { name: t("rollovers.collect") }).click();
  await expect(part("rolloverInterest")).not.toHaveText(reinvested ?? "");
  await page.getByLabel(t("projection.inflation")).fill(fmt.number("4"));
  await expect(page.getByText(t("projection.inTodaysMoney"), { exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: t("rollovers.chart") })).toBeVisible();
  // The menu may load its pages ahead, but nothing carries what was typed.
  expect(requests.filter((request) => /7\D?123/.test(request))).toEqual([]);

  await term.fill("0");
  await expect(page.getByText(t("rollovers.invalidTerm"))).toBeVisible();
  // A renewal can't have a negative rate.
  await rate.fill("-1");
  await expect(
    page.getByText(t("projection.invalidPercent", { example: fmt.number("4.5") }), { exact: true }),
  ).toBeVisible();
});
