import { describe, expect, it } from 'vitest';
import { generateOutfitSuggestions } from './outfits';
import { makeItem } from '../test/factories';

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
