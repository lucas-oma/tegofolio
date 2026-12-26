// SPDX-License-Identifier: AGPL-3.0-only
import { serializeCsv } from "../src/features/data-transfer/csv";
import { delimiterFor } from "../src/features/data-transfer/export-service-format";
import { FORMAT_LOCALE_BY_LOCALE } from "../src/i18n/routing";
import { createBankAccount, expect, signUp, test, uniqueEmail } from "./fixtures";

/**
 * Export and import (ADR-0025): the deposits file has translated headers and the language's spreadsheet
 * conventions; importing a filled-in template previews every row, creates only the ready ones, and importing
 * it again creates nothing.
 */
test("deposits export and import", async ({ page, t, fmt, lang }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("data", testInfo.project.name) });
  await createBankAccount(page, t, "Cuenta principal");
  await page.getByLabel(t("deposits.product")).selectOption({ label: fmt.product("py", "cda") });
  await page.getByLabel(t("deposits.name"), { exact: true }).fill("CDA casa");
  await page.getByLabel(t("deposits.principal"), { exact: true }).fill(fmt.number("100000000"));
  await page.getByLabel(t("deposits.rate")).fill(fmt.number("9.5"));
  await page.getByLabel(t("deposits.startDate")).fill("2026-01-15");
  await page.getByLabel(t("deposits.maturityDate"), { exact: true }).fill("2027-01-15");
  await page.getByRole("button", { name: t("deposits.submit") }).click();
  await expect(page.getByRole("heading", { name: t("deposits.payments") })).toBeVisible();

  // Export: translated headers and values, in the language's spreadsheet convention.
  const delimiter = delimiterFor(FORMAT_LOCALE_BY_LOCALE[lang]);
  const decimal = (value: string) => (delimiter === ";" ? value.replace(".", ",") : value);
  const column = (key: string) => t(`dataTransfer.columns.${key}`);
  await page
    .getByRole("link", { name: t("shell.data") })
    .first()
    .click();
  const download = await page.request.get(`/api/export/deposits?locale=${lang}`);
  expect(download.headers()["content-type"]).toContain("text/csv");
  expect(download.headers()["content-disposition"]).toContain(t("dataTransfer.files.deposits.fileName"));
  const exported = await download.text();
  expect(exported).toContain(
    ["account", "institution", "issuer", "product", "name", "currency", "principal", "annual_rate_percent"]
      .map(column)
      .join(delimiter),
  );
  expect(exported).toContain(
    serializeCsv(
      [
        [
          "Cuenta principal",
          "Banco Nacional de Fomento",
          "",
          fmt.product("py", "cda"),
          "CDA casa",
          "PYG",
          "100000000",
          decimal("9.5"),
          "2026-01-15",
          "2027-01-15",
          t("deposits.frequencies.monthly"),
        ],
      ],
      { delimiter },
    )
      .slice(1)
      .trim(),
  );
  expect((await page.request.get(`/api/export/activities?locale=${lang}`)).status()).toBe(200);
  expect((await page.request.get("/api/export/nope")).status()).toBe(404);

  // Import: one new deposit (dates as a spreadsheet saves them), one with errors, one repeated row.
  const template = serializeCsv(
    [
      [
        "account",
        "product",
        "name",
        "currency",
        "principal",
        "annual_rate_percent",
        "start_date",
        "maturity_date",
        "coupon_frequency",
      ].map(column),
      [
        "Cuenta principal",
        fmt.product("py", "cda"),
        "CDA auto",
        "PYG",
        fmt.number("50000000"),
        decimal("8.25"),
        "01/03/2026",
        "01/03/2027",
        t("deposits.frequencies.quarterly"),
      ],
      ["Otra cuenta", "Bono raro", "Malo", "PYG", "cien", "8", "ayer", "2027-01-01", ""],
      [
        "Cuenta principal",
        "cda",
        "CDA auto",
        "PYG",
        "50000000",
        decimal("8.25"),
        "2026-03-01",
        "2027-03-01",
        "quarterly",
      ],
    ],
    { delimiter },
  );
  const upload = { name: "template.csv", mimeType: "text/csv", buffer: Buffer.from(template, "utf8") };
  await page.getByLabel(t("dataTransfer.chooseFile")).setInputFiles(upload);
  await page.getByRole("button", { name: t("dataTransfer.preview") }).click();
  await expect(page.getByRole("status")).toHaveText(t("dataTransfer.previewSummary", { rows: 3, ready: 1 }));
  await expect(page.getByText(t("dataTransfer.rowErrors.unknown_account"))).toBeVisible();
  await expect(
    page.getByText(t("dataTransfer.rowErrors.invalid_amount", { column: column("principal") })),
  ).toBeVisible();
  await expect(page.getByText(t("dataTransfer.rowErrors.duplicate"))).toBeVisible();
  await page.getByRole("button", { name: t("dataTransfer.confirm", { count: 1 }) }).click();
  await expect(page.getByRole("status")).toHaveText(t("dataTransfer.imported", { count: 1 }));

  // The same file again creates nothing new.
  await page.reload();
  await page.getByLabel(t("dataTransfer.chooseFile")).setInputFiles(upload);
  await page.getByRole("button", { name: t("dataTransfer.preview") }).click();
  await expect(page.getByRole("status")).toHaveText(t("dataTransfer.previewSummary", { rows: 3, ready: 0 }));
  await expect(page.getByRole("button", { name: t("dataTransfer.confirm", { count: 1 }) })).toHaveCount(0);

  // The imported deposit has its payment calendar.
  await page
    .getByRole("link", { name: t("shell.calendar") })
    .first()
    .click();
  await expect(page.getByRole("link", { name: "CDA auto" }).first()).toBeVisible();
});

