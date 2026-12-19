import { describe, expect, it } from 'vitest';
import { COMPLEMENTARY_PAIRS, colorHarmonyScore, generateOutfitSuggestions } from './outfits';
import { NAMED_COLORS } from './constants';
import { makeItem } from '../test/factories';
import { buildStyleProfile, feedbackFromOutfit, outfitKey } from './styleProfile';
import type { InspirationPhoto } from '../types';
import { makeFingerprint } from '../test/factories';

describe('generateOutfitSuggestions', () => {
  it('returns nothing for an empty wardrobe', () => {
    expect(generateOutfitSuggestions([])).toEqual([]);
  });

  it('pairs a top with a bottom and adds shoes', () => {
    const top = makeItem({ category: 'tops', colors: ['White'] });
    const bottom = makeItem({ category: 'bottoms', subcategory: 'Jeans', colors: ['Navy'] });
    const shoes = makeItem({ category: 'shoes', subcategory: 'Sneakers', colors: ['Black'] });

    const [first] = generateOutfitSuggestions([top, bottom, shoes]);

    expect(first.items.map((i) => i.id)).toEqual([top.id, bottom.id, shoes.id]);
    expect(first.score).toBeGreaterThan(0);
    expect(first.score).toBeLessThanOrEqual(99);
  });

  it('builds outfits around a dress', () => {
    const dress = makeItem({ category: 'dresses', subcategory: 'Midi Dress' });
    const shoes = makeItem({ category: 'shoes' });

    const suggestions = generateOutfitSuggestions([dress, shoes]);

    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].items.map((i) => i.id)).toEqual([dress.id, shoes.id]);
  });

  it('only returns outfits that include the anchor item', () => {
    const tops = [makeItem(), makeItem(), makeItem()];
    const bottoms = [makeItem({ category: 'bottoms' }), makeItem({ category: 'bottoms' })];
    const anchor = bottoms[1];

    const suggestions = generateOutfitSuggestions([...tops, ...bottoms], {
      anchorItemId: anchor.id,
    });

    expect(suggestions.length).toBeGreaterThan(0);
    for (const s of suggestions) {
      expect(s.items.some((i) => i.id === anchor.id)).toBe(true);
    }
  });

  it('never returns the same combination twice and caps at six', () => {
    const items = [
      ...Array.from({ length: 5 }, () => makeItem()),
      ...Array.from({ length: 5 }, () => makeItem({ category: 'bottoms' })),
    ];

    const suggestions = generateOutfitSuggestions(items);
    const keys = suggestions.map((s) => s.key);

    expect(suggestions.length).toBeLessThanOrEqual(6);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('sorts suggestions from best to worst score', () => {
    const items = [
      makeItem({ colors: ['Red'], pattern: 'floral' }),
      makeItem({ colors: ['White'] }),
      makeItem({ category: 'bottoms', colors: ['Navy'] }),
      makeItem({ category: 'bottoms', colors: ['Green'], pattern: 'plaid' }),
    ];

    const scores = generateOutfitSuggestions(items).map((s) => s.score);

    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });
});

describe('colorHarmonyScore', () => {
  const pickerColors = new Set(NAMED_COLORS.map((c) => c.name.toLowerCase()));

  it('only uses colors that exist in NAMED_COLORS', () => {
    for (const [x, y] of COMPLEMENTARY_PAIRS) {
      expect(pickerColors.has(x), x).toBe(true);
      expect(pickerColors.has(y), y).toBe(true);
    }
  });

  it('has pairs made only of colors in the Add Item picker', () => {
    const shown = new Set(NAMED_COLORS.slice(0, 18).map((c) => c.name.toLowerCase()));
    const reachable = COMPLEMENTARY_PAIRS.filter(([x, y]) => shown.has(x) && shown.has(y));
    expect(reachable.length).toBeGreaterThan(0);
  });

  it('scores a complementary pair above a plain neutral match, ignoring case', () => {
    const navy = makeItem({ colors: ['NAVY'] });
    const yellow = makeItem({ colors: ['yellow '] });
    const white = makeItem({ colors: ['White'] });
    expect(colorHarmonyScore(navy, yellow)).toBeGreaterThan(colorHarmonyScore(navy, white));
    expect(colorHarmonyScore(yellow, navy)).toBe(colorHarmonyScore(navy, yellow));
  });

  it('matches pairs where both colors are neutrals', () => {
    const navy = makeItem({ colors: ['Navy'] });
    const sage = makeItem({ colors: ['Sage'] });
    const black = makeItem({ colors: ['Black'] });
    expect(colorHarmonyScore(navy, sage)).toBeGreaterThan(colorHarmonyScore(navy, black));
  });

  it('gives a low score to unrelated bright colors', () => {
    const teal = makeItem({ colors: ['Teal'] });
    const yellow = makeItem({ colors: ['Yellow'] });
    expect(colorHarmonyScore(teal, yellow)).toBeLessThan(0.8);
  });
});

describe('generateOutfitSuggestions with a style profile', () => {
  const photo = (colors: string[], id: string): InspirationPhoto => ({
    id,
    imageDataUrl: 'x',
    thumbnailDataUrl: '',
    fingerprint: makeFingerprint(),
    colors,
    createdAt: '2026-12-01T00:00:00.000Z',
  });

  it('ranks outfits in her favorite colors first', () => {
    const creamTop = makeItem({ colors: ['Cream'], primaryHex: '#ECE4D3' });
    const redTop = makeItem({ colors: ['Red'], primaryHex: '#A93232' });
    const olive = makeItem({ category: 'bottoms', colors: ['Olive'], primaryHex: '#6B6B3A' });
    const items = [redTop, creamTop, olive];
    const profile = buildStyleProfile(
      [photo(['Cream', 'Olive'], 'a'), photo(['Cream', 'Olive'], 'b'), photo(['Olive', 'Cream'], 'c')],
      []
    );

    const [first] = generateOutfitSuggestions(items, { profile });

    expect(first.items.map((i) => i.id)).toContain(creamTop.id);
    expect(first.fitsStyle).toBe(true);
    expect(first.note).toMatch(/^Your style/);
  });

  it('does not suggest an outfit again after it was skipped', () => {
    const top = makeItem();
    const bottoms = [makeItem({ category: 'bottoms' }), makeItem({ category: 'bottoms' })];
    const items = [top, ...bottoms];
    const skippedKey = outfitKey([top, bottoms[0]]);
    const profile = buildStyleProfile([], [feedbackFromOutfit([top, bottoms[0]], 'skipped')]);

    const keys = generateOutfitSuggestions(items, { profile }).map((s) => s.key);

    expect(keys).not.toContain(skippedKey);
    expect(keys).toContain(outfitKey([top, bottoms[1]]));
  });

  it('scores the same as before with no profile', () => {
    const items = [makeItem(), makeItem({ category: 'bottoms', colors: ['Navy'] })];
    expect(generateOutfitSuggestions(items, { profile: buildStyleProfile([], []) })).toEqual(
      generateOutfitSuggestions(items).map((s) => ({ ...s, fitsStyle: false }))
    );
  });
});
