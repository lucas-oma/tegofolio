// SPDX-License-Identifier: AGPL-3.0-only
import * as database from "@tego/db";
import { getTableColumns, is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { COPY_VERSION } from "./copy-format";
import {
  COPY_COLUMNS,
  COPY_TABLES,
  COPY_TABLE_NAMES,
  createRowsSchema,
  TABLES_LEFT_OUT,
} from "./copy-tables";

describe("what a full copy has (ADR-0040 §4)", () => {
  it("has every table of a household, or says why not", () => {
    const copied = new Set(Object.values(COPY_TABLES).map((table) => getTableConfig(table).name));
    const forgotten = Object.values(database)
      .filter((value) => is(value, PgTable))
      .filter((table) => "tenantId" in getTableColumns(table))
      .map((table) => getTableConfig(table).name)
      .filter((name) => !copied.has(name) && !(name in TABLES_LEFT_OUT));
    expect(forgotten).toEqual([]);
  });

  it("loads each table after those it points at", () => {
    const loaded = new Set(["jurisdictions", "insurance_schemes"]);
    for (const name of COPY_TABLE_NAMES) {
      loaded.add(getTableConfig(COPY_TABLES[name]).name);
      const pending = (COPY_COLUMNS.get(name) ?? []).filter(
        ({ references }) => references !== undefined && !loaded.has(references),
      );
      expect([name, pending.map(({ key }) => key)]).toEqual([name, []]);
    }
  });

  it("knows how to check every column", () => {
    expect(() => COPY_TABLE_NAMES.map((name) => createRowsSchema(name))).not.toThrow();
  });

  /*
   * If this fails, the database changed. Copies already downloaded don't have the change: raise COPY_VERSION,
   * make `parseCopy` read the previous version, and only then update this list.
   */
  it("keeps its format while the version is the same", () => {
    const columns = Object.fromEntries(
      COPY_TABLE_NAMES.map((name) => [name, (COPY_COLUMNS.get(name) ?? []).map(({ key }) => key).join(" ")]),
    );
    expect({ version: COPY_VERSION, columns }).toMatchInlineSnapshot(`
      {
        "columns": {
          "accountOwners": "id accountId householdMemberId externalName shareType shareValue createdAt updatedAt",
          "accounts": "id institutionId name kind trackingMode ownershipCategory planType createdAt updatedAt deletedAt",
          "activities": "id accountId positionId type activityDate quantity amount currency feeAmount fxRateId expectedCashflowId reversesActivityId idempotencyKey note createdAt",
          "alertSettings": "concentrationThreshold subordinatedThreshold createdAt updatedAt",
          "contributions": "id accountId householdMemberId contributedOn limitYear amount currency note createdAt updatedAt",
          "depositorExclusions": "id householdMemberId institutionId exclusion createdAt updatedAt",
          "expectedCashflows": "id positionId kind unadjustedDate dueDate amount currency status termsHash createdAt updatedAt",
          "fxRates": "id origin source base quote rateDate rate createdAt updatedAt",
          "goalAccounts": "id goalId accountId percent createdAt updatedAt",
          "goals": "id name targetAmount currency targetDate annualReturn createdAt updatedAt",
          "holdingsSnapshots": "id positionId asOfDate principalAmount accruedInterestAmount overdueAmount currency quantity source createdAt updatedAt",
          "householdMembers": "id displayName birthYear createdAt updatedAt deletedAt",
          "householdSchemeAssignments": "id householdSchemeId institutionId accountId createdAt updatedAt",
          "householdSchemes": "id name guarantorName guarantorInstitutionId currency effectiveFrom effectiveTo rules rulesHash source createdAt updatedAt deletedAt",
          "importTemplates": "id name kind mapping createdAt updatedAt",
          "institutionStatusEvents": "id institutionId status effectiveDate source createdAt retractedAt",
          "institutions": "id origin jurisdictionCode packKey name type regulator groupKey status successorInstitutionId createdAt updatedAt deletedAt",
          "instruments": "id instrumentType aliasKey aliasJurisdictionCode name currency issuerInstitutionId seniority valuationMode terms termsVersion startDate maturityDate isin symbol priceSource countryCode createdAt updatedAt deletedAt",
          "positions": "id accountId instrumentId openedOn closedOn rolloverOfPositionId transferredFromPositionId isSecondaryMarketAcquisition closedBySettlementId openedBySettlementId depositPurpose cashflowsReconciledOn createdAt updatedAt deletedAt",
          "prices": "id origin source symbol instrumentId priceDate price currency createdAt updatedAt",
          "resolutionEvents": "id statusEventId acquirerInstitutionId createdAt updatedAt",
          "resolutionExchangeRates": "id resolutionEventId base quote rate createdAt updatedAt",
          "resolutionPayoutStages": "id resolutionEventId payableOn cumulativeCeiling currency maximumBalance debtTreatment source createdAt updatedAt",
          "resolutionSettlementShares": "id settlementId householdMemberId currency insuredAmount nettedAmount claimAmount createdAt updatedAt",
          "resolutionSettlements": "id institutionId resolutionDate schemeId rulesHash undoneAt createdAt updatedAt",
          "retirementPlans": "retirementYear lastYear currency yearlySpending yearlyIncome monthlySaving annualReturn annualVolatility inflation createdAt updatedAt",
        },
        "version": 5,
      }
    `);
  });
});
