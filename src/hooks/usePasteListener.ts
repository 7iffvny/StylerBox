import { useEffect, useRef } from 'react';

/**
 * Calls `onPaste` for every paste on the page while `enabled` is true.
 *
 * The newest `onPaste` from the latest render is always the one called, so it sees current
 * state. (A listener that kept the first one once threw away edits on Import Order's review
 * screen when another screenshot was pasted.)
 */
export function usePasteListener(onPaste: (e: ClipboardEvent) => void, enabled = true): void {
  const latest = useRef(onPaste);
  latest.current = onPaste;
  useEffect(() => {
    if (!enabled) return;
    const listener = (e: ClipboardEvent) => latest.current(e);
    window.addEventListener('paste', listener);
    return () => window.removeEventListener('paste', listener);
  }, [enabled]);
}
