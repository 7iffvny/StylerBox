import type { Category, Pattern, WardrobeItem } from '../types';
import { CATEGORIES, CATEGORY_LABEL, NAMED_COLORS, PATTERN_LABEL } from './constants';

/** A piece's cost for each time it has been worn; the full price until its first wear. */
export function costPerWear(item: WardrobeItem): number | undefined {
  if (typeof item.price !== 'number' || item.price <= 0) return undefined;
  return item.price / Math.max(1, item.wearCount);
}

export interface Share<K extends string = string> {
  key: K;
  label: string;
  count: number;
  /** 0..1 of all pieces. */
  share: number;
  /** Sum of the prices of these pieces. */
  value: number;
  hex?: string;
}

export interface MonthSpend {
  /** YYYY-MM */
  key: string;
  label: string;
  value: number;
  count: number;
}

export interface YearSpend {
  year: number;
  value: number;
  count: number;
  /** January to December. */
  months: MonthSpend[];
}

export interface ClosetStats {
  pieces: number;
  totalWears: number;
  /** Sum of every price entered. */
  totalSpend: number;
  pricedPieces: number;
  averagePrice?: number;
  mostWorn: WardrobeItem[];
  /** Worn at least once, fewest wears first. */
  leastWorn: WardrobeItem[];
  /** Never worn, the ones that have waited longest first. */
  neverWorn: WardrobeItem[];
  /** Worn before, but not in the last 90 days, longest ago first. */
  dusty: WardrobeItem[];
  /** Priced and worn, cheapest per wear first. */
  bestValue: WardrobeItem[];
  /** Priced, dearest per wear first. */
  worstValue: WardrobeItem[];
  colors: Share[];
  categories: Share<Category>[];
  patterns: Share<Pattern>[];
  brands: Share[];
  /**
   * Spend by the month pieces were bought (or added), one entry per calendar year from the
   * oldest priced piece's year to this year, oldest first. Years with nothing bought are
   * kept, so stepping back goes one year at a time.
   */
  spendByYear: YearSpend[];
  /** Share of pieces worn at least once in the last 90 days. */
  activeShare: number;
}

const DAY = 24 * 60 * 60 * 1000;
const DUSTY_DAYS = 90;
const LIST_SIZE = 5;

function tally<K extends string>(
  items: WardrobeItem[],
  keyOf: (item: WardrobeItem) => K | undefined,
  labelOf: (key: K) => string,
  hexOf?: (key: K) => string | undefined
): Share<K>[] {
  const map = new Map<K, { count: number; value: number }>();
  for (const item of items) {
    const key = keyOf(item);
    if (!key) continue;
    const entry = map.get(key) || { count: 0, value: 0 };
    entry.count++;
    entry.value += item.price || 0;
    map.set(key, entry);
  }
  return [...map.entries()]
    .map(([key, { count, value }]) => ({
      key,
      label: labelOf(key),
      count,
      share: items.length ? count / items.length : 0,
      value,
      hex: hexOf?.(key),
    }))
    .sort((a, b) => b.count - a.count || b.value - a.value || a.label.localeCompare(b.label));
}

/**
 * When the piece was bought: the purchase date when it has one (read as a local day, so
 * Dec 1 stays in December everywhere), otherwise the day it was added.
 */
export function boughtAt(item: Pick<WardrobeItem, 'purchasedAt' | 'createdAt'>): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(item.purchasedAt ?? '');
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(time(item.createdAt));
}

function time(iso?: string): number {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? 0 : t;
}

