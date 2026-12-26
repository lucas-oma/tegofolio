// SPDX-License-Identifier: AGPL-3.0-only
import { addDays, addMonths, type IsoDate, type Result } from "@tego/core";
import { type Database } from "@tego/db";
import { listInstrumentAliases } from "@tego/jurisdictions-loader/catalog";
import { type DemoFailure, type DemoHousehold, type DemoProduct } from "@tego/jurisdictions-loader/demo";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { createAccountInputSchema } from "../accounts/account-schemas";
import { createAccount } from "../accounts/account-service";
import { addAccountOwnerInputSchema } from "../accounts/owner-schemas";
import { addAccountOwner } from "../accounts/owner-service";
import { addBalanceInputSchema } from "../balances/balance-schemas";
import { addBalance } from "../balances/balance-service";
import { createCashflowRepository } from "../fixed-income/cashflow-repository";
import { createDepositRepository } from "../fixed-income/deposit-repository";
import { addDepositInputSchema } from "../fixed-income/deposit-schemas";
import { addDeposit } from "../fixed-income/deposit-service";
import { createReceiptRepository } from "../fixed-income/receipt-repository";
import { recordReceiptInputSchema } from "../fixed-income/receipt-schemas";
import { recordPaymentReceived } from "../fixed-income/receipt-service";
import { setManualRateInputSchema } from "../fx/fx-schemas";
import { setManualRate } from "../fx/fx-service";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { addInstitution } from "../institutions/institution-service";
import { setOwnershipCategoryInputSchema } from "../insurance-coverage/coverage-detail-schemas";
import { getHouseholdCoverage, setOwnershipCategory } from "../insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../insurance-coverage/create-coverage-dependencies";
import { recordClaimPayment } from "../resolutions/claim-payment-service";
import { createPayoutStageRepository } from "../resolutions/payout-stage-repository";
import { addPayoutStage } from "../resolutions/payout-stage-service";
import {
  addPayoutStageInputSchema,
  markInstitutionStatusInputSchema,
  recordClaimPaymentInputSchema,
  settleInstitutionInputSchema,
  transferPositionsInputSchema,
} from "../resolutions/resolution-schemas";
import { markInstitutionStatus } from "../resolutions/resolution-service";
import { createSettlementRepository } from "../resolutions/settlement-repository";
import {
  getSettlementProposal,
  settleInstitution,
  type SettlementLabels,
} from "../resolutions/settlement-service";
import { createTransferRepository } from "../resolutions/transfer-repository";
import { transferPositions } from "../resolutions/transfer-service";

export type ExampleOptions = {
  readonly jurisdictionCode: string;
  readonly language: string;
  readonly asOf: IsoDate;
  readonly getLabels: (institutionName: string) => SettlementLabels;
};

/** Packs are validated and every example is loaded in a test, so a refused step is a bug, not user input. */
function unwrap<T>(step: string, result: Result<T, AppError>): T {
  if (!result.ok) throw new Error(`Example data refused at "${step}": ${result.error.code}`);
  return result.value;
}

function findId(ids: ReadonlyMap<string, string>, key: string): string {
  const id = ids.get(key);
  if (id === undefined) throw new Error(`Example data names an unknown "${key}"`);
  return id;
}

/**
 * Fills an empty household with a pack's example, only through the services the screens use (ADR-0032 §4), so
 * the example follows every rule. Dates are counted back from `asOf`.
 */
