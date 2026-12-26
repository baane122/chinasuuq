"use client";

import { useEffect, useRef } from "react";

/** Keep keyboard navigation in the active drawer. A nested confirmation
 * dialog owns its own focus and Escape handling while it is open. */
export function usePanelFocus<T extends HTMLElement>(open: boolean, close: () => void) {
  const ref = useRef<T>(null);
  const onClose = useRef(close);
  useEffect(() => { onClose.current = close; }, [close]);
  useEffect(() => {
    const node = ref.current;
    if (!open || !node) return;
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const controls = () => [...node.querySelectorAll<HTMLElement>(
      'a[href],button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),[tabindex="0"]'
    )].filter(el => el.getClientRects().length && el.tabIndex >= 0);
    if (!node.contains(document.activeElement)) {
      const candidates = controls();
      const initial = candidates.find(el => el.hasAttribute("data-panel-autofocus"))
        ?? candidates.find(el => el.matches('[aria-label^="Close"]'))
        ?? candidates[0];
      initial?.focus({ preventScroll: true });
    }
    const handle = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !node.contains(event.target as Node)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onClose.current();
      } else if (event.key === "Tab") {
        const candidates = controls();
        const first = candidates[0];
        const last = candidates[candidates.length - 1];
        if (!first) return;
        if (event.shiftKey ? event.target === first : event.target === last) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }
    };
    // React's delegated handlers (including combobox Escape) run first.
    document.addEventListener("keydown", handle);
    return () => {
      document.removeEventListener("keydown", handle);
      if (origin?.isConnected && node.contains(document.activeElement)) origin.focus({ preventScroll: true });
    };
  }, [open]);
  return ref;
}
