// SPDX-License-Identifier: AGPL-3.0-only
import js from "@eslint/js";
import nextPlugin from "@next/eslint-plugin-next";
import { createTypeScriptImportResolver } from "eslint-import-resolver-typescript";
import { importX } from "eslint-plugin-import-x";
import react from "eslint-plugin-react";
import globals from "globals";
import { config as defineTsConfig, configs as tsConfigs } from "typescript-eslint";

/**
 * Low-level libraries that are wrapped once in packages/core, so every module shares the same
 * configuration (40-digit half-even decimals; calendar-date semantics).
 */
const wrappedLibraryPatterns = [
  {
    group: ["decimal.js"],
    message: "Import { Decimal } from @tego/core (configured precision and rounding).",
  },
  { group: ["temporal-polyfill"], message: "Use the IsoDate helpers from @tego/core." },
];

const pureCorePatterns = [
  { group: ["@tego/*"], message: "packages/core must not depend on other internal packages." },
  {
    group: ["node:*", "fs", "path", "http", "https", "child_process"],
    message: "packages/core is pure: no I/O.",
  },
  { group: ["react", "react-dom", "next", "next/*"], message: "packages/core is framework-free." },
];

/**
 * Restrictions that keep the financial engine pure (CONTRIBUTING §2–3): no internal
 * packages, no I/O, no frameworks, no ambient time or randomness.
 */
const pureCoreRules = {
  "no-restricted-imports": ["error", { patterns: [...pureCorePatterns, ...wrappedLibraryPatterns] }],
  "no-restricted-syntax": [
    "error",
    { selector: "TSEnumDeclaration", message: "Use string-literal unions or `as const` objects, not enums." },
    {
      selector: "MemberExpression[object.name='Date'][property.name='now']",
      message: "Inject `asOf` instead of reading the clock.",
    },
    {
      selector: "NewExpression[callee.name='Date']",
      message: "Use IsoDate for financial dates; inject `asOf`.",
    },
    {
      selector: "MemberExpression[object.name='Math'][property.name='random']",
      message: "Inject a seeded RandomSource.",
    },
  ],
  "no-restricted-globals": ["error", "fetch", "process", "console"],
};

export default defineTsConfig(
  {
    ignores: [
      "**/node_modules/**",
      "**/.next/**",
      "**/dist/**",
      // Test reports only: `coverage` is also a route name in the app.
      "coverage/**",
      "apps/*/coverage/**",
      "packages/*/coverage/**",
      "packages/jurisdictions/*/coverage/**",
      "**/next-env.d.ts",
      "**/drizzle/**",
    ],
  },
  js.configs.recommended,
  ...tsConfigs.strictTypeChecked,
  ...tsConfigs.stylisticTypeChecked,
  importX.flatConfigs.recommended,
  importX.flatConfigs.typescript,
  {
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { ...globals.node },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    settings: {
      "import-x/resolver-next": [createTypeScriptImportResolver({ alwaysTryTypes: true })],
    },
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "TSEnumDeclaration",
          message: "Use string-literal unions or `as const` objects, not enums.",
        },
      ],
      "@typescript-eslint/consistent-type-definitions": ["error", "type"],
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
      "@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "never" }],
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { requireDefaultForNonUnion: true, considerDefaultExhaustiveForUnions: false },
      ],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      "import-x/no-default-export": "error",
      "import-x/no-cycle": "error",
      "import-x/no-self-import": "error",
      "import-x/order": [
        "error",
        {
          groups: ["builtin", "external", "internal", ["parent", "sibling", "index"]],
          "newlines-between": "always",
          alphabetize: { order: "asc", caseInsensitive: true },
        },
      ],
      "no-restricted-imports": ["error", { patterns: wrappedLibraryPatterns }],
      eqeqeq: ["error", "always"],
      "no-console": "error",
    },
  },
  {
    files: ["packages/core/**/*.ts"],
    ignores: ["packages/core/**/*.test.ts"],
    rules: pureCoreRules,
  },
  {
    // The single modules that wrap the low-level libraries.
    files: ["packages/core/src/decimal.ts", "packages/core/src/iso-date.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: pureCorePatterns }] },
  },
  {
    files: ["packages/jurisdictions/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@tego/db", "@tego/db/*", "@tego/web", "@tego/web/*"],
              message: "Packs and the pack toolchain must not depend on the DB or the web app.",
            },
            ...wrappedLibraryPatterns,
          ],
        },
      ],
    },
  },
  {
    files: ["**/*.tsx"],
    plugins: { react },
    languageOptions: { globals: { ...globals.browser } },
    settings: { react: { version: "detect" } },
    rules: {
      ...react.configs.flat.recommended.rules,
      ...react.configs.flat["jsx-runtime"].rules,
      // All user-facing text goes through next-intl message catalogs (CONTRIBUTING §9): no literal text
      // children, and no literal strings in attributes that people read or hear.
      "react/jsx-no-literals": ["error", { noStrings: true, ignoreProps: true }],
      "no-restricted-syntax": [
        "error",
        {
          selector: "TSEnumDeclaration",
          message: "Use string-literal unions or `as const` objects, not enums.",
        },
        {
          selector:
            "JSXAttribute[name.name=/^(placeholder|title|alt|aria-label|aria-description|aria-placeholder|aria-valuetext)$/] > Literal",
          message: "User-facing attribute text must come from the message catalog.",
        },
      ],
    },
  },
  {
    files: ["apps/web/**/*.{ts,tsx}"],
    plugins: { "@next/next": nextPlugin },
    settings: { next: { rootDir: "apps/web/" } },
    // The plugin is CommonJS: `configs` exists only on its default export.
    // eslint-disable-next-line import-x/no-named-as-default-member
    rules: { ...nextPlugin.configs.recommended.rules, ...nextPlugin.configs["core-web-vitals"].rules },
  },
  {
    // Framework entry points that must use default exports.
    files: [
      "apps/web/src/app/**/{page,layout,loading,error,not-found,global-error,template,default,route}.tsx",
      "apps/web/src/app/**/{opengraph-image,icon,manifest,sitemap,robots}.ts",
      "apps/web/src/i18n/request.ts",
      "apps/web/src/proxy.ts",
      "apps/web/next.config.ts",
      "**/*.config.{js,ts,mjs}",
    ],
    rules: { "import-x/no-default-export": "off" },
  },
  {
    files: ["**/*.test.ts", "**/*.int.test.ts", "**/e2e/**/*.ts"],
    rules: {
      "@typescript-eslint/no-non-null-assertion": "off",
      "@typescript-eslint/consistent-type-assertions": "off",
    },
  },
  {
    files: ["**/*.js", "**/*.mjs"],
    ...tsConfigs.disableTypeChecked,
  },
);
