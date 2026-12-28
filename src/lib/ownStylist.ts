// StylerBox's own stylist: picks today's outfit on the device, with no AI service. It scores
// every top and bottoms (or dress) in the closet together, on how the colours and shapes go, how
// dressy the pieces are, the day's weather, and how much she'd like it (the taste model, which
// learns from what she saves, wears and passes on). The best ones then get shoes, layers and
// extras, one outfit at a time, so the same jacket or cap isn't on all of them. It knows fit,
// fabric and warmth from the details saved on each piece (`pieceDetails.ts`), and falls back to
// the piece's name without them.
import type { Occasion, WardrobeItem } from '../types';
import { colorFamily } from './constants';
import { buildTitle, clashes, colorHarmonyScore, isBold, isCollared, isOpenLayer, lookKey, pieceLabel, skippedPairings } from './outfits';
import { dressyOf, isCropped, volumeOf, warmthOf } from './pieceDetails';
import { readRules, type RuleBook } from './ruleReader';
import { outfitKey, tasteScore } from './styleProfile';
import type { OutfitPick, StylistContext } from './stylist';
import { outfitLikeness, predictTaste } from './tasteModel';
import { addDays } from './weather';
import { isLightJacket, isRainy, isWarmTop, needsLayer, tempBand, warmEnough, type TempBand } from './weatherStyle';

/** How many outfits one pick holds, for Something else. */
const PICKS = 6;
/** How many pairings go on to get shoes and layers. */
const SHORTLIST = 60;

/** How warm the bottoms, and the top with its layers, should be together on each kind of day. */
const WARMTH_FOR: Record<TempBand, { bottoms: number; upper: number }> = {
  hot: { bottoms: 1, upper: 1 },
  warm: { bottoms: 1.7, upper: 1.7 },
  mild: { bottoms: 2.4, upper: 2.5 },
  cool: { bottoms: 3, upper: 5 },
  cold: { bottoms: 3.4, upper: 6 },
  freezing: { bottoms: 4, upper: 8 },
};
/** How dressy the clothes should be for each kind of day, on the 1 to 5 scale. */
const DRESSY_FOR: Record<Occasion, number> = { casual: 2, weekend: 1.5, work: 3, evening: 2.6, athletic: 1 };

type Kind = 'shirt' | 'knit' | 'long' | 'tank' | 'hoodie' | 'smart' | 'jeans' | 'cargo' | 'shorts' | 'sweats' | 'hat';
/** What each kind of piece adds to an outfit for that day. Kinds left out don't matter to it. */
const KIND_FOR: Record<Occasion, Partial<Record<Kind, number>>> = {
  casual: { jeans: 0.03, hoodie: 0.02, sweats: -0.1 },
  work: { shirt: 0.12, knit: 0.08, long: 0.04, tank: -0.12, hoodie: -0.12, smart: 0.1, jeans: -0.02, cargo: -0.08, shorts: -0.25, sweats: -0.3, hat: -0.1 },
  evening: { shirt: 0.1, knit: 0.03, tank: 0.05, hoodie: -0.12, smart: 0.04, jeans: 0.06, cargo: -0.03, shorts: -0.08, sweats: -0.25, hat: -0.04 },
  weekend: { hoodie: 0.1, shirt: -0.06, smart: -0.1, jeans: 0.01, cargo: 0.06, shorts: 0.04, sweats: 0.08, hat: 0.02 },
  athletic: {},
};

const NOT_FOR_GYM = new Set(['Jeans', 'Trousers', 'Chinos', 'Skirt', 'Button-Down', 'Blouse', 'Polo', 'Heels', 'Loafers', 'Blazer']);

const byKind = (pieces: WardrobeItem[], category: string) => pieces.filter((i) => i.category === category);
const upperOf = (pieces: WardrobeItem[]) => pieces.filter((i) => i.category === 'tops' || i.category === 'dresses' || i.category === 'outerwear');
const baseOf = (pieces: WardrobeItem[]) => pieces.find((i) => i.category === 'dresses' || (i.category === 'tops' && !isOpenLayer(i))) ?? byKind(pieces, 'tops')[0];
/** White or cream bottoms, which the rain is hard on. */
const isPale = (i: WardrobeItem) => i.category === 'bottoms' && /^(white|cream|ivory)$/i.test(i.colors[0] ?? '');
const familyOf = (i: WardrobeItem) => colorFamily(i.colors[0] ?? '');

