import type { Occasion, Season, WardrobeItem } from '../types';
import { outfitSeasons } from './seasons';
import { NAMED_COLORS, colorFamily } from './constants';
import { tasteInfluence, tasteScore, type StyleProfile } from './styleProfile';
import { outfitLikeness, predictTaste, type TasteModel } from './tasteModel';

const NEUTRAL_NAMES = new Set(
  NAMED_COLORS.filter((c) => c.neutral).map((c) => c.name.toLowerCase())
);

function isNeutral(colorName: string): boolean {
  return NEUTRAL_NAMES.has(colorName.toLowerCase());
}

/**
 * Complementary fashion pairs, all lowercase names from NAMED_COLORS.
 * The first group uses only colors shown in the Add Item color picker,
 * so items added by hand can match. The rest cover colors that photo,
 * shop and order import can set.
 */
export const COMPLEMENTARY_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['navy', 'yellow'],
  ['navy', 'sage'],
  ['blue', 'yellow'],
  ['blue', 'tan'],
  ['light blue', 'brown'],
  ['light blue', 'olive'],
  ['denim', 'yellow'],
  ['teal', 'tan'],
  ['teal', 'cream'],
  ['green', 'beige'],
  ['navy', 'terracotta'],
  ['blue', 'mustard'],
  ['green', 'pink'],
  ['burgundy', 'sage'],
  ['red', 'blue'],
  ['lavender', 'yellow'],
  ['teal', 'rust'],
];

export function colorHarmonyScore(a: WardrobeItem, b: WardrobeItem): number {
  const aColors = a.colors.map((c) => c.trim().toLowerCase());
  const bColors = b.colors.map((c) => c.trim().toLowerCase());
  // Complementary pairs come first: several use neutrals (navy, sage, tan),
  // and the neutral rule below would otherwise always win.
  for (const [x, y] of COMPLEMENTARY_PAIRS) {
    if (
      (aColors.includes(x) && bColors.includes(y)) ||
      (aColors.includes(y) && bColors.includes(x))
    ) {
      return 0.92;
    }
  }
  const aNeutral = aColors.some(isNeutral);
  const bNeutral = bColors.some(isNeutral);
  if (aNeutral && bNeutral) return 0.9;
  if (aNeutral || bNeutral) return 0.85;
  // Same color family (monochrome)
  if (aColors.some((c) => bColors.includes(c))) return 0.82;
  return 0.55;
}

function patternHarmony(items: WardrobeItem[]): number {
  const busy = items.filter((i) => !['solid', 'denim', 'knit', 'textured'].includes(i.pattern));
  if (busy.length <= 1) return 1;
  return 0.5;
}

export interface SuggestedOutfit {
  key: string;
  title: string;
  occasion: Occasion;
  seasons: Season[];
  items: WardrobeItem[];
  score: number;
  note: string;
  /** True when the outfit fits what the style board has learned. */
  fitsStyle?: boolean;
  /** True when it recreates one of her outfit photos. */
  fromPhoto?: boolean;
}

/** What to call a piece in an outfit's name. */
const NOUNS: Record<string, string> = {
  'T-Shirt': 'Tee',
  'Button-Down': 'Shirt',
  Hat: 'Cap',
};
const CATEGORY_NOUNS: Record<string, string> = {
  tops: 'Top',
  bottoms: 'Bottoms',
  dresses: 'Dress',
  outerwear: 'Layer',
  shoes: 'Shoes',
  accessories: 'Accent',
};

/** "Olive Tee", "Red Shorts": a piece's colour and kind. */
export function pieceLabel(item: WardrobeItem): string {
  const sub = item.subcategory?.trim();
  const noun = (sub && (NOUNS[sub] ?? sub)) || CATEGORY_NOUNS[item.category] || 'Piece';
  const color = item.colors[0] || '';
  return `${color} ${noun}`.trim();
}

/** Names an outfit by its main pieces: "Olive Tee & Red Shorts". */
export function buildTitle(items: WardrobeItem[]): string {
  const dress = items.find((i) => i.category === 'dresses');
  if (dress) {
    const layer = items.find((i) => i.category === 'outerwear');
    return layer ? `${pieceLabel(dress)} & ${pieceLabel(layer)}` : pieceLabel(dress);
  }
  const top = items.find((i) => i.category === 'tops') ?? items.find((i) => i.category === 'outerwear');
  const bottom = items.find((i) => i.category === 'bottoms');
  return [top, bottom].filter(Boolean).map((i) => pieceLabel(i!)).join(' & ') || 'Outfit Idea';
}

