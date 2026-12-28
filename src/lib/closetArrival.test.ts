import { describe, expect, it } from 'vitest';
import { closetArrival } from './closetArrival';

const cloud = { status: 'idle' as const, builtIn: true };

describe('closetArrival', () => {
  it("never calls a closet empty before a new device's first sync has finished", () => {
    for (const status of ['signed-out', 'idle', 'syncing'] as const) {
      expect(closetArrival({ ...cloud, status }, 0)?.state).toBe('getting');
    }
    const arriving = closetArrival({ ...cloud, status: 'syncing', progress: { done: 12, total: 160, pulled: 12 } }, 0);
    expect(arriving?.text).toMatch(/12 of 160/);
  });

  it('says it is still coming while some pieces are already showing', () => {
    expect(closetArrival({ ...cloud, status: 'syncing', progress: { done: 40, total: 160, pulled: 40 } }, 40)?.text).toMatch(/40 of 160/);
  });

  it('stays quiet for a closet that is really empty, everyday syncs, and uploads', () => {
    const synced = { ...cloud, lastSyncAt: '2026-12-27T00:00:00.000Z' };
    expect(closetArrival(synced, 0)).toBeNull();
    expect(closetArrival({ ...synced, status: 'syncing' }, 0)).toBeNull();
    expect(closetArrival({ ...synced, status: 'syncing', progress: { done: 1, total: 2, pulled: 1 } }, 40)).toBeNull();
    expect(closetArrival({ ...synced, status: 'syncing', progress: { done: 30, total: 60, pulled: 0 } }, 60)).toBeNull();
    expect(closetArrival({ status: 'off', builtIn: false }, 0)).toBeNull();
  });

  it('says so when the closet could not be fetched', () => {
    expect(closetArrival({ ...cloud, status: 'error', lastError: "Couldn't reach it." }, 0)).toMatchObject({
      state: 'stuck',
      text: "Couldn't reach it.",
    });
  });
});
