// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal, multiplyMoney, type IsoDate, type Money } from "@tego/core";

import { type TenantContext } from "../../server/tenant-context";
import { type OwnerRepository } from "../accounts/owner-repository";
import { calculateHouseholdFractionByAccount } from "../accounts/owner-service";
import { type CalendarRepository } from "../fixed-income/calendar-repository";
import { isPaymentPaused, type ResolutionRepository } from "../resolutions/resolution-repository";
import { groupIncome, type CurrencyIncome } from "./group-income";
import { type IncomeRepository } from "./income-repository";

/**
 * The household's part of the interest and dividends received, and of the interest its products are expected
 * to pay (ADR-0037 §5). Payments stopped by a failure aren't expected, and future dividends aren't guessed.
 */
export async function getIncome(
  context: TenantContext,
  dependencies: {
    readonly income: IncomeRepository;
    readonly calendar: CalendarRepository;
    readonly owners: OwnerRepository;
    readonly resolutions: ResolutionRepository;
    readonly asOf: IsoDate;
  },
): Promise<readonly CurrencyIncome[]> {
  const { tenantId } = context;
  const { asOf } = dependencies;
  const [received, payments, owners, stopped] = await Promise.all([
    dependencies.income.listReceivedIncome(tenantId),
    dependencies.calendar.listPayments(tenantId),
    dependencies.owners.listAccountOwners(tenantId),
    dependencies.resolutions.listStoppedPositions(tenantId, asOf),
  ]);
  const fractions = calculateHouseholdFractionByAccount(owners);
  const toHouseholdPart = (accountId: string, amount: Money): Money =>
    multiplyMoney(amount, fractions.get(accountId) ?? new Decimal(1));
  return groupIncome({
    asOf,
    received: received.map((item) => ({ ...item, amount: toHouseholdPart(item.accountId, item.amount) })),
    expected: payments
      .filter(
        (payment) =>
          payment.kind === "coupon" && payment.status === "expected" && !isPaymentPaused(stopped, payment),
      )
      .map(({ dueDate, accountId, amount }) => ({
        date: dueDate,
        amount: toHouseholdPart(accountId, amount),
      })),
  });
}
