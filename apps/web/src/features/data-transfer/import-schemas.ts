// SPDX-License-Identifier: AGPL-3.0-only
import { IMPORT_KINDS } from "@tego/db";
import { z } from "zod";

import { DATE_ORDERS, DECIMAL_SEPARATORS } from "./file-values";
import { IMPORT_FIELDS } from "./import-fields";
import { MAX_WORDS } from "./import-mapping";

const text = z.string().min(1).max(200);
const byField = <Value extends z.ZodType>(value: Value) => z.partialRecord(z.enum(IMPORT_FIELDS), value);

/** How to read a file, as the browser sends it and as templates keep it. */
export const importMappingSchema = z.strictObject({
  columns: byField(text),
  fixed: byField(text),
  choices: byField(
    z
      .record(text, text)
      .refine((words) => Object.keys(words).length <= MAX_WORDS, { error: "too_many_words" }),
  ),
  dateOrder: z.enum(DATE_ORDERS).optional(),
  decimalSeparator: z.enum(DECIMAL_SEPARATORS).optional(),
});

export const importKindSchema = z.enum(IMPORT_KINDS);

/** Input to save a template; one with the same name is replaced. */
export const saveImportTemplateInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: importKindSchema,
  mapping: importMappingSchema,
});
export type SaveImportTemplateInput = z.infer<typeof saveImportTemplateInputSchema>;

/** Input to delete a template. */
export const deleteImportTemplateInputSchema = z.object({ templateId: z.uuid() });
