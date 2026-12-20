import { describe, expect, it } from 'vitest';
import { boughtAt, computeClosetStats, costPerWear } from './closetStats';
import { makeItem } from '../test/factories';

const now = new Date(2026, 11, 15, 12);
const daysAgo = (n: number) => new Date(now.getTime() - n * 86400000).toISOString();

describe('costPerWear', () => {
  it('divides the price by wears, counting the full price before the first wear', () => {
    expect(costPerWear(makeItem({ price: 60, wearCount: 3 }))).toBe(20);
    expect(costPerWear(makeItem({ price: 60, wearCount: 0 }))).toBe(60);
    expect(costPerWear(makeItem({ wearCount: 4 }))).toBeUndefined();
    expect(costPerWear(makeItem({ price: 0, wearCount: 4 }))).toBeUndefined();
  });
});

describe('computeClosetStats', () => {
  const tee = makeItem({ name: 'Tee', price: 20, wearCount: 10, lastWornAt: daysAgo(2), colors: ['White'], createdAt: daysAgo(40) });
  const jeans = makeItem({ name: 'Jeans', category: 'bottoms', price: 90, wearCount: 3, lastWornAt: daysAgo(120), colors: ['Denim'], pattern: 'denim', brand: 'Levi’s', createdAt: daysAgo(70) });
  const coat = makeItem({ name: 'Coat', category: 'outerwear', price: 300, wearCount: 0, colors: ['Black'], brand: 'Levi’s', createdAt: daysAgo(500) });
  const scarf = makeItem({ name: 'Scarf', category: 'accessories', wearCount: 0, colors: ['Rust'], primaryHex: '#AA4422', pattern: 'polka-dot', createdAt: daysAgo(5) });
  const dress = makeItem({ name: 'Dress', category: 'dresses', price: 50, wearCount: 1, lastWornAt: daysAgo(10), colors: ['White'], createdAt: daysAgo(10) });
  const stats = computeClosetStats([tee, jeans, coat, scarf, dress], now);

  it('adds up pieces, wears and spend', () => {
    expect(stats.pieces).toBe(5);
    expect(stats.totalWears).toBe(14);
    expect(stats.totalSpend).toBe(460);
    expect(stats.pricedPieces).toBe(4);
    expect(stats.averagePrice).toBe(115);
    expect(stats.averageCostPerWear).toBeCloseTo(460 / 14);
  });

  it('ranks most, least and never worn pieces', () => {
    expect(stats.mostWorn.map((i) => i.name)).toEqual(['Tee', 'Jeans', 'Dress']);
    expect(stats.leastWorn.map((i) => i.name)).toEqual(['Dress', 'Jeans', 'Tee']);
    expect(stats.neverWorn.map((i) => i.name)).toEqual(['Coat', 'Scarf']);
    expect(stats.dusty.map((i) => i.name)).toEqual(['Jeans']);
    expect(stats.activeShare).toBeCloseTo(2 / 5);
  });

  it('ranks value per wear', () => {
    expect(stats.bestValue.map((i) => i.name)).toEqual(['Tee', 'Jeans', 'Dress']);
    expect(stats.worstValue[0].name).toBe('Coat');
  });

  it('breaks the closet down by color, category, pattern and brand', () => {
    expect(stats.colors[0]).toMatchObject({ key: 'White', count: 2, share: 0.4 });
    expect(stats.colors.find((c) => c.key === 'Rust')?.hex).toBeTruthy();
    expect(stats.categories.map((c) => c.key)).toEqual(['tops', 'bottoms', 'outerwear', 'dresses', 'accessories']);
    expect(stats.categories.find((c) => c.key === 'outerwear')?.value).toBe(300);
    expect(stats.patterns.find((p) => p.key === 'polka-dot')?.label).toBe('Polka dot');
    expect(stats.brands).toEqual([expect.objectContaining({ key: 'Levi’s', count: 2, value: 390 })]);
  });

  it('spreads spend over the last 12 months by when pieces were added', () => {
    expect(stats.spendByMonth).toHaveLength(12);
    expect(stats.spendByMonth[11].key).toBe('2026-12');
    expect(stats.spendByMonth.reduce((s, m) => s + m.value, 0)).toBe(160); // coat is older than a year
  });

  it('uses the purchase date over the day a piece was added', () => {
    const now = new Date(2026, 11, 20);
    const bought = makeItem({ price: 35, createdAt: '2026-12-19T20:00:00Z', purchasedAt: '2026-03-01' });
    const months = computeClosetStats([bought], now).spendByMonth;
    expect(months.find((m) => m.key === '2026-03')?.value).toBe(35);
    expect(months.find((m) => m.key === '2026-12')?.value).toBe(0);
    // Too old for the 12-month chart even though it was added this month.
    const old = makeItem({ price: 35, createdAt: '2026-12-19T20:00:00Z', purchasedAt: '2024-12-04' });
    expect(computeClosetStats([old], now).spendByMonth.reduce((s, m) => s + m.value, 0)).toBe(0);
  });

  it('reads a purchase date as a local day', () => {
    const d = boughtAt({ purchasedAt: '2026-12-01', createdAt: '2026-12-19T00:00:00Z' });
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 11, 1]);
    expect(boughtAt({ purchasedAt: 'soon', createdAt: '2026-05-02T12:00:00Z' }).getUTCMonth()).toBe(4);
  });

  it('handles an empty closet', () => {
    const empty = computeClosetStats([], now);
    expect(empty.pieces).toBe(0);
    expect(empty.averageCostPerWear).toBeUndefined();
    expect(empty.activeShare).toBe(0);
    expect(empty.colors).toEqual([]);
  });
});
