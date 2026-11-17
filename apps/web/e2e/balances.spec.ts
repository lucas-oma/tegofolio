// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "@playwright/test";

/**
 * Balances-only flow: a new household adds an account at an official bank, a term deposit (local name)
 * and a USD savings balance, is asked for an exchange rate, and sees its net worth in guaraníes.
 */
test("balances-only flow up to net worth", async ({ page }, testInfo) => {
  const email = `balances-${testInfo.project.name}-${Date.now()}@example.org`;
  await page.goto("/sign-up");
  await page.getByLabel("Nombre").fill("Bruno");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill("correct horse battery staple");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(page.getByText("Agregá tu primera cuenta")).toBeVisible();

  // New account at an official institution.
  await page.getByRole("link", { name: "Agregar cuenta" }).click();
  await page.getByLabel("Entidad").selectOption({ label: "Banco Nacional de Fomento · Banco público" });
  await page.getByLabel("Nombre de la cuenta").fill("Cuenta principal");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(page.getByRole("heading", { name: "Cuenta principal" })).toBeVisible();

  // A term deposit under its local name, amounts typed the Paraguayan way, balance only.
  await page.getByRole("radio", { name: "Solo el saldo" }).click();
  await page.getByLabel("Producto").selectOption({ label: "CDA (Certificado de Depósito de Ahorro)" });
  await page.getByLabel("Nombre", { exact: true }).fill("CDA 360 días");
  await page.getByLabel("Capital").fill("300.000.000");
  await page.getByLabel("Intereses devengados (opcional)").fill("8.000.000");
  await page.getByRole("button", { name: "Guardar saldo" }).click();
  await expect(page.getByText("CDA 360 días")).toBeVisible();

  // A USD savings balance.
  await page.getByLabel("Producto").selectOption({ label: "Caja de ahorro" });
  await page.getByLabel("Nombre", { exact: true }).fill("Ahorro en dólares");
  await page.getByLabel("Moneda").selectOption("USD");
  await page.getByLabel("Capital").fill("50.000");
  await page.getByRole("button", { name: "Guardar saldo" }).click();
  await expect(page.getByText("Ahorro en dólares")).toBeVisible();

  // Net worth needs a USD rate: Tego asks instead of guessing.
  await page.getByRole("link", { name: "Volver al inicio" }).first().click();
  await expect(page.getByText("Tenés saldos en USD.")).toBeVisible();
  await page.getByLabel("1 USD en PYG").fill("6.060,86");
  await page.getByRole("button", { name: "Guardar" }).click();

  // 300,000,000 + 8,000,000 + 50,000 × 6,060.86 = 611,043,000
  await expect(page.getByText("₲ 611.043.000")).toBeVisible();
  await expect(page.getByText(/cargado por vos/)).toBeVisible();
  await expect(page.getByText("Cuenta principal")).toBeVisible();
});

test("a wrongly written amount shows a translated hint", async ({ page }, testInfo) => {
  await page.goto("/sign-up");
  await page.getByLabel("Nombre").fill("Carla");
  await page
    .getByLabel("Correo electrónico")
    .fill(`amount-${testInfo.project.name}-${Date.now()}@example.org`);
  await page.getByLabel("Contraseña").fill("correct horse battery staple");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await page.getByRole("link", { name: "Agregar cuenta" }).click();
  await page.getByLabel("Entidad").selectOption({ label: "Ninguna (efectivo en casa)" });
  await page.getByLabel("Nombre de la cuenta").fill("Efectivo");
  await page.getByLabel("Tipo de cuenta").selectOption({ label: "Efectivo en casa" });
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await page.getByRole("radio", { name: "Solo el saldo" }).click();
  await page.getByLabel("Producto").selectOption({ label: "Efectivo" });
  await page.getByLabel("Nombre", { exact: true }).fill("Caja fuerte");
  await page.getByLabel("Capital").fill("un millón");
  await page.getByRole("button", { name: "Guardar saldo" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Escribí un número" })).toBeVisible();
});
