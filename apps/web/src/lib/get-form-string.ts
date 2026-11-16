// SPDX-License-Identifier: AGPL-3.0-only

/** Reads a text field from submitted form data; a missing field or a file reads as an empty string. */
export function getFormString(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}
