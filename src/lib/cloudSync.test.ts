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
import {
  isMassDelete,
  loadLedger,
  MassDeleteError,
  photoPath,
  PhotoSpaceFullError,
  runSync,
  saveLedger,
  sweepPhotos,
  type RemoteRow,
  type SyncRemote,
} from './cloudSync';
import { onDataChange } from './dataEvents';
import { recordKey, type Ledger, type SyncKind } from './syncPlan';
import { makeDay, makeItem } from '../test/factories';
import { loadTrips, removeTrip, upsertTrip } from './trips';
import { loadStyleRules, saveStyleRules } from './styleRules';
import type { Outfit, Trip } from '../types';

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
    async listPhotoFolders(kind) {
      return [...new Set([...files.keys()].filter((p) => p.startsWith(`${kind}/`)).map((p) => p.split('/')[1]))];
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

  it('downloads several pieces at once and counts them as they arrive', async () => {
    const cloud = fakeCloud();
    for (let i = 0; i < 20; i++) await saveItem(makeItem({ imageDataUrl: PHOTO, thumbnailDataUrl: THUMB }));
    await runSync(cloud.remote, USER);
    await wipeDevice();

    let going = 0;
    let most = 0;
    const remote: SyncRemote = {
      ...cloud.remote,
      async downloadPhoto(path, hash) {
        most = Math.max(most, ++going);
        await new Promise((r) => setTimeout(r, 1));
        going -= 1;
        return cloud.remote.downloadPhoto(path, hash);
      },
    };
    const arrived: number[] = [];
    await runSync(remote, USER, (_done, _total, pulled) => arrived.push(pulled));
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThanOrEqual(6);
    expect(arrived).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(await getAllItems()).toHaveLength(20);
  });

  it('is finished saving by the time a failed download stops it, and the next sync gets the rest', async () => {
    const cloud = fakeCloud();
    for (let i = 0; i < 20; i++) await saveItem(makeItem({ imageDataUrl: PHOTO }));
    await runSync(cloud.remote, USER);
    await wipeDevice();

    let n = 0;
    const flaky: SyncRemote = {
      ...cloud.remote,
      async downloadPhoto(path, hash) {
        const mine = ++n;
        await new Promise((r) => setTimeout(r, mine === 8 ? 0 : 3));
        if (mine === 8) throw new Error('connection dropped');
        return cloud.remote.downloadPhoto(path, hash);
      },
    };
    await expect(runSync(flaky, USER)).rejects.toThrow('connection dropped');
    const kept = (await getAllItems()).length;
    await new Promise((r) => setTimeout(r, 20));
    expect((await getAllItems()).length).toBe(kept);
    expect(kept).toBeGreaterThan(0);
    expect((await runSync(cloud.remote, USER)).pulled).toBe(20 - kept);
    expect(await getAllItems()).toHaveLength(20);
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

  describe('trips', () => {
    const trip = (overrides: Partial<Trip> = {}): Trip => ({
      id: 'trip_tokyo',
      destination: 'Tokyo',
      latitude: 35.68,
      longitude: 139.69,
      startDate: '2027-04-01',
      endDate: '2027-04-02',
      occasion: 'all',
      days: [{ date: '2027-04-01', weather: makeDay({ date: '2027-04-01' }), itemIds: ['a'] }],
      itemIds: ['a', 'b'],
      packedIds: [],
      tips: ['Bring an umbrella'],
      createdAt: '2027-03-01T00:00:00.000Z',
      updatedAt: '2027-03-01T00:00:00.000Z',
      ...overrides,
    });

    it('carries trips, packed ticks and deletions to another device', async () => {
      const cloud = fakeCloud();
      upsertTrip(trip());
      expect((await runSync(cloud.remote, USER)).pushed).toBe(1);
      expect(cloud.rows.get('trips:trip_tokyo')?.data?.destination).toBe('Tokyo');

      // Phone: a fresh device gets the trip.
      const laptopTrips = loadTrips();
      const laptop = await switchDevice({ items: [], outfits: [], ledger: {} });
      expect((await runSync(cloud.remote, USER)).pulled).toBe(1);
      expect(loadTrips()).toEqual([trip()]);

      // Tick a piece as packed on the phone.
      upsertTrip({ ...trip(), packedIds: ['a'], updatedAt: '2027-03-02T00:00:00.000Z' });
      expect((await runSync(cloud.remote, USER)).pushed).toBe(1);
      const phoneTrips = loadTrips();
      const phone = await switchDevice(laptop);
      for (const t of laptopTrips) upsertTrip(t);

      // Laptop sees the tick.
      expect(loadTrips()[0].packedIds).toEqual([]);
      expect((await runSync(cloud.remote, USER)).pulled).toBe(1);
      expect(loadTrips()[0].packedIds).toEqual(['a']);

      // Delete on the laptop, and the phone drops it too.
      removeTrip('trip_tokyo');
      expect((await runSync(cloud.remote, USER)).deletedInCloud).toBe(1);
      await switchDevice(phone);
      for (const t of phoneTrips) upsertTrip(t);
      expect((await runSync(cloud.remote, USER)).deletedHere).toBe(1);
      expect(loadTrips()).toEqual([]);
    });

    it('keeps syncing everything else when the photo space is full, and adds the rest once there is room', async () => {
      const cloud = fakeCloud();
      const old = makeItem({ imageDataUrl: PHOTO });
      await saveItem(old);
      await runSync(cloud.remote, USER);

      const upload = cloud.remote.uploadPhoto.bind(cloud.remote);
      cloud.remote.uploadPhoto = async (path, url) => {
        if (cloud.files.size >= 1) throw new PhotoSpaceFullError();
        return upload(path, url);
      };
      const next = makeItem({ imageDataUrl: PHOTO, name: 'New tee' });
      await saveItem(next);
      upsertTrip(trip());
      const full = await runSync(cloud.remote, USER);
      expect(full).toMatchObject({ pushed: 1, noPhotoSpace: 1 });
      expect(cloud.rows.has('trips:trip_tokyo')).toBe(true);
      expect(cloud.rows.has(`items:${next.id}`)).toBe(false);
      expect((await getAllItems()).map((i) => i.id)).toContain(next.id);

      // Deleting a piece makes room in the same sync.
      await deleteItem(old.id);
      const after = await runSync(cloud.remote, USER);
      expect(after).toMatchObject({ pushed: 1, deletedInCloud: 1 });
      expect(after.noPhotoSpace).toBeUndefined();
      expect(cloud.rows.has(`items:${next.id}`)).toBe(true);
    });

    it('keeps syncing everything else when an older cloud table refuses trips', async () => {
      const cloud = fakeCloud();
      const upsert = cloud.remote.upsertRows.bind(cloud.remote);
      let tripsAllowed = false;
      cloud.remote.upsertRows = async (rows) => {
        if (!tripsAllowed && rows.some((r) => r.kind === 'trips')) {
          throw { code: '23514', message: 'new row violates check constraint "wardrobe_records_kind_check"' };
        }
        return upsert(rows);
      };
      const item = makeItem();
      await saveItem(item);
      upsertTrip(trip());

      const first = await runSync(cloud.remote, USER);
      expect(first.pushed).toBe(1);
      expect(first.refusedKinds).toEqual(['trips']);
      expect(cloud.rows.has(`items:${item.id}`)).toBe(true);
      expect(loadLedger(USER)['trips:trip_tokyo']).toBeUndefined();

      // After schema.sql is run again, the trip goes up.
      tripsAllowed = true;
      const second = await runSync(cloud.remote, USER);
      expect(second.pushed).toBe(1);
      expect(second.refusedKinds).toBeUndefined();
      expect(cloud.rows.has('trips:trip_tokyo')).toBe(true);
    });

    it('carries her style rules to another device, and an edit there back', async () => {
      const cloud = fakeCloud();
      saveStyleRules('No shorts in winter');
      expect((await runSync(cloud.remote, USER)).pushed).toBe(1);
      localStorage.clear(); // another device
      await runSync(cloud.remote, USER);
      expect(loadStyleRules()).toBe('No shorts in winter');
    });

    it('leaves alone kinds saved by a newer version of the app', async () => {
      const cloud = fakeCloud();
      const row = { kind: 'moods' as SyncKind, id: 'm1', hash: 'h', deleted: false, modifiedAt: '2026-12-01T00:00:00.000Z', photos: {}, data: { id: 'm1' } };
      cloud.rows.set('moods:m1', row);
      await saveItem(makeItem());
      expect((await runSync(cloud.remote, USER)).pushed).toBe(1);
      expect(cloud.rows.get('moods:m1')).toEqual(row);
    });

    it('still fails loudly on other errors', async () => {
      const cloud = fakeCloud();
      cloud.remote.upsertRows = async () => {
        throw new Error('Failed to fetch');
      };
      upsertTrip(trip());
      await expect(runSync(cloud.remote, USER)).rejects.toThrow('Failed to fetch');
    });
  });
});

describe('a device that lost its closet', () => {
  // The browser's data was cleared but its sync memory wasn't (or the database broke):
  // every piece looks deleted here. Syncing must not delete the cloud copy without asking.
  async function closetInCloud(n: number) {
    const cloud = fakeCloud();
    for (let i = 0; i < n; i++) await saveItem(makeItem({ id: `item_${i}`, name: `Tee ${i}` }));
    await runSync(cloud.remote, USER);
    const ledger = loadLedger(USER);
    await clearAllItems();
    saveLedger(USER, ledger);
    return cloud;
  }

  it('stops before changing anything, and says how many', async () => {
    const cloud = await closetInCloud(10);
    const err = await runSync(cloud.remote, USER).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MassDeleteError);
    expect(err).toMatchObject({ count: 10, inCloud: 10 });
    expect([...cloud.rows.values()].filter((r) => !r.deleted)).toHaveLength(10);
  });

  it('brings everything back when she chooses to', async () => {
    const cloud = await closetInCloud(10);
    const result = await runSync(cloud.remote, USER, undefined, 'restore');
    expect(result.pulled).toBe(10);
    expect(await getAllItems()).toHaveLength(10);
    // Settled: the next normal sync has nothing to do.
    expect(await runSync(cloud.remote, USER)).toEqual({ pushed: 0, pulled: 0, deletedHere: 0, deletedInCloud: 0 });
  });

  it('deletes them in the cloud when she says so', async () => {
    const cloud = await closetInCloud(10);
    const result = await runSync(cloud.remote, USER, undefined, 'push');
    expect(result.deletedInCloud).toBe(10);
    expect([...cloud.rows.values()].filter((r) => !r.deleted)).toHaveLength(0);
  });

  it('still deletes a few pieces on its own, as usual', async () => {
    const cloud = await closetInCloud(0);
    for (let i = 0; i < 10; i++) await saveItem(makeItem({ id: `keep_${i}` }));
    await runSync(cloud.remote, USER);
    for (let i = 0; i < 3; i++) await deleteItem(`keep_${i}`);
    expect((await runSync(cloud.remote, USER)).deletedInCloud).toBe(3);
  });

  it('asks only for a lot, and most of the cloud copy', () => {
    expect(isMassDelete(5, 5)).toBe(false);
    expect(isMassDelete(6, 12)).toBe(true);
    expect(isMassDelete(6, 13)).toBe(false);
    expect(isMassDelete(40, 98)).toBe(false);
    expect(isMassDelete(98, 98)).toBe(true);
  });
});


describe('sweepPhotos', () => {
  it("clears a deleted piece's leftover photos once a day, and nothing else", async () => {
    localStorage.clear();
    const { remote, files } = fakeCloud();
    for (const id of ['gone', 'kept', 'arriving']) files.set(photoPath('items', id, 'imageDataUrl'), PHOTO);
    files.set(photoPath('items', 'gone', 'thumbnailDataUrl'), THUMB);
    expect(await sweepPhotos(remote, [{ kind: 'items', id: 'gone' }, { kind: 'items', id: 'long-gone' }], 1e12)).toBe(1);
    expect([...files.keys()]).toEqual(['items/kept/imageDataUrl', 'items/arriving/imageDataUrl']);
    files.set(photoPath('items', 'gone', 'imageDataUrl'), PHOTO);
    expect(await sweepPhotos(remote, [{ kind: 'items', id: 'gone' }], 1e12 + 3600_000)).toBe(0);
    expect(await sweepPhotos(remote, [{ kind: 'items', id: 'gone' }], 1e12 + 25 * 3600_000)).toBe(1);
  });
});
