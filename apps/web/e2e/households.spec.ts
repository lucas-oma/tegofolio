// SPDX-License-Identifier: AGPL-3.0-only
import { type Page } from "@playwright/test";
import { createDatabaseConnection, tenantMembers, tenants, users } from "@tego/db";
import { eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";

import { toE2eDatabaseUrl } from "./e2e-database-url";
import { createBankAccount, expect, signUp, test, uniqueEmail, type Translate } from "./fixtures";

/** Gives a person one more household. In the app, a new one comes from loading a full copy. */
async function addHousehold(email: string, name: string): Promise<void> {
  const connection = createDatabaseConnection({
    connectionString: toE2eDatabaseUrl(process.env["DATABASE_URL"] ?? ""),
    maxConnections: 1,
  });
  try {
    const [person] = await connection.db.select().from(users).where(eq(users.email, email));
    if (person === undefined) throw new Error("no such person");
    const id = uuidv7();
    const createdAt = new Date();
    await connection.db.insert(tenants).values({ id, name, slug: id, createdAt });
    await connection.db
      .insert(tenantMembers)
      .values({ id: uuidv7(), organizationId: id, userId: person.id, role: "owner", createdAt });
  } finally {
    await connection.close();
  }
}

async function signInAgain(page: Page, t: Translate, email: string): Promise<void> {
  await page.getByRole("button", { name: t("auth.signOut") }).click();
  await page.getByRole("button", { name: t("auth.signIn.submit") }).waitFor();
  await page.getByLabel(t("auth.fields.email")).fill(email);
  await page.getByLabel(t("auth.fields.password")).fill("correct horse battery staple");
  await page.getByRole("button", { name: t("auth.signIn.submit") }).click();
  await page.getByRole("heading", { name: t("home.title") }).waitFor();
}

/** ADR-0040 §5: each household has its own data, and signing in opens the last one used. */
test("a person with two households opens one or the other", async ({ page, t }, testInfo) => {
  const email = uniqueEmail("households", testInfo.project.name);
  await signUp(page, t, { name: "Ana", email });
  await createBankAccount(page, t, "Mine");

  // With only one, nothing gets in the way.
  await page.goto("data");
  await expect(page.getByRole("link", { name: t("households.change") })).toHaveCount(0);
  await page.getByRole("link", { name: t("households.manage") }).click();
  await expect(page.getByRole("heading", { name: "Ana" })).toBeVisible();
  await expect(page.getByText(t("households.isOpen"))).toBeVisible();
  await expect(page.getByRole("button", { name: t("households.openNamed", { name: "Ana" }) })).toHaveCount(0);

  await addHousehold(email, "Parents");
  await page.reload();
  await page.getByRole("button", { name: t("households.openNamed", { name: "Parents" }) }).click();
  await expect(page.getByText(t("households.current", { name: "Parents" }))).toBeVisible();
  await expect(page.getByText(t("accounts.empty"))).toBeVisible();
  await expect(page.getByText("Mine", { exact: true })).toHaveCount(0);

  await signInAgain(page, t, email);
  await expect(page.getByText(t("households.current", { name: "Parents" }))).toBeVisible();

  await page.getByRole("link", { name: t("households.change") }).click();
  await page.getByRole("button", { name: t("households.openNamed", { name: "Ana" }) }).click();
  await expect(page.getByText(t("households.current", { name: "Ana" }))).toBeVisible();
  await expect(page.getByText("Mine", { exact: true })).toBeVisible();
});
