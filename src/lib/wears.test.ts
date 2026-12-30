import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAllDiaryEntries, clearAllItems, clearAllOutfits, getAllDiaryEntries, getAllItems, getAllOutfits, saveItem, saveOutfit } from './db';
import { addWear, editWear, removeWear } from './wears';
import { makeItem } from '../test/factories';

const entry = (id: string, day: string, outfitId?: string) => ({
  id, date: day, itemIds: ['tee'], outfitId, createdAt: `${day}T12:00:00.000Z`,
});
const tee = async () => (await getAllItems()).find((i) => i.id === 'tee')!;

beforeEach(async () => {
  await Promise.all([clearAllItems(), clearAllOutfits(), clearAllDiaryEntries()]);
  await saveItem(makeItem({ id: 'tee', wearCount: 0, lastWornAt: undefined }));
  await saveItem(makeItem({ id: 'other', wearCount: 4 }));
  await saveOutfit({ id: 'look', name: 'Look', itemIds: ['tee'], occasion: 'casual', seasons: [], wearCount: 0, createdAt: '2026-01-01T00:00:00.000Z' });
});

describe('wears', () => {
  it('takes the wear back when its diary entry is deleted, and undo restores both', async () => {
    await addWear(entry('a', '2026-12-01'), '2026-12-01T12:00:00.000Z');
    await addWear(entry('b', '2026-12-05', 'look'), '2026-12-05T12:00:00.000Z');
    expect(await tee()).toMatchObject({ wearCount: 2, lastWornAt: '2026-12-05T12:00:00.000Z' });

    const undo = await removeWear('b');
    expect(await tee()).toMatchObject({ wearCount: 1, lastWornAt: '2026-12-01T12:00:00.000Z' });
    expect((await getAllOutfits())[0]).toMatchObject({ wearCount: 0, lastWornAt: undefined });
    expect((await getAllDiaryEntries()).map((e) => e.id)).toEqual(['a']);
    expect((await getAllItems()).find((i) => i.id === 'other')!.wearCount).toBe(4);

    await undo!();
    expect(await tee()).toMatchObject({ wearCount: 2, lastWornAt: '2026-12-05T12:00:00.000Z' });
    expect((await getAllOutfits())[0]).toMatchObject({ wearCount: 1, lastWornAt: '2026-12-05T12:00:00.000Z' });
    expect((await getAllDiaryEntries()).map((e) => e.id)).toEqual(['b', 'a']);
  });

  it('never goes below zero, and does nothing for an entry already gone', async () => {
    await addWear(entry('a', '2026-12-01'));
    await saveItem({ ...(await tee()), wearCount: 0 });
    const undo = await removeWear('a');
    expect((await tee()).wearCount).toBe(0);
    await undo!();
    expect((await tee()).wearCount).toBe(0);
    await removeWear('a');
    expect(await removeWear('a')).toBeNull();
  });

  it('counts a day logged late on that day, not today, and keeps a newer wear', async () => {
    const midday = (day: string) => new Date(`${day}T12:00:00`).toISOString();
    const now = '2026-12-28T20:00:00.000Z';
    await addWear({ ...entry('late', '2026-12-05'), createdAt: now }, now);
    expect((await tee()).lastWornAt).toBe(midday('2026-12-05'));

    await addWear({ ...entry('today', '2026-12-28'), createdAt: now }, now);
    await addWear({ ...entry('older', '2026-12-01'), createdAt: now }, now);
    expect(await tee()).toMatchObject({ wearCount: 3, lastWornAt: now });

    await removeWear('today');
    expect((await tee()).lastWornAt).toBe(midday('2026-12-05'));
  });

  it('logs a wear without reading the whole closet, and hands back the pieces it changed', async () => {
    const getAll = vi.spyOn(IDBObjectStore.prototype, 'getAll');
    const saved = await addWear({ ...entry('a', '2026-12-01'), itemIds: ['tee', 'gone'] }, '2026-12-01T12:00:00.000Z');
    expect(getAll).not.toHaveBeenCalled();
    getAll.mockRestore();
    expect(saved).toEqual([await tee()]);
    expect(saved[0].wearCount).toBe(1);
  });

  it('moves the wears along when an entry is edited', async () => {
    const item = async (id: string) => (await getAllItems()).find((i) => i.id === id)!;
    const midday = (day: string) => new Date(`${day}T12:00:00`).toISOString();
    await addWear(entry('first', '2026-12-01'), '2026-12-01T12:00:00.000Z');
    const logged = entry('a', '2026-12-05', 'look');
    await addWear(logged, logged.createdAt);

    // Only the notes: nothing is counted again.
    expect(await editWear({ ...logged, notes: 'Rainy' })).toEqual([]);
    expect(await tee()).toMatchObject({ wearCount: 2, lastWornAt: logged.createdAt });

    // Another day: the same count, last worn on the new day.
    await editWear({ ...logged, date: '2026-12-03' });
    expect(await tee()).toMatchObject({ wearCount: 2, lastWornAt: midday('2026-12-03') });
    expect((await getAllOutfits())[0]).toMatchObject({ wearCount: 1, lastWornAt: midday('2026-12-03') });

    // Another piece instead, and no longer the saved outfit.
    await editWear({ ...logged, date: '2026-12-03', itemIds: ['other'], outfitId: undefined });
    expect(await tee()).toMatchObject({ wearCount: 1, lastWornAt: '2026-12-01T12:00:00.000Z' });
    expect(await item('other')).toMatchObject({ wearCount: 5, lastWornAt: midday('2026-12-03') });
    expect((await getAllOutfits())[0]).toMatchObject({ wearCount: 0, lastWornAt: undefined });
    expect((await getAllDiaryEntries()).map((e) => [e.id, e.date])).toEqual([['a', '2026-12-03'], ['first', '2026-12-01']]);

    await expect(editWear(entry('missing', '2026-12-01'))).rejects.toThrow('deleted');
  });
});
