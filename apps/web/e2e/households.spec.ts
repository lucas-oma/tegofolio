// SPDX-License-Identifier: AGPL-3.0-only
import { readFile } from "node:fs/promises";

import { type Page } from "@playwright/test";

import { createBankAccount, expect, signUp, test, uniqueEmail, type Translate } from "./fixtures";

const PASSWORD = "correct horse battery staple";

async function signInAgain(page: Page, t: Translate, email: string): Promise<void> {
  await page.getByRole("button", { name: t("auth.signOut") }).click();
  await page.getByRole("button", { name: t("auth.signIn.submit") }).waitFor();
  await page.getByLabel(t("auth.fields.email")).fill(email);
  await page.getByLabel(t("auth.fields.password")).fill(PASSWORD);
  await page.getByRole("button", { name: t("auth.signIn.submit") }).click();
  await page.getByRole("heading", { name: t("home.title") }).waitFor();
}

/** The card of one household in the list. */
const cardOf = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });

/**
 * ADR-0040 §4 and §5: a full copy becomes a second household, each has its own data, signing in opens the last
 * one used, and the first can be deleted for good.
 */
test("a household is copied, loaded as a new one, and deleted", async ({ page, t }, testInfo) => {
  const email = uniqueEmail("households", testInfo.project.name);
  await signUp(page, t, { name: "Ana", email });
  await createBankAccount(page, t, "Mine");

  // With only one, nothing gets in the way, and it can't be deleted.
  await page.goto("data");
  await expect(page.getByRole("link", { name: t("households.change") })).toHaveCount(0);
  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: t("householdCopy.download") }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^tego-ana-\d{4}-\d{2}-\d{2}\.json$/);
  const copy = await readFile(await download.path(), "utf8");
  expect(copy).toContain("Mine");
  expect(copy).not.toContain(email);

  await page.getByRole("link", { name: t("households.manage") }).click();
  await expect(cardOf(page, "Ana").getByText(t("households.isOpen"))).toBeVisible();
  await expect(page.getByRole("button", { name: t("households.openNamed", { name: "Ana" }) })).toHaveCount(0);
  await expect(page.getByText(t("households.delete"), { exact: true })).toHaveCount(0);

  // A changed file loads nothing.
  const load = async (text: string) => {
    await page
      .getByLabel(t("householdCopy.file"))
      .setInputFiles({ name: "copy.json", mimeType: "application/json", buffer: Buffer.from(text) });
    await page.getByRole("button", { name: t("householdCopy.load") }).click();
  };
  await load(copy.replace("Mine", "Yours"));
  await expect(page.getByText(t("errors.copy_invalid"))).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ana (2)" })).toHaveCount(0);

  await load(copy);
  await expect(page.getByText(t("householdCopy.loaded", { name: "Ana (2)" }))).toBeVisible();
  await expect(page.getByRole("button", { name: t("householdCopy.load") })).toBeDisabled();
  await page.getByRole("button", { name: t("households.openNamed", { name: "Ana (2)" }) }).click();
  await expect(page.getByText(t("households.current", { name: "Ana (2)" }))).toBeVisible();
  await expect(page.getByText("Mine", { exact: true })).toBeVisible();

  // What's added to one isn't in the other, and signing in opens the last one used.
  await createBankAccount(page, t, "Only in the copy");
  await signInAgain(page, t, email);
  await expect(page.getByText(t("households.current", { name: "Ana (2)" }))).toBeVisible();
  await expect(page.getByText("Only in the copy", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: t("households.change") }).click();
  await page.getByRole("button", { name: t("households.openNamed", { name: "Ana" }), exact: true }).click();
  await expect(page.getByText(t("households.current", { name: "Ana" }), { exact: true })).toBeVisible();
  await expect(page.getByText("Mine", { exact: true })).toBeVisible();
  await expect(page.getByText("Only in the copy", { exact: true })).toHaveCount(0);

  // Deleting the open one needs its name and the password, and offers a copy first.
  await page.getByRole("link", { name: t("households.change") }).click();
  const card = cardOf(page, "Ana");
  await card.getByText(t("households.delete"), { exact: true }).click();
  await expect(card.getByRole("link", { name: t("householdCopy.download"), exact: true })).toBeVisible();
  const confirm = async (name: string, password: string) => {
    await card.getByLabel(t("households.deleteName")).fill(name);
    await card.getByLabel(t("households.password")).fill(password);
    await card.getByRole("button", { name: t("households.deleteConfirm") }).click();
  };
  await confirm("Someone else", PASSWORD);
  await expect(card.getByText(t("errors.household_name_mismatch"))).toBeVisible();
  await confirm("Ana", "not the password");
  await expect(card.getByText(t("errors.wrong_password"))).toBeVisible();
  await confirm("Ana", PASSWORD);
  await expect(page.getByRole("heading", { name: "Ana", exact: true })).toHaveCount(0);
  await expect(cardOf(page, "Ana (2)").getByText(t("households.isOpen"))).toBeVisible();
  await expect(page.getByText(t("households.delete"), { exact: true })).toHaveCount(0);
});

test("copies are only for the browser's session", async ({ page, playwright, t }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("copies", testInfo.project.name) });
  const { origin } = new URL(page.url());
  const { id } = (await (await page.request.get("/api/v1/household")).json()) as { id: string };
  const path = `/api/household-copies/${id}`;
  expect((await page.request.get(path)).status()).toBe(200);
  // Not even someone else who is signed in.
  expect(
    (await page.request.get("/api/household-copies/0190a000-0000-7000-8000-000000000001")).status(),
  ).toBe(404);
  // A form on another website can only send types like this one.
  const headers = { "content-type": "text/plain" };
  expect((await page.request.post("/api/household-copies", { headers, data: "{}" })).status()).toBe(400);

  await page.goto("data/api-keys");
  await page.getByLabel(t("apiKeys.name"), { exact: true }).fill("Program");
  await page.getByRole("radio", { name: t("apiKeys.accessOptions.read_write") }).check();
  await page.getByLabel(t("apiKeys.password"), { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: t("apiKeys.submit") }).click();
  const key = await page.getByLabel(t("apiKeys.key"), { exact: true }).inputValue();
  const program = await playwright.request.newContext({
    baseURL: origin,
    extraHTTPHeaders: { authorization: `Bearer ${key}` },
  });
  expect((await program.get("/api/v1/household")).status()).toBe(200);
  expect((await program.get(path)).status()).toBe(401);
  expect((await program.post("/api/household-copies", { data: {} })).status()).toBe(401);
  await program.dispose();
});
