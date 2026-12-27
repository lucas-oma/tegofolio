// SPDX-License-Identifier: AGPL-3.0-only
import { createBankAccount, expect, signUp, test, uniqueEmail } from "./fixtures";

/**
 * Keys for other programs (ADR-0040 §1): creating one asks for the password and shows it once; a program
 * without a session reads the household with it, and loses access as soon as it's deleted.
 */
test("a key reads the household until it's deleted", async ({ page, playwright, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("api-keys", testInfo.project.name) });
  await createBankAccount(page, t, "Cuenta principal");
  await page.getByRole("radio", { name: t("deposits.modeBalance") }).click();
  await page.getByLabel(t("balances.product")).selectOption({ label: fmt.product("py", "caja_de_ahorro") });
  await page.getByLabel(t("balances.name"), { exact: true }).fill("Ahorros");
  await page.getByLabel(t("balances.amount")).fill(fmt.number("25000000"));
  await page.getByRole("button", { name: t("balances.submit") }).click();
  await expect(page.getByText("Ahorros")).toBeVisible();

  await page.goto("data");
  await page.getByRole("link", { name: t("apiKeys.open") }).click();
  await expect(page.getByText(t("apiKeys.empty"))).toBeVisible();

  // A wrong password creates nothing and keeps what was typed.
  await page.getByLabel(t("apiKeys.name"), { exact: true }).fill("Mi planilla");
  await page.getByLabel(t("apiKeys.password"), { exact: true }).fill("not the password");
  await page.getByRole("button", { name: t("apiKeys.submit") }).click();
  await expect(page.getByText(t("errors.wrong_password"))).toBeVisible();
  await expect(page.getByLabel(t("apiKeys.name"), { exact: true })).toHaveValue("Mi planilla");

  await page.getByLabel(t("apiKeys.password"), { exact: true }).fill("correct horse battery staple");
  await page.getByRole("button", { name: t("apiKeys.submit") }).click();
  await expect(page.getByRole("heading", { name: t("apiKeys.createdTitle") })).toBeVisible();
  const key = await page.getByLabel(t("apiKeys.key"), { exact: true }).inputValue();

  // Shown once: it isn't in the page after a reload.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Mi planilla" })).toBeVisible();
  await expect(page.getByText(t("apiKeys.neverUsed"))).toBeVisible();
  expect(await page.content()).not.toContain(key);

  // A program of its own: no cookies, only the key.
  const { origin } = new URL(page.url());
  const program = await playwright.request.newContext({
    baseURL: origin,
    extraHTTPHeaders: { authorization: `Bearer ${key}` },
  });
  const read = async (path: string): Promise<unknown> => {
    const response = await program.get(`/api/v1/${path}`);
    expect([path, response.status()]).toEqual([path, 200]);
    return response.json();
  };
  const money = { amount: "25000000", currency: "PYG" };
  expect(await read("net-worth")).toMatchObject({ total: money });
  expect(await read("accounts")).toMatchObject({
    data: [{ name: "Cuenta principal", owners: [{ name: "Ana" }] }],
    nextCursor: null,
  });
  expect(await read("positions")).toMatchObject({ data: [{ name: "Ahorros", value: money }] });
  expect(await read("activities")).toEqual({ data: [], nextCursor: null });
  expect(await read("household")).toMatchObject({ name: "Ana", role: "owner" });
  await read("coverage");
  await read("alerts");
  expect((await program.get("/api/v1/accounts?cursor=unknown")).status()).toBe(400);
  // Nothing else accepts it.
  expect((await program.get("/api/export/accounts")).status()).toBe(401);
  expect((await program.post("/api/v1/accounts", { data: {} })).status()).toBe(405);

  await page.reload();
  await expect(page.getByText(t("apiKeys.neverUsed"))).toBeHidden();
  await page.getByText(t("apiKeys.delete"), { exact: true }).click();
  await page.getByRole("button", { name: t("apiKeys.deleteConfirm") }).click();
  await expect(page.getByText(t("apiKeys.empty"))).toBeVisible();
  expect((await program.get("/api/v1/net-worth")).status()).toBe(401);
  await program.dispose();
});
