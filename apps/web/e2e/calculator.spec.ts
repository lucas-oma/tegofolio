// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "./fixtures";

/** Anyone can use the calculator, and what they type never leaves the browser (ADR-0034). */
test("public coverage calculator", async ({ page, t, fmt, lang }) => {
  const country = new Intl.DisplayNames([lang], { type: "region" }).of("PY") ?? "";
  await page.goto("sign-in");
  await page.getByRole("link", { name: t("calculator.open") }).click();
  await expect(page.getByRole("heading", { name: t("calculator.title") })).toBeVisible();
  await page.waitForLoadState("networkidle");
  const requests: string[] = [];
  page.on("request", (request) => {
    // Fonts are fixed files, loaded the first time one of their characters (e.g. a currency sign) shows.
    if (request.resourceType() !== "font") requests.push(request.url());
  });

  await page.getByRole("radio", { name: country }).click();
  const first = page.getByRole("group", { name: t("calculator.product", { number: 1 }) });
  await first
    .getByLabel(t("calculator.institution"), { exact: true })
    .selectOption({ label: "Banco Continental S.A.E.C.A." });
  await first
    .getByLabel(t("calculator.productType"), { exact: true })
    .selectOption({ label: fmt.product("py", "cda") });
  await first.getByLabel(t("calculator.amount"), { exact: true }).fill(fmt.number("300000000"));

  const results = page.getByRole("region", { name: t("calculator.results") });
  await expect(results.getByText(fmt.money("228300000", "PYG")).first()).toBeVisible();
  await expect(results.getByRole("status")).toContainText(fmt.money("71700000", "PYG"));

  // A debt at the same bank is deducted first, and the doubt about it is shown.
  await first.getByText(t("calculator.more")).click();
  await first.getByLabel(t("calculator.debt"), { exact: true }).fill(fmt.number("50000000"));
  await expect(results.getByRole("status")).toContainText(fmt.money("21700000", "PYG"));

  // Money at another kind of institution, typed by hand.
  await page.getByRole("button", { name: t("calculator.addProduct") }).click();
  const second = page.getByRole("group", { name: t("calculator.product", { number: 2 }) });
  await second
    .getByLabel(t("calculator.institution"), { exact: true })
    .selectOption({ label: t("calculator.otherInstitution") });
  await second.getByLabel(t("calculator.institutionName"), { exact: true }).fill("Coop Uno");
  await second
    .getByLabel(t("calculator.institutionType"), { exact: true })
    .selectOption({ label: t("institutionTypes.cooperative") });
  await second
    .getByLabel(t("calculator.productType"), { exact: true })
    .selectOption({ label: fmt.product("py", "ahorro_en_cooperativa") });
  await second.getByLabel(t("calculator.amount"), { exact: true }).fill("abc");
  await expect(second.getByText(t("calculator.invalidAmount"))).toBeVisible();
  await second.getByLabel(t("calculator.amount"), { exact: true }).fill(fmt.number("100000000"));
  await expect(results.getByRole("heading", { name: "Coop Uno" })).toBeVisible();
  await expect(results.getByRole("status")).toContainText(fmt.money("121700000", "PYG"));

  await page.getByRole("button", { name: t("calculator.removeProduct", { number: 2 }) }).click();
  await expect(results.getByRole("status")).toContainText(fmt.money("21700000", "PYG"));

  await expect(page.getByText(t("coverage.sourcesHint"))).toBeVisible();
  expect(requests).toEqual([]);
  expect(page.url()).not.toContain("300");
});

/** US banks are searched on the visitor's device, and one name on two products counts as one bank (ADR-0035). */
test("calculator finds United States banks", async ({ page, t, fmt, lang }) => {
  await page.goto("calculator");
  await page
    .getByRole("radio", { name: new Intl.DisplayNames([lang], { type: "region" }).of("US") ?? "" })
    .click();
  await page.waitForLoadState("networkidle");
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() !== "font") requests.push(request.url());
  });

  const addSavings = async (number: number, amount: string) => {
    const product = page.getByRole("group", { name: t("calculator.product", { number }) });
    const name = product.getByLabel(t("calculator.institutionName"), { exact: true });
    await name.pressSequentially("first state gainesville");
    await expect(page.getByRole("listbox", { name: t("institutionSearch.suggestions") })).toBeVisible();
    await name.press("ArrowDown");
    await name.press("Enter");
    await expect(name).toHaveValue(/^First State .*Gainesville, TX\)$/);
    await product
      .getByLabel(t("calculator.productType"), { exact: true })
      .selectOption({ label: fmt.product("us", "savings_account") });
    await product.getByLabel(t("calculator.amount"), { exact: true }).fill(fmt.number(amount));
    await product.getByLabel(t("calculator.ownershipCategory"), { exact: true }).selectOption({ index: 1 });
  };
  await addSavings(1, "200000");
  await page.getByRole("button", { name: t("calculator.addProduct") }).click();
  await addSavings(2, "100000");

  const results = page.getByRole("region", { name: t("calculator.results") });
  await expect(results.getByRole("heading")).toHaveCount(1);
  await expect(results.getByRole("status")).toContainText(fmt.money("50000", "USD"));
  expect(requests).toEqual([]);
});
