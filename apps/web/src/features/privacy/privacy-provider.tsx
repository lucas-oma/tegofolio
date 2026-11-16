// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

const STORAGE_KEY = "tego.privacyMode";

type PrivacyContextValue = {
  readonly isPrivate: boolean;
  readonly togglePrivacy: () => void;
};

const PrivacyContext = createContext<PrivacyContextValue>({
  isPrivate: false,
  togglePrivacy: () => undefined,
});

/** Privacy mode: hides every amount on screen. Remembered on this device only. */
export function PrivacyProvider({ children }: { readonly children: ReactNode }) {
  const [isPrivate, setIsPrivate] = useState(false);

  useEffect(() => {
    try {
      setIsPrivate(window.localStorage.getItem(STORAGE_KEY) === "on");
    } catch {
      // Storage can be unavailable (private browsing); privacy mode then starts off.
    }
  }, []);

  const togglePrivacy = useCallback(() => {
    setIsPrivate((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? "on" : "off");
      } catch {
        // Not persisted when storage is unavailable; the toggle still works for this visit.
      }
      return next;
    });
  }, []);

  const value = useMemo(() => ({ isPrivate, togglePrivacy }), [isPrivate, togglePrivacy]);
  return <PrivacyContext value={value}>{children}</PrivacyContext>;
}

/** Current privacy mode and its toggle. */
export function usePrivacy(): PrivacyContextValue {
  return useContext(PrivacyContext);
}
