import type { WardrobeItem } from '../types';

/** Tidy a brand for display: trim and collapse runs of spaces. */
export function cleanBrand(brand: string | undefined): string {
  return (brand ?? '').replace(/\s+/g, ' ').trim();
}

/** Key used to match brands: "Uniqlo", " UNIQLO " and "uniqlo" are one brand. */
export function brandKey(brand: string | undefined): string {
  return cleanBrand(brand).toLocaleLowerCase();
}

export interface BrandOption {
  key: string;
  label: string;
  count: number;
}

/**
 * The brands found in the wardrobe, with how many pieces each has.
 * The label is the spelling used most often (ties go to the first seen).
 * Sorted A–Z.
 */
export function brandOptions(items: WardrobeItem[]): BrandOption[] {
  const groups = new Map<string, { count: number; spellings: Map<string, number> }>();
  for (const item of items) {
    const label = cleanBrand(item.brand);
    if (!label) continue;
    const key = label.toLocaleLowerCase();
    let group = groups.get(key);
    if (!group) {
      group = { count: 0, spellings: new Map() };
      groups.set(key, group);
    }
    group.count += 1;
    group.spellings.set(label, (group.spellings.get(label) ?? 0) + 1);
  }
  const options: BrandOption[] = [];
  for (const [key, { count, spellings }] of groups) {
    let label = '';
    let best = 0;
    for (const [spelling, n] of spellings) {
      if (n > best) {
        label = spelling;
        best = n;
      }
    }
    options.push({ key, label, count });
  }
  return options.sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
}

/** Count of pieces with no brand filled in. */
export function unbrandedCount(items: WardrobeItem[]): number {
  return items.filter((i) => !brandKey(i.brand)).length;
}

/** Special filter value for pieces with no brand. */
export const NO_BRAND = '__none__';

/** Does this item match the brand filter ('all', NO_BRAND or a brand key)? */
export function matchesBrand(item: WardrobeItem, filter: string): boolean {
  if (filter === 'all') return true;
  const key = brandKey(item.brand);
  if (filter === NO_BRAND) return key === '';
  return key === filter;
}

const BRAND_FILTER_KEY = 'stylerbox_wardrobe_brand';

/** The brand filter picked earlier in this browsing session. */
export function loadBrandFilter(): string {
  try {
    return sessionStorage.getItem(BRAND_FILTER_KEY) || 'all';
  } catch {
    return 'all';
  }
}

export function saveBrandFilter(filter: string): void {
  try {
    if (filter === 'all') sessionStorage.removeItem(BRAND_FILTER_KEY);
    else sessionStorage.setItem(BRAND_FILTER_KEY, filter);
  } catch {
    // Storage blocked (private mode): the filter just won't be remembered.
  }
}
