// SPDX-License-Identifier: AGPL-3.0-only
import { addDays, parseIsoDate } from "@tego/core";

import { createBankAccount, expect, signUp, test, uniqueEmail } from "./fixtures";

/**
 * "If this bank failed today, what would I get back, how and when?" for a deposit above the cap that was
 * bought from someone else (ADR-0027 §5).
 */
test("what a bank's failure would mean", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("whatif", testInfo.project.name) });
  await createBankAccount(page, t, "Savings", { name: "Citibank N.A.", type: "bank" });
  await page.getByRole("radio", { name: t("deposits.modeBalance") }).click();
  await page.getByLabel(t("balances.product")).selectOption({ label: fmt.product("py", "cda") });
  await page.getByLabel(t("balances.name"), { exact: true }).fill("House deposit");
  await page.getByLabel(t("balances.amount")).fill(fmt.number("300000000"));
  await page.getByRole("button", { name: t("balances.submit") }).click();
  await expect(page.getByText("House deposit", { exact: true })).toBeVisible();
  await page.getByText(t("balances.edit"), { exact: true }).click();
  await page.getByLabel(t("coverageDetails.secondaryMarket")).check();
  const saved = page.waitForResponse((response) => response.request().method() === "POST");
  await page.getByRole("button", { name: t("coverageDetails.saveSecondaryMarket") }).click();
  await saved;

  await page.getByRole("link", { name: t("shell.coverage") }).click();
  await page.getByRole("link", { name: t("whatIf.open") }).click();
  await expect(
    page.getByRole("heading", { name: t("whatIf.ifFailed", { institution: "Citibank N.A." }) }),
  ).toBeVisible();
  await expect(page.getByText(fmt.money("228300000", "PYG"), { exact: true })).toBeVisible();
  await expect(page.getByText(fmt.money("71700000", "PYG"), { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: t("whatIf.secondaryMarket") })).toBeVisible();

  // The page and the public API agree, and the deadline is 15 days, extendable by another 15.
  const institutionKey = new URL(page.url()).searchParams.get("institution") ?? "";
  const response = await page.request.get(`/api/v1/coverage/what-if?institutionKey=${institutionKey}`);
  const body = (await response.json()) as { resolutionDate: string };
  const today = parseIsoDate(body.resolutionDate);
  if (!today.ok) throw new Error(body.resolutionDate);
  const [deadline, extended] = [addDays(today.value, 15), addDays(today.value, 30)];
  expect(body).toMatchObject({
    outcomes: [
      {
        insured: { amount: "228300000" },
        claim: { amount: "71700000" },
        insurance: { deadline, extendedDeadline: extended },
      },
    ],
  });
  await expect(
    page.getByText(
      t("whatIf.extendableDeadline", { date: fmt.date(deadline), extended: fmt.date(extended) }),
    ),
  ).toBeVisible();
  expect((await page.request.get("/api/v1/coverage/what-if?institutionKey=unknown")).status()).toBe(404);
});
