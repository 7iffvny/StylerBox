import { describe, expect, it } from 'vitest';
import type { DiaryEntry, PieceDetails, WardrobeItem } from '../types';
import { makeDay, makeItem } from '../test/factories';
import { bestSwap, ownPicks, swapsFor } from './ownStylist';
import { buildStyleProfile, feedbackFromOutfit, outfitKey } from './styleProfile';
import { todaysPool, type StylistContext } from './stylist';
import { learnTaste } from './tasteModel';

const details = (over: Partial<PieceDetails> = {}): PieceDetails => ({ fit: 'regular', length: 'regular', fabric: 'cotton', warmth: 2, dressy: 2, looks: '', photo: '', ...over });
const top = (color: string, over: Partial<WardrobeItem> = {}) => makeItem({ id: `${color} tee`, name: `${color} Tee`, colors: [color], details: details(), ...over });
const pants = (color: string, over: Partial<WardrobeItem> = {}) =>
  makeItem({ id: `${color} pants`, name: `${color} Pants`, category: 'bottoms', subcategory: 'Trousers', colors: [color], details: details({ warmth: 3 }), ...over });
const shoe = (color: string, over: Partial<WardrobeItem> = {}) => makeItem({ id: `${color} shoes`, name: `${color} Sneakers`, category: 'shoes', subcategory: 'Sneakers', colors: [color], ...over });
const hoodie = makeItem({ id: 'hoodie', name: 'Full-Zip Hoodie', subcategory: 'Hoodie', colors: ['Gray'], details: details({ warmth: 4, fabric: 'fleece', dressy: 1 }) });
const cap = makeItem({ id: 'cap', name: 'Black Cap', category: 'accessories', subcategory: 'Hat', colors: ['Black'] });
const jacket = makeItem({ id: 'jacket', name: 'Utility Jacket', category: 'outerwear', subcategory: 'Jacket', colors: ['Olive'], seasons: ['spring', 'fall'], details: details({ warmth: 3, looks: 'button-up' }) });
const closet = [top('Black'), top('White'), top('Brown'), pants('Black'), pants('Beige'), pants('Olive'), shoe('White'), shoe('Black'), hoodie];

const cold = makeDay({ tempMax: 6, tempMin: 2, feelsMax: 4, feelsMin: 0 });
const hot = makeDay({ tempMax: 33, tempMin: 24, feelsMax: 34, feelsMin: 24 });
function picks(items: WardrobeItem[], over: Partial<StylistContext> = {}, shown: string[] = []) {
  const ctx: StylistContext = {
    items, date: '2026-12-28', day: makeDay({ feelsMin: 14 }), unit: 'F', plan: 'casual', rules: '',
    profile: buildStyleProfile([], over.feedback ?? [], items), diary: [], feedback: [], outfits: [], styleWords: [], ...over,
  };
  return ownPicks(ctx, todaysPool(ctx), shown);
}
const wore = (date: string, ...itemIds: string[]): DiaryEntry => ({ id: date, date, itemIds, createdAt: `${date}T12:00:00Z` });

