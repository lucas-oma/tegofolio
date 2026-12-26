// SPDX-License-Identifier: AGPL-3.0-only
import { ALERT_RULES, INSTITUTION_STATUSES } from "@tego/core";
import { z } from "zod";

/** The figures stored with an alert. Decimals are strings. */
export const alertDetailsSchema = z.object({
  amount: z.object({ amount: z.string(), currency: z.string() }).optional(),
  /** What the household's own coverage takes of its uncovered money there. */
  ownCovered: z.object({ amount: z.string(), currency: z.string() }).optional(),
  /** Fraction of net worth. */
  share: z.string().optional(),
  status: z.enum(INSTITUTION_STATUSES).optional(),
});
export type AlertDetails = z.infer<typeof alertDetailsSchema>;

const thresholdPercentSchema = z
  .string()
  .regex(/^\d{1,3}(\.\d{1,2})?$/)
  .refine((value) => Number(value) > 0 && Number(value) <= 100)
  .nullable();

/** Input to set the household's thresholds, as percentages of net worth; `null` switches a rule off. */
export const setAlertThresholdsInputSchema = z.object({
  concentrationPercent: thresholdPercentSchema,
  subordinatedPercent: thresholdPercentSchema,
});
export type SetAlertThresholdsInput = z.infer<typeof setAlertThresholdsInputSchema>;

/** The household's open alerts, as returned by the public API: unread first, then newest. */
export const alertsResponseSchema = z.object({
  data: z.array(
    z.object({
      id: z.uuid(),
      rule: z.enum(ALERT_RULES),
      institutionName: z.string().nullable(),
      memberName: z.string().nullable(),
      positionId: z.uuid().nullable(),
      details: alertDetailsSchema,
      openedOn: z.iso.date(),
      isRead: z.boolean(),
    }),
  ),
});
export type AlertsResponse = z.infer<typeof alertsResponseSchema>;
