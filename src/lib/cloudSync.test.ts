import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAllDiaryEntries,
  clearAllInspiration,
  clearAllItems,
  clearAllOutfits,
  clearAllStyleFeedback,
  deleteItem,
  getAllItems,
  getAllOutfits,
  saveItem,
  saveOutfit,
} from './db';
import { clearLedger, loadLedger, photoPath, runSync, saveLedger, type RemoteRow, type SyncRemote } from './cloudSync';
import { onDataChange } from './dataEvents';
import { recordKey, type Ledger } from './syncPlan';
import { makeItem } from '../test/factories';
import type { Outfit } from '../types';

/** An in-memory cloud that behaves like the Supabase table plus bucket. */
function fakeCloud() {
  const rows = new Map<string, RemoteRow>();
  const files = new Map<string, string>();
  const calls = { uploads: 0, downloads: 0 };
  const remote: SyncRemote = {
    async listMeta() {
      return [...rows.values()].map(({ data: _data, ...meta }) => meta);
    },
    async fetchRows(keys) {
      return keys.map((k) => rows.get(recordKey(k.kind, k.id))).filter((r): r is RemoteRow => Boolean(r));
    },
    async upsertRows(next) {
      for (const r of next) rows.set(recordKey(r.kind, r.id), structuredClone(r));
    },
    async uploadPhoto(path, url) {
      calls.uploads += 1;
      files.set(path, url);
    },
    async downloadPhoto(path) {
      calls.downloads += 1;
      const f = files.get(path);
      if (!f) throw new Error(`missing ${path}`);
      return f;
    },
    async removePhotos(paths) {
      for (const p of paths) files.delete(p);
    },
  };
  return { remote, rows, files, calls };
}

const USER = 'user-1';
const PHOTO = 'data:image/jpeg;base64,/9j/AAAA';
const THUMB = 'data:image/jpeg;base64,/9j/BBBB';

async function wipeDevice() {
  await Promise.all([
    clearAllItems(),
    clearAllOutfits(),
    clearAllDiaryEntries(),
    clearAllInspiration(),
    clearAllStyleFeedback(),
  ]);
  localStorage.clear();
}

/** Two devices share one browser in tests, so switch by swapping data and sync memory. */
async function switchDevice(save: { items: Awaited<ReturnType<typeof getAllItems>>; outfits: Outfit[]; ledger: Ledger }) {
  const current = { items: await getAllItems(), outfits: await getAllOutfits(), ledger: loadLedger(USER) };
  await wipeDevice();
  for (const it of save.items) await saveItem(it);
  for (const o of save.outfits) await saveOutfit(o);
  saveLedger(USER, save.ledger);
  return current;
}

beforeEach(wipeDevice);