function kindOf(i: WardrobeItem): Kind | null {
  if (i.category === 'accessories') return i.subcategory === 'Hat' ? 'hat' : null;
  if (i.category === 'bottoms') {
    if (/cargo/i.test(i.name) && i.subcategory !== 'Shorts' && i.subcategory !== 'Sweatpants') return 'cargo';
    return ({ Shorts: 'shorts', Sweatpants: 'sweats', Leggings: 'sweats', Jeans: 'jeans', Chinos: 'smart', Trousers: 'smart', Skirt: 'smart' } as Record<string, Kind>)[i.subcategory] ?? null;
  }
  // A zip hoodie is judged as the layer it is, which any of these days can need.
  if (i.category !== 'tops' || isOpenLayer(i)) return null;
  if (isCollared(i)) return 'shirt';
  return ({ Hoodie: 'hoodie', Sweater: 'knit', 'Tank Top': 'tank', 'Long Sleeve Tee': 'long' } as Record<string, Kind>)[i.subcategory] ?? null;
}

const isDark = (i: WardrobeItem) => /^(black|charcoal|navy|espresso)$/i.test(i.colors[0] ?? '');

/** How much the outfit is one for this kind of day: neat for work, dark for going out, easy for a weekend. */
function planScore(pieces: WardrobeItem[], plan: Occasion): number {
  const kinds = pieces.reduce((sum, i) => { const kind = kindOf(i); return sum + ((kind && KIND_FOR[plan][kind]) || 0); }, 0);
  if (plan !== 'evening') return kinds;
  const main = [baseOf(pieces), byKind(pieces, 'bottoms')[0]].filter((i): i is WardrobeItem => Boolean(i));
  return kinds + (main.every(isDark) ? 0.06 : 0) + (byKind(pieces, 'shoes').some((s) => s.colors.some(isBold)) ? 0.03 : 0);
}

/** The kind of day: from the forecast, or the season when there is none. */
function bandOf(ctx: StylistContext): TempBand {
  if (ctx.day) return tempBand(ctx.day);
  const month = Number(ctx.date.slice(5, 7));
  return month === 12 || month <= 2 ? 'cold' : month >= 6 && month <= 8 ? 'warm' : 'mild';
}

/** Whether the day needs something over the top. */
const isLayered = (ctx: StylistContext, band: TempBand) => (ctx.day ? needsLayer(ctx.day) : band === 'cold' || band === 'freezing');

function colorScore(pieces: WardrobeItem[]): number {
  const main = pieces.filter((i) => i.category !== 'accessories');
  let total = 0;
  let pairs = 0;
  for (let i = 0; i < main.length; i++) {
    for (let j = i + 1; j < main.length; j++) {
      total += colorHarmonyScore(main[i], main[j]);
      pairs++;
    }
  }
  const bold = new Set(main.flatMap((i) => i.colors.filter(isBold)).map(colorFamily));
  const upper = upperOf(pieces).map(familyOf);
  // A layer in the same colour as what's under it reads as one shapeless piece.
  const flat = new Set(upper).size < upper.length && upper[0] !== 'black';
  return (pairs ? total / pairs : 0.85) - Math.max(0, bold.size - 1) * 0.08 - (flat ? 0.08 : 0);
}

/** Wide with fitted or short, slim with roomy: something in the outfit should hold the shape. */
function shapeScore(pieces: WardrobeItem[]): number {
  const [top, bottoms] = [baseOf(pieces), byKind(pieces, 'bottoms')[0]];
  if (!top || !bottoms) return 0.9;
  const t = isCropped(top) ? 0 : volumeOf(top);
  return [
    [0.7, 0.85, 1, 1],
    [0.9, 0.85, 0.85, 0.85],
    [0.95, 0.9, 0.8, 0.65],
    [1, 0.85, 0.72, 0.55],
  ][volumeOf(bottoms)][t];
}

function dressyScore(pieces: WardrobeItem[], plan: Occasion): number {
  const main = [baseOf(pieces), byKind(pieces, 'bottoms')[0]].filter((i): i is WardrobeItem => Boolean(i));
  const levels = main.map(dressyOf);
  const apart = [1, 0.93, 0.6, 0.25, 0.1][Math.max(...levels) - Math.min(...levels)];
  const off = Math.abs(levels.reduce((a, b) => a + b, 0) / levels.length - DRESSY_FOR[plan]);
  return apart * 0.5 + (1 - Math.min(1, off * 0.35)) * 0.5;
}

