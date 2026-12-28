import { beforeEach, describe, expect, it } from 'vitest';
import { accountChanged, closetDbName, closetIsUnclaimed, currentAccount, enterAccount, leaveAccount } from './account';
import { clearAllItems, getAllItems, loadSettings, saveItem, saveSettings } from './db';
import { loadLedger, saveLedger } from './cloudSync';
import { loadTrips, saveTrips } from './trips';
import { makeItem } from '../test/factories';
import type { Trip } from '../types';

const tiff = { id: 'user-tiff', email: 'a@example.com' };
const friend = { id: 'user-friend', email: 'b@example.com' };

beforeEach(async () => {
  localStorage.clear();
  await clearAllItems();
});

describe('accounts on one device', () => {
  it('gives the closet already here to the first person who signs in', async () => {
    await saveItem(makeItem({ id: 'tee' }));
    expect(closetIsUnclaimed()).toBe(true);
    expect(enterAccount(tiff)).toBe(false);
    expect((await getAllItems()).map((i) => i.id)).toEqual(['tee']);
    expect(closetIsUnclaimed()).toBe(false);
  });

  it("never shows or uploads one person's closet as another's", async () => {
    enterAccount(tiff);
    await saveItem(makeItem({ id: 'tiffs-tee' }));
    leaveAccount();

    expect(enterAccount(friend)).toBe(true);
    expect(await getAllItems()).toEqual([]);
    await saveItem(makeItem({ id: 'friends-jeans' }));
    leaveAccount();

    expect(enterAccount(tiff)).toBe(true);
    expect((await getAllItems()).map((i) => i.id)).toEqual(['tiffs-tee']);
    leaveAccount();
    enterAccount(friend);
    expect((await getAllItems()).map((i) => i.id)).toEqual(['friends-jeans']);
    await clearAllItems();
  });

  it("keeps AI keys, trips and sync memory with their owner", () => {
    enterAccount(tiff);
    saveSettings({ ...loadSettings(), geminiApiKey: 'test-key' });
    saveTrips([{ id: 'trip_1', name: 'Paris', start: '2026-05-01', end: '2026-05-04', place: null, days: [] } as unknown as Trip]);
    saveLedger(tiff.id, { 'items:tee': { local: 'a', remote: 'a' } });
    const trips = loadTrips();

    enterAccount(friend);
    expect(loadSettings().geminiApiKey).toBe('');
    expect(loadTrips()).toEqual([]);
    expect(loadLedger(friend.id)).toEqual({});

    enterAccount(tiff);
    expect(loadSettings().geminiApiKey).toBe('test-key');
    expect(loadTrips()).toEqual(trips);
    expect(loadLedger(tiff.id)).toHaveProperty('items:tee');
  });

  it('leaves a closet that already synced with the account that synced it', async () => {
    await saveItem(makeItem({ id: 'synced-tee' }));
    saveLedger(tiff.id, {});
    expect(closetIsUnclaimed()).toBe(false);
    expect(enterAccount(friend)).toBe(true);
    expect(await getAllItems()).toEqual([]);
    expect(enterAccount(tiff)).toBe(true);
    expect((await getAllItems()).map((i) => i.id)).toEqual(['synced-tee']);
  });

  it('signs back in to the same closet without starting over', () => {
    enterAccount(tiff);
    const name = closetDbName();
    leaveAccount();
    expect(currentAccount()).toBeUndefined();
    expect(enterAccount(tiff)).toBe(false);
    expect(closetDbName()).toBe(name);
  });
});

it('notices another tab signing out or switching person, and nothing else', () => {
  const key = 'stylerbox_account_v1';
  const as = (id?: string) => JSON.stringify({ current: id ? { id } : undefined, mainId: 'x' });
  expect(accountChanged({ key, oldValue: as('a'), newValue: as('b') })).toBe(true);
  expect(accountChanged({ key, oldValue: as('a'), newValue: as() })).toBe(true);
  expect(accountChanged({ key, oldValue: as('a'), newValue: as('a') })).toBe(false);
  expect(accountChanged({ key: 'stylerbox_trips_v1', oldValue: null, newValue: as('b') })).toBe(false);
});
