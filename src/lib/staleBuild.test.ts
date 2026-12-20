import { describe, expect, it, vi } from 'vitest';
import { handleStaleBuild, STALE_RELOAD_GAP_MS, STALE_RELOAD_KEY, type StaleBuildEnv } from './staleBuild';

function env(overrides: Partial<StaleBuildEnv> = {}) {
  const store = new Map<string, string>();
  const reload = vi.fn();
  let time = 1_000_000;
  const e: StaleBuildEnv = {
    storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) },
    reload,
    now: () => time,
    online: () => true,
    ...overrides,
  };
  return { e, reload, store, advance: (ms: number) => (time += ms) };
}

const preloadError = () => new Event('vite:preloadError', { cancelable: true });

describe('a tab running a version that has been replaced', () => {
  it('reloads to the new version, and stops the error', () => {
    const { e, reload } = env();
    const event = preloadError();
    expect(handleStaleBuild(event, e)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it("doesn't reload over and over when the new version is missing a file too", () => {
    const { e, reload, advance } = env();
    handleStaleBuild(preloadError(), e);
    advance(2_000); // the reloaded page fails again straight away
    const again = preloadError();
    expect(handleStaleBuild(again, e)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    // The error goes through, so it's shown instead of a loop.
    expect(again.defaultPrevented).toBe(false);
  });

  it('reloads again for a later deploy', () => {
    const { e, reload, advance, store } = env();
    handleStaleBuild(preloadError(), e);
    advance(STALE_RELOAD_GAP_MS + 1);
    expect(handleStaleBuild(preloadError(), e)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
    expect(store.get(STALE_RELOAD_KEY)).toBeDefined();
  });

  it("doesn't reload when offline: the file isn't gone, the network is", () => {
    const { e, reload } = env({ online: () => false });
    expect(handleStaleBuild(preloadError(), e)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
