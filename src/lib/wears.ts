import type { DiaryEntry, WardrobeItem } from '../types';
import {
  changeItems,
  deleteDiaryEntry,
  getAllDiaryEntries,
  getAllItems,
  getAllOutfits,
  saveDiaryEntry,
  saveItem,
  saveOutfit,
  toLocalDateKey,
} from './db';

/** When an entry's pieces were worn: when it was logged, or midday on its day when that was another day. */
function wornAt(entry: DiaryEntry, logged = entry.createdAt): string {
  if (toLocalDateKey(new Date(logged)) === entry.date) return logged;
  const midday = new Date(`${entry.date}T12:00:00`);
  return Number.isNaN(midday.getTime()) ? logged : midday.toISOString();
}

/** The later of two times. A day logged late never makes a piece's last wear older. */
const later = (a: string | undefined, b: string) => (a && a > b ? a : b);

/** Saves a diary entry and counts one wear for each piece in it, and for its saved outfit. Returns the pieces as saved. */
export async function addWear(entry: DiaryEntry, now = new Date().toISOString()): Promise<WardrobeItem[]> {
  await saveDiaryEntry(entry);
  const worn = wornAt(entry, now);
  const items = await changeItems(entry.itemIds, (it) => ({
    ...it,
    wearCount: it.wearCount + 1,
    lastWornAt: later(it.lastWornAt, worn),
    updatedAt: now,
  }));
  const outfit = entry.outfitId && (await getAllOutfits()).find((o) => o.id === entry.outfitId);
  if (outfit) await saveOutfit({ ...outfit, wearCount: outfit.wearCount + 1, lastWornAt: later(outfit.lastWornAt, worn) });
  return items;
}

/** The newest of the days these entries were worn. */
const newest = (entries: DiaryEntry[]) => entries.map((e) => wornAt(e)).sort().pop();

/**
 * Saves an edited diary entry and moves its wears along: a piece added gets one, a piece taken
 * out gives its back, and a new day changes when the rest were last worn. The same goes for its
 * saved outfit. Returns the pieces it changed.
 */
export async function editWear(edited: DiaryEntry, now = new Date().toISOString()): Promise<WardrobeItem[]> {
  const entries = await getAllDiaryEntries();
  const was = entries.find((e) => e.id === edited.id);
  if (!was) throw new Error('That diary entry was deleted, so it can\'t be changed.');
  const next = { ...edited, updatedAt: now };
  const after = entries.map((e) => (e.id === next.id ? next : e));
  const moved = was.date !== next.date;

  const recount = <T extends { wearCount: number; lastWornAt?: string }>(worn: T, before: boolean, still: boolean, withIt: DiaryEntry[]): T => {
    if (!before) return { ...worn, wearCount: worn.wearCount + 1, lastWornAt: later(worn.lastWornAt, wornAt(next)) };
    const wearCount = still ? worn.wearCount : Math.max(0, worn.wearCount - 1);
    return { ...worn, wearCount, lastWornAt: newest(withIt) ?? (wearCount ? worn.lastWornAt : undefined) };
  };

  await saveDiaryEntry(next);
  const touched = [...was.itemIds, ...next.itemIds].filter((id) => moved || was.itemIds.includes(id) !== next.itemIds.includes(id));
  const items = await changeItems(touched, (it) => ({
    ...recount(it, was.itemIds.includes(it.id), next.itemIds.includes(it.id), after.filter((e) => e.itemIds.includes(it.id))),
    updatedAt: now,
  }));
  if (moved || was.outfitId !== next.outfitId) {
    for (const o of await getAllOutfits()) {
      if (o.id !== was.outfitId && o.id !== next.outfitId) continue;
      await saveOutfit(recount(o, o.id === was.outfitId, o.id === next.outfitId, after.filter((e) => e.outfitId === o.id)));
    }
  }
  return items;
}

/**
 * Deletes a diary entry and takes back the wears it counted. "Last worn" goes back to the newest
 * entry left; with none left but wears still counted (from before the diary), it stays.
 * Returns what puts it all back, or null when the entry is already gone.
 */
export async function removeWear(id: string): Promise<(() => Promise<void>) | null> {
  const entries = await getAllDiaryEntries();
  const entry = entries.find((e) => e.id === id);
  if (!entry) return null;
  const rest = entries.filter((e) => e.id !== id);
  const takeBack = <T extends { wearCount: number; lastWornAt?: string }>(worn: T, left: DiaryEntry[]): T => {
    const wearCount = Math.max(0, worn.wearCount - 1);
    return { ...worn, wearCount, lastWornAt: newest(left) ?? (wearCount ? worn.lastWornAt : undefined) };
  };

  await deleteDiaryEntry(id);
  const [items, outfits] = await Promise.all([getAllItems(), getAllOutfits()]);
  const lastWorn = new Map<string, string | undefined>();
  const counted = new Set<string>();
  for (const it of items) {
    if (!entry.itemIds.includes(it.id)) continue;
    lastWorn.set(it.id, it.lastWornAt);
    if (it.wearCount > 0) counted.add(it.id);
    const next = takeBack(it, rest.filter((e) => e.itemIds.includes(it.id)));
    await saveItem({ ...next, updatedAt: new Date().toISOString() });
  }
  const outfit = outfits.find((o) => o.id === entry.outfitId);
  if (outfit) await saveOutfit(takeBack(outfit, rest.filter((e) => e.outfitId === outfit.id)));

  return async () => {
    await saveDiaryEntry(entry);
    const [nowItems, nowOutfits] = await Promise.all([getAllItems(), getAllOutfits()]);
    for (const it of nowItems) {
      if (!lastWorn.has(it.id)) continue;
      await saveItem({
        ...it,
        wearCount: it.wearCount + (counted.has(it.id) ? 1 : 0),
        lastWornAt: lastWorn.get(it.id),
        updatedAt: new Date().toISOString(),
      });
    }
    const back = outfit && nowOutfits.find((o) => o.id === outfit.id);
    if (back) {
      await saveOutfit({
        ...back,
        wearCount: back.wearCount + (outfit.wearCount > 0 ? 1 : 0),
        lastWornAt: outfit.lastWornAt,
      });
    }
  };
}
