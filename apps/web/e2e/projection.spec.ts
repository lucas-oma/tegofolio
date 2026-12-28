// SPDX-License-Identifier: AGPL-3.0-only
import { expect, signUp, test, uniqueEmail } from "./fixtures";

/** What a person assumes is applied as they type, without sending it anywhere (ADR-0041 §2). */
test("projected net worth", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("projection", testInfo.project.name) });
  await page.goto(`${page.url().replace(/\/$/, "")}/projection`);
  await expect(page.getByText(t("projection.empty"))).toBeVisible();

  await page.getByRole("link", { name: t("accounts.back") }).click();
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
  await page.getByRole("link", { name: t("projection.view") }).click();
  await expect(page.getByRole("heading", { level: 1, name: t("projection.title") })).toBeVisible();
  // Nothing assumed: nothing changes.
  await page.getByRole("radio", { name: t("projection.years", { count: 1 }), exact: true }).click();
  const part = (name: string) =>
    page
      .locator("dl > div")
      .filter({ hasText: t(`projection.sourceParts.${name}`) })
      .locator("dd");
  await expect(part("today")).toHaveText(fmt.money("1000000", "PYG"));
  await expect(page.getByLabel(t("projection.property"))).toHaveCount(0);

  const requests: string[] = [];
  page.on("request", (request) => requests.push(`${request.url()} ${request.postData() ?? ""}`));
  await page.getByLabel(t("projection.return")).fill(fmt.number("10"));
  await page.getByLabel(t("projection.saving", { currency: "PYG" })).fill(fmt.number("54321"));
  await page.getByLabel(t("projection.inflation")).fill(fmt.number("5"));
  await expect(part("savings")).toHaveText(fmt.money("651852", "PYG", { isSigned: true }));
  await expect(page.getByText(t("projection.inTodaysMoney"), { exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: t("projection.chart") })).toBeVisible();
  await page.getByText(t("projection.byDate"), { exact: true }).click();
  // Today and twelve months.
  await expect(page.getByRole("table").getByRole("row")).toHaveCount(14);
  // The menu may load its pages ahead, but nothing carries what was typed.
  expect(requests.filter((request) => /54\D?321/.test(request))).toEqual([]);

  await page.getByLabel(t("projection.return")).fill("abc");
  await expect(
    page.getByText(t("projection.invalidPercent", { example: fmt.number("4.5") }), { exact: true }),
  ).toBeVisible();
});
