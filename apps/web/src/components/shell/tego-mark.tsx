// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Placeholder logo mark: a simple geometric emblem in brass on a charcoal circle (§8). The final logo
 * will replace this; the slot and colors stay.
 */
export function TegoMark() {
  return (
    <svg viewBox="0 0 40 40" className="size-10" aria-hidden>
      <circle cx="20" cy="20" r="20" className="fill-foreground dark:fill-card" />
      <path
        d="M12 14h16M20 14v14"
        className="stroke-brand"
        strokeWidth="2.5"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}
