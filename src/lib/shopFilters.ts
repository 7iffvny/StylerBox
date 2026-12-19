import type { Category, OnlineProductResult } from '../types';

/**
 * Filters for clothes search results, ported from TV Box's searchFilters:
 * facets are built from the unfiltered results so chips stay put while filtering,
 * each option shows a live count, and selections that no longer exist are pruned.
 */

export type PriceBand = 'under50' | '50to100' | '100to200' | 'over200';

export const PRICE_BANDS: Array<{ id: PriceBand; label: string }> = [
  { id: 'under50', label: 'Under $50' },
  { id: '50to100', label: '$50–$100' },
  { id: '100to200', label: '$100–$200' },
  { id: 'over200', label: '$200+' },
];

export interface ShopFilters {
  categories: Set<Category>;
  prices: Set<PriceBand>;
}

export function emptyShopFilters(): ShopFilters {
  return { categories: new Set(), prices: new Set() };
}

/** Counts active facets (category, price), not how many chips are picked inside each. */
export function countActiveShopFilters(filters: ShopFilters): number {
  return (filters.categories.size > 0 ? 1 : 0) + (filters.prices.size > 0 ? 1 : 0);
}

export function isShopFiltersActive(filters: ShopFilters): boolean {
  return countActiveShopFilters(filters) > 0;
}

export function priceBand(price: number | undefined): PriceBand | undefined {
  if (typeof price !== 'number') return undefined;
  if (price < 50) return 'under50';
  if (price < 100) return '50to100';
  if (price < 200) return '100to200';
  return 'over200';
}

export interface ShopFilterFacets {
  categories: Category[];
  prices: PriceBand[];
}

export function buildShopFilterFacets(
  products: OnlineProductResult[],
  categoryOrder: Category[]
): ShopFilterFacets {
  const categories = new Set<Category>();
  const prices = new Set<PriceBand>();
  for (const p of products) {
    if (p.category) categories.add(p.category);
    const band = priceBand(p.price);
    if (band) prices.add(band);
  }
  return {
    categories: categoryOrder.filter((c) => categories.has(c)),
    prices: PRICE_BANDS.map((b) => b.id).filter((b) => prices.has(b)),
  };
}

function matchesCategory(p: OnlineProductResult, filters: ShopFilters): boolean {
  return filters.categories.size === 0 || (p.category !== undefined && filters.categories.has(p.category));
}

function matchesPrice(p: OnlineProductResult, filters: ShopFilters): boolean {
  if (filters.prices.size === 0) return true;
  const band = priceBand(p.price);
  return band !== undefined && filters.prices.has(band);
}

export function filterProducts(products: OnlineProductResult[], filters: ShopFilters): OnlineProductResult[] {
  if (!isShopFiltersActive(filters)) return products;
  return products.filter((p) => matchesCategory(p, filters) && matchesPrice(p, filters));
}

export interface ShopFilterCounts {
  categories: Map<Category, number>;
  prices: Map<PriceBand, number>;
}

/**
 * Live per-option counts. Each option's count respects the OTHER facet's selection but not
 * its own facet's, so picking "Tops" never changes the number shown on "Shoes".
 * Every facet option gets an explicit 0 so a non-matching chip can be dimmed, not hidden.
 */
export function countShopFilterOptions(
  products: OnlineProductResult[],
  filters: ShopFilters,
  facets: ShopFilterFacets
): ShopFilterCounts {
  const categories = new Map<Category, number>(facets.categories.map((c) => [c, 0]));
  const prices = new Map<PriceBand, number>(facets.prices.map((b) => [b, 0]));
  for (const p of products) {
    if (matchesPrice(p, filters) && p.category && categories.has(p.category)) {
      categories.set(p.category, (categories.get(p.category) ?? 0) + 1);
    }
    const band = priceBand(p.price);
    if (matchesCategory(p, filters) && band && prices.has(band)) {
      prices.set(band, (prices.get(band) ?? 0) + 1);
    }
  }
  return { categories, prices };
}

/** Drops selections that are no longer offered, e.g. after a new search. Returns the same object when nothing changed. */
export function pruneShopFilters(filters: ShopFilters, facets: ShopFilterFacets): ShopFilters {
  const categories = new Set(Array.from(filters.categories).filter((c) => facets.categories.includes(c)));
  const prices = new Set(Array.from(filters.prices).filter((b) => facets.prices.includes(b)));
  if (categories.size === filters.categories.size && prices.size === filters.prices.size) return filters;
  return { categories, prices };
}

export function toggleInSet<T>(set: Set<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}
