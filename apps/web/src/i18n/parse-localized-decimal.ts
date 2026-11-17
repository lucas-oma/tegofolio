// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Turns a number typed in the user's locale ("300.000.000", "1.250,50") into a plain decimal string
 * ("300000000", "1250.50") without ever going through a float. Separators come from `Intl` for the
 * locale. Currency symbols and spaces are ignored. Returns `undefined` for anything else.
 */
export function parseLocalizedDecimal(input: string, locale: string): string | undefined {
  const parts = new Intl.NumberFormat(locale).formatToParts(1234567.5);
  const group = parts.find((part) => part.type === "group")?.value ?? ",";
  const decimal = parts.find((part) => part.type === "decimal")?.value ?? ".";
  // Currency symbols and (non-breaking) spaces are allowed around the number; nothing else is.
  const cleaned = input.replace(/R\$|[₲$€]/g, "").replace(/[\s\u00a0\u202f]/g, "");
  if (!/^[\d.,]+$/.test(cleaned)) return undefined;

  const [integerPart, fractionPart, ...rest] = cleaned.split(decimal);
  if (rest.length > 0 || integerPart === undefined) return undefined;
  const groups = integerPart.split(group);
  const isGroupingValid =
    groups.length === 1 ||
    (groups.slice(1).every((chunk) => chunk.length === 3) && (groups[0]?.length ?? 0) >= 1);
  if (!isGroupingValid || /[.,]/.test(groups.join(""))) return undefined;
  const integerDigits = groups.join("");
  if (integerDigits === "" || (fractionPart !== undefined && !/^\d+$/.test(fractionPart))) return undefined;
  return fractionPart === undefined
    ? integerDigits.replace(/^0+(?=\d)/, "")
    : `${integerDigits.replace(/^0+(?=\d)/, "")}.${fractionPart}`;
}
