import { describe, expect, it } from 'vitest';
import {
  buildShopFilterFacets,
  countActiveShopFilters,
  countShopFilterOptions,
  emptyShopFilters,
  filterProducts,
  priceBand,
  pruneShopFilters,
  toggleInSet,
} from './shopFilters';
import type { ShopFilters } from './shopFilters';
import type { Category, OnlineProductResult } from '../types';

const ORDER: Category[] = ['tops', 'bottoms', 'outerwear', 'dresses', 'shoes', 'accessories'];

function p(id: string, category: Category, price?: number): OnlineProductResult {
  return { id, title: id, source: 'Kith', category, price };
}

const products = [p('tee', 'tops', 30), p('shirt', 'tops', 120), p('jeans', 'bottoms', 80), p('boots', 'shoes', 250), p('cap', 'accessories')];

function filters(categories: Category[] = [], prices: ShopFilters['prices'] extends Set<infer T> ? T[] : never = []): ShopFilters {
  return { categories: new Set(categories), prices: new Set(prices) };
}

describe('priceBand', () => {
  it('buckets prices at the band edges', () => {
    expect(priceBand(49)).toBe('under50');
    expect(priceBand(50)).toBe('50to100');
    expect(priceBand(199)).toBe('100to200');
    expect(priceBand(200)).toBe('over200');
    expect(priceBand(undefined)).toBeUndefined();
  });
});

describe('buildShopFilterFacets', () => {
  it('lists only categories and price bands that appear, in display order', () => {
    expect(buildShopFilterFacets(products, ORDER)).toEqual({
      categories: ['tops', 'bottoms', 'shoes', 'accessories'],
      prices: ['under50', '50to100', '100to200', 'over200'],
    });
  });
});

describe('filterProducts', () => {
  it('returns everything when no filter is on', () => {
    expect(filterProducts(products, emptyShopFilters())).toBe(products);
  });

  it('ORs within a facet and ANDs across facets', () => {
    expect(filterProducts(products, filters(['tops', 'shoes'])).map((x) => x.id)).toEqual(['tee', 'shirt', 'boots']);
    expect(filterProducts(products, filters(['tops'], ['under50'])).map((x) => x.id)).toEqual(['tee']);
  });

  it('leaves out unpriced items once a price band is picked', () => {
    expect(filterProducts(products, filters([], ['under50', '50to100'])).map((x) => x.id)).toEqual(['tee', 'jeans']);
  });
});

describe('countShopFilterOptions', () => {
  it('counts each facet against the other facet only, with explicit zeros', () => {
    const f = filters(['tops'], ['under50']);
    const counts = countShopFilterOptions(products, f, buildShopFilterFacets(products, ORDER));
    expect(Object.fromEntries(counts.categories)).toEqual({ tops: 1, bottoms: 0, shoes: 0, accessories: 0 });
    expect(Object.fromEntries(counts.prices)).toEqual({ under50: 1, '50to100': 0, '100to200': 1, over200: 0 });
  });
});

describe('pruneShopFilters', () => {
  it('drops picks no longer offered', () => {
    const pruned = pruneShopFilters(filters(['tops', 'dresses'], ['over200']), { categories: ['tops'], prices: [] });
    expect(Array.from(pruned.categories)).toEqual(['tops']);
    expect(pruned.prices.size).toBe(0);
  });

  it('returns the same object when nothing changed, so React skips a re-render', () => {
    const f = filters(['tops']);
    expect(pruneShopFilters(f, { categories: ['tops'], prices: [] })).toBe(f);
  });
});

describe('helpers', () => {
  it('counts active facets, not chips', () => {
    expect(countActiveShopFilters(filters(['tops', 'shoes'], ['under50']))).toBe(2);
  });

  it('toggles without mutating the original set', () => {
    const s = new Set(['a']);
    expect(Array.from(toggleInSet(s, 'b'))).toEqual(['a', 'b']);
    expect(Array.from(toggleInSet(s, 'a'))).toEqual([]);
    expect(Array.from(s)).toEqual(['a']);
  });
});
