import { describe, expect, it } from 'vitest';
import {
  COMPLEMENTARY_PAIRS,
  clashes,
  colorHarmonyScore,
  describeOutfit,
  generateOutfitSuggestions,
  isOpenLayer,
  keepIdeas,
  lookKey,
  pieceLabel,
} from './outfits';
import { learnTaste } from './tasteModel';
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

describe('variety', () => {
  // Like her closet: one olive tee that goes with everything, and a few other tops.
  const olive = makeItem({ category: 'tops', subcategory: 'T-Shirt', colors: ['Olive'] });
  const others = ['Black', 'White', 'Cream', 'Navy', 'Gray', 'Brown', 'Charcoal'].map((c) =>
    makeItem({ category: 'tops', subcategory: 'T-Shirt', colors: [c] })
  );
  const bottoms = ['Red', 'Tan', 'Cream', 'Black', 'Navy', 'Olive'].map((c) =>
    makeItem({ category: 'bottoms', subcategory: 'Pants', colors: [c] })
  );
  const caps = ['Black', 'Charcoal'].map((c) => makeItem({ category: 'accessories', subcategory: 'Hat', colors: [c] }));
  const closet = [olive, ...others, ...bottoms, ...caps];

  it('uses each top once, so one tee cannot fill every idea', () => {
    const tops = generateOutfitSuggestions(closet).map((s) => s.items.find((i) => i.category === 'tops')!.id);
    expect(tops.length).toBe(6);
    expect(new Set(tops).size).toBe(6);
  });

  it('does not show the same look of top twice, even from different pieces', () => {
    // She owns several black tees; five "Black Tee" ideas look like one shirt.
    const blacks = Array.from({ length: 6 }, () => makeItem({ category: 'tops', subcategory: 'T-Shirt', colors: ['Black'] }));
    const rest = ['White', 'Gray', 'Navy'].map((c) => makeItem({ category: 'tops', subcategory: 'T-Shirt', colors: [c] }));
    const pants = ['Black', 'Gray', 'Navy'].map((c) => makeItem({ category: 'bottoms', subcategory: 'Pants', colors: [c] }));
    const looks = generateOutfitSuggestions([...blacks, ...rest, ...pants]).map((s) =>
      pieceLabel(s.items.find((i) => i.category === 'tops')!)
    );
    expect(new Set(looks).size).toBe(4);
  });

  it('keeps six different looks of top on every shuffle, with tops in runs of one colour', () => {
    // Like her closet: many black and brown tees in a row, and fewer of other colours.
    const runs: Array<[string, number]> = [['Black', 10], ['Brown', 8], ['White', 5], ['Gray', 4], ['Cream', 3], ['Olive', 3], ['Navy', 2], ['Charcoal', 2], ['Tan', 2]];
    const tees = runs.flatMap(([c, n]) => Array.from({ length: n }, () => makeItem({ category: 'tops', subcategory: 'T-Shirt', colors: [c] })));
    const pants = ['Black', 'Tan', 'Cream', 'Navy', 'Olive', 'Gray', 'Brown'].map((c) =>
      makeItem({ category: 'bottoms', subcategory: 'Pants', colors: [c] })
    );
    for (let seedOffset = 0; seedOffset < 5; seedOffset++) {
      const looks = generateOutfitSuggestions([...tees, ...pants], { seedOffset }).map((s) =>
        pieceLabel(s.items.find((i) => i.category === 'tops')!)
      );
      expect(new Set(looks).size).toBe(6);
    }
  });

  it('keeps six different tops when her one jacket goes on every idea', () => {
    // On odd shuffles the only jacket is added to every pairing; it must not use up the spots.
    const jacket = makeItem({ category: 'outerwear', subcategory: 'Jacket', colors: ['Olive'] });
    for (const seedOffset of [1, 3]) {
      const looks = generateOutfitSuggestions([...closet, jacket], { seedOffset }).map((s) =>
        pieceLabel(s.items.find((i) => i.category === 'tops')!)
      );
      expect(new Set(looks).size).toBe(6);
    }
  });

  it('gives every idea its own name, after its pieces', () => {
    const titles = generateOutfitSuggestions(closet).map((s) => s.title);
    expect(new Set(titles).size).toBe(titles.length);
    expect(titles.every((t) => / & /.test(t))).toBe(true);
    expect(titles.some((t) => /Everyday Edit/.test(t))).toBe(false);
  });

  it('shows other tops after a shuffle', () => {
    const first = new Set(generateOutfitSuggestions(closet).flatMap((s) => s.items.map((i) => i.id)));
    const next = generateOutfitSuggestions(closet, { seedOffset: 1 }).flatMap((s) => s.items.filter((i) => i.category === 'tops'));
    expect(next.some((t) => !first.has(t.id))).toBe(true);
  });

  it('still uses the anchor in every idea', () => {
    const ideas = generateOutfitSuggestions(closet, { anchorItemId: olive.id });
    expect(ideas.length).toBeGreaterThan(1);
    expect(ideas.every((s) => s.items.some((i) => i.id === olive.id))).toBe(true);
    expect(new Set(ideas.map((s) => s.title)).size).toBe(ideas.length);
  });

  it('names pieces in plain words', () => {
    expect(pieceLabel(olive)).toBe('Olive Tee');
    expect(pieceLabel(caps[0])).toBe('Black Cap');
    expect(pieceLabel(makeItem({ category: 'bottoms', subcategory: 'Shorts', colors: ['Red'] }))).toBe('Red Shorts');
  });
});