describe('ownPicks', () => {
  it('makes whole outfits, each with its own top and bottoms', () => {
    const got = picks(closet);
    expect(got).toHaveLength(3);
    expect(new Set(got.map((p) => p.itemIds[0])).size).toBe(3);
    expect(new Set(got.map((p) => p.itemIds[1])).size).toBe(3);
    for (const p of got) expect(p.itemIds[2]).toMatch(/shoes$/);
  });

  it('puts a layer on in the cold, zipped up in the rain, and none in the heat', () => {
    const [wet] = picks(closet, { day: { ...cold, rainChance: 95, precipMm: 9, code: 63 } });
    expect(wet.itemIds).toContain('hoodie');
    expect(wet.notes.hoodie).toBe('Zip it up against the rain');
    for (const p of picks(closet, { day: hot })) expect(p.itemIds).not.toContain('hoodie');
  });

  it('never puts a light jacket straight over a tee in the cold when there is a hoodie', () => {
    // A collared shirt can't go under the hoodie, so it can't be how the jacket gets in either.
    const shirt = top('Navy', { name: 'Navy Button-Up Shirt', subcategory: 'Button-Down' });
    for (const p of picks([...closet, shirt, jacket], { day: cold })) expect(p.itemIds).toContain('hoodie');
  });

  it('dresses for the kind of day: a shirt for work, all black for going out, a hoodie and sweats for a weekend', () => {
    const wardrobe = [
      ...closet,
      top('Navy', { id: 'shirt', name: 'Navy Button-Up Shirt', subcategory: 'Button-Down', details: details({ dressy: 3 }) }),
      top('Beige', { id: 'pullover', name: 'Beige Pullover Hoodie', subcategory: 'Hoodie', details: details({ dressy: 1, warmth: 3 }) }),
      pants('Cream', { id: 'chinos', name: 'Cream Chinos', subcategory: 'Chinos', details: details({ dressy: 3, warmth: 3 }) }),
      pants('Black', { id: 'jeans', name: 'Black Jeans', subcategory: 'Jeans', details: details({ warmth: 3 }) }),
      pants('Black', { id: 'sweats', name: 'Black Sweatpants', subcategory: 'Sweatpants', details: details({ dressy: 1, warmth: 3 }) }),
    ];
    const first = (plan: StylistContext['plan']) => picks(wardrobe, { plan })[0];
    expect(first('work').itemIds.slice(0, 2)).toEqual(['shirt', 'chinos']);
    expect(first('work').why).toContain('neat for work');
    expect(first('evening').itemIds.slice(0, 2)).not.toContain('sweats');
    expect(first('weekend').itemIds.slice(0, 2)).toEqual(['pullover', 'sweats']);
    const pairs = (['casual', 'work', 'evening', 'weekend'] as const).map((plan) => first(plan).itemIds.slice(0, 2).join('+'));
    expect(new Set(pairs).size).toBe(4);
  });

  it('puts a hat on every outfit when she always wears one, and takes turns with them', () => {
    const caps = ['Yankees', 'Braves', 'Pit Bull'].map((name) => ({ ...cap, id: name, name: `${name} Cap` }));
    const hats = (over: Partial<StylistContext>) => picks([...closet, ...caps], { rules: 'I always wear a hat', ...over }).map((p) => p.itemIds.filter((id) => caps.some((c) => c.id === id)));
    for (const over of [{}, { day: cold }, { plan: 'work' as const }]) {
      expect(hats(over).map((h) => h.length)).toEqual([1, 1, 1]);
      expect(new Set(hats(over).flat()).size).toBe(3);
    }
    expect(picks([...closet, ...caps], { plan: 'work' })[0].itemIds.some((id) => caps.some((c) => c.id === id))).toBe(false);
  });

  it('swaps a hoodie only for one that goes over the top, and never one her rules keep out', () => {
    const zip = (id: string, color: string) => ({ ...hoodie, id, name: `${color} Full-Zip Hoodie`, colors: [color] });
    const pullover = top('Navy', { id: 'pullover', name: 'Navy Pullover Hoodie', subcategory: 'Hoodie' });
    const items = [...closet, zip('brown zip', 'Brown'), zip('red zip', 'Red'), pullover, jacket];
    const ctx: StylistContext = {
      items, date: '2026-12-28', day: cold, unit: 'F', plan: 'casual', rules: 'no red', profile: buildStyleProfile([], [], items),
      diary: [], feedback: [], outfits: [], styleWords: [],
    };
    const outfit = [closet[1], closet[3], closet[6], hoodie];
    expect(swapsFor(ctx, todaysPool(ctx), outfit, hoodie).map((i) => i.id)).toEqual(['brown zip']);
    expect(bestSwap(ctx, todaysPool(ctx), outfit, hoodie, [])!.id).toBe('brown zip');
    // A hoodie can't go under the zip hoodie, so it can't take the tee's place there.
    expect(swapsFor(ctx, todaysPool(ctx), outfit, closet[1]).map((i) => i.id)).toEqual(['Black tee', 'Brown tee']);
  });

  it('goes for lighter bottoms in the heat', () => {
    const shorts = pants('Navy', { id: 'shorts', name: 'Navy Shorts', subcategory: 'Shorts', details: details({ warmth: 1 }) });
    expect(picks([...closet, shorts], { day: hot })[0].itemIds).toContain('shorts');
  });

  it('balances wide pants with a cropped top', () => {
    const wide = pants('Black', { details: details({ warmth: 2, fit: 'wide-leg' }) });
    const boxy = top('White', { id: 'big', details: details({ fit: 'oversized' }) });
    const short = top('White', { id: 'short', details: details({ fit: 'boxy', length: 'cropped' }) });
    const [first] = picks([boxy, short, wide, shoe('White')]);
    expect(first.itemIds[0]).toBe('short');
    expect(first.why).toContain('shorter top balances the wide leg');
  });

  it('rests a top for two weeks, but still dresses her from a tiny closet', () => {
    const [first] = picks(closet);
    const worn = first.itemIds[0];
    expect(picks(closet, { diary: [wore('2026-12-18', worn)] })[0].itemIds[0]).not.toBe(worn);
    const tiny = [top('Black'), pants('Black'), shoe('White')];
    expect(picks(tiny, { diary: [wore('2026-12-27', ...tiny.map((i) => i.id))] })).toHaveLength(1);
  });

  it('does not wear a bold piece two days running', () => {
    const red = pants('Red');
    const items = [top('Black'), top('White'), red, pants('Black'), shoe('White')];
    expect(picks(items, { diary: [wore('2026-12-27', red.id)] })[0].itemIds).not.toContain(red.id);
  });

  it('leaves canvas shoes home in the rain', () => {
    const canvas = shoe('White', { details: details({ fabric: 'canvas' }) });
    const rain = makeDay({ rainChance: 95, precipMm: 9, code: 63 });
    for (const p of picks([top('Black'), pants('Black'), canvas, shoe('Black'), hoodie], { day: rain })) expect(p.itemIds).not.toContain(canvas.id);
  });

  it('follows her rules', () => {
    for (const p of picks([...closet, cap], { rules: 'no hats\nno black pants' })) {
      expect(p.itemIds).not.toContain('cap');
      expect(p.itemIds).not.toContain('Black pants');
    }
  });

  it('learns from what she skips and saves', () => {
    const [first] = picks(closet);
    const by = new Map(closet.map((i) => [i.id, i]));
    const skip = closet.filter((i) => i.category === 'bottoms').map((b) => feedbackFromOutfit([by.get(first.itemIds[0])!, b], 'skipped'));
    const save = ['Beige pants', 'Olive pants'].map((b) => feedbackFromOutfit([by.get('Brown tee')!, by.get(b)!], 'saved'));
    const feedback = [...skip, ...save];
    const tasteModel = learnTaste({ items: closet, feedback, outfits: [], diary: [], photos: [] });
    const got = picks(closet, { feedback, tasteModel });
    expect(got[0].itemIds[0]).not.toBe(first.itemIds[0]);
  });

  it('brings new pairings when asked for something else', () => {
    const got = picks(closet);
    const shown = got.map((p) => outfitKey(p.itemIds.map((id) => ({ id }))));
    const pair = (p: { itemIds: string[] }) => p.itemIds.slice(0, 2).join('|');
    for (const p of picks(closet, {}, shown)) expect(got.map(pair)).not.toContain(pair(p));
  });
});
