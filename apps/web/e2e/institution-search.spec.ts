// SPDX-License-Identifier: AGPL-3.0-only
import { expect, signUp, test, uniqueEmail } from "./fixtures";

/** Adding an account at a US bank found in the official list (ADR-0035). */
test("account at a United States bank", async ({ page, t, lang }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("us-bank", testInfo.project.name) });
  await page.getByRole("link", { name: t("accounts.add") }).click();
  await page.getByLabel(t("accounts.new.institution")).selectOption("other");
  await page.getByLabel(t("accounts.new.country"), { exact: true }).selectOption({
    label: new Intl.DisplayNames([lang], { type: "region" }).of("US") ?? "",
  });
  await page.getByLabel(t("accounts.new.otherName")).pressSequentially("chase columbus");
  await page.getByRole("option", { name: /JPMorgan Chase/ }).click();
  await expect(page.getByLabel(t("accounts.new.otherName"))).toHaveValue(
    /^JPMorgan Chase .*\(Columbus, OH\)$/,
  );
  await expect(page.getByLabel(t("accounts.new.otherType"), { exact: true })).toHaveValue("bank");
  await page.getByLabel(t("accounts.new.name")).last().fill("Savings");
  await page.getByRole("button", { name: t("accounts.new.submit") }).click();
  await expect(page.getByRole("heading", { name: "Savings" })).toBeVisible();
  await expect(page.getByText(/JPMorgan Chase/).first()).toBeVisible();
});