describe('variety across bottoms, caps and similar colours', () => {
  // From her screenshots: red shorts, beige and cream chinos each showed up twice, an olive tee
  // and a green tee (which look the same) were both shown, and every idea said "99% match".
  const tee = (c: string) => makeItem({ category: 'tops', subcategory: 'T-Shirt', colors: [c] });
  const tops = ['Olive', 'Green', 'White', 'Charcoal', 'Tan', 'Black', 'Brown', 'Navy'].map(tee);
  const bottoms = [
    makeItem({ category: 'bottoms', subcategory: 'Shorts', colors: ['Red'] }),
    makeItem({ category: 'bottoms', subcategory: 'Chinos', colors: ['Beige'] }),
    makeItem({ category: 'bottoms', subcategory: 'Chinos', colors: ['Cream'] }),
    makeItem({ category: 'bottoms', subcategory: 'Jeans', colors: ['Denim'] }),
    makeItem({ category: 'bottoms', subcategory: 'Pants', colors: ['Black'] }),
    makeItem({ category: 'bottoms', subcategory: 'Sweatpants', colors: ['Gray'] }),
  ];
  const caps = ['Navy', 'Charcoal', 'Black'].map((c) => makeItem({ category: 'accessories', subcategory: 'Hat', colors: [c] }));
  const closet = [...tops, ...bottoms, ...caps];
  const count = (ids: string[]) => Math.max(...[...new Set(ids)].map((id) => ids.filter((x) => x === id).length));

  it('uses each bottom once when she has enough of them', () => {
    for (let seedOffset = 0; seedOffset < 4; seedOffset++) {
      const ideas = generateOutfitSuggestions(closet, { seedOffset });
      const used = ideas.flatMap((s) => s.items.filter((i) => i.category === 'bottoms').map((i) => i.id));
      expect(ideas).toHaveLength(6);
      expect(count(used)).toBe(1);
    }
  });

  it('does not put the same cap on two ideas', () => {
    const used = generateOutfitSuggestions(closet).flatMap((s) => s.items.filter((i) => i.category === 'accessories').map((i) => i.id));
    if (used.length) expect(count(used)).toBe(1);
  });

  it('counts an olive tee and a green tee as one look', () => {
    expect(lookKey(tops[0])).toBe(lookKey(tops[1]));
    for (let seedOffset = 0; seedOffset < 4; seedOffset++) {
      const ids = generateOutfitSuggestions(closet, { seedOffset }).flatMap((s) => s.items.map((i) => i.id));
      expect(ids.includes(tops[0].id) && ids.includes(tops[1].id)).toBe(false);
    }
  });

  it('shows the tops it has not shown yet after a shuffle', () => {
    const first = generateOutfitSuggestions(closet);
    const shown = new Set(first.flatMap((s) => s.items.map((i) => i.id)));
    const unseenLooks = new Set(tops.filter((t) => !shown.has(t.id)).map(lookKey));
    const next = generateOutfitSuggestions(closet, { seedOffset: 1, avoidIds: shown });
    const nextLooks = new Set(next.flatMap((s) => s.items).filter((i) => i.category === 'tops').map(lookKey));
    expect(unseenLooks.size).toBeGreaterThan(0);
    for (const look of unseenLooks) expect(nextLooks.has(look)).toBe(true);
  });

  it('still fills six ideas when she has only two bottoms', () => {
    const ideas = generateOutfitSuggestions([...tops, ...bottoms.slice(0, 2)]);
    expect(ideas).toHaveLength(6);
  });
});

