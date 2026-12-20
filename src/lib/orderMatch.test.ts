import { describe, expect, it } from 'vitest';
import type { WardrobeItem } from '../types';
import {
  fillMissingDetails,
  findDuplicates,
  findOwnedMatch,
  isSameOrderLine,
  isSamePiece,
  mergeScreenshotPieces,
  missingDetails,
} from './orderMatch';
import { makeItem } from '../test/factories';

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

describe('SKUs', () => {
  it('keeps a piece with another SKU as new, even with the same name and size', () => {
    // Her Brown Premium Heavyweight 2.0 Tee, and the Dark Coffee one from a later order.
    const saved = [item({ id: 'brown', name: 'Premium Heavyweight 2.0 Tee', size: 'XS', sku: '665207014' })];
    expect(findOwnedMatch(saved, { name: 'Premium Heavyweight 2.0 Tee', size: 'XS', sku: '664498622' })).toBeUndefined();
    expect(findOwnedMatch(saved, { name: 'Premium Heavyweight 2.0 Tee', size: 'XS', sku: '665207014' })?.id).toBe('brown');
    expect(findOwnedMatch(saved, { name: 'Premium Heavyweight 2.0 Tee', size: 'XS' })?.id).toBe('brown');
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

describe('mergeScreenshotPieces', () => {
  it('counts a piece once when two screenshots of one order overlap', () => {
    // Screenshot 1 shows the first two pieces, screenshot 2 the last two.
    const first = order.slice(0, 2);
    const second = order.slice(1);
    const { added, overlapping } = mergeScreenshotPieces(first, second);
    expect(overlapping).toBe(1);
    expect([...first, ...added].map((p) => p.productCode)).toEqual(['482942', '481582', '482936']);
  });

  it('keeps another colour of the same product from a second screenshot', () => {
    // Tiffany's second screenshot: the same Cargo Shorts in 57 OLIVE.
    const { added } = mergeScreenshotPieces(order, [{ ...order[0], colorCode: '57' }]);
    expect(added).toHaveLength(1);
  });

  it('matches by name and price when there is no product ID', () => {
    const shirt: { name: string; size?: string; price: number | string } = { name: 'Relaxed Linen Shirt', size: 'M', price: 58 };
    expect(mergeScreenshotPieces([shirt], [{ ...shirt, price: '58.00' }]).overlapping).toBe(1);
    expect(mergeScreenshotPieces([shirt], [{ ...shirt, price: 48 }]).overlapping).toBe(0);
    expect(mergeScreenshotPieces([shirt], [{ name: 'Relaxed Linen Shirt', price: 58 }]).overlapping).toBe(1);
  });

  it('keeps repeats inside one screenshot for the duplicate check to flag', () => {
    expect(mergeScreenshotPieces([], [order[0], order[0]]).added).toHaveLength(2);
  });
});

describe('isSameOrderLine', () => {
  it('needs matching colour codes when both have a product ID', () => {
    expect(isSameOrderLine(order[0], { ...order[0], colorCode: '069' })).toBe(true);
    expect(isSameOrderLine(order[0], { ...order[0], colorCode: undefined })).toBe(false);
  });
});

describe('filling in missing details', () => {
  const swatch = 'data:image/svg+xml;base64,AAAA';
  const owned = makeItem({
    name: 'Cargo Pants',
    productCode: '482936',
    size: 'MEN S',
    price: undefined,
    sku: undefined,
    purchasedAt: undefined,
    imageDataUrl: swatch,
    thumbnailDataUrl: swatch,
    updatedAt: '2026-01-01T00:00:00Z',
  });
  const found = makeItem({
    name: 'Cargo Pants',
    productCode: '482936',
    size: 'MEN M',
    price: 39.9,
    purchasedAt: '2024-12-04',
    sku: undefined,
    imageDataUrl: 'data:image/jpeg;base64,PHOTO',
    thumbnailDataUrl: 'data:image/jpeg;base64,THUMB',
  });

  it('lists only what the owned piece is missing', () => {
    expect(missingDetails(owned, found)).toEqual(['Price', 'Bought on', 'Photo']);
    expect(missingDetails(owned, { ...found, imageDataUrl: swatch })).toEqual(['Price', 'Bought on']);
    expect(missingDetails(owned, { price: 39.9, hasPhoto: false })).toEqual(['Price']);
    expect(missingDetails({ ...owned, price: 30, purchasedAt: '2024-01-01', imageDataUrl: 'data:image/jpeg;base64,X' }, found)).toEqual([]);
  });

  it('fills blanks without changing what was already set', () => {
    const next = fillMissingDetails(owned, found, '2026-12-20T00:00:00Z');
    expect(next.id).toBe(owned.id);
    expect(next.size).toBe('MEN S');
    expect(next.price).toBe(39.9);
    expect(next.purchasedAt).toBe('2024-12-04');
    expect(next.imageDataUrl).toBe(found.imageDataUrl);
    expect(next.thumbnailDataUrl).toBe(found.thumbnailDataUrl);
    expect(next.updatedAt).toBe('2026-12-20T00:00:00Z');
    expect(next.wearCount).toBe(owned.wearCount);
  });

  it('keeps a real photo', () => {
    const withPhoto = { ...owned, imageDataUrl: 'data:image/jpeg;base64,MINE' };
    expect(fillMissingDetails(withPhoto, found).imageDataUrl).toBe('data:image/jpeg;base64,MINE');
  });
});
