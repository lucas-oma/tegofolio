// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "@playwright/test";

/** A new person signs up in Spanish, lands in their own household, hides amounts, and signs out. */
test("sign-up lands in the new household, in Spanish", async ({ page }, testInfo) => {
  const name = `Prueba ${testInfo.project.name}`;
  const email = `e2e-${testInfo.project.name}-${Date.now()}@example.org`;

  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Ingresá a Tego." })).toBeVisible();

  await page.getByRole("link", { name: "Creá una" }).click();
  await expect(page.getByRole("heading", { name: "Creá tu cuenta." })).toBeVisible();
  await page.getByLabel("Nombre").fill(name);
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill("correct horse battery staple");
  await page.getByRole("button", { name: "Crear cuenta" }).click();

  await expect(page.getByRole("heading", { name: "Tu patrimonio." })).toBeVisible();
  await expect(page.getByText(`Hola, ${name}.`)).toBeVisible();
  await expect(page.getByText(`Hogar: ${name}`)).toBeVisible();
  await expect(page.getByText("₲ 0")).toBeVisible();

  const navigation = page.getByRole("navigation", { name: "Navegación principal" }).filter({ visible: true });
  await navigation.getByRole("button", { name: "Ocultar montos" }).click();
  await expect(page.getByRole("img", { name: "Monto oculto" })).toBeVisible();
  await expect(page.getByText("₲ 0")).toBeHidden();

  await navigation.getByRole("button", { name: "Salir" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("a wrong password shows a translated error, never raw library text", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Correo electrónico").fill("nobody@example.org");
  await page.getByLabel("Contraseña").fill("wrong password 123");
  await page.getByRole("button", { name: "Ingresar" }).click();
  // Filtered by text: Next.js also renders an (empty) route announcer with role="alert".
  await expect(
    page.getByRole("alert").filter({ hasText: "El correo o la contraseña no coinciden." }),
  ).toBeVisible();
});
