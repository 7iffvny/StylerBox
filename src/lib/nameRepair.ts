// One-time tidy of names already in the closet: store notices picked up from order
// screenshots ("This product is discontinued. AIRism Cotton …") are removed.
import type { SaveChange, WardrobeItem } from '../types';
import { stripStoreNotices } from './orderParse';

const DONE_KEY = 'stylerbox_names_cleaned_v1';

/** Saves each piece whose name changes and returns how many. Runs once per device. */
export async function cleanStoredNames(
  items: WardrobeItem[],
  save: SaveChange
): Promise<number> {
  if (localStorage.getItem(DONE_KEY) === '1') return 0;
  let fixed = 0;
  for (const item of items) {
    const name = stripStoreNotices(item.name);
    if (name && name !== item.name) {
      await save({ ...item, name, updatedAt: new Date().toISOString() }, item);
      fixed++;
    }
  }
  localStorage.setItem(DONE_KEY, '1');
  return fixed;
}