function warmthScore(pieces: WardrobeItem[], band: TempBand, rainy: boolean): number {
  const want = WARMTH_FOR[band];
  const bottoms = byKind(pieces, 'bottoms')[0];
  const upper = upperOf(pieces).reduce((sum, i) => sum + warmthOf(i), 0);
  // Too cold is worse than too warm once there are layers to take off.
  const short = want.upper - upper;
  const top = 1 - (short > 0 ? short * 0.14 : -short * (want.upper >= 5 ? 0.05 : 0.2));
  const low = bottoms ? 1 - Math.abs(want.bottoms - warmthOf(bottoms)) * (band === 'hot' ? 0.4 : 0.2) : top;
  const sleeves = (band === 'hot' || band === 'warm') && pieces.some((i) => /\blong[- ]sleeve/i.test(`${i.name} ${i.subcategory}`)) ? 0.3 : 0;
  const covered = rainy && pieces.some((i) => i.category === 'outerwear') ? 0.06 : 0;
  return top * 0.55 + low * 0.45 + covered - sleeves;
}

/** A small nudge that changes from day to day, so close calls don't come out the same every morning. */
function nudge(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return ((h >>> 0) / 4294967296 - 0.5) * 0.05;
}

/**
 * What wearing these again so soon costs. Tops, and a layer and shoes worn together, rest for two
 * weeks; bottoms for a few days; and a standout piece (a bold colour or a pattern) never goes two
 * days running. It's a cost and not a ban, so a small closet still gets an outfit.
 */
function makeRepeats(ctx: StylistContext): (pieces: WardrobeItem[]) => number {
  const byId = new Map(ctx.items.map((i) => [i.id, i]));
  const ago = (days: number) => ctx.diary.filter((d) => d.date >= addDays(ctx.date, -days) && d.date < ctx.date);
  const isTop = (i: WardrobeItem) => i.category === 'tops' || i.category === 'dresses';
  const standsOut = (i: WardrobeItem) => i.category !== 'shoes' && i.category !== 'accessories' && (i.colors.some(isBold) || !['solid', 'denim', 'knit', 'textured'].includes(i.pattern));
  const combos = (pieces: WardrobeItem[]) => {
    const layers = pieces.filter((i) => i.category === 'outerwear' || isOpenLayer(i));
    return byKind(pieces, 'shoes').flatMap((s) => layers.map((l) => `${l.id}+${s.id}`));
  };
  const wornBefore = ago(14).map((d) => d.itemIds.map((id) => byId.get(id)).filter((i): i is WardrobeItem => Boolean(i)));
  const tops = new Set(wornBefore.flat().filter((i) => isTop(i) && !isOpenLayer(i)).map((i) => i.id));
  const together = new Set(wornBefore.flatMap(combos));
  const recent = new Set(ago(4).flatMap((d) => d.itemIds));
  const yesterday = new Set(ago(1).flatMap((d) => d.itemIds));
  return (pieces) =>
    pieces.reduce((sum, i) => {
      if (yesterday.has(i.id) && standsOut(i)) return sum + 0.15;
      if (tops.has(i.id)) return sum + 0.12;
      return sum + (i.category === 'bottoms' && recent.has(i.id) ? 0.06 : 0);
    }, 0) + combos(pieces).filter((c) => together.has(c)).length * 0.06;
}

function makeScorer(ctx: StylistContext, rules: RuleBook) {
  const band = bandOf(ctx);
  const rainy = Boolean(ctx.day && isRainy(ctx.day));
  const { tasteModel: model, profile, likeness } = ctx;
  const trust = model ? 0.2 + 0.3 * model.confidence : profile.signals ? 0.2 : 0;
  const repeats = makeRepeats(ctx);
  return (pieces: WardrobeItem[]): number => {
    const style = colorScore(pieces) * 0.4 + shapeScore(pieces) * 0.3 + dressyScore(pieces, ctx.plan) * 0.3;
    // The weather counts whatever her taste: loving long sleeves doesn't make them right at 93 degrees.
    const weather = (1 - warmthScore(pieces, band, rainy)) * 0.3 + (rainy && pieces.some(isPale) ? 0.04 : 0);
    let taste = profile.signals ? tasteScore(pieces, profile) : 0.5;
    if (model) taste = taste * 0.3 + predictTaste(model, pieces, likeness ? outfitLikeness(pieces, likeness) : null) * 0.7;
    return style * (1 - trust) + taste * trust + rules.bonus(pieces) + planScore(pieces, ctx.plan) - repeats(pieces) - weather;
  };
}

