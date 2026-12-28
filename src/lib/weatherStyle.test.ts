import { describe, expect, it } from 'vitest';
import { makeDay, makeItem } from '../test/factories';
import {
  generateWeatherOutfits,
  isRainy,
  itemFitsWeather,
  needsLayer,
  tempBand,
} from './weatherStyle';
import { EMPTY_PROFILE } from './styleProfile';
import type { DayWeather, WardrobeItem } from '../types';

const hot = makeDay({ tempMax: 33, tempMin: 24, feelsMax: 35, feelsMin: 25 });
const cold = makeDay({ tempMax: 6, tempMin: -1, feelsMax: 5, feelsMin: -2 });
const rainyMild = makeDay({ tempMax: 17, tempMin: 11, feelsMax: 17, feelsMin: 11, rainChance: 80, precipMm: 6, code: 63 });
const snow = makeDay({ tempMax: 0, tempMin: -6, feelsMax: -3, feelsMin: -9, code: 73, rainChance: 90 });

function wardrobe(): Record<string, WardrobeItem> {
  return {
    tee: makeItem({ name: 'White Tee', category: 'tops', subcategory: 'T-Shirt', colors: ['White'] }),
    tank: makeItem({ name: 'Ribbed Tank', category: 'tops', subcategory: 'Tank Top', seasons: ['spring', 'summer'] }),
    sweater: makeItem({ name: 'Cream Wool Sweater', category: 'tops', subcategory: 'Sweater', seasons: ['fall', 'winter'], colors: ['Cream'] }),
    jeans: makeItem({ name: 'Straight Jeans', category: 'bottoms', subcategory: 'Jeans', colors: ['Denim'], pattern: 'denim' }),
    shorts: makeItem({ name: 'Linen Shorts', category: 'bottoms', subcategory: 'Shorts', seasons: ['spring', 'summer'], colors: ['Beige'] }),
    sneakers: makeItem({ name: 'White Sneakers', category: 'shoes', subcategory: 'Sneakers', colors: ['White'] }),
    sandals: makeItem({ name: 'Leather Sandals', category: 'shoes', subcategory: 'Sandals', seasons: ['spring', 'summer'], colors: ['Tan'] }),
    boots: makeItem({ name: 'Chelsea Boots', category: 'shoes', subcategory: 'Boots', seasons: ['fall', 'winter'], colors: ['Black'] }),
    puffer: makeItem({ name: 'Black Puffer', category: 'outerwear', subcategory: 'Puffer', seasons: ['fall', 'winter'], colors: ['Black'] }),
    trench: makeItem({ name: 'Trench Coat', category: 'outerwear', subcategory: 'Trench Coat', seasons: ['spring', 'fall'], colors: ['Beige'] }),
  };
}

const ids = (items: WardrobeItem[]) => items.map((i) => i.name);

describe('reading the day', () => {
  it('sorts days into temperature bands by how they feel', () => {
    expect(tempBand(hot)).toBe('hot');
    expect(tempBand(cold)).toBe('cold');
    expect(tempBand(rainyMild)).toBe('mild');
    expect(tempBand(snow)).toBe('freezing');
  });

  it('wants a layer when it is cold or wet, not when it is hot', () => {
    expect(needsLayer(cold)).toBe(true);
    expect(needsLayer(rainyMild)).toBe(true);
    expect(needsLayer(hot)).toBe(false);
    expect(isRainy(rainyMild)).toBe(true);
  });
});

describe('itemFitsWeather', () => {
  const w = wardrobe();

  it('keeps shorts, tanks and sandals out of the cold', () => {
    for (const piece of [w.shorts, w.tank, w.sandals]) expect(itemFitsWeather(piece, cold)).toBe(false);
    expect(itemFitsWeather(w.sweater, cold)).toBe(true);
  });

  it('keeps puffers, boots and wool out of the heat', () => {
    for (const piece of [w.puffer, w.boots, w.sweater]) expect(itemFitsWeather(piece, hot)).toBe(false);
    expect(itemFitsWeather(w.tee, hot)).toBe(true);
  });

  it('keeps sandals home in the rain', () => {
    const warmRain: DayWeather = makeDay({ tempMax: 26, tempMin: 20, feelsMax: 27, feelsMin: 20, rainChance: 90 });
    expect(itemFitsWeather(w.sandals, warmRain)).toBe(false);
  });

  it('saves the puffer for real cold, not a cool day', () => {
    const cool = makeDay({ tempMax: 16, tempMin: 9, feelsMax: 15, feelsMin: 7 });
    expect(tempBand(cool)).toBe('cool');
    expect(itemFitsWeather(w.puffer, cool)).toBe(false);
    expect(itemFitsWeather(w.trench, cool)).toBe(true);
    expect(itemFitsWeather(w.puffer, cold)).toBe(true);
  });

  it('trusts all-season pieces everywhere', () => {
    expect(itemFitsWeather(w.jeans, hot)).toBe(true);
    expect(itemFitsWeather(w.jeans, snow)).toBe(true);
  });
});

