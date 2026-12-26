// SPDX-License-Identifier: AGPL-3.0-only
import { createDatabaseConnection, positions, prices } from "@tego/db";
import { eq } from "drizzle-orm";

import { toE2eDatabaseUrl } from "./e2e-database-url";
import { expect, signUp, test, uniqueEmail } from "./fixtures";

/** What earned the most in a period, compared with inflation, grouped as the person chooses. */
test("performance", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("performance", testInfo.project.name) });
  // Home links to it once there's a net worth.
  await page.goto(`${page.url().replace(/\/$/, "")}/performance`);
  await expect(page.getByText(t("performance.empty"))).toBeVisible();

  await page.getByRole("link", { name: t("accounts.back") }).click();
  await page.getByRole("link", { name: t("accounts.add") }).click();
  await page
    .getByLabel(t("accounts.new.institution"))
    .selectOption({ label: t("accounts.new.noInstitutionOption") });
  await page.getByLabel(t("accounts.new.name")).fill("Broker");
  await page.getByRole("button", { name: t("accounts.new.submit") }).click();
  await page.getByRole("radio", { name: t("deposits.modeUnits") }).click();
  await page.getByLabel(t("investments.type")).selectOption({ label: t("instrumentTypes.stock") });
  await page.getByLabel(t("investments.name"), { exact: true }).fill("Example shares");
  await page.getByLabel(t("investments.currency")).selectOption("PYG");
  await page.getByLabel(t("investments.quantity")).fill(fmt.number("10"));
  await page.getByLabel(t("investments.cost")).fill(fmt.number("1000000"));
  await page.getByLabel(t("investments.priceToday")).fill(fmt.number("130000"));
  await page.getByLabel(t("investments.since")).fill("2026-01-02");
  await page.getByRole("button", { name: t("investments.submit") }).click();
  await expect(page.getByRole("link", { name: "Example shares" })).toBeVisible();

  await page.getByRole("link", { name: t("shell.home"), exact: true }).click();
  await page.getByRole("link", { name: t("performance.view") }).click();
  // The amount has its sign: + for a gain.
  await expect(page.getByRole("row", { name: "Example shares" })).toContainText(fmt.number("300000"));
  await expect(page.getByText(t("performance.inflationMissing.no_index", { currency: "PYG" }))).toBeVisible();
  await expect(page.getByText(t("performance.withoutRisk", { products: "Example shares" }))).toBeVisible();

  await page.getByRole("radio", { name: t("performance.groupings.account") }).click();
  await expect(page.getByRole("row", { name: "Broker" })).toContainText(fmt.number("300000"));
  await page.getByRole("radio", { name: t("performance.periods.all") }).click();
  // The other choice stays.
  await expect(page).toHaveURL(/by=account&period=all|period=all&by=account/);
  await expect(page.getByRole("row", { name: "Broker" })).toBeVisible();
});

/** A year of daily prices, which nobody would type: up 0.05 a day around a wave. */
async function addDailyPrices(positionId: string): Promise<void> {
  const connection = createDatabaseConnection({
    connectionString: toE2eDatabaseUrl(process.env["DATABASE_URL"] ?? ""),
    maxConnections: 1,
  });
  try {
    const [position] = await connection.db.select().from(positions).where(eq(positions.id, positionId));
    if (position === undefined) throw new Error(`No position ${positionId}`);
    const { tenantId, instrumentId } = position;
    const firstDay = Date.UTC(2025, 10, 20);
    await connection.db.insert(prices).values(
      Array.from({ length: 400 }, (_, day) => ({
        origin: "manual",
        source: "manual",
        tenantId,
        instrumentId,
        currency: "USD",
        priceDate: new Date(firstDay + day * 86_400_000).toISOString().slice(0, 10),
        price: (100 + day * 0.05 + 6 * Math.sin(day / 15)).toFixed(2),
      })),
    );
  } finally {
    await connection.close();
  }
}

/** With a year of prices, it says how much they move, and works out the Sharpe ratio from a typed rate. */
test("risk", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("risk", testInfo.project.name) });
  await page.getByRole("link", { name: t("accounts.add") }).click();
  await page
    .getByLabel(t("accounts.new.institution"))
    .selectOption({ label: t("accounts.new.noInstitutionOption") });
  await page.getByLabel(t("accounts.new.name")).fill("Broker");
  await page.getByRole("button", { name: t("accounts.new.submit") }).click();
  await page.getByRole("radio", { name: t("deposits.modeUnits") }).click();
  await page.getByLabel(t("investments.type")).selectOption({ label: t("instrumentTypes.etf") });
  await page.getByLabel(t("investments.name"), { exact: true }).fill("World fund");
  await page.getByLabel(t("investments.currency")).selectOption("USD");
  await page.getByLabel(t("investments.quantity")).fill(fmt.number("10"));
  await page.getByLabel(t("investments.cost")).fill(fmt.number("1000"));
  await page.getByLabel(t("investments.since")).fill("2025-11-20");
  await page.getByRole("button", { name: t("investments.submit") }).click();
  await page.getByRole("link", { name: "World fund" }).click();
  await page.waitForURL(/investments\/[0-9a-f-]+/);
  const [home = "", positionId = ""] = page.url().split("/investments/");
  await addDailyPrices(positionId);

  await page.goto(`${home}/performance?period=all`);
  await expect(page.getByText(t("glossary.volatility.term"), { exact: true })).toBeVisible();
  await expect(page.getByText(t("glossary.largestFall.term"), { exact: true })).toBeVisible();
  await expect(page.getByText(t("performance.withInflation"))).toBeVisible();
  await page.getByLabel(t("performance.riskFreeRate")).fill(fmt.number("4.5"));
  await page.getByRole("button", { name: t("performance.calculate") }).click();
  await expect(page.getByText(t("glossary.sharpeRatio.term"), { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/period=all/);

  await page.getByRole("link", { name: "World fund" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "World fund" })).toBeVisible();
});
