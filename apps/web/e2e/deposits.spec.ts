// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "@playwright/test";

/**
 * A deposit with full terms: the product prefills the advanced conditions, saving opens the deposit's page
 * with its payment calendar (dates moved off weekends), a payment can be recorded as received and undone, and
 * overdue payments are flagged on the home page.
 */
test("deposit with terms up to its payment calendar", async ({ page }, testInfo) => {
  await page.goto("/sign-up");
  await page.getByLabel("Nombre").fill("Ana");
  await page
    .getByLabel("Correo electrónico")
    .fill(`deposits-${testInfo.project.name}-${Date.now()}@example.org`);
  await page.getByLabel("Contraseña").fill("correct horse battery staple");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await page.getByRole("link", { name: "Agregar cuenta" }).click();
  await page.getByLabel("Entidad").selectOption({ label: "Banco Nacional de Fomento · Banco público" });
  await page.getByLabel("Nombre de la cuenta").fill("Cuenta principal");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(page.getByRole("heading", { name: "Cuenta principal" })).toBeVisible();

  // Choosing the local product prefills its usual conditions from the pack.
  await page.getByLabel("Producto").selectOption({ label: "CDA (Certificado de Depósito de Ahorro)" });
  await expect(page.getByLabel("Pago de intereses")).toHaveValue("monthly");
  await page.getByText("Condiciones avanzadas").click();
  await expect(page.getByLabel("Base de cálculo", { exact: true })).toHaveValue("act_365_fixed");
  await expect(page.getByLabel("Cancelación anticipada", { exact: true })).toHaveValue("not_allowed");

  await page.getByLabel("Nombre", { exact: true }).fill("CDA mensual");
  await page.getByLabel("Capital", { exact: true }).fill("100.000.000");
  await page.getByLabel("Tasa nominal anual (%)").fill("9,5");
  await page.getByLabel("Fecha de inicio").fill("2026-01-15");
  await page.getByLabel("Vencimiento", { exact: true }).fill("2027-01-15");
  await page.getByRole("button", { name: "Guardar inversión" }).click();

  await expect(page.getByRole("heading", { name: "CDA mensual" })).toBeVisible();
  await expect(page.getByText("₲ 100.000.000").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Calendario de pagos" })).toBeVisible();
  // 15 February 2026 is a Sunday: the coupon is due on Monday 16.
  await expect(page.getByText(/Corrido desde el 15 feb/).first()).toBeVisible();
  // 31 days of 9.5% on 100,000,000, rounded to whole guaraníes.
  await expect(page.getByText("₲ 806.849").first()).toBeVisible();
  // Nothing was recorded as received for payments long past due.
  await expect(page.getByText("No cobrado").first()).toBeVisible();

  // Its return, net of taxes, with the technical terms explained.
  await expect(page.getByRole("heading", { name: "Rendimiento" })).toBeVisible();
  await expect(page.getByText(/anual, neto de impuestos/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Ver qué significa XIRR" })).toBeVisible();

  // Record the first coupon as received (amount prefilled), then undo it.
  await page.getByText("Registrar cobro").first().click();
  await expect(page.getByLabel("Monto recibido").first()).toHaveValue("806.849");
  await page.getByRole("button", { name: "Guardar cobro" }).first().click();
  await expect(page.getByText("Cobrado", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Deshacer cobro" }).click();
  await expect(page.getByText("Cobrado", { exact: true })).toHaveCount(0);

  // The calendar lists its payments and the maturity ladder shows when the capital comes back.
  await page.getByRole("link", { name: "Calendario" }).first().click();
  await expect(page.getByRole("heading", { name: "Próximos 12 meses" })).toBeVisible();
  await expect(page.getByRole("link", { name: "CDA mensual" }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Vencimientos" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Detalle de vencimientos en PYG" })).toContainText(
    "enero de 2027",
  );
  await page.getByRole("link", { name: "CDA mensual" }).first().click();

  await page.getByRole("link", { name: "Volver a Cuenta principal" }).click();
  await page.getByRole("link", { name: "Volver al inicio" }).first().click();
  await expect(page.getByText(/pagos? atrasados?\./)).toBeVisible();
});

/** A matured deposit is renewed with the new receipt's conditions; both deposits link to each other. */
test("renewing a matured deposit", async ({ page }, testInfo) => {
  await page.goto("/sign-up");
  await page.getByLabel("Nombre").fill("Ana");
  await page
    .getByLabel("Correo electrónico")
    .fill(`renew-${testInfo.project.name}-${Date.now()}@example.org`);
  await page.getByLabel("Contraseña").fill("correct horse battery staple");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await page.getByRole("link", { name: "Agregar cuenta" }).click();
  await page.getByLabel("Entidad").selectOption({ label: "Banco Nacional de Fomento · Banco público" });
  await page.getByLabel("Nombre de la cuenta").fill("Cuenta principal");
  await page.getByRole("button", { name: "Crear cuenta" }).click();

  // 100,000,000 at 8% for a year, paid at maturity on Saturday 15 August 2026 (a holiday too).
  await page.getByLabel("Producto").selectOption({ label: "CDA (Certificado de Depósito de Ahorro)" });
  await page.getByLabel("Nombre", { exact: true }).fill("CDA anual");
  await page.getByLabel("Capital", { exact: true }).fill("100.000.000");
  await page.getByLabel("Tasa nominal anual (%)").fill("8");
  await page.getByLabel("Pago de intereses").selectOption("at_maturity");
  await page.getByLabel("Fecha de inicio").fill("2025-08-15");
  await page.getByLabel("Vencimiento", { exact: true }).fill("2026-08-15");
  await page.getByRole("button", { name: "Guardar inversión" }).click();

  // Matured: the renewal form is prefilled with principal plus the final interest.
  await expect(page.getByRole("heading", { name: "Renovar" })).toBeVisible();
  await expect(page.getByLabel("Capital del nuevo certificado")).toHaveValue("108.000.000");
  await page.getByLabel("Reinvertir los intereses").uncheck();
  await expect(page.getByLabel("Capital del nuevo certificado")).toHaveValue("100.000.000");
  await page.getByLabel("Reinvertir los intereses").check();
  await page.getByLabel("Tasa nominal anual (%)").fill("7,5");
  await page.getByLabel("Vencimiento", { exact: true }).fill("2027-08-17");
  await page.getByRole("button", { name: "Guardar renovación" }).click();

  // The new deposit: starts on the payment date with 108,000,000, linked to the old one.
  await expect(page.getByText("Renovación de CDA anual.")).toBeVisible();
  await expect(page.getByText("₲ 108.000.000").first()).toBeVisible();
  await expect(page.getByText("Incluye las renovaciones anteriores.")).toBeVisible();
  await page.getByRole("link", { name: "Ver la anterior" }).click();
  await expect(page.getByText(/Se renovó el 17 ago/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Renovar" })).toHaveCount(0);
});
