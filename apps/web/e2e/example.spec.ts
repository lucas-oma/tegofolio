// SPDX-License-Identifier: AGPL-3.0-only
import { type Page } from "@playwright/test";

import { createBankAccount, expect, signUp, test, uniqueEmail } from "./fixtures";

/** The country's name as the example buttons show it. */
const countryName = (lang: string, code: string) => {
  const name = new Intl.DisplayNames([lang], { type: "region" }).of(code);
  if (name === undefined) throw new Error(code);
  return name;
};

const listAccountLinks = (page: Page) => page.locator("main a[href*='/accounts/']:not([href$='/new'])");

/** The example opens apart from the person's own household, says so everywhere, and can be left and deleted. */
test("example household", async ({ page, t, fmt, lang }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("example", testInfo.project.name) });
  await page.getByRole("button", { name: t("example.open", { country: countryName(lang, "PY") }) }).click();
  const notice = page.getByText(t("example.notice"));
  await expect(notice).toBeVisible();
  await expect(listAccountLinks(page).first()).toBeVisible();

  // Its coverage uses the real cap of the pack.
  await page.getByRole("link", { name: t("shell.coverage"), exact: true }).click();
  await expect(notice).toBeVisible();
  await expect(page.getByText(fmt.money("228300000", "PYG")).first()).toBeVisible();

  // Back in their own household, nothing changed.
  await page.getByRole("button", { name: t("example.leave") }).click();
  await expect(page.getByText(t("accounts.empty"))).toBeVisible();
  await expect(notice).toHaveCount(0);
  await createBankAccount(page, t, "Mine");

  // It's still there, and deleting it goes back to the person's own household.
  await page.getByRole("link", { name: t("shell.data"), exact: true }).click();
  await page.getByRole("button", { name: t("example.openAgain") }).click();
  await expect(notice).toBeVisible();
  await expect(page.getByText("Mine", { exact: true })).toHaveCount(0);
  await page.getByText(t("example.delete"), { exact: true }).click();
  await page.getByRole("button", { name: t("example.confirmDelete") }).click();
  await expect(page.getByText("Mine", { exact: true })).toBeVisible();
  await expect(notice).toHaveCount(0);
});
