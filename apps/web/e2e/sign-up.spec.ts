// SPDX-License-Identifier: AGPL-3.0-only
import { LOCALES } from "../src/i18n/routing";
import { expect, test, translatorFor, uniqueEmail } from "./fixtures";

/** A new person signs up in the project's language, lands in their own household, hides amounts, and signs out. */
test("sign-up lands in the new household, in the chosen language", async ({ page, t, fmt }, testInfo) => {
  const name = `Ana ${testInfo.project.name}`;

  await page.goto("");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: t("auth.signIn.title") })).toBeVisible();

  await page.getByRole("link", { name: t("auth.signIn.toSignUp") }).click();
  await expect(page.getByRole("heading", { name: t("auth.signUp.title") })).toBeVisible();
  await page.getByLabel(t("auth.fields.name")).fill(name);
  await page.getByLabel(t("auth.fields.email")).fill(uniqueEmail("e2e", testInfo.project.name));
  await page.getByLabel(t("auth.fields.password")).fill("correct horse battery staple");
  await page.getByRole("button", { name: t("auth.signUp.submit") }).click();

  await expect(page.getByRole("heading", { name: t("home.title") })).toBeVisible();
  await expect(page.getByText(t("home.greeting", { name }))).toBeVisible();
  await expect(page.getByText(t("home.household", { name }))).toBeVisible();
  await expect(page.getByText(fmt.money("0", "PYG"), { exact: true })).toBeVisible();

  const navigation = page.getByRole("navigation", { name: t("shell.navigation") }).filter({ visible: true });
  await navigation.getByRole("button", { name: t("shell.privacy.hide") }).click();
  await expect(page.getByRole("img", { name: t("shell.privacy.hidden") })).toBeVisible();
  await expect(page.getByText(fmt.money("0", "PYG"), { exact: true })).toBeHidden();

  await navigation.getByRole("button", { name: t("auth.signOut") }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("a wrong password shows a translated error, never raw library text", async ({ page, t }) => {
  await page.goto("sign-in");
  await page.getByLabel(t("auth.fields.email")).fill("nobody@example.org");
  await page.getByLabel(t("auth.fields.password")).fill("wrong password 123");
  await page.getByRole("button", { name: t("auth.signIn.submit") }).click();
  // Filtered by text: Next.js also renders an (empty) route announcer with role="alert".
  await expect(page.getByRole("alert").filter({ hasText: t("errors.invalid_credentials") })).toBeVisible();
});

test("the language switcher changes the whole page's language", async ({ page, t, lang }) => {
  const other = LOCALES.find((locale) => locale !== lang);
  if (other === undefined) throw new Error("Only one language");
  const tOther = translatorFor(other);
  await page.goto("sign-in");
  await page.getByLabel(t("localeSwitcher.label")).selectOption(other);
  await expect(page.getByRole("heading", { name: tOther("auth.signIn.title") })).toBeVisible();
  await expect(page.getByRole("button", { name: tOther("auth.signIn.submit") })).toBeVisible();
});
