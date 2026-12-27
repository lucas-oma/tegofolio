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

/**
 * A key allowed to record data (ADR-0040 §3): what a program sends shows up in the app, once even if it's sent
 * twice. A key that can only read, or the browser's own session, can't write.
 */
test("a key allowed to records entries, prices and balances", async ({
  page,
  playwright,
  t,
  fmt,
}, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("api-writes", testInfo.project.name) });
  await page.getByRole("link", { name: t("accounts.add") }).click();
  await page
    .getByLabel(t("accounts.new.institution"))
    .selectOption({ label: t("accounts.new.noInstitutionOption") });
  await page.getByLabel(t("accounts.new.name")).fill("Broker");
  await page.getByRole("button", { name: t("accounts.new.submit") }).click();
  await expect(page.getByRole("heading", { name: "Broker" })).toBeVisible();
  const accountUrl = page.url();

  await page.getByRole("radio", { name: t("deposits.modeBalance") }).click();
  await page.getByLabel(t("balances.product")).selectOption({ label: t("instrumentTypes.cash") });
  await page.getByLabel(t("balances.name"), { exact: true }).fill("Dollars");
  await page.getByLabel(t("balances.currency")).selectOption("USD");
  await page.getByLabel(t("balances.amount")).fill(fmt.number("5000"));
  await page.getByLabel(t("balances.asOf")).fill("2026-01-02");
  await page.getByRole("button", { name: t("balances.submit") }).click();
  await expect(page.getByText(fmt.money("5000", "USD"))).toBeVisible();

  await page.getByRole("radio", { name: t("deposits.modeUnits") }).click();
  await page.getByLabel(t("investments.type")).selectOption({ label: t("instrumentTypes.stock") });
  await page.getByLabel(t("investments.name"), { exact: true }).fill("Example shares");
  await page.getByLabel(t("investments.currency")).selectOption("USD");
  await page.getByLabel(t("investments.quantity")).fill(fmt.number("10"));
  await page.getByLabel(t("investments.since")).fill("2026-01-02");
  await page.getByLabel(t("investments.cost")).fill(fmt.number("1000"));
  await page.getByRole("button", { name: t("investments.submit") }).click();
  await expect(page.getByRole("link", { name: "Example shares" })).toBeVisible();

  const { origin } = new URL(page.url());
  const createProgram = async (access: "read" | "read_write") => {
    await page.goto("data/api-keys");
    await page.getByLabel(t("apiKeys.name"), { exact: true }).fill(access);
    await page.getByRole("radio", { name: t(`apiKeys.accessOptions.${access}`) }).check();
    await expect(page.getByText(t("apiKeys.writeWarning"))).toHaveCount(access === "read" ? 0 : 1);
    await page.getByLabel(t("apiKeys.password"), { exact: true }).fill("correct horse battery staple");
    await page.getByRole("button", { name: t("apiKeys.submit") }).click();
    const key = await page.getByLabel(t("apiKeys.key"), { exact: true }).inputValue();
    return playwright.request.newContext({
      baseURL: origin,
      extraHTTPHeaders: { authorization: `Bearer ${key}` },
    });
  };
  const reader = await createProgram("read");
  const writer = await createProgram("read_write");
  await expect(page.getByText(t("apiKeys.accessLabels.read_write"))).toBeVisible();

  const { data } = (await (await writer.get("/api/v1/positions")).json()) as {
    data: { id: string; name: string }[];
  };
  const pathOf = (name: string) =>
    `/api/v1/positions/${data.find((entry) => entry.name === name)?.id ?? "missing"}`;
  const shares = pathOf("Example shares");
  const cash = pathOf("Dollars");
  const purchase = {
    headers: { "idempotency-key": "order-1" },
    data: {
      type: "buy",
      date: "2026-02-02",
      quantity: "5",
      amount: { amount: "600", currency: "USD" },
    },
  };

  // Only the key that was allowed to: not the other one, nor the browser's session.
  expect((await reader.post(`${shares}/activities`, purchase)).status()).toBe(403);
  expect((await page.request.post(`${shares}/activities`, purchase)).status()).toBe(401);

  const first = await writer.post(`${shares}/activities`, purchase);
  expect(await first.json()).toMatchObject({ isRepeated: false });
  const second = await writer.post(`${shares}/activities`, purchase);
  expect(await second.json()).toMatchObject({ isRepeated: true });
  expect((await writer.post(`${shares}/activities`, { data: purchase.data })).status()).toBe(400);
  const price = { data: { price: { amount: "120", currency: "USD" } } };
  expect((await writer.put(`${shares}/prices/2026-03-02`, price)).status()).toBe(200);
  const balance = { data: { principal: { amount: "4321", currency: "USD" } } };
  expect((await writer.put(`${cash}/balances/2026-03-02`, balance)).status()).toBe(200);
  expect((await writer.put(`${cash}/balances/2999-01-01`, balance)).status()).toBe(422);
  expect(await (await writer.get("/api/v1/activities")).json()).toMatchObject({
    data: [{ type: "buy", quantity: "5", amount: { amount: "600", currency: "USD" } }],
    nextCursor: null,
  });
  await Promise.all([reader.dispose(), writer.dispose()]);

  await page.goto(accountUrl);
  await expect(page.getByText(fmt.money("4321", "USD"))).toBeVisible();
  await page.getByRole("link", { name: "Example shares" }).click();
  await expect(page.getByText(t("investments.entries.buy", { quantity: "5" }))).toHaveCount(1);
  // 15 shares at 120.
  await expect(page.getByText(fmt.money("1800", "USD"), { exact: true })).toBeVisible();
});
