/** True on a phone or tablet, where there's no mouse to right-click and usually no keyboard. */
export function isTouchDevice(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(hover: none)').matches);
}