export async function loadExample(
  db: Database,
  context: TenantContext,
  demo: DemoHousehold,
  options: ExampleOptions,
): Promise<void> {
  const { jurisdictionCode, language, asOf } = options;
  const { tenantId } = context;
  const daysAgo = (days: number): IsoDate => addDays(asOf, -days);
  const translate = (text: Readonly<Record<string, string>>): string => {
    const translated = text[language] ?? Object.values(text)[0];
    if (translated === undefined) throw new Error("Example data has an empty text");
    return translated;
  };
  const coverageDependencies = createCoverageDependencies(db, asOf);
  const { resolutions, owners, balances, coverage, fxRates, loadCalendar } = coverageDependencies;
  const accounts = createAccountRepository(db);
  const institutions = createInstitutionRepository(db);
  const cashflows = createCashflowRepository(db);
  const settlements = createSettlementRepository(db);

  const institutionIds = new Map<string, string>();
  for (const { id, name, type } of demo.institutions) {
    const added = await addInstitution(
      context,
      { name: translate(name), type, jurisdictionCode },
      institutions,
    );
    institutionIds.set(id, unwrap(id, added).id);
  }
  for (const { base, quote, rate, daysAgo: days } of demo.exchangeRates) {
    const input = setManualRateInputSchema.parse({ base, quote, rate, rateDate: daysAgo(days) });
    unwrap("exchange rate", await setManualRate(context, input, fxRates));
  }

  const productIds = new Map<string, string>();
  const addProduct = async (product: DemoProduct, accountId: string, paidUntil: IsoDate): Promise<string> => {
    const base = { accountId, aliasKey: product.alias, currency: product.currency };
    const name = translate(product.name);
    if (product.type === "balance") {
      const input = addBalanceInputSchema.parse({
        ...base,
        name,
        instrumentType: product.instrumentType,
        asOfDate: daysAgo(product.daysAgo),
        principalAmount: product.principal,
        overdueAmount: product.overdue,
      });
      return unwrap(product.id, await addBalance(context, input, { accounts, balances, institutions }))
        .positionId;
    }
    const alias = listInstrumentAliases(jurisdictionCode).find(({ id }) => id === product.alias);
    const startDate = daysAgo(product.startDaysAgo);
    const input = addDepositInputSchema.parse({
      ...alias?.termDefaults,
      ...base,
      name,
      instrumentType: alias?.instrumentType,
      principalAmount: product.principal,
      annualRatePercent: product.annualRatePercent,
      startDate,
      maturityDate: addMonths(startDate, product.termMonths),
      ...(product.couponFrequency === undefined ? {} : { couponFrequency: product.couponFrequency }),
    });
    const dependencies = { cashflows, loadCalendar, asOf };
    const { positionId } = unwrap(
      product.id,
      await addDeposit(context, input, {
        ...dependencies,
        accounts,
        institutions,
        deposits: createDepositRepository(db),
      }),
    );
    for (const { id, dueDate, amount } of await cashflows.listExpectedCashflows(tenantId, positionId)) {
      if (dueDate > paidUntil) continue;
      const receipt = recordReceiptInputSchema.parse({
        cashflowId: id,
        receivedOn: dueDate,
        amount: amount.amount.toFixed(),
      });
      const receipts = createReceiptRepository(db);
      unwrap(product.id, await recordPaymentReceived(context, receipt, { ...dependencies, receipts }));
    }
    return positionId;
  };

  for (const account of demo.accounts) {
    const name = translate(account.name);
    const failure = demo.failures.find(({ institution }) => institution === account.institution);
    const { accountId } = unwrap(
      name,
      await createAccount(
        context,
        createAccountInputSchema.parse({
          name,
          kind: account.kind,
          institutionId:
            account.institution === undefined ? undefined : findId(institutionIds, account.institution),
        }),
        { accounts, institutions },
      ),
    );
    for (const owner of account.coOwners) {
      const member = (await owners.listMembers(tenantId)).find((candidate) => candidate.name === owner);
      const input = addAccountOwnerInputSchema.parse(
        member === undefined
          ? { kind: "new_member", accountId, name: owner }
          : { kind: "member", accountId, householdMemberId: member.householdMemberId },
      );
      unwrap(name, await addAccountOwner(context, input, owners));
    }
    if (account.ownershipCategory !== undefined) {
      const input = setOwnershipCategoryInputSchema.parse({
        accountId,
        ownershipCategory: account.ownershipCategory,
      });
      unwrap(name, await setOwnershipCategory(context, input, coverageDependencies));
    }
    // A failed institution stopped paying the day before.
    const paidUntil = failure === undefined ? asOf : daysAgo(failure.daysAgo + 1);
    for (const product of account.products) {
      productIds.set(product.id, await addProduct(product, accountId, paidUntil));
    }
  }

  const applyFailure = async ({ institution, daysAgo: days, outcome }: DemoFailure): Promise<void> => {
    const institutionId = findId(institutionIds, institution);
    const isTransferred = outcome.type === "transferred";
    const status = markInstitutionStatusInputSchema.parse({
      institutionId,
      status: "in_resolution",
      effectiveDate: daysAgo(days),
      ...(isTransferred ? { acquirerInstitutionId: findId(institutionIds, outcome.acquirer) } : {}),
    });
    unwrap(institution, await markInstitutionStatus(context, status, { institutions, resolutions, asOf }));

    if (outcome.type === "transferred") {
      const acquirerInstitutionId = findId(institutionIds, outcome.acquirer);
      const input = transferPositionsInputSchema.parse({
        institutionId,
        acquirerInstitutionId,
        transferredOn: daysAgo(outcome.daysAgo),
        positionIds: [...(await resolutions.listFrozenPositions(tenantId, asOf))]
          .filter(([, resolution]) => resolution.institutionId === institutionId)
          .map(([positionId]) => positionId),
      });
      const transfers = createTransferRepository(db);
      unwrap(
        institution,
        await transferPositions(context, input, { transfers, institutions, resolutions, asOf }),
      );
      // The new account has no category until someone chooses it; here it keeps the previous one.
      const listed = await coverage.listAccounts(tenantId);
      const category = listed.find((account) => account.institutionId === institutionId)?.ownershipCategory;
      const moved = listed.filter(
        (account) => account.institutionId === acquirerInstitutionId && account.ownershipCategory === null,
      );
      if (category === undefined || category === null) return;
      for (const { accountId } of moved) {
        const change = setOwnershipCategoryInputSchema.parse({ accountId, ownershipCategory: category });
        unwrap(institution, await setOwnershipCategory(context, change, coverageDependencies));
      }
      return;
    }

    const evaluated = unwrap(institution, await getHouseholdCoverage(context, coverageDependencies));
    const proposal = unwrap(
      institution,
      await getSettlementProposal(context, evaluated, institutionId, { owners }),
    );
    const { settlementId } = unwrap(
      institution,
      await settleInstitution(
        context,
        settleInstitutionInputSchema.parse({
          institutionId,
          positionIds: proposal.positionIds,
          shares: proposal.shares.map(({ householdMemberId, currency, insured, netted, claim }) => ({
            householdMemberId,
            currency,
            insured: insured.amount.toFixed(),
            netted: netted.amount.toFixed(),
            claim: claim.amount.toFixed(),
          })),
        }),
        { ...coverageDependencies, settlements, getLabels: options.getLabels },
      ),
    );
    const stages = createPayoutStageRepository(db);
    for (const stage of outcome.stages) {
      const input = addPayoutStageInputSchema.parse({
        institutionId,
        payableOn: daysAgo(stage.daysAgo),
        currency: outcome.currency,
        cumulativeCeiling: stage.cumulativeCeiling,
        debtTreatment: stage.debtTreatment,
      });
      unwrap(institution, await addPayoutStage(context, input, { stages, resolutions, asOf }));
    }
    for (const payout of outcome.payouts) {
      const input = recordClaimPaymentInputSchema.parse({
        settlementId,
        householdMemberId: proposal.shares[0]?.householdMemberId,
        currency: outcome.currency,
        kind: "insurance_payout",
        receivedOn: daysAgo(payout.daysAgo),
        amount: payout.amount,
        depositToPositionId: findId(productIds, payout.depositTo),
      });
      unwrap(
        institution,
        await recordClaimPayment(context, input, { settlements, balances, resolutions, asOf }),
      );
    }
  };
  for (const failure of demo.failures) await applyFailure(failure);
}
