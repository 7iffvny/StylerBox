import type { DiaryEntry } from '../types';
import {
  deleteDiaryEntry,
  getAllDiaryEntries,
  getAllItems,
  getAllOutfits,
  saveDiaryEntry,
  saveItem,
  saveOutfit,
} from './db';

/** Saves a diary entry and counts one wear for each piece in it, and for its saved outfit. */
export async function addWear(entry: DiaryEntry, now = new Date().toISOString()): Promise<void> {
  await saveDiaryEntry(entry);
  const [items, outfits] = await Promise.all([getAllItems(), getAllOutfits()]);
  for (const it of items) {
    if (entry.itemIds.includes(it.id)) {
      await saveItem({ ...it, wearCount: it.wearCount + 1, lastWornAt: now, updatedAt: now });
    }
  }
  const outfit = outfits.find((o) => o.id === entry.outfitId);
  if (outfit) await saveOutfit({ ...outfit, wearCount: outfit.wearCount + 1, lastWornAt: now });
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
  const newest = (left: DiaryEntry[]) => left.map((e) => e.createdAt).sort().pop();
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
