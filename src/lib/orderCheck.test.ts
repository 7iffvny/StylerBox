import { describe, expect, it } from 'vitest';
import { checkPiece, nameProblems, takeFixes, type PieceToCheck } from './orderCheck';

const piece = (over: Partial<PieceToCheck> = {}): PieceToCheck => ({
  name: 'Nike Sportswear Club T-Shirt',
  category: 'tops',
  subcategory: 'T-Shirt',
  colorName: 'University Red/White',
  colors: ['Red'],
  size: 'XS',
  price: 18.97,
  ...over,
});
const fields = (p: PieceToCheck, ctx = {}) => checkPiece(p, ctx).map((x) => x.field);

describe('nameProblems: every name mistake an import has made', () => {
  it.each([
    ['Member Orders. Nike.com Nike Sportswear Club T-Shirt', 'web address'],
    ['on, Dec 9 Nike Dunk Low Retro SizeM7/W8.5', 'date'],
    ['Nike Dunk Low Retro Size M7/W8.5', 'order details'],
    ['AE Baggy Jean $59.95 $33.29', 'price'],
    ['Shipment 1 of 1 Nike Tech Fleece Pants', 'status'],
    ['ull = GE Wide Cargo Pants', 'stray marks'],
    ['Item 0123-5570', "real name wasn't read"],
    ['12/20/26, 7:41 PM Nike Club Tank', 'date'],
  ])('flags %s', (name, said) => {
    expect(nameProblems(name).join(' ').toLowerCase()).toContain(said.toLowerCase());
  });
  it.each([
    'Nike Sportswear Club T-Shirt',
    'AE Flex Lived-In Cargo Pant',
    'Air Jordan 1 Retro High OG "Black Toe"',
    'YPB neoKNIT MAX Full-Zip Hoodie',
    'Premium Heavyweight 2.0 Tee',
    'AE 24/7 Relaxed Open-Hem Pant',
    "New York Yankees '47 Clean Up",
    'Open Collar Shirt | Short Sleeve',
    'Nike Primary Fleece Dri-FIT UV Tapered Performance Pants',
  ])('passes %s', (name) => {
    expect(nameProblems(name)).toEqual([]);
  });
});

describe('checkPiece', () => {
  it('passes a piece read right', () => {
    expect(checkPiece(piece(), { text: 'Nike Sportswear Club T-Shirt\n$18.97\nSize XS', photoColors: redTee })).toEqual([]);
  });
  // Palettes read off the real photos of her orders: main colour first, then the backdrop.
  const redTee = [{ hex: '#E12B40', weight: 0.39 }, { hex: '#EDEEE9', weight: 0.28 }];
  const blueTank = [{ hex: '#3C70C1', weight: 0.42 }, { hex: '#EBEBEB', weight: 0.32 }];
  it('flags a colour the photo contradicts (the blue tank read as White, the red tee as Cream)', () => {
    const tank = piece({ name: 'Nike Sportswear Club Tank', subcategory: 'Tank Top', colorName: 'Game Royal/White', colors: ['White'] });
    expect(checkPiece(tank, { photoColors: blueTank })).toEqual([{ field: 'color', message: 'The photo looks blue' }]);
    expect(fields({ ...tank, colors: ['Blue'] }, { photoColors: blueTank })).toEqual([]);
    expect(fields(piece({ colors: ['Cream'] }), { photoColors: redTee })).toEqual(['color']);
  });
  it.each([
    ['Brown', '#2C1B12', 0.9],
    ['Green', '#1F2213', 0.79],
    ['Gray', '#3C393D', 0.77],
    ['Beige', '#84705F', 0.5],
    ['Light Blue', '#96A7AA', 0.45],
    ['Gray', '#DEDDD7', 0.89],
    ['Blue', '#4D515A', 0.64],
    ['Denim', '#2C3D55', 0.52],
    // Uniqlo's black sweatpants on a white backdrop: the photo is mostly backdrop.
    ['Black', '#E0E2E4', 0.685],
  ])("trusts the store's %s over a dark or muted photo (%s)", (color, hex, weight) => {
    expect(fields(piece({ name: 'AE Flex Lived-In Cargo Pant', category: 'bottoms', subcategory: 'Trousers', colors: [color] }), { photoColors: [{ hex, weight }] })).toEqual([]);
  });
  it('flags a white piece whose photo is nearly all black', () => {
    expect(fields(piece({ colors: ['White'] }), { photoColors: [{ hex: '#1D1C1F', weight: 0.74 }] })).toEqual(['color']);
  });
  it("flags a store colour the app doesn't know", () => {
    expect(fields(piece({ colorName: 'Mystery Hue/White', colors: [] }))).toEqual(['color']);
  });
  it('flags a category the name contradicts (pants filed as a tee)', () => {
    expect(fields(piece({ name: 'AE Flex Lived-In Cargo Pant' }))).toEqual(['category']);
  });
  it('flags a size or price the order shows but that was not read', () => {
    expect(fields(piece({ size: '', price: undefined }), { text: 'Nike Club Tee\n$18.97\nSize XS' })).toEqual(['size', 'price']);
    expect(fields(piece({ size: 'Shipment arriving' }))).toEqual(['size']);
  });
});

describe('takeFixes', () => {
  const text = 'Member Orders. Nike.com\nNike Sportswear Club T-Shirt\nUniversity Red/White\n$18.97\nSize XS';
  it("takes AI's fix for a field that failed, if its words are in the order", () => {
    const bad = piece({ name: 'Member Orders. Nike.com Nike Sportswear Club T-Shirt' });
    const { piece: fixed, fixed: what } = takeFixes(bad, piece({ name: 'Nike Sportswear Club T-Shirt', price: 99 }), { text });
    expect(fixed.name).toBe('Nike Sportswear Club T-Shirt');
    expect(fixed.price).toBe(18.97);
    expect(what).toEqual(['name']);
  });
  it('refuses a name AI made up', () => {
    const bad = piece({ name: 'Item 0123-5570' });
    expect(takeFixes(bad, piece({ name: 'Classic Crew Tee' }), { text }).fixed).toEqual([]);
  });
  it('fills a missing price only with one the order shows', () => {
    expect(takeFixes(piece({ price: undefined }), piece({ price: 18.97 }), { text }).piece.price).toBe(18.97);
    expect(takeFixes(piece({ price: undefined }), piece({ price: 20 }), { text }).fixed).toEqual([]);
  });
});