export function computeClosetStats(items: WardrobeItem[], now: Date = new Date()): ClosetStats {
  const nowMs = now.getTime();
  const priced = items.filter((i) => typeof i.price === 'number' && i.price > 0);
  const totalSpend = priced.reduce((sum, i) => sum + (i.price || 0), 0);
  const worn = items.filter((i) => i.wearCount > 0);

  const byWearsDesc = [...worn].sort(
    (a, b) => b.wearCount - a.wearCount || time(b.lastWornAt) - time(a.lastWornAt)
  );
  const byWearsAsc = [...worn].sort(
    (a, b) => a.wearCount - b.wearCount || time(a.lastWornAt) - time(b.lastWornAt)
  );
  const neverWorn = items
    .filter((i) => i.wearCount === 0)
    .sort((a, b) => time(a.createdAt) - time(b.createdAt));
  const dusty = worn
    .filter((i) => i.lastWornAt && nowMs - time(i.lastWornAt) > DUSTY_DAYS * DAY)
    .sort((a, b) => time(a.lastWornAt) - time(b.lastWornAt));
  const recent = worn.filter((i) => i.lastWornAt && nowMs - time(i.lastWornAt) <= DUSTY_DAYS * DAY);

  const cpw = (i: WardrobeItem) => costPerWear(i) ?? 0;
  const bestValue = priced.filter((i) => i.wearCount > 0).sort((a, b) => cpw(a) - cpw(b));
  const worstValue = [...priced].sort((a, b) => cpw(b) - cpw(a));

  const colorHex = new Map(NAMED_COLORS.map((c) => [c.name, c.hex]));
  const colors = tally(
    items,
    (i) => i.colors[0],
    (k) => k,
    (k) => colorHex.get(k)
  );
  // Fill the hex for colours outside the named list from the piece itself.
  for (const share of colors) {
    if (!share.hex) share.hex = items.find((i) => i.colors[0] === share.key)?.primaryHex;
  }

  const categoryOrder = CATEGORIES.map((c) => c.id);
  const categories = tally(items, (i) => i.category, (k) => CATEGORY_LABEL[k] ?? k).sort(
    (a, b) => b.count - a.count || categoryOrder.indexOf(a.key) - categoryOrder.indexOf(b.key)
  );
  const patterns = tally(items, (i) => i.pattern, (k) => PATTERN_LABEL[k] ?? k);
  const brands = tally(
    items,
    (i) => i.brand?.trim() || undefined,
    (k) => k
  ).slice(0, LIST_SIZE);

  const thisYear = now.getFullYear();
  const firstYear = Math.min(thisYear, ...priced.map((i) => boughtAt(i).getFullYear()));
  const spendByYear: YearSpend[] = [];
  for (let year = firstYear; year <= thisYear; year++) {
    const months = Array.from({ length: 12 }, (_, m): MonthSpend => ({
      key: `${year}-${String(m + 1).padStart(2, '0')}`,
      label: new Date(year, m, 1).toLocaleDateString(undefined, { month: 'short' }),
      value: 0,
      count: 0,
    }));
    spendByYear.push({ year, value: 0, count: 0, months });
  }
  for (const item of priced) {
    const d = boughtAt(item);
    const entry = spendByYear[d.getFullYear() - firstYear];
    if (!entry) continue; // bought "in the future": a typo in the date
    const month = entry.months[d.getMonth()];
    month.value += item.price || 0;
    month.count++;
    entry.value += item.price || 0;
    entry.count++;
  }

  return {
    pieces: items.length,
    totalWears: items.reduce((sum, i) => sum + i.wearCount, 0),
    totalSpend,
    pricedPieces: priced.length,
    averagePrice: priced.length ? totalSpend / priced.length : undefined,
    mostWorn: byWearsDesc.slice(0, LIST_SIZE),
    leastWorn: byWearsAsc.slice(0, LIST_SIZE),
    neverWorn,
    dusty: dusty.slice(0, LIST_SIZE),
    bestValue: bestValue.slice(0, LIST_SIZE),
    worstValue: worstValue.slice(0, LIST_SIZE),
    colors,
    categories,
    patterns,
    brands,
    spendByYear,
    activeShare: items.length ? recent.length / items.length : 0,
  };
}