/** A piece's look for variety: its kind and colour family ("tops:green tee"). */
export function lookKey(item: WardrobeItem): string {
  const color = (item.colors[0] || '').trim().toLowerCase();
  const family = colorFamily(color);
  const sub = item.subcategory?.trim();
  const noun = (sub && (NOUNS[sub] ?? sub)) || CATEGORY_NOUNS[item.category] || 'Piece';
  return `${item.category}:${family} ${noun.toLowerCase()}`;
}

/**
 * Picks up to `count` ideas from the best down, so one piece that goes with everything can't
 * fill every spot. Pieces count by how they look (`lookKey`), since a closet can hold several
 * black tees, and an olive tee looks like a green one. First every top, bottom and accessory
 * look is used once; then bottoms and accessories may repeat, then anything goes. Layers and
 * shoes never count, since one jacket may go on every idea. Pieces in `avoidIds` (the ones the
 * last shuffle showed) are passed over in the first round when they're tops or dresses, so a
 * shuffle shows the tops it hasn't shown yet before bringing any back.
 */
export function pickVaried(
  sorted: SuggestedOutfit[],
  count: number,
  anchorId?: string,
  avoidIds: ReadonlySet<string> = new Set()
): SuggestedOutfit[] {
  const counted = (i: WardrobeItem) =>
    i.category === 'tops' || i.category === 'dresses' || i.category === 'bottoms' || i.category === 'accessories';
  // A shuffle wants new tops first; bottoms are fewer, so they may come back with a new top.
  const fresh = (s: SuggestedOutfit) =>
    s.items.every((i) => i.id === anchorId || (i.category !== 'tops' && i.category !== 'dresses') || !avoidIds.has(i.id));
  type Pass = { limit: (item: WardrobeItem) => number; ok: (s: SuggestedOutfit) => boolean };
  const once = (i: WardrobeItem) => (counted(i) ? 1 : Infinity);
  const passes: Pass[] = [
    { limit: once, ok: fresh },
    { limit: once, ok: () => true },
    { limit: (i) => (i.category === 'bottoms' ? 2 : once(i)), ok: () => true },
    { limit: (i) => (i.category === 'tops' || i.category === 'dresses' ? 1 : Infinity), ok: () => true },
    { limit: () => Infinity, ok: () => true },
  ];
  const picked: SuggestedOutfit[] = [];
  const used = new Map<string, number>();
  for (const { limit, ok } of passes) {
    for (const s of sorted) {
      if (picked.length >= count) break;
      if (picked.includes(s) || !ok(s)) continue;
      if (!s.items.every((i) => i.id === anchorId || (used.get(lookKey(i)) ?? 0) < limit(i))) continue;
      picked.push(s);
      s.items.forEach((i) => used.set(lookKey(i), (used.get(lookKey(i)) ?? 0) + 1));
    }
  }
  return picked.sort((a, b) => b.score - a.score);
}

/** Makes names unique: a repeat gets its extra piece added ("… + Black Cap"), then a number. */
function distinctTitles(list: SuggestedOutfit[]): SuggestedOutfit[] {
  const taken = new Set<string>();
  return list.map((s) => {
    let title = s.title;
    if (taken.has(title)) {
      const extra = s.items.find((i) => i.category === 'accessories' || i.category === 'outerwear' || i.category === 'shoes');
      if (extra) title = `${s.title} + ${pieceLabel(extra)}`;
    }
    for (let n = 2; taken.has(title); n++) title = `${s.title} (${n})`;
    taken.add(title);
    return { ...s, title };
  });
}