/** Whether a layer can go over these pieces. */
function goesOver(layer: WardrobeItem, pieces: WardrobeItem[]): boolean {
  const base = baseOf(pieces);
  if (!base || pieces.includes(layer) || isOpenLayer(base)) return false;
  // Seasons don't matter here: a fall jacket over a winter hoodie is how it gets worn in the cold.
  if (isOpenLayer(layer)) return !['Hoodie', 'Sweater'].includes(base.subcategory) && !isCollared(base) && !clashes(base, layer);
  return base.subcategory !== 'Sports Bra' && !pieces.some((i) => i.subcategory === 'Shorts');
}

const rulesFor = (ctx: StylistContext) => readRules(ctx.rules, { band: bandOf(ctx), date: ctx.date, plan: ctx.plan, rainy: Boolean(ctx.day && isRainy(ctx.day)) });
const canDress = (list: WardrobeItem[]) => byKind(list, 'dresses').length > 0 || (byKind(list, 'tops').length > 0 && byKind(list, 'bottoms').length > 0);

/** The pieces her rules and the kind of day allow. */
function allowedToday(ctx: StylistContext, dayPool: WardrobeItem[], rules: RuleBook): WardrobeItem[] {
  const fits = dayPool.filter((i) => !rules.bans(i));
  // Jeans stay home for a workout, and a sports bra stays there the rest of the time.
  const forPlan = fits.filter((i) => (ctx.plan === 'athletic' ? !NOT_FOR_GYM.has(i.subcategory) && i.category !== 'dresses' : i.subcategory !== 'Sports Bra'));
  return canDress(forPlan) ? forPlan : fits;
}

/** What a piece does in an outfit. Only a piece that does the same can take its place. */
const roleOf = (piece: WardrobeItem, pieces: WardrobeItem[]) =>
  piece.category === 'accessories' ? piece.subcategory : piece.category === 'tops' ? (piece === baseOf(pieces) ? 'top' : 'open layer') : piece.category;

/** The pieces that could take this one's place in the outfit, with everything else kept. */
export function swapsFor(ctx: StylistContext, dayPool: WardrobeItem[], pieces: WardrobeItem[], piece: WardrobeItem): WardrobeItem[] {
  const rules = rulesFor(ctx);
  const role = roleOf(piece, pieces);
  const rest = pieces.filter((i) => i !== piece);
  const others = (list: WardrobeItem[], l: WardrobeItem) => list.filter((i) => i !== l);
  const layersOf = (list: WardrobeItem[]) => list.filter((i) => i.category === 'outerwear' || (isOpenLayer(i) && i !== baseOf(list)));
  const already = rest.some((l) => layersOf(pieces).includes(l) && !goesOver(l, others(pieces, l)));
  return allowedToday(ctx, dayPool, rules).filter((i) => {
    if (i.category !== piece.category || pieces.includes(i)) return false;
    if (role === 'top' ? isOpenLayer(i) : role === 'open layer' ? !isOpenLayer(i) : roleOf(i, pieces) !== role) return false;
    const next = [...rest, i];
    return !rest.some((r) => clashes(r, i)) && !rules.breaks(next) && (already || layersOf(next).every((l) => goesOver(l, others(next, l))));
  });
}

/** The best of those, leaving out the ones she already swapped away until they've all been round. */
export function bestSwap(ctx: StylistContext, dayPool: WardrobeItem[], pieces: WardrobeItem[], piece: WardrobeItem, tried: readonly string[]): WardrobeItem | null {
  const all = swapsFor(ctx, dayPool, pieces, piece);
  const fresh = all.filter((i) => !tried.includes(i.id));
  const score = makeScorer(ctx, rulesFor(ctx));
  const rest = pieces.filter((i) => i !== piece);
  let best: { item: WardrobeItem; value: number } | null = null;
  for (const item of fresh.length ? fresh : all) {
    // The same look again wouldn't feel like a swap, so another black tee waits for the rest.
    const value = score([...rest, item]) - (lookKey(item) === lookKey(piece) ? 0.08 : 0);
    if (!best || value > best.value) best = { item, value };
  }
  return best?.item ?? null;
}

