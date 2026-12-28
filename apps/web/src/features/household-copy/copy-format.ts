// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, parseCurrencyCode, type Result } from "@tego/core";
import { calculateJsonHash, parseFixedRateTerms, parseHouseholdSchemeRules } from "@tego/db";
import { z } from "zod";

import { type AppError } from "../../server/domain-error-mapping";
import { importMappingSchema } from "../data-transfer/import-schemas";
import { sumPercentByAccount } from "../goals/goal-repository";
import {
  COPY_COLUMNS,
  COPY_TABLE_NAMES,
  createRowsSchema,
  TABLE_SINCE_VERSION,
  type CopyRow,
  type CopyTableName,
} from "./copy-tables";

export const COPY_FORMAT = "tego-household-copy";
/** Goes up when what a copy has changes; `parseCopy` then says how older ones are read. */
export const COPY_VERSION = 5;
/** Far more than a household uses; each one is looked up. */
const MAX_SHARED = 1_000;

/** An institution every household sees, found again by its key in the country's pack. */
const sharedInstitutionSchema = z.strictObject({
  id: z.uuid(),
  jurisdictionCode: z.string(),
  packKey: z.string(),
  name: z.string(),
});

/** An official failure the household added something to, found again by institution and date. */
const sharedResolutionSchema = z.strictObject({
  id: z.uuid(),
  institution: sharedInstitutionSchema.omit({ id: true }),
  effectiveDate: z.string(),
});

const copySchema = z.strictObject({
  format: z.literal(COPY_FORMAT),
  version: z.int().min(1).max(COPY_VERSION),
  createdAt: z.iso.datetime(),
  household: z.strictObject({
    name: z.string().refine((name) => name.trim() !== ""),
    /** Which of its people downloaded it: whoever loads it takes their place. */
    downloadedByMemberId: z.uuid().nullable(),
  }),
  shared: z.strictObject({
    institutions: z.array(sharedInstitutionSchema).max(MAX_SHARED),
    resolutions: z.array(sharedResolutionSchema).max(MAX_SHARED),
  }),
  tables: z.record(z.string(), z.unknown()),
  /** Of everything else, to notice a damaged file. */
  checksum: z.string(),
});

export type SharedInstitution = z.infer<typeof sharedInstitutionSchema>;
export type SharedResolution = z.infer<typeof sharedResolutionSchema>;

export type HouseholdCopy = Omit<z.infer<typeof copySchema>, "tables" | "checksum"> & {
  readonly tables: ReadonlyMap<CopyTableName, readonly CopyRow[]>;
};

/** The file's text. */
export function serializeCopy({ tables, ...copy }: HouseholdCopy): string {
  const content = { ...copy, tables: Object.fromEntries(tables) };
  return JSON.stringify({ ...content, checksum: calculateJsonHash(content) });
}

/**
 * Reads a file without trusting it: its version, that it's whole, that every value fits its column, and that
 * every id points at something in it. The database checks the rest when it's loaded.
 */
export function parseCopy(text: string): Result<HouseholdCopy, AppError> {
  try {
    const file: unknown = JSON.parse(text);
    const header = z.object({ format: z.literal(COPY_FORMAT), version: z.int().min(1) }).safeParse(file);
    if (!header.success) return err({ code: "copy_invalid" });
    if (header.data.version > COPY_VERSION) return err({ code: "copy_too_new" });
    const { checksum, tables: rawTables, ...copy } = copySchema.parse(file);
    if (checksum !== calculateJsonHash({ ...copy, tables: rawTables })) return err({ code: "copy_invalid" });
    const names = Object.keys(rawTables);
    // Version 1 had no goals, version 2 none of their returns, version 3 no retirement plan, and version 4 no
    // contributions.
    const isInFile = (name: CopyTableName) => (TABLE_SINCE_VERSION[name] ?? 1) <= copy.version;
    if (names.length !== COPY_TABLE_NAMES.filter(isInFile).length) return err({ code: "copy_invalid" });
    const tables = new Map(
      COPY_TABLE_NAMES.map((name) => [
        name,
        isInFile(name) ? createRowsSchema(name, copy.version).parse(rawTables[name]) : [],
      ]),
    );
    const parsed = { ...copy, version: COPY_VERSION, tables };
    return hasValidIds(parsed) && hasReadableContents(parsed) ? ok(parsed) : err({ code: "copy_invalid" });
  } catch {
    // Reading it changes nothing, so whatever went wrong is the file: not JSON, too deep, a value out of place.
    return err({ code: "copy_invalid" });
  }
}

