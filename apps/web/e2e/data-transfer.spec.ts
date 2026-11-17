// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "@playwright/test";

/**
 * Export and import (ADR-0025): the deposits file has translated headers and Paraguayan decimals; importing a
 * filled-in template previews every row, creates only the ready ones, and importing it again creates nothing.
 */
test("deposits export and import", async ({ page }, testInfo) => {
  await page.goto("/sign-up");
  await page.getByLabel("Nombre").fill("Ana");
  await page.getByLabel("Correo electrónico").fill(`data-${testInfo.project.name}-${Date.now()}@example.org`);
  await page.getByLabel("Contraseña").fill("correct horse battery staple");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await page.getByRole("link", { name: "Agregar cuenta" }).click();
  await page.getByLabel("Entidad").selectOption({ label: "Banco Nacional de Fomento · Banco público" });
  await page.getByLabel("Nombre de la cuenta").fill("Cuenta principal");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await page.getByLabel("Producto").selectOption({ label: "CDA (Certificado de Depósito de Ahorro)" });
  await page.getByLabel("Nombre", { exact: true }).fill("CDA casa");
  await page.getByLabel("Capital", { exact: true }).fill("100.000.000");
  await page.getByLabel("Tasa nominal anual (%)").fill("9,5");
  await page.getByLabel("Fecha de inicio").fill("2026-01-15");
  await page.getByLabel("Vencimiento", { exact: true }).fill("2027-01-15");
  await page.getByRole("button", { name: "Guardar inversión" }).click();
  await expect(page.getByRole("heading", { name: "Calendario de pagos" })).toBeVisible();

  // Export: translated headers, semicolons, comma decimals, translated values.
  await page.getByRole("link", { name: "Tus datos" }).first().click();
  const download = await page.request.get("/api/export/deposits?locale=es");
  expect(download.headers()["content-type"]).toContain("text/csv");
  expect(download.headers()["content-disposition"]).toMatch(/tego-inversiones-\d{4}-\d{2}-\d{2}\.csv/);
  const exported = await download.text();
  expect(exported).toContain("Cuenta;Entidad;Producto;Nombre;Moneda;Capital;Tasa anual (%)");
  expect(exported).toContain(
    "Cuenta principal;Banco Nacional de Fomento;CDA (Certificado de Depósito de Ahorro);CDA casa;PYG;100000000;9,5;2026-01-15;2027-01-15;Mensual",
  );
  expect((await page.request.get("/api/export/activities?locale=es")).status()).toBe(200);
  expect((await page.request.get("/api/export/nope")).status()).toBe(404);

  // Import: one new deposit (dates as a spreadsheet saves them), one with errors, one repeated row.
  const template = [
    "Cuenta;Producto;Nombre;Moneda;Capital;Tasa anual (%);Inicio;Vencimiento;Pago de intereses",
    "Cuenta principal;CDA (Certificado de Depósito de Ahorro);CDA auto;PYG;50.000.000;8,25;01/03/2026;01/03/2027;Trimestral",
    "Otra cuenta;Bono raro;Malo;PYG;cien;8;ayer;2027-01-01;",
    "Cuenta principal;cda;CDA auto;PYG;50000000;8,25;2026-03-01;2027-03-01;Trimestral",
  ].join("\n");
  const upload = { name: "plantilla.csv", mimeType: "text/csv", buffer: Buffer.from(template, "utf8") };
  await page.getByLabel("Elegí un archivo CSV").setInputFiles(upload);
  await page.getByRole("button", { name: "Revisar" }).click();
  await expect(page.getByRole("status")).toHaveText("3 filas leídas · 1 lista para importar");
  await expect(page.getByText("No existe una cuenta con ese nombre")).toBeVisible();
  await expect(page.getByText("Capital no es un número válido")).toBeVisible();
  await expect(page.getByText("Ya existe una inversión igual en esa cuenta")).toBeVisible();
  await page.getByRole("button", { name: "Importar 1 inversión" }).click();
  await expect(page.getByRole("status")).toHaveText("Importamos 1 inversión.");

  // The same file again creates nothing new.
  await page.reload();
  await page.getByLabel("Elegí un archivo CSV").setInputFiles(upload);
  await page.getByRole("button", { name: "Revisar" }).click();
  await expect(page.getByRole("status")).toHaveText("3 filas leídas · 0 listas para importar");
  await expect(page.getByRole("button", { name: /Importar/ })).toHaveCount(0);

  // The imported deposit has its payment calendar.
  await page.getByRole("link", { name: "Calendario" }).first().click();
  await expect(page.getByRole("link", { name: "CDA auto" }).first()).toBeVisible();
});