export function generateOutfitSuggestions(
  items: WardrobeItem[],
  options: {
    occasion?: Occasion | 'all';
    season?: Season | 'all';
    anchorItemId?: string;
    seedOffset?: number;
    /** What the style board has learned; leans suggestions toward it. */
    profile?: StyleProfile;
    /** Pieces the ideas on screen already use; a shuffle passes over them when it can. */
    avoidIds?: ReadonlySet<string>;
    /** Her personal taste model, trained on what she saves, skips, wears and likes. */
    tasteModel?: TasteModel | null;
    /** How much each piece looks like her outfit photos (photo matching), 0 to 1. */
    likeness?: ReadonlyMap<string, number>;
  } = {}
): SuggestedOutfit[] {
  const { occasion = 'all', season = 'all', anchorItemId, seedOffset = 0, profile, avoidIds, tasteModel, likeness } = options;
  const learnedShare = tasteModel ? 0.7 * tasteModel.confidence : 0;
  // The trained model can sway ideas more than the colour counts: up to 55% once it knows her.
  const influence = Math.max(profile ? tasteInfluence(profile) : 0, tasteModel ? 0.2 + 0.35 * tasteModel.confidence : 0);
  const skipped = new Set(profile?.skippedKeys ?? []);

  const filterItem = (item: WardrobeItem) => {
    if (occasion !== 'all' && !item.occasions.includes(occasion)) return false;
    if (season !== 'all' && !item.seasons.includes(season)) return false;
    return true;
  };

  let pool = items.filter(filterItem);
  if (pool.length < 3) pool = [...items];

  const anchor = anchorItemId ? items.find((i) => i.id === anchorItemId) : undefined;
  if (anchor && !pool.some((i) => i.id === anchor.id)) {
    pool = [anchor, ...pool];
  }

  const tops = pool.filter((i) => i.category === 'tops');
  const bottoms = pool.filter((i) => i.category === 'bottoms');
  const dresses = pool.filter((i) => i.category === 'dresses');
  const outerwear = pool.filter((i) => i.category === 'outerwear');
  const shoes = pool.filter((i) => i.category === 'shoes');
  const accessories = pool.filter((i) => i.category === 'accessories');

  const candidates: SuggestedOutfit[] = [];

  const rotate = <T,>(arr: T[], offset: number): T[] => {
    if (arr.length === 0) return arr;
    const o = offset % arr.length;
    return [...arr.slice(o), ...arr.slice(0, o)];
  };

  const evaluate = (combo: WardrobeItem[]): SuggestedOutfit => {
    let pairTotal = 0;
    let pairs = 0;
    for (let i = 0; i < combo.length; i++) {
      for (let j = i + 1; j < combo.length; j++) {
        pairTotal += colorHarmonyScore(combo[i], combo[j]);
        pairs++;
      }
    }
    const colorAvg = pairs ? pairTotal / pairs : 0.7;
    const pat = patternHarmony(combo);

    // Occasion overlap
    const occCounts = new Map<Occasion, number>();
    for (const it of combo) {
      for (const o of it.occasions) occCounts.set(o, (occCounts.get(o) || 0) + 1);
    }
    const bestOcc = Array.from(occCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || 'casual';
    const occOverlap = (occCounts.get(bestOcc) || 1) / combo.length;


    // Slight bonus for less-worn items so closet gets rotated
    const avgWear = combo.reduce((sum, i) => sum + i.wearCount, 0) / combo.length;
    const freshnessBonus = Math.max(0, 0.08 - avgWear * 0.005);

    const base = colorAvg * 0.45 + pat * 0.25 + occOverlap * 0.3 + freshnessBonus;
    const alike = likeness ? outfitLikeness(combo, likeness) : null;
    let taste = profile && influence > 0 ? tasteScore(combo, profile) : 0.5;
    if (tasteModel && learnedShare > 0) {
      taste = taste * (1 - learnedShare) + predictTaste(tasteModel, combo, alike) * learnedShare;
    }
    const fitsStyle = influence > 0 && taste >= 0.64;
    const score = Math.round(
      Math.min(99, (base * (1 - influence) + taste * influence) * 100)
    );

    const targetOcc = occasion !== 'all' ? occasion : bestOcc;
    const noteParts: string[] = [];
    if (alike !== null && alike >= 0.85) noteParts.push('Like your photos');
    if (colorAvg >= 0.85) noteParts.push('Balanced palette');
    if (pat === 1) noteParts.push('clean textures');
    if (combo.some((i) => i.category === 'outerwear')) noteParts.push('layered finish');
    const note = noteParts.length
      ? noteParts.join(' · ').replace(/^./, (c) => c.toUpperCase())
      : 'Easy everyday pairing';

    return {
      key: combo
        .map((i) => i.id)
        .sort()
        .join('|'),
      title: buildTitle(combo),
      occasion: targetOcc,
      seasons: outfitSeasons(combo),
      items: combo,
      score,
      note,
      fitsStyle,
    };
  };

  // With a style profile, look at a few more pairings so there's more to pick from.
  const breadth = influence > 0 || skipped.size > 0 ? 7 : 5;
  // Six ideas with six different tops need more than six tops to choose from.
  const topsTried = breadth + 3;
  // Six ideas with six different bottoms need every bottom tried, up to eight.
  const bottomsTried = Math.max(breadth, Math.min(new Set(bottoms.map(lookKey)).size, 8));
  /**
   * Orders pieces so the first ones are each of a different look ("Black Tee", "Cream Tee"),
   * with the looks starting further along on each shuffle and a different piece of each look
   * picked. A closet with runs of black or brown tees still gets all its looks tried.
   */
  const byLook = (arr: WardrobeItem[], step: number): WardrobeItem[] => {
    const groups = new Map<string, WardrobeItem[]>();
    for (const item of arr) {
      const look = lookKey(item);
      groups.set(look, [...(groups.get(look) ?? []), item]);
    }
    const looks = rotate([...groups.values()], seedOffset * step).map((g) => rotate(g, seedOffset));
    const first = looks.map((g) => g[0]);
    const rest = looks.flatMap((g) => g.slice(1));
    return [...first, ...rest];
  };
  const rTops = anchor?.category === 'tops' ? [anchor] : byLook(tops, topsTried);
  const rBottoms = anchor?.category === 'bottoms' ? [anchor] : byLook(bottoms, 3);
  const rShoes = anchor?.category === 'shoes' ? [anchor] : rotate(shoes, seedOffset);
  const rOuter = anchor?.category === 'outerwear' ? [anchor] : rotate(outerwear, seedOffset);
  const rAcc = anchor?.category === 'accessories' ? [anchor] : rotate(accessories, seedOffset);

  for (const top of rTops.slice(0, topsTried)) {
    for (const bottom of rBottoms.slice(0, bottomsTried)) {
      const combo: WardrobeItem[] = [top, bottom];
      if (rShoes.length) {
        const bestShoe =
          anchor?.category === 'shoes'
            ? anchor
            : [...rShoes].sort(
                (a, b) =>
                  colorHarmonyScore(top, b) +
                  colorHarmonyScore(bottom, b) -
                  (colorHarmonyScore(top, a) + colorHarmonyScore(bottom, a))
              )[0];
        combo.push(bestShoe);
      }
      if (rOuter.length && (season === 'fall' || season === 'winter' || anchor?.category === 'outerwear' || (combo.length + seedOffset) % 2 === 1)) {
        const bestOuter =
          anchor?.category === 'outerwear'
            ? anchor
            : [...rOuter].sort(
                (a, b) => colorHarmonyScore(top, b) - colorHarmonyScore(top, a)
              )[0];
        if (!combo.some((c) => c.id === bestOuter.id)) combo.push(bestOuter);
      }
      if (rAcc.length && (anchor?.category === 'accessories' || candidates.length % 2 === 0)) {
        const acc = rAcc[candidates.length % rAcc.length];
        if (!combo.some((c) => c.id === acc.id)) combo.push(acc);
      }
      if (anchor && !combo.some((c) => c.id === anchor.id)) continue;
      candidates.push(evaluate(combo));
    }
  }

  // Dress combos
  const rDresses = anchor?.category === 'dresses' ? [anchor] : rotate(dresses, seedOffset);
  for (const dress of rDresses.slice(0, 4)) {
    const combo: WardrobeItem[] = [dress];
    if (rShoes.length) combo.push(rShoes[0]);
    if (rOuter.length && season !== 'summer') combo.push(rOuter[0]);
    if (rAcc.length) combo.push(rAcc[0]);
    if (anchor && !combo.some((c) => c.id === anchor.id)) continue;
    candidates.push(evaluate(combo));
  }

  const unique = new Map<string, SuggestedOutfit>();
  for (const c of candidates) {
    if (!unique.has(c.key) && !skipped.has(c.key)) unique.set(c.key, c);
  }

  const sorted = Array.from(unique.values()).sort((a, b) => b.score - a.score);
  // When every top is already tried, a shuffle can't bring in new ones, so it starts further
  // down the list instead and shows the next ideas.
  const topLooks = new Set(tops.map(lookKey)).size;
  const start = seedOffset > 0 && topLooks <= topsTried && sorted.length > 6 ? (seedOffset * 6) % sorted.length : 0;
  const ordered = [...sorted.slice(start), ...sorted.slice(0, start)];
  return distinctTitles(pickVaried(ordered, 6, anchor?.id, avoidIds));
}
