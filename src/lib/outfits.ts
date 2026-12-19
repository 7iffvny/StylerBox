import type { Occasion, Season, WardrobeItem } from '../types';
import { NAMED_COLORS } from './constants';
import { tasteInfluence, tasteScore, type StyleProfile } from './styleProfile';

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
}

function buildTitle(items: WardrobeItem[], occasion: Occasion): string {
  const main = items.find((i) => i.category === 'outerwear') || items.find((i) => i.category === 'dresses') || items.find((i) => i.category === 'tops');
  const color = main?.colors[0] || '';
  const occWord: Record<Occasion, string> = {
    casual: 'Everyday',
    work: 'Office',
    evening: 'Evening',
    weekend: 'Weekend',
    athletic: 'Active',
  };
  return `${color ? color + ' ' : ''}${occWord[occasion]} Edit`;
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
  } = {}
): SuggestedOutfit[] {
  const { occasion = 'all', season = 'all', anchorItemId, seedOffset = 0, profile } = options;
  const influence = profile ? tasteInfluence(profile) : 0;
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

    // Season overlap
    const seasonCounts = new Map<Season, number>();
    for (const it of combo) {
      for (const s of it.seasons) seasonCounts.set(s, (seasonCounts.get(s) || 0) + 1);
    }
    const sharedSeasons = Array.from(seasonCounts.entries())
      .filter(([, count]) => count >= Math.ceil(combo.length * 0.5))
      .map(([s]) => s);

    // Slight bonus for less-worn items so closet gets rotated
    const avgWear = combo.reduce((sum, i) => sum + i.wearCount, 0) / combo.length;
    const freshnessBonus = Math.max(0, 0.08 - avgWear * 0.005);

    const base = colorAvg * 0.45 + pat * 0.25 + occOverlap * 0.3 + freshnessBonus;
    const taste = profile && influence > 0 ? tasteScore(combo, profile) : 0.5;
    const fitsStyle = influence > 0 && taste >= 0.64;
    const score = Math.round(
      Math.min(99, (base * (1 - influence) + taste * influence) * 100)
    );

    const targetOcc = occasion !== 'all' ? occasion : bestOcc;
    const noteParts: string[] = [];
    if (fitsStyle) noteParts.push('Your style');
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
      title: buildTitle(combo, targetOcc),
      occasion: targetOcc,
      seasons: sharedSeasons.length ? sharedSeasons : ['spring', 'fall'],
      items: combo,
      score,
      note,
      fitsStyle,
    };
  };

  // Top + Bottom combos
  const rTops = anchor?.category === 'tops' ? [anchor] : rotate(tops, seedOffset);
  const rBottoms = anchor?.category === 'bottoms' ? [anchor] : rotate(bottoms, seedOffset * 2);
  const rShoes = anchor?.category === 'shoes' ? [anchor] : rotate(shoes, seedOffset);
  const rOuter = anchor?.category === 'outerwear' ? [anchor] : rotate(outerwear, seedOffset);
  const rAcc = anchor?.category === 'accessories' ? [anchor] : rotate(accessories, seedOffset);

  // With a style profile, look at a few more pairings so there's more to pick from.
  const breadth = influence > 0 || skipped.size > 0 ? 7 : 5;
  for (const top of rTops.slice(0, breadth)) {
    for (const bottom of rBottoms.slice(0, breadth)) {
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

  return Array.from(unique.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);
}
