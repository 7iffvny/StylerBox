import { useEffect } from 'react';

// Shared modal polish hook (inspired by TV Box's useBodyScrollLock + useEscapeAndFocusReturn):
// - Locks background page scrolling while a modal is open
// - Closes on Escape key
// - Restores focus to the previously focused element on close
let openModalCount = 0;
let previousOverflow = '';

export function useModalBehavior(onClose: () => void) {
  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (openModalCount === 0) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    openModalCount++;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) {
        document.body.style.overflow = previousOverflow;
      }
      previouslyFocused?.focus?.();
    };
  }, [onClose]);
}
