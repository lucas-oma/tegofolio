// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import {
  getDirectoryEntryLabel,
  hasInstitutionDirectory,
  loadInstitutionDirectory,
  searchInstitutionDirectory,
  type DirectoryEntry,
} from "@tego/jurisdictions-loader/directory";
import { Input } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useEffect, useId, useState, type KeyboardEvent } from "react";

const MAX_SUGGESTIONS = 8;

type InstitutionNameFieldProps = {
  readonly jurisdictionCode: string;
  readonly label: string;
  /** Shown when the country has no list to search. */
  readonly hint?: string;
  readonly value: string;
  readonly onChange: (name: string) => void;
  /** An institution was chosen from the list. */
  readonly onChoose: (choice: { readonly name: string; readonly type: DirectoryEntry["type"] }) => void;
  /** For forms sent to the server. */
  readonly name?: string;
  readonly isRequired?: boolean;
};

/**
 * An institution's name, with suggestions while typing where the country's pack has a list (ADR-0035). The
 * list is downloaded once and searched here, so what's typed is never sent. Any other name is fine too.
 */
export function InstitutionNameField(props: InstitutionNameFieldProps) {
  const { jurisdictionCode, label, hint, value, onChange, onChoose, name, isRequired = false } = props;
  const t = useTranslations("institutionSearch");
  const id = useId();
  const [directory, setDirectory] = useState<readonly DirectoryEntry[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const hasDirectory = hasInstitutionDirectory(jurisdictionCode);

  useEffect(() => {
    let isCurrent = true;
    loadInstitutionDirectory(jurisdictionCode).then(
      (entries) => {
        if (isCurrent) setDirectory(entries);
      },
      () => {
        // Without the list the name can still be typed, as for any country that has none.
        if (isCurrent) setDirectory([]);
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [jurisdictionCode]);

  const suggestions = isOpen ? searchInstitutionDirectory(directory, value, MAX_SUGGESTIONS) : [];
  const isExpanded = suggestions.length > 0;
  const active = suggestions[activeIndex];
  const close = () => {
    setIsOpen(false);
    setActiveIndex(-1);
  };
  const choose = (entry: DirectoryEntry) => {
    onChoose({ name: getDirectoryEntryLabel(entry), type: entry.type });
    close();
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!isExpanded) {
        setIsOpen(true);
        return;
      }
      const step = event.key === "ArrowDown" ? 1 : -1;
      const from = activeIndex === -1 && step === -1 ? 0 : activeIndex;
      setActiveIndex((from + step + suggestions.length) % suggestions.length);
    } else if (event.key === "Enter" && active !== undefined) {
      event.preventDefault();
      choose(active);
    } else if (event.key === "Escape" && isExpanded) {
      event.preventDefault();
      close();
    }
  };
  const shownHint = hasDirectory ? t("hint") : hint;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="relative">
        <Input
          id={id}
          name={name}
          required={isRequired}
          minLength={2}
          maxLength={120}
          autoComplete="off"
          value={value}
          aria-describedby={shownHint === undefined ? undefined : `${id}-hint`}
          {...(hasDirectory
            ? {
                role: "combobox",
                "aria-autocomplete": "list" as const,
                "aria-expanded": isExpanded,
                "aria-controls": `${id}-list`,
                "aria-activedescendant": active === undefined ? undefined : `${id}-${String(activeIndex)}`,
              }
            : {})}
          onChange={(event) => {
            onChange(event.target.value);
            setIsOpen(true);
            setActiveIndex(-1);
          }}
          onKeyDown={handleKeyDown}
          onBlur={close}
        />
        {isExpanded ? (
          <ul
            id={`${id}-list`}
            role="listbox"
            aria-label={t("suggestions")}
            className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-md border border-border bg-card p-1 shadow-card"
          >
            {suggestions.map((entry, index) => (
              <li
                key={getDirectoryEntryLabel(entry)}
                id={`${id}-${String(index)}`}
                role="option"
                aria-selected={index === activeIndex}
                className={`flex min-h-11 cursor-pointer flex-col justify-center rounded-sm px-2 py-1 text-sm hover:bg-accent ${index === activeIndex ? "bg-accent" : ""}`}
                // Keeps the focus in the field, so it doesn't close before the click arrives.
                onMouseDown={(event) => {
                  event.preventDefault();
                }}
                onClick={() => {
                  choose(entry);
                }}
              >
                <span>{entry.name}</span>
                <span className="text-meta text-muted-foreground">{entry.place}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {shownHint === undefined ? null : (
        <p id={`${id}-hint`} className="text-meta text-muted-foreground">
          {shownHint}
        </p>
      )}
    </div>
  );
}