/**
 * Today's outfits, best first, from the pieces that suit the day. Ones already shown today don't
 * come back while there are others.
 */
export function ownPicks(ctx: StylistContext, dayPool: WardrobeItem[], shown: readonly string[] = []): OutfitPick[] {
  const rules = rulesFor(ctx);
  const allowed = allowedToday(ctx, dayPool, rules);
  if (!canDress(allowed)) return [];
  const score = makeScorer(ctx, rules);
  const band = bandOf(ctx);
  const bitter = band === 'cold' || band === 'freezing';
  const layered = isLayered(ctx, band);

  // Every top with every pair of bottoms. A zip hoodie is a layer, unless it's all she has.
  const tops = byKind(allowed, 'tops');
  const bases = tops.filter((i) => !isOpenLayer(i));
  const pairings = [
    ...(bases.length ? bases : tops).flatMap((t) => byKind(allowed, 'bottoms').map((b) => [t, b])),
    ...byKind(allowed, 'dresses').map((d) => [d]),
  ].filter((p) => !rules.breaks(p));
  const goTogether = pairings.filter(([a, b]) => !b || !clashes(a, b));
  const skipped = skippedPairings(ctx.profile.skippedKeys, ctx.items);
  const seen = skippedPairings(shown, ctx.items);
  const pairOf = (p: WardrobeItem[]) => p.map((i) => i.id).join('|');
  const usable = (goTogether.length ? goTogether : pairings).filter((p) => !seen.has(pairOf(p)) && !shown.includes(outfitKey(p)));
  const fresh = usable.filter((p) => !skipped.has(pairOf(p)));
  // What she has seen today counts as used, by look and not by piece: another black tee under the
  // same hoodie would feel like the same outfit again.
  const byId = new Map(ctx.items.map((i) => [i.id, i]));
  const repeatKey = (i: WardrobeItem) => (i.category === 'shoes' || i.category === 'outerwear' ? i.id : lookKey(i));
  const uses = new Map<string, number>();
  for (const id of shown.flatMap((key) => key.split('|'))) {
    const piece = byId.get(id);
    if (!piece) continue;
    for (const key of new Set([repeatKey(piece), id])) uses.set(key, Math.min(2, (uses.get(key) ?? 0) + 1));
  }
  const used = (i: WardrobeItem) => uses.get(repeatKey(i)) ?? 0;
  const ranked = (fresh.length ? fresh : usable)
    // Without its layer yet, a pairing for a cold day is judged as if it had one.
    .map((pieces) => ({ pieces, value: score(pieces) + nudge(`${ctx.date}${pairOf(pieces)}`) - pieces.reduce((sum, i) => sum + used(i), 0) * 0.08 }))
    .sort((a, b) => b.value - a.value);
  // At most a few of each look go on, so eight black tees don't fill the list.
  const looks = new Map<string, number>();
  const shortlist = ranked.filter(({ pieces }) => {
    const key = pieces.map(lookKey).join('+');
    looks.set(key, (looks.get(key) ?? 0) + 1);
    return looks.get(key)! <= 2;
  }).slice(0, SHORTLIST);

  const jackets = byKind(allowed, 'outerwear');
  const hoodies = tops.filter(isOpenLayer);
  const shoes = byKind(allowed, 'shoes');
  const extras = byKind(allowed, 'accessories');

  /** Adds the piece that helps the outfit most, or none when nothing helps enough. */
  const withBest = (pieces: WardrobeItem[], from: WardrobeItem[], needed: boolean, atLeast = 0, turns = false): WardrobeItem[] => {
    let best: WardrobeItem[] = pieces;
    let bestValue = needed ? -Infinity : score(pieces) + atLeast;
    for (const piece of from) {
      const next = [...pieces, piece];
      if (rules.breaks(next)) continue;
      // One she always wears takes turns: another hat on each outfit, and each day.
      const turn = turns ? nudge(`${ctx.date}${piece.id}`) - (uses.get(piece.id) ?? 0) * 0.08 : 0;
      const value = score(next) - used(piece) * 0.06 + turn;
      if (value > bestValue) [best, bestValue] = [next, value];
    }
    return best;
  };
  const complete = (pairing: WardrobeItem[]): WardrobeItem[] => {
    let pieces = pairing;
    if (layered) {
      const over = (list: WardrobeItem[]) => list.filter((l) => goesOver(l, pieces));
      // In real cold a light jacket needs a hoodie under it, so the hoodie goes on first.
      const warmFirst = bitter && !pieces.some(isWarmTop);
      const first = over(warmFirst ? [...hoodies, ...jackets.filter((j) => !isLightJacket(j))] : [...hoodies, ...jackets]);
      const enough = (p: WardrobeItem[]) => (ctx.day ? warmEnough(p, ctx.day) : p.some((i) => i.category === 'outerwear' || isWarmTop(i)));
      pieces = withBest(pieces, first.length ? first : over(jackets), !enough(pieces));
      if (bitter && !pieces.some((i) => i.category === 'outerwear')) pieces = withBest(pieces, jackets.filter((j) => baseOf(pieces)?.subcategory !== 'Sports Bra' && !pieces.includes(j)), false, 0.005);
    }
    const fitting = shoes.filter((s) => !pieces.some((i) => clashes(i, s)));
    pieces = withBest(pieces, fitting.length ? fitting : shoes, true);
    // "Always wear a hat": every outfit gets one, whatever the day.
    let asked = false;
    for (const need of rules.needs) {
      if (pieces.some(need)) continue;
      const before = pieces;
      const from = [...extras, ...[...jackets, ...hoodies].filter((l) => goesOver(l, pieces))].filter(need);
      pieces = withBest(pieces, from, true, 0, true);
      asked ||= pieces !== before;
    }
    if (asked) return pieces;
    // A cap or bag only when it adds something, and never one she'd have to be told about twice.
    return withBest(pieces, extras.filter((e) => !(e.subcategory === 'Hat' && ctx.plan === 'work')), false, 0.004);
  };

  const picks: OutfitPick[] = [];
  const left = [...shortlist];
  while (picks.length < PICKS && left.length) {
    let best: { at: number; pieces: WardrobeItem[]; value: number } | null = null;
    left.forEach(({ pieces, value: rank }, at) => {
      const whole = complete(pieces);
      if (ctx.day && layered && [...jackets, ...hoodies].length && !warmEnough(whole, ctx.day)) return;
      if (bitter && whole.some(isLightJacket) && !whole.some(isWarmTop) && tops.some(isWarmTop)) return;
      const value = score(whole) + nudge(`${ctx.date}${pairOf(pieces)}`) + (rank - ranked[0].value) * 0.2 - whole.reduce((sum, i) => sum + used(i) * (i.category === 'tops' || i.category === 'bottoms' ? 0.12 : 0.05), 0);
      if (!best || value > best.value) best = { at, pieces: whole, value };
    });
    const found = best as { at: number; pieces: WardrobeItem[]; value: number } | null;
    if (!found) break;
    found.pieces.forEach((i) => {
      uses.set(repeatKey(i), used(i) + 1);
      if (repeatKey(i) !== i.id) uses.set(i.id, (uses.get(i.id) ?? 0) + 1);
    });
    const [top, bottoms] = left[found.at].pieces;
    picks.push(describe(ctx, found.pieces));
    // Each outfit has its own top and its own bottoms, while there are enough.
    const others = left.filter((l) => !l.pieces.includes(top) && !(bottoms && l.pieces.includes(bottoms)));
    const rest = others.length ? others : left.filter((_, i) => i !== found.at);
    left.splice(0, left.length, ...rest);
  }
  return picks;
}

