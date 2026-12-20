import { describe, expect, it } from 'vitest';
import { makeDay, makeItem } from '../test/factories';
import { outfitCount, packingTips, planPacking, tripFromPlan } from './packing';
import { addDays } from './weather';
import type { WardrobeItem } from '../types';

function closet(): WardrobeItem[] {
  const tops = ['White', 'Black', 'Navy', 'Cream', 'Gray', 'Olive'].map((c) =>
    makeItem({ name: `${c} Tee`, category: 'tops', subcategory: 'T-Shirt', colors: [c] })
  );
  const bottoms = ['Denim', 'Black', 'Beige'].map((c) =>
    makeItem({ name: `${c} Trousers`, category: 'bottoms', subcategory: 'Trousers', colors: [c] })
  );
  const shoes = ['White', 'Black', 'Tan', 'Gray'].map((c) =>
    makeItem({ name: `${c} Sneakers`, category: 'shoes', subcategory: 'Sneakers', colors: [c] })
  );
  const jacket = makeItem({ name: 'Trench Coat', category: 'outerwear', subcategory: 'Trench Coat', seasons: ['spring', 'fall'], colors: ['Beige'] });
  const puffer = makeItem({ name: 'Puffer', category: 'outerwear', subcategory: 'Puffer', seasons: ['fall', 'winter'], colors: ['Black'] });
  return [...tops, ...bottoms, ...shoes, jacket, puffer];
}

function week(start: string, n: number, overrides = {}) {
  return Array.from({ length: n }, (_, i) => makeDay({ date: addDays(start, i), ...overrides }));
}

describe('planPacking', () => {
  it('gives every day an outfit and packs fewer pieces than it plans outfits', () => {
    const days = week('2027-03-01', 6);
    const plan = planPacking(closet(), days);
    expect(plan.days).toHaveLength(6);
    expect(plan.days.every((d) => d.outfit)).toBe(true);

    const outfitKeys = new Set(plan.days.map((d) => d.outfit!.key));
    expect(outfitKeys.size).toBeGreaterThanOrEqual(5);

    // Mix and match: bottoms and shoes get re-worn, so not every closet piece comes along.
    const shoes = plan.items.filter((i) => i.category === 'shoes');
    const bottoms = plan.items.filter((i) => i.category === 'bottoms');
    expect(shoes.length).toBeLessThanOrEqual(2);
    expect(bottoms.length).toBeLessThanOrEqual(3);
    expect(plan.items.length).toBeLessThan(closet().length);
  });

  it("doesn't put the same top on two days in a row", () => {
    const plan = planPacking(closet(), week('2027-03-01', 5));
    for (let i = 1; i < plan.days.length; i++) {
      const top = (d: (typeof plan.days)[number]) => d.outfit!.items.find((x) => x.category === 'tops')!.id;
      expect(top(plan.days[i])).not.toBe(top(plan.days[i - 1]));
    }
  });

  it('packs a warm coat for a cold trip and no coat for a hot one', () => {
    const cold = planPacking(closet(), week('2027-01-10', 3, { tempMax: 2, tempMin: -4, feelsMax: 0, feelsMin: -7 }));
    expect(cold.items.map((i) => i.name)).toContain('Puffer');

    const hot = planPacking(closet(), week('2027-07-10', 3, { tempMax: 33, tempMin: 24, feelsMax: 34, feelsMin: 24 }));
    expect(hot.items.some((i) => i.category === 'outerwear')).toBe(false);
  });

  it('sorts the list with layers first and extras last', () => {
    const plan = planPacking(closet(), week('2027-01-10', 3, { tempMax: 6, tempMin: 0, feelsMax: 4, feelsMin: -2 }));
    const cats = plan.items.map((i) => i.category);
    expect(cats[0]).toBe('outerwear');
    expect(cats.indexOf('shoes')).toBeGreaterThan(cats.lastIndexOf('tops'));
  });

  it('leaves a day empty when nothing suits it', () => {
    const summerOnly = [
      makeItem({ name: 'Tank', category: 'tops', subcategory: 'Tank Top' }),
      makeItem({ name: 'Shorts', category: 'bottoms', subcategory: 'Shorts' }),
    ];
    const plan = planPacking(summerOnly, week('2027-01-10', 2, { tempMax: 0, tempMin: -5, feelsMax: -2, feelsMin: -8 }));
    expect(plan.days.every((d) => d.outfit === null)).toBe(true);
    expect(plan.items).toEqual([]);
    expect(plan.tips.some((t) => t.includes("Nothing in your wardrobe suits 2 days"))).toBe(true);
  });
});

describe('packingTips', () => {
  it('mentions rain, wide swings and typical weather', () => {
    const days = [
      makeDay({ date: '2027-04-01', rainChance: 80, tempMax: 22, tempMin: 6 }),
      makeDay({ date: '2027-04-02', typical: true }),
    ];
    const tips = packingTips(days, [], 'C');
    expect(tips.join(' ')).toMatch(/umbrella/);
    expect(tips.join(' ')).toMatch(/6° to 22°/);
    expect(tips.join(' ')).toMatch(/last year's weather/);
  });
});

describe('tripFromPlan', () => {
  it('keeps ticks only for pieces still on the list', () => {
    const items = closet();
    const plan = planPacking(items, week('2027-03-01', 3));
    const kept = plan.items[0].id;
    const trip = tripFromPlan(
      plan,
      {
        id: 'trip_1',
        destination: 'Lisbon',
        latitude: 38.7,
        longitude: -9.1,
        startDate: '2027-03-01',
        endDate: '2027-03-03',
        occasion: 'all',
        createdAt: '2027-02-01T00:00:00.000Z',
      },
      [kept, 'item_gone']
    );
    expect(trip.packedIds).toEqual([kept]);
    expect(trip.days).toHaveLength(3);
    expect(trip.days[0].itemIds.length).toBeGreaterThan(1);
    expect(outfitCount(trip)).toBe(3);
  });
});
