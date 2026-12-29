// SPDX-License-Identifier: AGPL-3.0-only
import { createBankAccount, expect, signUp, test, uniqueEmail } from "./fixtures";

/**
 * A policy for part of what the cap leaves out: it's added, shown apart in coverage, the simulator and the
 * alert, corrected, ended and deleted, and official amounts never change (ADR-0030).
 */
test("coverage a household defines itself", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("own", testInfo.project.name) });
  await createBankAccount(page, t, "Savings", { name: "Citibank N.A.", type: "bank" });
  await page.getByRole("radio", { name: t("deposits.modeBalance") }).click();
  await page.getByLabel(t("balances.product")).selectOption({ label: fmt.product("py", "cda") });
  await page.getByLabel(t("balances.name"), { exact: true }).fill("House deposit");
  await page.getByLabel(t("balances.amount")).fill(fmt.number("300000000"));
  await page.getByRole("button", { name: t("balances.submit") }).click();
  await expect(page.getByText("House deposit", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: t("shell.coverage") }).click();
  await page.getByRole("link", { name: t("ownCoverage.manage") }).click();
  await expect(page.getByText(t("ownCoverage.empty"))).toBeVisible();
  await page.getByRole("link", { name: t("ownCoverage.add") }).click();
  await page.getByLabel(t("ownCoverage.name"), { exact: true }).fill("Policy");
  await page.getByLabel(t("ownCoverage.guarantor")).selectOption({ label: "Citibank N.A." });
  await page.getByRole("textbox", { name: t("ownCoverage.limit") }).fill(fmt.number("50000000"));

  // Without a place it isn't saved, and nothing typed is lost.
  await page.getByRole("button", { name: t("ownCoverage.submit") }).click();
  await expect(page.getByText(t("errors.no_place_chosen"))).toBeVisible();
  await expect(page.getByLabel(t("ownCoverage.name"), { exact: true })).toHaveValue("Policy");
  await page.getByRole("checkbox", { name: "Citibank N.A.", exact: true }).check();
  await page.getByRole("button", { name: t("ownCoverage.submit") }).click();
  const policy = page.getByRole("heading", { name: "Policy", exact: true });
  await expect(policy).toBeVisible();

  const official = page.getByText(fmt.money("228300000", "PYG"), { exact: true });
  const line = page.getByText(t("ownCoverage.coveredBy", { name: "Policy" }));
  await page.getByRole("link", { name: t("ownCoverage.back") }).click();
  await expect(line).toBeVisible();
  await expect(official.first()).toBeVisible();
  await expect(page.getByText(fmt.money("21700000", "PYG"), { exact: true }).first()).toBeVisible();
  await expect(page.getByText(t("ownCoverage.selfGuaranteed"))).toBeVisible();

  await page.getByRole("link", { name: t("whatIf.open") }).click();
  await expect(page.getByRole("heading", { name: t("ownCoverage.whatIfTitle") })).toBeVisible();
  await expect(page.getByText(fmt.money("50000000", "PYG"), { exact: true })).toBeVisible();

  // The alert stays, and says how much the policy takes.
  await page.goto(testInfo.project.metadata["lang"] === "es" ? "/es" : "/");
  await page.getByRole("link", { name: t("shell.alerts"), exact: true }).click();
  await expect(
    page.getByRole("heading", { name: t("alerts.rules.over_cap", { institution: "Citibank N.A." }) }),
  ).toBeVisible();
  await expect(page.getByText(fmt.money("50000000", "PYG"))).toBeVisible();

  // A correction keeps the rest of the form.
  await page.getByRole("link", { name: t("shell.coverage"), exact: true }).click();
  await page.getByRole("link", { name: t("ownCoverage.manage") }).click();
  await page.getByRole("link", { name: t("ownCoverage.edit"), exact: true }).click();
  await expect(page.getByRole("textbox", { name: t("ownCoverage.limit") })).toHaveValue(
    fmt.number("50000000"),
  );
  await page.getByLabel(t("ownCoverage.unlimited")).check();
  await page.getByRole("button", { name: t("ownCoverage.submit") }).click();
  await expect(page.getByText(t("ownCoverage.noLimit"))).toBeVisible();

  // Ended yesterday, it no longer counts; then it's deleted.
  const yesterday = new Date(Date.now() - 48 * 3600 * 1000).toISOString().slice(0, 10);
  await page.getByRole("link", { name: t("ownCoverage.edit"), exact: true }).click();
  await page.getByLabel(t("ownCoverage.from"), { exact: true }).fill("2026-01-01");
  await page.getByLabel(t("ownCoverage.until")).fill(yesterday);
  await page.getByRole("button", { name: t("ownCoverage.submit") }).click();
  await expect(page.getByText(t("ownCoverage.ended"), { exact: true })).toBeVisible();
  await page.getByText(t("ownCoverage.remove"), { exact: true }).click();
  await page.getByRole("button", { name: t("ownCoverage.removeSubmit") }).click();
  await expect(page.getByText(t("ownCoverage.empty"))).toBeVisible();
  await page.getByRole("link", { name: t("ownCoverage.back") }).click();
  await expect(official.first()).toBeVisible();
  await expect(line).toBeHidden();
});
