'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * The focus-highlight preference: whether focused elements draw their ring
 * and outline. Device-local, like the theme (`localStorage`, key
 * `focus-rings`), because it is a visual habit of this browser, not a
 * course preference. `FocusRingsInit` applies the stored choice to the
 * document; the `data-focus-rings="off"` rules in `app/globals.css` then
 * suppress every focus ring and outline.
 */

const STORAGE_KEY = 'focus-rings';

function apply(enabled: boolean) {
  if (typeof document === 'undefined') return;
  if (enabled) {
    delete document.documentElement.dataset.focusRings;
  } else {
    document.documentElement.dataset.focusRings = 'off';
  }
}

export function useFocusRings(): [boolean, (enabled: boolean) => void] {
  const [enabled, setEnabledState] = useState(true);
  useEffect(() => {
    setEnabledState(localStorage.getItem(STORAGE_KEY) !== 'off');
  }, []);
  const setEnabled = useCallback((next: boolean) => {
    setEnabledState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next ? 'on' : 'off');
    } catch {
      // Storage may be unavailable; the choice still applies this session.
    }
    apply(next);
  }, []);
  return [enabled, setEnabled];
}

/** Applies the stored focus-highlight choice on mount. Renders nothing. */
export function FocusRingsInit() {
  useEffect(() => {
    apply(localStorage.getItem(STORAGE_KEY) !== 'off');
  }, []);
  return null;
}
