// SPDX-License-Identifier: AGPL-3.0-only
import { GUIDE_BY_LOCALE } from "../src/features/guide/guide-content.generated";
import { LOCALES } from "../src/i18n/routing";
import { expect, signUp, test, uniqueEmail } from "./fixtures";

/** Anyone can read the guide, move between topics and change the language on the same topic (ADR-0036). */
test("guide pages", async ({ page, t, lang }) => {
  const guide = GUIDE_BY_LOCALE[lang];
  await page.goto("sign-in");
  await page.getByRole("link", { name: t("guide.title"), exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: guide.title })).toBeVisible();

  const coverage = guide.topics.find(({ slug }) => slug === "coverage");
  if (coverage === undefined) throw new Error("coverage");
  const foldedMenu = page.getByText(t("guide.currentTopic", { title: t("guide.introduction") }));
  if (await foldedMenu.isVisible()) await foldedMenu.click();
  await page
    .getByRole("navigation", { name: t("guide.topics") })
    .getByRole("link", { name: coverage.title, exact: true })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: coverage.title })).toBeVisible();
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByText(t("coverage.unconfirmed"), { exact: true }).first()).toBeVisible();

  const other = LOCALES.find((locale) => locale !== lang) ?? lang;
  await page.getByLabel(t("localeSwitcher.label")).selectOption(other);
  const translated = GUIDE_BY_LOCALE[other].topics.find(({ slug }) => slug === "coverage");
  await expect(page.getByRole("heading", { level: 1, name: translated?.title ?? "" })).toBeVisible();

  expect((await page.goto("docs/nothing"))?.status()).toBe(404);
});

test("a page links to the topic that explains it", async ({ page, t, lang }, testInfo) => {
  await signUp(page, t, { name: "Ana", email: uniqueEmail("guide", testInfo.project.name) });
  await page.getByRole("link", { name: t("shell.alerts"), exact: true }).click();
  await page.getByRole("link", { name: t("guide.howItWorks") }).click();
  const alerts = GUIDE_BY_LOCALE[lang].topics.find(({ slug }) => slug === "alerts");
  await expect(page.getByRole("heading", { level: 1, name: alerts?.title ?? "" })).toBeVisible();

  const linked = [
    ["net-worth", "net-worth"],
    ["performance", "net-worth"],
    ["projection", "planning"],
    ["rollovers", "planning"],
    ["goals", "planning"],
    ["retirement", "planning"],
    ["retirement/simulator", "planning"],
    ["contributions", "planning"],
    ["data", "data"],
    ["data/households", "data"],
  ] as const;
  for (const [path, slug] of linked) {
    await page.goto(path);
    await page.getByRole("link", { name: t("guide.howItWorks") }).click();
    const topic = GUIDE_BY_LOCALE[lang].topics.find((candidate) => candidate.slug === slug);
    await expect(page.getByRole("heading", { level: 1, name: topic?.title ?? "" })).toBeVisible();
  }
});
