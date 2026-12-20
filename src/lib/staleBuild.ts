/**
 * After a deploy, a tab that's still open runs the old version, whose lazily loaded files
 * (Import Order's reader, photo matching, PDF pages) have been replaced on the server. The
 * next time it needs one, loading it fails and whatever asked for it breaks without a word:
 * Import Order just closed. Reloading picks up the new version, and nothing saved is lost,
 * because it all lives in IndexedDB.
 */

/** sessionStorage key: when this tab last reloaded for a missing file. */
export const STALE_RELOAD_KEY = 'stylerbox_stale_reload_at';
/** Don't reload again within this long: if the new version is missing a file too, show the error. */
export const STALE_RELOAD_GAP_MS = 30_000;

export interface StaleBuildEnv {
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  reload: () => void;
  now: () => number;
  online: () => boolean;
}

/**
 * Handles Vite's `vite:preloadError`: reloads the page once, and stops the error, unless
 * it's offline (the file isn't missing, the network is) or it already reloaded just now.
 * Returns whether it reloaded.
 */
export function handleStaleBuild(event: Event, env: StaleBuildEnv): boolean {
  if (!env.online()) return false;
  const last = Number(env.storage.getItem(STALE_RELOAD_KEY) ?? 0);
  if (env.now() - last < STALE_RELOAD_GAP_MS) return false;
  env.storage.setItem(STALE_RELOAD_KEY, String(env.now()));
  event.preventDefault();
  env.reload();
  return true;
}

/** Listens for missing files for the life of the page. */
export function reloadOnStaleBuild(): void {
  window.addEventListener('vite:preloadError', (event) => {
    handleStaleBuild(event, {
      storage: sessionStorage,
      reload: () => window.location.reload(),
      now: () => Date.now(),
      online: () => navigator.onLine !== false,
    });
  });
}