describe('sharing out jackets, shoes and extras', () => {
  // Her closet: one olive jacket, a few zip hoodies, four pairs of sneakers. Every idea had the
  // jacket and the same shoes on.
  const tee = (c: string) => makeItem({ category: 'tops', subcategory: 'T-Shirt', name: `${c} Tee`, colors: [c] });
  const tops = ['Black', 'White', 'Brown', 'Gray', 'Navy', 'Tan', 'Red', 'Pink'].map(tee);
  const bottoms = ['Black', 'Gray', 'Beige', 'Brown', 'Denim', 'Navy', 'Olive'].map((c) =>
    makeItem({ category: 'bottoms', subcategory: 'Trousers', name: `${c} Pants`, colors: [c] })
  );
  const jacket = makeItem({ category: 'outerwear', subcategory: 'Jacket', name: 'Utility Jacket', colors: ['Olive'], seasons: ['spring', 'fall'] });
  const zips = ['Green', 'Teal', 'Burgundy'].map((c) =>
    makeItem({ category: 'tops', subcategory: 'Hoodie', name: 'Full-Zip Hoodie', colors: [c], seasons: ['spring', 'fall', 'winter'] })
  );
  const shoes = [['White', 'Red', 'Black'], ['White', 'Black'], ['White', 'Blue'], ['Blue', 'White', 'Black']].map((colors) =>
    makeItem({ category: 'shoes', subcategory: 'Sneakers', name: 'Sneakers', colors })
  );
  const caps = ['Black', 'Charcoal', 'Navy', 'Red'].map((c) => makeItem({ category: 'accessories', subcategory: 'Hat', colors: [c] }));
  const closet = [...tops, ...bottoms, jacket, ...shoes, ...caps];
  const uses = (ideas: Array<{ items: Array<{ id: string }> }>, id: string) => ideas.filter((s) => s.items.some((i) => i.id === id)).length;

  it('does not put her one jacket on every idea, whatever the shuffle or season', () => {
    for (const season of ['all', 'spring', 'fall'] as const) {
      for (let seedOffset = 0; seedOffset < 6; seedOffset++) {
        const ideas = generateOutfitSuggestions(closet, { seedOffset, season });
        expect(ideas).toHaveLength(6);
        expect(uses(ideas, jacket.id)).toBeLessThanOrEqual(1);
      }
    }
    expect(uses(generateOutfitSuggestions(closet), jacket.id)).toBe(1);
    expect(uses(generateOutfitSuggestions(closet, { season: 'summer' }), jacket.id)).toBe(0);
  });

  it('uses all four pairs of shoes, two ideas each at most', () => {
    for (let seedOffset = 0; seedOffset < 4; seedOffset++) {
      const ideas = generateOutfitSuggestions(closet, { seedOffset });
      const counts = shoes.map((s) => uses(ideas, s.id));
      expect(counts.reduce((a, b) => a + b)).toBe(6);
      expect(Math.max(...counts)).toBeLessThanOrEqual(2);
    }
  });

  it('leaves the jacket off once she has skipped it again and again', () => {
    const feedback = [
      ...tops.slice(0, 6).map((t, i) => feedbackFromOutfit([t, bottoms[i], jacket], 'skipped')),
      ...tops.slice(0, 6).map((t, i) => feedbackFromOutfit([t, bottoms[(i + 1) % 7]], 'saved')),
    ];
    const items = [...closet, ...zips];
    const tasteModel = learnTaste({ items, feedback, outfits: [], diary: [], photos: [] });
    const profile = buildStyleProfile([], feedback, items);
    const ideas = generateOutfitSuggestions(items, { profile, tasteModel });
    expect(uses(ideas, jacket.id)).toBe(0);
  });

  it('wears a zip hoodie open over a tee, but not over another hoodie or a polo', () => {
    expect(isOpenLayer(zips[0])).toBe(true);
    expect(isOpenLayer(makeItem({ category: 'tops', subcategory: 'Hoodie', name: 'Pullover Hoodie' }))).toBe(false);
    const hoodie = makeItem({ category: 'tops', subcategory: 'Hoodie', name: 'Pullover Hoodie', colors: ['Black'] });
    const polo = makeItem({ category: 'tops', subcategory: 'Polo', name: 'Polo Shirt', colors: ['White'] });
    const layered = (top: (typeof tops)[0]) =>
      uses(generateOutfitSuggestions([top, ...bottoms, zips[0]], { layers: 'every', anchorItemId: top.id }), zips[0].id) > 0;
    expect(layered(tops[1])).toBe(true);
    expect(layered(hoodie)).toBe(false);
    expect(layered(polo)).toBe(false);
  });

  it('does not mix summer and winter pieces', () => {
    const tank = makeItem({ category: 'tops', subcategory: 'Tank Top', seasons: ['spring', 'summer'] });
    const fleece = makeItem({ category: 'bottoms', subcategory: 'Sweatpants', seasons: ['fall', 'winter'] });
    expect(clashes(tank, fleece)).toBe(true);
    const ideas = generateOutfitSuggestions([...tops, ...bottoms, tank, fleece]);
    expect(ideas.some((s) => s.items.includes(tank) && s.items.includes(fleece))).toBe(false);
  });

  it('keeps an anchored jacket on every idea, because she asked for it', () => {
    const ideas = generateOutfitSuggestions(closet, { anchorItemId: jacket.id });
    expect(ideas.length).toBeGreaterThan(1);
    expect(uses(ideas, jacket.id)).toBe(ideas.length);
  });

  it('does not bring a skipped pairing back in other shoes', () => {
    const [first] = generateOutfitSuggestions(closet);
    const [top, bottom] = first.items;
    const profile = buildStyleProfile([], [feedbackFromOutfit(first.items, 'skipped')]);
    const again = generateOutfitSuggestions(closet, { profile });
    expect(again.some((s) => s.items.includes(top) && s.items.includes(bottom))).toBe(false);
  });

  it('describes each idea by its own pieces', () => {
    expect(describeOutfit([tops[0], bottoms[0]])).toBe('All black');
    expect(describeOutfit([tops[1], bottoms[1], jacket])).toBe('Easy neutrals · olive jacket on top');
    expect(describeOutfit([tops[6], bottoms[0], shoes[0]])).toBe('Shoes pick up the red');
    expect(new Set(generateOutfitSuggestions(closet).map((s) => s.note)).size).toBeGreaterThan(1);
  });
});

