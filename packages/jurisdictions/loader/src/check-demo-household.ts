// SPDX-License-Identifier: AGPL-3.0-only
import { type DemoHousehold } from "@tego/jurisdictions-schema";

import { type JurisdictionPack } from "./load-jurisdiction-pack";

type DemoIssue = { readonly path: string; readonly message: string };

/** Checks that an example household only names things that exist, in every language of its pack. */
export function checkDemoHousehold(demo: DemoHousehold, pack: Omit<JurisdictionPack, "demo">): DemoIssue[] {
  const issues: DemoIssue[] = [];
  const add = (path: string, message: string): void => {
    issues.push({ path, message });
  };
  const languages = Object.keys(pack.messagesByLanguage);
  const checkText = (path: string, text: Readonly<Record<string, string>>): void => {
    for (const language of languages) {
      if (!Object.hasOwn(text, language)) add(`${path}.${language}`, "Missing text");
    }
  };
  const institutionIds = new Set(demo.institutions.map(({ id }) => id));
  const checkInstitution = (path: string, id: string | undefined): void => {
    if (id !== undefined && !institutionIds.has(id)) add(path, `Unknown institution "${id}"`);
  };
  const products = demo.accounts.flatMap((account) => account.products);
  const productIds = new Set(products.map(({ id }) => id));
  if (productIds.size < products.length) add("accounts", "Duplicate product id");
  const realNames = new Set(pack.institutions.map(({ name }) => name.toLowerCase()));

  checkText("householdName", demo.householdName);
  demo.institutions.forEach(({ name }, index) => {
    checkText(`institutions.${index}.name`, name);
    if (Object.values(name).some((text) => realNames.has(text.toLowerCase()))) {
      add(`institutions.${index}.name`, "Example institutions are invented, never real ones");
    }
  });
  demo.accounts.forEach((account, index) => {
    const path = `accounts.${index}`;
    checkText(`${path}.name`, account.name);
    checkInstitution(`${path}.institution`, account.institution);
    account.products.forEach((product, productIndex) => {
      const productPath = `${path}.products.${productIndex}`;
      checkText(`${productPath}.name`, product.name);
      if (product.alias === undefined) return;
      const alias = pack.instrumentAliases.find(({ id }) => id === product.alias);
      if (alias === undefined) add(`${productPath}.alias`, `Unknown product "${product.alias}"`);
      else if (product.type === "deposit" && alias.termDefaults === undefined) {
        add(`${productPath}.alias`, "A deposit needs a product with usual terms");
      } else if (product.type === "balance" && alias.instrumentType !== product.instrumentType) {
        add(`${productPath}.instrumentType`, `Expected "${alias.instrumentType}"`);
      }
    });
  });
  demo.failures.forEach(({ institution, daysAgo, outcome }, index) => {
    const path = `failures.${index}`;
    checkInstitution(`${path}.institution`, institution);
    if (outcome.type === "transferred") {
      checkInstitution(`${path}.outcome.acquirer`, outcome.acquirer);
      if (outcome.daysAgo > daysAgo) add(`${path}.outcome.daysAgo`, "Before the failure");
      return;
    }
    outcome.payouts.forEach((payout, payoutIndex) => {
      const payoutPath = `${path}.outcome.payouts.${payoutIndex}`;
      if (!productIds.has(payout.depositTo)) add(`${payoutPath}.depositTo`, "Unknown product");
      if (payout.daysAgo > daysAgo) add(`${payoutPath}.daysAgo`, "Before the failure");
    });
  });
  return issues;
}
