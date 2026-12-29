// On the first visit the page has its scripts, styles and fonts before the service worker is
// there to keep them, so the app used to need a second visit before it opened offline. The page
// tells the worker what it loaded, and the worker (public/sw.js) keeps those files.

/** The build files among everything the page has loaded, each once. */
export function buildFiles(loaded: string[], page = window.location.href): string[] {
  const { origin } = new URL(page);
  return [...new Set(loaded)].filter((url) => {
    try {
      const file = new URL(url, page);
      return file.origin === origin && file.pathname.includes('/assets/');
    } catch {
      return false;
    }
  });
}

export async function keepForOffline(): Promise<void> {
  const { active } = await navigator.serviceWorker.ready;
  const urls = buildFiles(performance.getEntriesByType('resource').map((entry) => entry.name));
  if (urls.length) active?.postMessage({ type: 'keep-files', urls });
}