/** The other files: accounts with their owners, balances and debts, and the household's own coverage. */
test("accounts, balances and own coverage export", async ({ page, t, fmt, lang }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("export", testInfo.project.name) });
  await createBankAccount(page, t, "Main");
  await page.getByRole("radio", { name: t("deposits.modeDebt") }).click();
  await page.getByLabel(t("debts.name"), { exact: true }).fill("Car loan");
  await page.getByLabel(t("debts.amount")).fill(fmt.number("50000000"));
  await page.getByRole("button", { name: t("debts.submit") }).click();
  await expect(page.getByText("Car loan")).toBeVisible();

  await page.goto("coverage/own/new");
  await page.getByLabel(t("ownCoverage.name"), { exact: true }).fill("Policy");
  await page.getByRole("textbox", { name: t("ownCoverage.limit") }).fill(fmt.number("50000000"));
  await page.getByRole("checkbox", { name: "Banco Nacional de Fomento", exact: true }).check();
  await page.getByRole("button", { name: t("ownCoverage.submit") }).click();
  await expect(page.getByRole("heading", { name: "Policy" })).toBeVisible();

  const delimiter = delimiterFor(FORMAT_LOCALE_BY_LOCALE[lang]);
  const download = async (file: string) => {
    const response = await page.request.get(`/api/export/${file}?locale=${lang}`);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-disposition"]).toContain(t(`dataTransfer.files.${file}.fileName`));
    return response.text();
  };
  const row = (...cells: string[]) => serializeCsv([cells], { delimiter }).slice(1).trim();
  const bank = "Banco Nacional de Fomento";
  expect(await download("accounts")).toContain(
    row("Main", bank, t("accountKinds.bank"), "", "Ana", t("dataTransfer.yes")),
  );
  expect(await download("balances")).toContain(
    row("Main", bank, "", t("instrumentTypes.liability"), "Car loan", "PYG"),
  );
  expect(await download("own_coverage")).toContain(
    row(
      "Policy",
      "",
      "PYG",
      "50000000",
      "100",
      t("ownCoverage.scopes.per_person_per_institution"),
      t("dataTransfer.yes"),
    ),
  );
});