const lower = (i: WardrobeItem) => pieceLabel(i).toLowerCase();

/** How to wear a piece, when there's something real to say. */
function tips(pieces: WardrobeItem[], cold: boolean, rainy: boolean): Record<string, string> {
  const notes: Record<string, string> = {};
  const [base, bottoms] = [baseOf(pieces), byKind(pieces, 'bottoms')[0]];
  const hoodie = pieces.find((i) => isOpenLayer(i) && i !== base);
  const jacket = byKind(pieces, 'outerwear')[0];
  const against = rainy ? 'against the rain' : 'against the cold';
  const buttons = (i: WardrobeItem) => /\bbutton/i.test(i.details?.looks ?? '');
  if (jacket && (hoodie || base?.subcategory === 'Hoodie')) notes[jacket.id] = cold || rainy ? `${buttons(jacket) ? 'Button it up' : 'Close it'} over the hoodie` : 'Wear it open over the hoodie';
  if (hoodie && !jacket) notes[hoodie.id] = cold || rainy ? `${buttons(hoodie) ? 'Button' : 'Zip'} it up ${against}` : 'Wear it open as a layer';
  const covered = Boolean(hoodie || jacket) && (cold || rainy);
  if (base?.category === 'tops' && bottoms && !covered && !isCropped(base) && ['T-Shirt', 'Tank Top', 'Button-Down', 'Blouse'].includes(base.subcategory) && volumeOf(bottoms) >= 2 && bottoms.subcategory !== 'Shorts' && bottoms.subcategory !== 'Sweatpants') {
    notes[base.id] = volumeOf(base) === 0 ? 'Tuck it in' : 'Half-tuck it to show the waist';
  }
  return notes;
}

