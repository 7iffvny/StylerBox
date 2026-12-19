import type { WardrobeItem } from '../types';

function norm(s: string | undefined): string {
  return (s ?? '').trim().toUpperCase().replace(/^E(?=\d{6}\b)/, '').replace(/-000$/, '');
}

/**
 * A piece already in the wardrobe with the same product ID and colour code, so an order
 * imported twice doesn't quietly add everything again.
 */
export function findOwnedMatch(
  items: WardrobeItem[],
  piece: { productCode?: string; colorCode?: string }
): WardrobeItem | undefined {
  const code = norm(piece.productCode);
  if (!code) return undefined;
  const color = norm(piece.colorCode);
  return items.find((item) => norm(item.productCode) === code && (!color || !item.colorCode || norm(item.colorCode) === color));
}
