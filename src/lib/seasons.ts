import type { Category, Season, WardrobeItem } from '../types';

export const ALL_SEASONS: Season[] = ['spring', 'summer', 'fall', 'winter'];

/** The old fixed default every item used to get. Items that still have exactly this were never really tagged. */
export const LEGACY_DEFAULT_SEASONS: Season[] = ['spring', 'fall'];

const WARM: Season[] = ['spring', 'summer'];
const COLD: Season[] = ['fall', 'winter'];
const MILD: Season[] = ['spring', 'fall'];
const COOL: Season[] = ['spring', 'fall', 'winter'];
const NOT_WINTER: Season[] = ['spring', 'summer', 'fall'];

/**
 * Ordered rules: the first one whose pattern matches the item's name, type or notes wins.
 * Garment shapes that only work in heat come first, then heavy fabrics and cold-weather pieces,
 * then light fabrics, then in-between layers.
 */
const RULES: Array<[RegExp, Season[]]> = [
  // Made for heat
  [/\b(shorts?|tank|tanks|cami|camisole|sleeveless|sandals?|slides?|flip[- ]?flops?|espadrilles?|swim\w*|bikini|sundress|sun ?hat|straw)\b/, WARM],
  // Made for cold
  [/\b(puffer|parka|peacoat|pea coat|overcoat|shearling|sherpa|fleece|beanie|gloves?|mittens?|earmuffs?|thermal|heattech|turtleneck|wool|merino|cashmere|alpaca|mohair|quilted|insulated)\b/, COLD],
  [/(?<!button[- ])\bdown\b/, COLD],
  [/\bboots?\b(?![- ]?cut)/, COLD],
  // Light fabrics
  [/\b(linen|seersucker|eyelet|mesh|airism|chambray|crochet)\b/, WARM],
  // In-between layers
  [/\b(trench|raincoat|rain jacket|windbreaker|anorak|shacket|denim jacket|jean jacket|leather jacket|bomber|blazer|light jacket)\b/, MILD],
  [/\b(coat|corduroy|cord|flannel|velvet|tweed|sweater|jumper|pullover|knitwear|chunky knit|cable knit)\b/, COLD],
  [/\b(cardigan|hoodie|sweatshirt|sweatpants|joggers|crewneck sweat|zip[- ]up|half[- ]zip|quarter[- ]zip)\b/, COOL],
  [/\b(jacket|vest|gilet)\b/, MILD],
  [/\b(polo|crop top|cropped tee|sunglasses|mini dress|mini skirt|romper)\b/, NOT_WINTER],
  [/\bscarf\b/, COLD],
];

const CATEGORY_FALLBACK: Record<Category, Season[]> = {
  tops: ALL_SEASONS,
  bottoms: ALL_SEASONS,
  outerwear: MILD,
  dresses: NOT_WINTER,
  shoes: ALL_SEASONS,
  accessories: ALL_SEASONS,
};

export interface SeasonGuessInput {
  category: Category;
  subcategory?: string;
  name?: string;
  notes?: string;
}

/** Guesses which seasons a piece is worn in from its name, type and fabric words. Free and on the device. */
export function guessSeasons({ category, subcategory = '', name = '', notes = '' }: SeasonGuessInput): Season[] {
  // Name first so "Linen Shirt" beats a generic subcategory; notes last.
  for (const text of [name, subcategory, notes]) {
    const lower = text.toLowerCase();
    if (!lower.trim()) continue;
    for (const [pattern, seasons] of RULES) {
      if (pattern.test(lower)) return [...seasons];
    }
  }
  return [...CATEGORY_FALLBACK[category]];
}

export function sameSeasons(a: Season[], b: Season[]): boolean {
  return a.length === b.length && a.every((s) => b.includes(s));
}

/** Puts seasons in calendar order and drops duplicates. */
export function sortSeasons(seasons: Season[]): Season[] {
  return ALL_SEASONS.filter((s) => seasons.includes(s));
}

/**
 * True when the item's seasons came from a guess and not from her or from AI,
 * so a re-guess is safe. Older items with no record count as guessed only if
 * they still have the old Spring + Fall default.
 */
export function canReguessSeasons(item: WardrobeItem): boolean {
  if (item.seasonsSource) return item.seasonsSource === 'auto';
  return sameSeasons(item.seasons, LEGACY_DEFAULT_SEASONS);
}

/** Items whose seasons a re-guess would actually change. */
export function itemsNeedingSeasonGuess(items: WardrobeItem[]): WardrobeItem[] {
  return items.filter((item) => canReguessSeasons(item) && !sameSeasons(item.seasons, guessSeasons(item)));
}

/** Re-guesses one item's seasons and marks them as guessed. */
export function withGuessedSeasons(item: WardrobeItem): WardrobeItem {
  return { ...item, seasons: guessSeasons(item), seasonsSource: 'auto' };
}

/**
 * Seasons for an outfit: those every piece can be worn in. If there are none,
 * those more than half the pieces share, or failing that all of them combined.
 */
export function outfitSeasons(items: Array<Pick<WardrobeItem, 'seasons'>>): Season[] {
  if (!items.length) return [...ALL_SEASONS];
  const counts = new Map<Season, number>();
  for (const it of items) for (const s of it.seasons) counts.set(s, (counts.get(s) || 0) + 1);
  const all = ALL_SEASONS.filter((s) => counts.get(s) === items.length);
  if (all.length) return all;
  const most = ALL_SEASONS.filter((s) => (counts.get(s) || 0) > items.length / 2);
  if (most.length) return most;
  const union = ALL_SEASONS.filter((s) => counts.has(s));
  return union.length ? union : [...ALL_SEASONS];
}