describe('runSync', () => {
  it('uploads a closet with its photos, then has nothing more to do', async () => {
    const cloud = fakeCloud();
    const item = makeItem({ imageDataUrl: PHOTO, thumbnailDataUrl: THUMB });
    await saveItem(item);

    const first = await runSync(cloud.remote, USER);
    expect(first.pushed).toBe(1);
    const row = cloud.rows.get(`items:${item.id}`)!;
    expect(row.data?.imageDataUrl).toBe('');
    expect(Object.keys(row.photos).sort()).toEqual(['imageDataUrl', 'thumbnailDataUrl']);
    expect(cloud.files.get(photoPath('items', item.id, 'imageDataUrl'))).toBe(PHOTO);

    const second = await runSync(cloud.remote, USER);
    expect(second).toEqual({ pushed: 0, pulled: 0, deletedHere: 0, deletedInCloud: 0 });
  });

  it('restores the whole closet on a new device, photos included', async () => {
    const cloud = fakeCloud();
    const item = makeItem({ imageDataUrl: PHOTO, thumbnailDataUrl: THUMB, name: 'Olive tee' });
    const outfit: Outfit = {
      id: 'outfit_1',
      name: 'Weekend',
      occasion: 'weekend',
      seasons: ['summer'],
      itemIds: [item.id],
      wearCount: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    await saveItem(item);
    await saveOutfit(outfit);
    await runSync(cloud.remote, USER);

    await wipeDevice(); // a new phone
    const result = await runSync(cloud.remote, USER);
    expect(result.pulled).toBe(2);
    expect(await getAllItems()).toEqual([item]);
    expect(await getAllOutfits()).toEqual([outfit]);
    // And it settles: nothing to do next time.
    expect((await runSync(cloud.remote, USER)).pulled).toBe(0);
  });

  it('carries edits and deletions between two devices', async () => {
    const cloud = fakeCloud();
    const a = makeItem({ imageDataUrl: PHOTO });
    const b = makeItem();
    await saveItem(a);
    await saveItem(b);
    await runSync(cloud.remote, USER);

    // Phone B gets the closet.
    const phoneA = await switchDevice({ items: [], outfits: [], ledger: {} });
    await runSync(cloud.remote, USER);
    // On phone B: wear piece A, delete piece B.
    await saveItem({ ...a, wearCount: 3, updatedAt: '2026-12-01T00:00:00.000Z' });
    await deleteItem(b.id);
    const sync = await runSync(cloud.remote, USER);
    expect(sync).toMatchObject({ pushed: 1, deletedInCloud: 1 });

    // Back on phone A.
    await switchDevice(phoneA);
    const downloadsBefore = cloud.calls.downloads;
    const back = await runSync(cloud.remote, USER);
    expect(back).toMatchObject({ pulled: 1, deletedHere: 1 });
    const items = await getAllItems();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: a.id, wearCount: 3, imageDataUrl: PHOTO });
    // The photo didn't change, so it wasn't downloaded again.
    expect(cloud.calls.downloads).toBe(downloadsBefore);
  });

  it('only uploads a photo again when it changes', async () => {
    const cloud = fakeCloud();
    const item = makeItem({ imageDataUrl: PHOTO });
    await saveItem(item);
    await runSync(cloud.remote, USER);
    expect(cloud.calls.uploads).toBe(1);

    await saveItem({ ...item, name: 'Renamed', updatedAt: '2026-06-01T00:00:00.000Z' });
    await runSync(cloud.remote, USER);
    expect(cloud.calls.uploads).toBe(1);

    await saveItem({ ...item, imageDataUrl: THUMB, updatedAt: '2026-07-01T00:00:00.000Z' });
    await runSync(cloud.remote, USER);
    expect(cloud.calls.uploads).toBe(2);
  });

  it("doesn't fire change events for what it pulls down", async () => {
    const cloud = fakeCloud();
    await saveItem(makeItem());
    await runSync(cloud.remote, USER);
    await wipeDevice();
    let events = 0;
    const stop = onDataChange(() => (events += 1));
    await runSync(cloud.remote, USER);
    stop();
    expect(events).toBe(0);
  });

  it('a different account never deletes this closet', async () => {
    const cloud = fakeCloud();
    await saveItem(makeItem());
    await runSync(cloud.remote, USER);
    // Someone else's empty cloud: the old account's memory doesn't apply.
    const other = fakeCloud();
    const result = await runSync(other.remote, 'user-2');
    expect(result).toMatchObject({ pushed: 1, deletedHere: 0 });
    expect(await getAllItems()).toHaveLength(1);
  });

  it('can pick up again after a failure halfway', async () => {
    const cloud = fakeCloud();
    for (let i = 0; i < 3; i += 1) await saveItem(makeItem({ imageDataUrl: `${PHOTO}${i}` }));
    let failAfter = 1;
    const flaky: SyncRemote = {
      ...cloud.remote,
      async uploadPhoto(path, url) {
        if (failAfter-- <= 0) throw new Error('network down');
        return cloud.remote.uploadPhoto(path, url);
      },
    };
    await expect(runSync(flaky, USER)).rejects.toThrow('network down');
    expect(cloud.rows.size).toBe(1);
    const result = await runSync(cloud.remote, USER);
    expect(result.pushed).toBe(2);
    expect(cloud.rows.size).toBe(3);
  });

  it('clearLedger forgets sync memory', () => {
    saveLedger(USER, { 'items:a': { local: 'x', remote: 'y' } });
    clearLedger();
    expect(loadLedger(USER)).toEqual({});
  });
});
