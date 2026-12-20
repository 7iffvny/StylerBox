import { describe, expect, it } from 'vitest';
import type { WardrobeItem } from '../types';
import { findDuplicates, findOwnedMatch, isSamePiece } from './orderMatch';

const item = (over: Partial<WardrobeItem>) => ({ id: 'a', name: 'Cargo Shorts', ...over }) as WardrobeItem;

// Tiffany's Uniqlo order, as the import reads it.
const order = [
  { name: 'Cargo Shorts | 10.5"', productCode: '482942', colorCode: '69', size: 'MEN M' },
  { name: 'Stretch Easy Shorts | 8"', productCode: '481582', colorCode: '57', size: 'MEN S' },
  { name: 'Cargo Pants', productCode: '482936', colorCode: '56', size: 'MEN S' },
];

describe('findOwnedMatch', () => {
  const owned = [item({ id: '1', productCode: 'E482942-000', colorCode: '57' }), item({ id: '2', productCode: '481582' })];

  it('matches the same product and colour, however the codes are written', () => {
    expect(findOwnedMatch(owned, { productCode: '482942', colorCode: '57' })?.id).toBe('1');
    expect(findOwnedMatch(owned, { productCode: ' e482942 ', colorCode: '057' })?.id).toBe('1');
  });

  it("doesn't match another colour of the same product", () => {
    expect(findOwnedMatch(owned, { productCode: '482942', colorCode: '69' })).toBeUndefined();
  });

  it('matches when the saved piece has no colour code', () => {
    expect(findOwnedMatch(owned, { productCode: '481582', colorCode: '57' })?.id).toBe('2');
  });

  it('falls back to name, size and colour when there is no product ID', () => {
    const saved = [item({ id: '3', name: 'Relaxed Linen Shirt', size: 'M' })];
    expect(findOwnedMatch(saved, { name: 'relaxed linen shirt', size: 'm' })?.id).toBe('3');
    expect(findOwnedMatch(saved, { name: 'Relaxed Linen Shirt', size: 'L' })).toBeUndefined();
    expect(findOwnedMatch(saved, {})).toBeUndefined();
  });
});

describe('findDuplicates', () => {
  it('flags all 3 pieces when the same Uniqlo order is imported a second time', () => {
    // What the first import saved.
    const wardrobe = order.map((p, i) => item({ id: `saved${i}`, ...p, brand: 'Uniqlo' }));
    const result = findDuplicates(wardrobe, order);
    expect(result.map((r) => r.owned?.id)).toEqual(['saved0', 'saved1', 'saved2']);
  });

  it('flags nothing on the first import', () => {
    expect(findDuplicates([], order)).toEqual([{}, {}, {}]);
  });

  it('catches the same piece twice in one import', () => {
    const result = findDuplicates([], [...order, { ...order[0] }]);
    expect(result[3]).toEqual({ repeatOf: 0 });
  });

  it('keeps a different colour of the same product as a new piece', () => {
    const wardrobe = [item({ ...order[0] })];
    expect(findDuplicates(wardrobe, [{ ...order[0], colorCode: '57' }])).toEqual([{}]);
    expect(isSamePiece(order[0], { ...order[0], colorCode: '57' })).toBe(false);
  });
});
