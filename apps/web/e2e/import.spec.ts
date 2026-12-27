// SPDX-License-Identifier: AGPL-3.0-only
import { expect, signUp, test, uniqueEmail } from "./fixtures";

const file = (name: string, text: string, encoding: BufferEncoding = "utf8") => ({
  name,
  mimeType: "text/csv",
  buffer: Buffer.from(text, encoding),
});

/**
 * Any bank's or broker's CSV (ADR-0039): the person says what each column is, reviews every row, imports the
 * ready ones and saves a template. With it, the same file again adds nothing.
 */
test("import a broker's files", async ({ page, t, fmt }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("import", testInfo.project.name) });
  const home = page.url().replace(/\/$/, "");
  await page.goto(`${home}/data`);
  await page.getByRole("link", { name: t("dataTransfer.mapped.open") }).click();
  await expect(page.getByText(t("dataTransfer.mapped.noAccounts"))).toBeVisible();
  await page
    .getByRole("main")
    .getByRole("link", { name: t("accounts.add") })
    .click();
  await page
    .getByLabel(t("accounts.new.institution"))
    .selectOption({ label: t("accounts.new.noInstitutionOption") });
  await page.getByLabel(t("accounts.new.name")).fill("Broker");
  await page.getByRole("button", { name: t("accounts.new.submit") }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Broker" })).toBeVisible();

  const mapped = (key: string, values?: Record<string, string | number>) =>
    t(`dataTransfer.mapped.${key}`, values);
  const column = (key: string) => t(`dataTransfer.columns.${key}`);
  const field = (key: string) => page.getByRole("combobox", { name: column(key), exact: true });
  const valueFor = (key: string) => page.getByLabel(mapped("valueFor", { field: column(key) }));
  const template = page.getByRole("combobox", { name: mapped("template"), exact: true });
  const review = page.getByRole("button", { name: t("dataTransfer.preview"), exact: true });

  // What's held: the file has no account, kind of product, currency or date, so one answer is for all.
  await page.goto(`${home}/data/import`);
  await page.getByRole("radio", { name: mapped("kinds.investments") }).click();
  await page
    .getByLabel(t("dataTransfer.chooseFile"))
    .setInputFiles(
      file("held.csv", "Symbol,Description,Quantity,Average Price\nEXMP,Example shares,10,100.50\n"),
    );
  await expect(field("unit_cost")).toHaveValue("column:Average Price");
  await expect(review).toBeDisabled();
  for (const [key, label] of [
    ["account", "Broker"],
    ["product", t("instrumentTypes.stock")],
    ["currency", "USD"],
  ] as const) {
    await field(key).selectOption({ label: mapped("sameForAll") });
    await valueFor(key).selectOption({ label });
  }
  await field("date").selectOption({ label: mapped("sameForAll") });
  await valueFor("date").fill("2026-01-02");
  await review.click();
  await expect(page.getByRole("status")).toHaveText(t("dataTransfer.previewSummary", { rows: 1, ready: 1 }));
  await page.getByRole("button", { name: mapped("confirm", { count: 1 }) }).click();
  await expect(page.getByRole("status")).toHaveText(mapped("imported", { count: 1 }));

  // Entries, in the older Windows encoding, with a title above and the newest first.
  const entries = file(
    "entries.csv",
    "Mi bróker\r\nFecha;Operación;Especie;Cantidad;Importe\r\n" +
      "04/03/2026;Venta;EXMP;-12;1.500,00\r\n" +
      "03/03/2026;Transferencia;;;999,00\r\n" +
      "02/03/2026;Compra;EXMP;5;600,00\r\n" +
      "02/03/2026;Compra;NOPE;5;600,00\r\n",
    "latin1",
  );
  await page.getByRole("radio", { name: mapped("kinds.investment_entries") }).click();
  await page.getByLabel(t("dataTransfer.chooseFile")).setInputFiles(entries);
  await expect(field("type")).toHaveValue("column:Operación");
  await expect(field("symbol")).toHaveValue("column:Especie");
  const meaningOf = (word: string) =>
    page.getByLabel(mapped("wordLabel", { field: column("type"), word }), { exact: true });
  await expect(meaningOf("Venta")).toHaveValue("sell");
  await meaningOf("Transferencia").selectOption({ label: mapped("ignore") });
  await field("account").selectOption({ label: mapped("sameForAll") });
  await valueFor("account").selectOption({ label: "Broker" });
  // These dates can be read two ways, so it asks.
  await expect(review).toBeDisabled();
  await page.getByLabel(mapped("dateOrder")).selectOption({ label: mapped("dateOrders.day_first") });
  await review.click();
  await expect(page.getByText(t("dataTransfer.previewSummary", { rows: 4, ready: 2 }))).toBeVisible();
  await expect(page.getByText(mapped("ignored", { count: 1 }))).toBeVisible();
  await expect(page.getByText(t("dataTransfer.rowErrors.unknown_investment"))).toBeVisible();

  await page.getByLabel(mapped("templateName")).fill("My broker");
  await page.getByRole("button", { name: mapped("save") }).click();
  await expect(page.getByText(mapped("saved"))).toBeVisible();
  // Saving doesn't lose the review.
  await page.getByRole("button", { name: mapped("confirm", { count: 2 }) }).click();
  await expect(page.getByText(mapped("imported", { count: 2 }))).toBeVisible();

  // Next time, the template answers everything, and nothing is recorded twice.
  await page.reload();
  await template.selectOption({ label: "My broker" });
  await page.getByLabel(t("dataTransfer.chooseFile")).setInputFiles(entries);
  await review.click();
  await expect(page.getByText(t("dataTransfer.previewSummary", { rows: 4, ready: 0 }))).toBeVisible();
  await expect(page.getByText(t("dataTransfer.rowErrors.duplicate_entry"))).toHaveCount(2);
  await page.getByRole("button", { name: mapped("deleteTemplate") }).click();
  await expect(template).toHaveCount(0);

  // 10 + 5 − 12 units.
  await page.goto(home === "" ? "/" : home);
  await page.getByRole("link", { name: "Broker" }).first().click();
  await page.getByRole("link", { name: "Example shares" }).click();
  await expect(
    page.getByText(t("investments.unitsHeld", { quantity: fmt.number("3"), count: 3 })).first(),
  ).toBeVisible();
});