describe('keepIdeas', () => {
  const tops = ['Black', 'White', 'Brown', 'Gray', 'Navy', 'Tan', 'Red', 'Pink'].map((c) => makeItem({ colors: [c] }));
  const bottoms = ['Black', 'Gray', 'Beige', 'Brown', 'Denim', 'Navy', 'Olive'].map((c) => makeItem({ category: 'bottoms', colors: [c] }));
  const items = [...tops, ...bottoms];
  const ids = new Set(items.map((i) => i.id));
  const shown = generateOutfitSuggestions(items);

  it('changes nothing when she saves an idea', () => {
    expect(keepIdeas(shown, () => generateOutfitSuggestions(items, { seedOffset: 1 }), [], ids)).toBe(shown);
  });

  it('swaps only the skipped idea, in its place', () => {
    const fresh = generateOutfitSuggestions(items, { seedOffset: 1 });
    const next = keepIdeas(shown, () => fresh, [shown[2].key], ids);
    expect(next).toHaveLength(6);
    expect(next.map((s) => s.key).filter((_, i) => i !== 2)).toEqual(shown.map((s) => s.key).filter((_, i) => i !== 2));
    expect(fresh).toContain(next[2]);
    expect(keepIdeas(next, () => shown, [shown[2].key], ids)).toBe(next);
  });
});

describe('an occasion with no whole outfit', () => {
  it('uses the rest of the closet instead of giving no ideas', () => {
    const tees = ['Black', 'White', 'Gray'].map((c) => makeItem({ colors: [c], occasions: ['work'] }));
    const jeans = makeItem({ category: 'bottoms', subcategory: 'Jeans', colors: ['Blue'], occasions: ['casual'] });
    expect(generateOutfitSuggestions([...tees, jeans], { occasion: 'work' }).length).toBeGreaterThan(0);
  });
});