describe('generateWeatherOutfits', () => {
  it('dresses for a hot day with no jacket and nothing heavy', () => {
    const outfits = generateWeatherOutfits(Object.values(wardrobe()), hot);
    expect(outfits.length).toBeGreaterThan(0);
    for (const o of outfits) {
      expect(o.items.some((i) => i.category === 'outerwear')).toBe(false);
      expect(ids(o.items)).not.toContain('Cream Wool Sweater');
      expect(ids(o.items)).not.toContain('Chelsea Boots');
    }
    expect(outfits[0].weatherNote).toContain('Light and breezy');
  });

  it('adds a coat on a cold day and skips summer pieces', () => {
    const outfits = generateWeatherOutfits(Object.values(wardrobe()), cold);
    expect(outfits.length).toBeGreaterThan(0);
    for (const o of outfits) {
      expect(o.items.some((i) => i.category === 'outerwear')).toBe(true);
      expect(ids(o.items)).not.toContain('Linen Shorts');
      expect(ids(o.items)).not.toContain('Leather Sandals');
    }
  });

  it('picks rain-ready pieces on a wet day', () => {
    const outfits = generateWeatherOutfits(Object.values(wardrobe()), rainyMild);
    const best = outfits[0];
    expect(best.items.some((i) => i.category === 'outerwear')).toBe(true);
    expect(best.weatherNote).toMatch(/Rain-ready/);
  });

  it('shares one jacket out on a cold day, and says to wear it over the rest', () => {
    const tees = ['White', 'Gray', 'Black', 'Navy', 'Brown', 'Red'].map((c) => makeItem({ name: `${c} Tee`, colors: [c] }));
    const pants = ['Black', 'Gray', 'Navy', 'Brown', 'Tan', 'Cream'].map((c) => makeItem({ name: `${c} Pants`, category: 'bottoms', subcategory: 'Trousers', colors: [c] }));
    const jacket = makeItem({ name: 'Utility Jacket', category: 'outerwear', subcategory: 'Jacket', colors: ['Olive'], seasons: ['spring', 'fall'] });
    const outfits = generateWeatherOutfits([...tees, ...pants, jacket], cold);
    const [on, off] = [true, false].map((has) => outfits.filter((o) => o.items.includes(jacket) === has));
    expect(on).toHaveLength(2);
    expect(off).toHaveLength(4);
    for (const o of off) expect(o.weatherNote).toContain('wear your olive jacket over it');
    // Packing wants the opposite: one jacket for the whole trip.
    expect(generateWeatherOutfits([...tees, ...pants, jacket], cold, { reuse: true }).every((o) => o.items.includes(jacket))).toBe(true);
  });

  it('says to add a jacket when the wardrobe has none for a cold day', () => {
    const w = wardrobe();
    const outfits = generateWeatherOutfits([w.sweater, w.jeans, w.boots], cold);
    expect(outfits[0].weatherNote).toContain('add a jacket');
  });

  it('returns nothing when no top and bottom suit the day', () => {
    const w = wardrobe();
    expect(generateWeatherOutfits([w.tank, w.shorts, w.sandals], cold)).toEqual([]);
  });

  it('keeps outfits that include the anchor piece', () => {
    const w = wardrobe();
    const outfits = generateWeatherOutfits(Object.values(w), rainyMild, { anchorItemId: w.jeans.id });
    expect(outfits.length).toBeGreaterThan(0);
    expect(outfits.every((o) => o.items.some((i) => i.id === w.jeans.id))).toBe(true);
  });

  it('respects skipped outfits from the style board', () => {
    const w = wardrobe();
    const first = generateWeatherOutfits(Object.values(w), hot)[0];
    const again = generateWeatherOutfits(Object.values(w), hot, {
      profile: { ...EMPTY_PROFILE, skippedKeys: [first.key] },
    });
    expect(again.map((o) => o.key)).not.toContain(first.key);
  });
});