const FOR_THE_DAY: Partial<Record<Occasion, string>> = { work: 'neat for work', evening: 'sharp for going out', weekend: 'easy for the weekend' };

/** Layers, hats and bags can stay home. The top, bottoms (or dress) and shoes can't. */
export function canLeaveOut(piece: WardrobeItem, pieces: WardrobeItem[]): boolean {
  return piece.category === 'accessories' || piece.category === 'outerwear' || (isOpenLayer(piece) && baseOf(pieces) !== piece);
}

/** The outfit in words: its name, why it works today and how to wear the pieces. */
export function describe(ctx: StylistContext, pieces: WardrobeItem[]): OutfitPick {
  const band = bandOf(ctx);
  const layered = isLayered(ctx, band);
  const [base, bottoms] = [baseOf(pieces), byKind(pieces, 'bottoms')[0]];
  const shoes = byKind(pieces, 'shoes')[0];
  const layers = upperOf(pieces).filter((i) => i !== base);
  const rainy = Boolean(ctx.day && isRainy(ctx.day));
  const ordered = [base, bottoms, shoes, ...layers, ...byKind(pieces, 'accessories')].filter((i): i is WardrobeItem => Boolean(i));

  const says: string[] = [];
  const bold = (i?: WardrobeItem) => (i ? i.colors.filter(isBold) : []);
  const echo = bold(shoes).find((c) => [base, bottoms, ...layers].some((i) => i?.colors.some((d) => colorFamily(d) === colorFamily(c))));
  if (echo) says.push(`The shoes pick up the ${echo.toLowerCase()}`);
  else if (base && bottoms && familyOf(base) === familyOf(bottoms)) says.push(`${base.colors[0]} head to toe keeps it simple`);
  else if (base && bottoms && !bold(base).length && !bold(bottoms).length) says.push(`${base.colors[0]} and ${bottoms.colors[0]?.toLowerCase()} are easy together`);
  else if (base && bottoms) {
    const [star, other] = bold(base).length ? [base, bottoms] : [bottoms, base];
    says.push(`The ${lower(star)} ${lower(star).endsWith('s') ? 'stand' : 'stands'} out against the ${lower(other)}`);
  }
  if (base && bottoms && volumeOf(bottoms) === 3 && (isCropped(base) || volumeOf(base) === 0)) says.push(`the ${isCropped(base) ? 'shorter' : 'fitted'} top balances the wide ${bottoms.subcategory === 'Shorts' ? 'shorts' : 'leg'}`);
  const star = [base, bottoms].find((i) => { const kind = i && kindOf(i); return kind && (KIND_FOR[ctx.plan][kind] ?? 0) >= 0.04; });
  if (star && says.length < 2 && ctx.plan in FOR_THE_DAY) says.push(`the ${lower(star)} ${lower(star).endsWith('s') ? 'keep' : 'keeps'} it ${FOR_THE_DAY[ctx.plan]}`);
  if (layered && layers.length) says.push(`the ${layers.map(lower).join(' and ')} ${layers.length > 1 ? 'keep' : 'keeps'} you warm${rainy ? ' in the rain' : ''}`);
  else if (band === 'hot' || band === 'warm') says.push('it stays light for the heat');
  const why = says.length > 1 ? `${says.slice(0, -1).join(', ')}, and ${says[says.length - 1]}.` : `${says[0] ?? 'An easy everyday outfit'}.`;
  return {
    itemIds: ordered.map((i) => i.id),
    title: buildTitle(ordered),
    why,
    notes: tips(pieces, band === 'cold' || band === 'freezing', rainy),
    by: 'app',
    sawDetails: ordered.some((i) => i.details),
  };
}
