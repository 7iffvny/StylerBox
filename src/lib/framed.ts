/**
 * True when another page shows StylerBox inside itself. Such a page can cover the app with its own
 * buttons, so a click meant for it lands here (clickjacking). GitHub Pages can't send the header
 * that forbids this, so the app checks and doesn't open.
 */
export function isFramed(win: Pick<Window, 'self' | 'top'> = window): boolean {
  return win.self !== win.top;
}
