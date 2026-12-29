import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enterAccount } from '../lib/account';
import type { CloudSync } from './useCloudSync';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'tiff', email: 't@example.com' } } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  }),
}));

// The sync itself has its own tests; here it's when it runs, for whom, and what a failure leaves.
const sync = vi.hoisted(() => ({ runs: [] as Array<{ user: string; deletes: string }>, run: async (): Promise<unknown> => ({}) }));
vi.mock('../lib/cloudSync', async (original) => ({
  ...(await original<typeof import('../lib/cloudSync')>()),
  runSync: (_remote: unknown, user: string, _progress: unknown, deletes: string) => {
    sync.runs.push({ user, deletes });
    return sync.run();
  },
}));

const { useCloudSync } = await import('./useCloudSync');
const { MassDeleteError } = await import('../lib/cloudSync');

const nothing = { pushed: 0, pulled: 0, deletedHere: 0, deletedInCloud: 0 };
const refreshed = vi.fn(async () => {});
let cloud: CloudSync;
let root: Root;
function Probe() {
  const latest = useCloudSync(refreshed);
  useEffect(() => {
    cloud = latest;
  });
  return null;
}
const start = () =>
  act(async () => {
    root.render(createElement(Probe));
    await new Promise((r) => setTimeout(r, 30));
  });

beforeEach(() => {
  localStorage.clear();
  sync.runs = [];
  sync.run = async () => nothing;
  refreshed.mockClear();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-key');
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllEnvs();
});

describe('useCloudSync', () => {
  it('syncs on opening, for the person signed in here', async () => {
    enterAccount({ id: 'tiff' });
    await start();
    expect(sync.runs).toEqual([{ user: 'tiff', deletes: 'ask' }]);
    expect(cloud.status).toBe('idle');
    expect(cloud.lastSyncAt).toBeTruthy();
  });

  it("never syncs one person's closet into another's account", async () => {
    // Someone else signed in from another tab; this one still holds the first closet.
    enterAccount({ id: 'friend' });
    await start();
    await act(async () => void (await cloud.syncNow()));
    expect(sync.runs).toEqual([]);
  });

  it('shows what arrived even when the download stops partway', async () => {
    enterAccount({ id: 'tiff' });
    sync.run = async () => ({ ...nothing, pulled: 3 });
    await start();
    expect(refreshed).toHaveBeenCalledTimes(1);
    sync.run = async () => {
      throw new Error('Failed to fetch');
    };
    await act(async () => void (await cloud.syncNow()));
    expect(cloud.status).toBe('error');
    expect(cloud.lastError).toMatch(/connection/);
  });

  it('says how much is on this device only when the photo space is full', async () => {
    enterAccount({ id: 'tiff' });
    sync.run = async () => ({ ...nothing, noPhotoSpace: 2 });
    await start();
    expect(cloud.lastError).toMatch(/photo space is full, so 2 things/);
  });

  it('waits for her choice before deleting most of the cloud copy', async () => {
    enterAccount({ id: 'tiff' });
    sync.run = async () => {
      throw new MassDeleteError(90, 134);
    };
    await start();
    expect(cloud.massDelete).toEqual({ count: 90, inCloud: 134 });
    sync.run = async () => nothing;
    await act(async () => void (await cloud.resolveMassDelete('restore')));
    expect(sync.runs.map((r) => r.deletes)).toEqual(['ask', 'restore']);
    expect(cloud.massDelete).toBeUndefined();
  });
});
