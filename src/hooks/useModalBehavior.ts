import { useEffect, useRef, type RefObject } from 'react';

// Shared pop-up behavior (inspired by TV Box's useBodyScrollLock + useEscapeAndFocusReturn):
// - Locks background page scrolling while a pop-up is open
// - Closes the one on top with Escape
// - Moves focus into the pop-up, keeps Tab inside it, and gives focus back on close
let previousOverflow = '';
/** Open pop-ups, the newest last. Only that one listens to the keyboard. */
const open: symbol[] = [];

const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled):not([hidden]), select:not(:disabled), textarea:not(:disabled), a[href], summary, [tabindex="0"]';

/** Put the returned ref on the `.modal-panel`, along with role="dialog", aria-modal and a label. */
export function useModalBehavior(onClose: () => void): RefObject<HTMLDivElement> {
  const panel = useRef<HTMLDivElement>(null);
  // Kept in a ref so a new onClose doesn't re-run the effect, which would pull focus out of the
  // box being typed in.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    const me = Symbol('modal');
    const inside = () => Boolean(panel.current?.contains(document.activeElement));
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previouslyFocused = inside() ? null : active;

    if (open.length === 0) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    open.push(me);
    if (panel.current && !inside()) {
      panel.current.tabIndex = -1;
      panel.current.focus({ preventScroll: true });
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (open[open.length - 1] !== me) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
      } else if (e.key === 'Tab' && panel.current) {
        const stops = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
        if (stops.length === 0) return;
        const first = stops[0];
        const last = stops[stops.length - 1];
        const at = document.activeElement;
        if (e.shiftKey ? at === first || at === panel.current || !inside() : at === last || !inside()) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      open.splice(open.indexOf(me), 1);
      if (open.length === 0) document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, []);

  return panel;
}
