import type { Occasion, Pattern, Season, WardrobeItem } from '../types';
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

/** A colour that isn't a neutral. */
export const isBold = (colorName: string): boolean => !isNeutral(colorName);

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
  // A white, red and black sneaker is a red shoe when it's worn with green.
  const aBold = aColors.filter((c) => !isNeutral(c));
  const bBold = bColors.filter((c) => !isNeutral(c));
  if (!aBold.length && !bBold.length) return 0.9;
  if (!aBold.length || !bBold.length) return 0.85;
  // Same color family (monochrome)
  if (aBold.some((c) => bBold.some((d) => colorFamily(c) === colorFamily(d)))) return 0.82;
  return 0.55;
}

const PLAIN: Pattern[] = ['solid', 'denim', 'knit', 'textured'];

function patternHarmony(items: WardrobeItem[]): number {
  const busy = items.filter((i) => !PLAIN.includes(i.pattern));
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
 * Picks up to `count` pairings from the best down, so one piece that goes with everything can't
 * fill every spot. Pieces count by how they look (`lookKey`), since a closet can hold several
 * black tees, and an olive tee looks like a green one. First every top and bottom look is used
 * once; then bottoms may repeat, then anything goes. Shoes, layers and extras are shared out
 * afterwards (`shareOut`). Pieces in `avoidIds` (the ones the last shuffle showed) are passed
 * over in the first round when they're tops or dresses, so a shuffle shows the tops it hasn't
 * shown yet before bringing any back.
 */
function pickVaried(
  sorted: SuggestedOutfit[],
  count: number,
  anchorId?: string,
  avoidIds: ReadonlySet<string> = new Set()
): SuggestedOutfit[] {
  // A shuffle wants new tops first; bottoms are fewer, so they may come back with a new top.
  const fresh = (s: SuggestedOutfit) =>
    s.items.every((i) => i.id === anchorId || i.category === 'bottoms' || !avoidIds.has(i.id));
  type Pass = { limit: (item: WardrobeItem) => number; ok: (s: SuggestedOutfit) => boolean };
  const passes: Pass[] = [
    { limit: () => 1, ok: fresh },
    { limit: () => 1, ok: () => true },
    { limit: (i) => (i.category === 'bottoms' ? 2 : 1), ok: () => true },
    { limit: (i) => (i.category === 'bottoms' ? Infinity : 1), ok: () => true },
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
  return picked;
}

const SPORTY = new Set(['Sweatpants', 'Leggings', 'Sports Bra']);
const DRESSY = new Set(['Heels', 'Loafers', 'Blazer', 'Button-Down', 'Blouse']);
const NOT_FOR_SPORTS_BRA = new Set(['Jeans', 'Trousers', 'Chinos', 'Skirt']);
const COLLARED = /\b(polo|button|open collar|linen shirt|broadcloth|oxford|blouse)\b/i;

/** Two pieces nobody would wear together: a summer tank with fleece joggers, heels with sweats. */
export function clashes(a: WardrobeItem, b: WardrobeItem): boolean {
  if (a.seasons.length && b.seasons.length && !a.seasons.some((s) => b.seasons.includes(s))) return true;
  const either = (test: (x: WardrobeItem, y: WardrobeItem) => boolean) => test(a, b) || test(b, a);
  return either(
    (x, y) =>
      (DRESSY.has(x.subcategory) && SPORTY.has(y.subcategory)) ||
      (x.subcategory === 'Sports Bra' && NOT_FOR_SPORTS_BRA.has(y.subcategory))
  );
}

/** A top that's worn open over another one: a full-zip hoodie or a cardigan. */
export function isOpenLayer(item: WardrobeItem): boolean {
  return (
    item.category === 'tops' &&
    (item.subcategory === 'Cardigan' || /\b(full[- ]?zip|zip[- ]?up|cardigan|shacket)\b/i.test(item.name))
  );
}

const BUTTONS_UP = /\b(button|open collar|linen shirt|broadcloth|oxford|flannel|overshirt|full open)\b/i;

/** A shirt that buttons all the way down. */
export const isButtonUp = (item: WardrobeItem): boolean => item.category === 'tops' && BUTTONS_UP.test(`${item.subcategory} ${item.name}`);

/** A piece that opens down the front, so it can be worn open over a tee: jackets, zip hoodies, button-ups. */
export const opensUp = (item: WardrobeItem): boolean => item.category === 'outerwear' || isOpenLayer(item) || isButtonUp(item);

/** A shirt with a collar, which bunches up under a hoodie. */
export const isCollared = (item: WardrobeItem): boolean => COLLARED.test(`${item.subcategory} ${item.name}`);

/** Whether a layer makes sense over these pieces. */
function layerSuits(layer: WardrobeItem, combo: WardrobeItem[]): boolean {
  const base = combo.find((i) => i.category === 'tops' || i.category === 'dresses');
  if (!base || base.id === layer.id || isOpenLayer(base) || combo.some((i) => clashes(i, layer))) return false;
  // The same colour twice reads as one shapeless piece.
  if (colorFamily(layer.colors[0] ?? '') === colorFamily(base.colors[0] ?? '')) return false;
  if (isOpenLayer(layer)) {
    return !['Hoodie', 'Sweater'].includes(base.subcategory) && !isCollared(base);
  }
  return base.subcategory !== 'Sports Bra' && !combo.some((i) => i.subcategory === 'Shorts');
}

/** One line on why the pieces work together, read from the pieces themselves. */
export function describeOutfit(combo: WardrobeItem[], likePhotos = false): string {
  const parts: string[] = likePhotos ? ['Like your photos'] : [];
  const boldOf = (i: WardrobeItem) => i.colors.filter((c) => !isNeutral(c));
  const clothes = combo.filter((i) => i.category !== 'shoes' && i.category !== 'accessories');
  const [top, bottom] = [clothes[0], clothes.find((i) => i.category === 'bottoms')];
  const layer = clothes.find((i) => i !== top && i !== bottom);
  const shoes = combo.find((i) => i.category === 'shoes');
  const echo = shoes && boldOf(shoes).find((c) => clothes.some((i) => i.colors.some((d) => colorFamily(d) === colorFamily(c))));
  const bold = [...new Set(combo.flatMap(boldOf))];
  const [a, b] = [top?.colors[0], bottom?.colors[0]];
  const pair = a && b && COMPLEMENTARY_PAIRS.some(([x, y]) => [x, y].sort().join() === [a, b].map((c) => c.toLowerCase()).sort().join());
  if (echo) parts.push(`Shoes pick up the ${echo.toLowerCase()}`);
  else if (a && b && colorFamily(a) === colorFamily(b)) parts.push(a === b ? `All ${a.toLowerCase()}` : `${a} on ${b.toLowerCase()}`);
  else if (pair) parts.push(`${a} and ${b.toLowerCase()} set each other off`);
  else if (bold.length === 1) parts.push(`${bold[0]} against neutrals`);
  else if (!bold.length) parts.push('Easy neutrals');
  if (layer) parts.push(`${pieceLabel(layer).toLowerCase()} on top`);
  if (combo.filter((i) => !PLAIN.includes(i.pattern)).length === 1) parts.push('one pattern');
  return parts.length ? parts.join(' · ').replace(/^./, (c) => c.toUpperCase()) : 'Easy everyday pairing';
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

/** Every top and bottom she turned down together, as "top id|bottom id", from skipped outfits' keys. */
export function skippedPairings(skippedKeys: Iterable<string>, items: WardrobeItem[]): Set<string> {
  const kinds = new Map(items.map((i) => [i.id, i.category]));
  return new Set(
    [...skippedKeys].flatMap((key) => {
      const ids = key.split('|');
      const of = (category: string) => ids.filter((id) => kinds.get(id) === category);
      return of('tops').flatMap((t) => of('bottoms').map((b) => `${t}|${b}`));
    })
  );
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
    /** How many ideas get a jacket or open hoodie. Follows the season when left out. */
    layers?: 'none' | 'some' | 'every';
    /** Nudges shoes and layers toward ones that suit the day, e.g. boots in the rain. */
    suits?: (item: WardrobeItem) => number;
    /** For packing: use the best shoes and layer again and again instead of sharing them out. */
    reuse?: boolean;
  } = {}
): SuggestedOutfit[] {
  const { occasion = 'all', season = 'all', anchorItemId, seedOffset = 0, profile, avoidIds, tasteModel, likeness, suits, reuse = false } = options;
  const learnedShare = tasteModel ? 0.7 * tasteModel.confidence : 0;
  // The trained model can sway ideas more than the colour counts: up to 55% once it knows her.
  const influence = Math.max(profile ? tasteInfluence(profile) : 0, tasteModel ? 0.2 + 0.35 * tasteModel.confidence : 0);
  const skipped = new Set(profile?.skippedKeys ?? []);

  const inSeason = items.filter((item) => season === 'all' || item.seasons.includes(season));
  let pool = inSeason.filter((item) => occasion === 'all' || item.occasions.includes(occasion));
  // Three tees tagged for weekends and no bottoms make no outfit: then any occasion will do.
  const dressable = pool.some((i) => i.category === 'dresses') || (pool.some((i) => i.category === 'tops') && pool.some((i) => i.category === 'bottoms'));
  if (!dressable) pool = inSeason;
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


  const rotate = <T,>(arr: T[], offset: number): T[] => {
    if (arr.length === 0) return arr;
    const o = offset % arr.length;
    return [...arr.slice(o), ...arr.slice(0, o)];
  };

  const evaluate = (combo: WardrobeItem[]): SuggestedOutfit & { raw: number } => {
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
    const raw = base * (1 - influence) + taste * influence;
    const score = Math.round(Math.min(99, raw * 100));

    const targetOcc = occasion !== 'all' ? occasion : bestOcc;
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
      raw,
      note: describeOutfit(combo, alike !== null && alike >= 0.85),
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

  // A pairing is a top and a bottom, or a dress. An anchor that's neither goes on every one.
  const fixed = anchor && ['shoes', 'outerwear', 'accessories'].includes(anchor.category) ? [anchor] : [];
  const pairings: WardrobeItem[][] = rTops
    .slice(0, topsTried)
    .flatMap((top) => rBottoms.slice(0, bottomsTried).map((bottom) => [top, bottom]));
  const rDresses = anchor?.category === 'dresses' ? [anchor] : rotate(dresses, seedOffset);
  pairings.push(...rDresses.slice(0, 4).map((dress) => [dress]));
  const withAnchor = pairings.filter((p) => !anchor || fixed.length || p.includes(anchor));
  const wearable = withAnchor.filter((p) => [...p, ...fixed].every((a, i, all) => all.slice(i + 1).every((b) => !clashes(a, b))));

  // A skip is about the pairing, so it doesn't come back in other shoes while there are others.
  const skippedPairs = skippedPairings(skipped, items);
  const evaluated = (wearable.length ? wearable : withAnchor).map(evaluate);
  const unskipped = evaluated.filter((c) => !skippedPairs.has(c.items.map((i) => i.id).join('|')));
  const candidates = unskipped.length >= 6 ? unskipped : [...unskipped, ...evaluated.filter((c) => !unskipped.includes(c))];

  const unique = new Map<string, SuggestedOutfit>();
  for (const c of candidates) {
    if (!unique.has(c.key)) unique.set(c.key, c);
  }

  const sorted = Array.from(unique.values()).sort((a, b) => b.score - a.score);
  // When every top is already tried, a shuffle can't bring in new ones, so it starts further
  // down the list instead and shows the next ideas.
  const topLooks = new Set(tops.map(lookKey)).size;
  const start = seedOffset > 0 && topLooks <= topsTried && sorted.length > 6 ? (seedOffset * 6) % sorted.length : 0;
  const ordered = [...sorted.slice(start), ...sorted.slice(0, start)];
  const combos = pickVaried(ordered, 6, anchor?.id, avoidIds).map((s) => [...s.items, ...fixed]);

  /**
   * Gives `pieces` out to the ideas, best match first: at most `target` ideas get one, no piece
   * goes on more than `cap`, and each use makes it a little less likely to be picked again. A
   * piece that makes an idea clearly worse, or that she keeps skipping, is left off unless
   * `must` is set.
   */
  const shareOut = (
    pieces: WardrobeItem[],
    rule: { target: number; cap: number; must: boolean; fits: (piece: WardrobeItem, combo: WardrobeItem[]) => boolean }
  ) => {
    const gain = combos.map((c) => {
      const plain = evaluate(c).raw;
      return pieces.map((p) => {
        if (!rule.fits(p, c)) return null;
        const seen = !reuse && avoidIds?.has(p.id) ? 0.03 : 0;
        return evaluate([...c, p]).raw - plain + (suits?.(p) ?? 0) * 0.03 - seen;
      });
    });
    // Two pairs of white sneakers are different shoes; two charcoal caps look like one.
    const kind = (p: WardrobeItem) => (p.category === 'shoes' || p.category === 'outerwear' ? p.id : lookKey(p));
    const uses = new Map<string, number>();
    const waiting = new Set(combos.keys());
    for (let given = 0; given < rule.target; given++) {
      let best: { idea: number; piece: number; value: number } | null = null;
      for (const idea of waiting) {
        for (let piece = 0; piece < pieces.length; piece++) {
          const g = gain[idea][piece];
          const n = uses.get(kind(pieces[piece])) ?? 0;
          if (g === null || n >= rule.cap) continue;
          const value = g - (reuse ? 0 : n * 0.05);
          if (!rule.must && value < -0.04) continue;
          if (!best || value > best.value) best = { idea, piece, value };
        }
      }
      if (!best) break;
      const piece = pieces[best.piece];
      combos[best.idea] = [...combos[best.idea], piece];
      uses.set(kind(piece), (uses.get(kind(piece)) ?? 0) + 1);
      waiting.delete(best.idea);
    }
  };
  const has = (category: string) => fixed.some((i) => i.category === category);
  const goes = (piece: WardrobeItem, combo: WardrobeItem[]) => !combo.some((i) => clashes(i, piece));

  if (!has('shoes') && shoes.length) {
    // Shoes in season for at least one idea; when none are, any will do.
    const wearableShoes = shoes.filter((s) => combos.some((c) => goes(s, c)));
    const from = rotate(wearableShoes.length ? wearableShoes : shoes, seedOffset);
    const cap = reuse ? Infinity : Math.max(2, Math.ceil(combos.length / from.length));
    shareOut(from, { target: combos.length, cap, must: true, fits: wearableShoes.length ? goes : () => true });
  }
  if (!has('outerwear')) {
    const layers = options.layers ?? (season === 'summer' ? 'none' : 'some');
    const wanted = layers === 'every' ? combos.length : layers === 'none' ? 0 : season === 'fall' || season === 'winter' ? 3 : 2;
    // A layer is a jacket, or a zip hoodie no other idea is using as its top.
    const tops = new Set(combos.flatMap((c) => c.map(lookKey)));
    const from = rotate([...outerwear, ...pool.filter((i) => isOpenLayer(i) && !tops.has(lookKey(i)))], seedOffset);
    // Her one jacket can't be on everything, even when it's cold: two ideas at most.
    const cap = reuse ? Infinity : layers === 'every' ? 2 : 1;
    shareOut(from, { target: wanted, cap, must: layers === 'every', fits: layerSuits });
  }
  if (!has('accessories')) {
    const fits = (p: WardrobeItem, c: WardrobeItem[]) => goes(p, c) && !(p.subcategory === 'Hat' && c.some((i) => i.category === 'dresses'));
    shareOut(rotate(accessories, seedOffset), { target: Math.ceil(combos.length / 2), cap: 1, must: false, fits });
  }

  const finished = combos.map(evaluate).filter((s) => !skipped.has(s.key));
  return distinctTitles(finished.sort((a, b) => b.score - a.score).map(({ raw: _raw, ...s }) => s));
}

/**
 * The ideas to show after she saves or skips one. The app learns from every tap, so working the
 * ideas out again would change every card under her finger. Instead the ones on screen stay, and
 * a skipped one (or one whose piece was deleted) is swapped, in its place, for the new idea that
 * looks least like the rest. Returns `shown` itself when nothing has to change.
 */
export function keepIdeas<T extends SuggestedOutfit>(
  shown: T[],
  /** Works out ideas to swap in; only called when one is needed. */
  more: () => T[],
  skippedKeys: readonly string[],
  itemIds: ReadonlySet<string>
): T[] {
  const stays = (s: T) => !skippedKeys.includes(s.key) && s.items.every((i) => itemIds.has(i.id));
  if (shown.every(stays)) return shown;
  const next: T[] = [];
  const kept = shown.filter(stays);
  const fresh = more().filter(stays);
  for (const s of shown) {
    if (stays(s)) {
      next.push(s);
      continue;
    }
    const others = [...new Set([...kept, ...next])];
    const looks = others.flatMap((k) => k.items.map(lookKey));
    // Shoes are few, so sharing a pair matters less than sharing a top, a jacket or a cap.
    const overlap = (f: T) =>
      f.items.reduce(
        (sum, i) =>
          sum + (i.category === 'shoes' ? 0.4 * others.filter((k) => k.items.some((x) => x.id === i.id)).length : Number(looks.includes(lookKey(i)))),
        0
      );
    const [swap] = fresh
      .filter((f) => !others.some((k) => k.key === f.key || k.title === f.title))
      .sort((a, b) => overlap(a) - overlap(b) || b.score - a.score);
    if (swap) next.push(swap);
  }
  return next;
}