/** Ids of each table's rows, by the table's name in the database, with the shared ones it may point at. */
export function listIds({ tables, shared }: HouseholdCopy): ReadonlyMap<string, readonly string[]> {
  const ids = new Map<string, string[]>();
  for (const [name, rows] of tables) {
    const [first] = COPY_COLUMNS.get(name) ?? [];
    if (first?.key !== "id") continue;
    ids.set(
      toDatabaseName(name),
      rows.map((row) => String(row["id"])),
    );
  }
  ids.get("institutions")?.push(...shared.institutions.map(({ id }) => id));
  ids.get("resolution_events")?.push(...shared.resolutions.map(({ id }) => id));
  return ids;
}

/** Reference data named by its own key, which this installation has or doesn't. */
export const REFERENCES_BY_KEY: ReadonlySet<string> = new Set(["jurisdictions", "insurance_schemes"]);

export const toDatabaseName = (name: string): string =>
  name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

function hasValidIds(copy: HouseholdCopy): boolean {
  const ids = new Map([...listIds(copy)].map(([table, list]) => [table, { list, set: new Set(list) }]));
  const all = [...ids.values()].flatMap(({ list }) => list);
  if (new Set(all).size !== all.length) return false;
  const { downloadedByMemberId } = copy.household;
  if (downloadedByMemberId !== null && !ids.get("household_members")?.set.has(downloadedByMemberId))
    return false;
  return [...copy.tables].every(([name, rows]) =>
    (COPY_COLUMNS.get(name) ?? [])
      .filter(({ references }) => references !== undefined && !REFERENCES_BY_KEY.has(references))
      .every(({ key, references = "" }) =>
        rows.every(({ [key]: id }) => {
          return id === null || (typeof id === "string" && ids.get(references)?.set.has(id) === true);
        }),
      ),
  );
}

const schemeRulesRowSchema = z.object({
  rules: z.unknown(),
  rulesHash: z.string(),
  effectiveFrom: z.string(),
  effectiveTo: z.string().nullable(),
});

const goalAccountRowSchema = z.object({ accountId: z.string(), percent: z.string() });

/**
 * What the database can't check: that JSON is readable by the app (terms, own coverage, import templates), and
 * that goals don't count more than all of an account.
 */
function hasReadableContents({ tables }: HouseholdCopy): boolean {
  const isInstrumentReadable = (row: CopyRow) => {
    if (row["valuationMode"] !== "accrual") return true;
    const currency = parseCurrencyCode(String(row["currency"]));
    return currency.ok && parseFixedRateTerms(row["terms"], currency.value).ok;
  };
  return (
    (tables.get("instruments") ?? []).every(isInstrumentReadable) &&
    (tables.get("householdSchemes") ?? []).every((row) => {
      const scheme = schemeRulesRowSchema.parse(row);
      parseHouseholdSchemeRules(scheme);
      return scheme.rulesHash === calculateJsonHash(scheme.rules);
    }) &&
    (tables.get("importTemplates") ?? []).every(
      ({ mapping }) => importMappingSchema.safeParse(mapping).success,
    ) &&
    [
      ...sumPercentByAccount(z.array(goalAccountRowSchema).parse(tables.get("goalAccounts") ?? [])).values(),
    ].every((total) => total.lessThanOrEqualTo(100))
  );
}
