// A small model of Tiffany's taste, trained on her device from what she does: outfits she saves
// or wears are "yes", ideas she skips are "no", and hearted pieces and the outfit photos she
// likes are weaker "yes" signals. It is a logistic regression: each feature of an outfit
// (colours by where they're worn, colour pairs, light-over-dark, kinds of piece, particular
// pieces, likeness to her photos) gets a weight, learned so that her "yes" outfits score high
// and her "no" outfits low. It retrains whenever she gives it something new, in a few
// milliseconds. Nothing leaves the device.
import type { Category, DiaryEntry, InspirationPhoto, Outfit, Pattern, StyleFeedback, WardrobeItem } from '../types';
import type { FoundPiece } from './lookAlike';
import { colorFamily, NAMED_COLORS } from './constants';
import { hexToHsl } from './vision';

/** What the model needs to know about a piece; photo pieces have no id. */
export interface TastePiece {
  id?: string;
  category: Category | 'any';
  subcategory?: string;
  colors: string[];
  primaryHex?: string;
  pattern?: Pattern;
}

export interface TasteExample {
  pieces: TastePiece[];
  /** 1 for an outfit she likes, 0 for one she doesn't. */
  label: 0 | 1;
  weight: number;
  /** Likeness to her outfit photos, 0 to 1, when photo matching is on. */
  likeness?: number | null;
}

export interface TasteModel {
  weights: Record<string, number>;
  bias: number;
  /** How much to trust it, 0 to 1, from how much she has taught it. */
  confidence: number;
  /** What it learned from, for the style board. */
  counts: { saved: number; skipped: number; worn: number; hearted: number; photos: number };
}

const PLAIN: Pattern[] = ['solid', 'denim', 'knit', 'textured'];
const NEUTRAL = new Set(NAMED_COLORS.filter((c) => c.neutral).map((c) => colorFamily(c.name)));

/** Where a piece is worn, so "tan bottoms" and "tan top" are learned apart. */
function slot(category: TastePiece['category']): string {
  if (category === 'tops' || category === 'outerwear') return 'upper';
  if (category === 'bottoms') return 'lower';
  if (category === 'dresses') return 'dress';
  return category;
}

function lightness(p: TastePiece): 'light' | 'mid' | 'dark' | null {
  if (!p.primaryHex) return null;
  const [, , l] = hexToHsl(p.primaryHex);
  return l >= 0.68 ? 'light' : l <= 0.32 ? 'dark' : 'mid';
}

/** The features of an outfit, each with its value (mostly 1). */
export function outfitFeatures(pieces: TastePiece[], likeness?: number | null): Map<string, number> {
  const f = new Map<string, number>();
  const add = (k: string, v = 1) => f.set(k, (f.get(k) ?? 0) + v);
  const fams = pieces.map((p) => (p.colors[0] ? colorFamily(p.colors[0]) : ''));

  pieces.forEach((p, i) => {
    if (p.id) add(`piece:${p.id}`);
    if (fams[i] && p.category !== 'any') add(`col:${slot(p.category)}:${fams[i]}`);
    if (p.pattern && !PLAIN.includes(p.pattern)) add(`pat:${p.pattern}`);
  });
  const distinct = [...new Set(fams.filter(Boolean))].sort();
  for (let i = 0; i < distinct.length; i++) {
    for (let j = i + 1; j < distinct.length; j++) add(`pair:${distinct[i]}+${distinct[j]}`);
  }
  const bold = distinct.filter((c) => !NEUTRAL.has(c)).length;
  add(`bold:${Math.min(bold, 2)}`);

  const upper = pieces.find((p) => slot(p.category) === 'upper');
  const lower = pieces.find((p) => slot(p.category) === 'lower');
  if (upper && lower) {
    const [a, b] = [lightness(upper), lightness(lower)];
    if (a && b) add(`tone:${a}>${b}`);
    if (upper.subcategory && lower.subcategory) {
      add(`kind:${upper.subcategory.toLowerCase()}+${lower.subcategory.toLowerCase()}`);
    }
  }
  if (likeness !== undefined && likeness !== null) {
    // 0.7 is "about as alike as any two pieces of the same kind"; above it counts for, below against.
    add('photo', Math.max(-1, Math.min(1, (likeness - 0.75) * 6)));
  }
  return f;
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/** A repeatable shuffle, so the same data always trains the same model. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Trains the model with plain gradient descent and a little L2, so no one feature runs away. */
export function trainTasteModel(
  examples: TasteExample[],
  counts: TasteModel['counts'],
  options: { epochs?: number; rate?: number; l2?: number } = {}
): TasteModel {
  const { epochs = 120, rate = 0.2, l2 = 0.02 } = options;
  const data = examples.map((e) => ({ x: outfitFeatures(e.pieces, e.likeness), y: e.label, w: e.weight }));
  const weights: Record<string, number> = {};
  let bias = 0;
  const random = rng(data.length * 7919 + 17);
  const order = data.map((_, i) => i);
  for (let epoch = 0; epoch < epochs; epoch++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const step = rate / (1 + epoch * 0.02);
    for (const idx of order) {
      const { x, y, w } = data[idx];
      let z = bias;
      for (const [k, v] of x) z += (weights[k] ?? 0) * v;
      const err = (sigmoid(z) - y) * w;
      bias -= step * err;
      for (const [k, v] of x) weights[k] = (weights[k] ?? 0) - step * (err * v + l2 * (weights[k] ?? 0));
    }
  }
  for (const k of Object.keys(weights)) {
    if (Math.abs(weights[k]) < 0.01) delete weights[k];
    else weights[k] = Number(weights[k].toFixed(4));
  }
  const taught = counts.saved + counts.skipped + counts.worn + counts.photos * 0.7 + counts.hearted * 0.3;
  return { weights, bias: Number(bias.toFixed(4)), confidence: Number(Math.min(1, taught / 15).toFixed(3)), counts };
}

/** How much she'd like an outfit, 0 to 1. */
export function predictTaste(model: TasteModel, pieces: TastePiece[], likeness?: number | null): number {
  let z = model.bias;
  for (const [k, v] of outfitFeatures(pieces, likeness)) z += (model.weights[k] ?? 0) * v;
  return sigmoid(z);
}

/** An outfit's likeness to her photos: the average over its main pieces (not shoes or extras). */
export function outfitLikeness(items: WardrobeItem[], likeness: ReadonlyMap<string, number>): number | null {
  const main = items.filter((i) => i.category !== 'shoes' && i.category !== 'accessories');
  const values = main.map((i) => likeness.get(i.id)).filter((v): v is number => v !== undefined);
  if (!values.length) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

const PHOTO_KIND_CATEGORY: Record<FoundPiece['kind'], Category> = {
  top: 'tops',
  bottom: 'bottoms',
  dress: 'dresses',
  shoes: 'shoes',
  hat: 'accessories',
  bag: 'accessories',
  scarf: 'accessories',
};

export interface TasteSources {
  items: WardrobeItem[];
  feedback: StyleFeedback[];
  outfits: Outfit[];
  diary: DiaryEntry[];
  photos: InspirationPhoto[];
  /** What photo matching found in each photo, by photo id, when it's on. */
  photoPieces?: ReadonlyMap<string, FoundPiece[]>;
  /** Each piece's likeness to her photos, when photo matching is on. */
  likeness?: ReadonlyMap<string, number>;
}

/** Turns everything she has done into training examples. */
export function buildTasteExamples(src: TasteSources): { examples: TasteExample[]; counts: TasteModel['counts'] } {
  const byId = new Map(src.items.map((i) => [i.id, i]));
  const examples: TasteExample[] = [];
  const counts = { saved: 0, skipped: 0, worn: 0, hearted: 0, photos: 0 };
  const lik = (items: WardrobeItem[]) => (src.likeness ? outfitLikeness(items, src.likeness) : null);
  const outfitOf = (ids: string[]) => ids.map((id) => byId.get(id)).filter((i): i is WardrobeItem => Boolean(i));
  const positiveKeys = new Set<string>();

  const addOutfit = (ids: string[], label: 0 | 1, weight: number) => {
    const items = outfitOf(ids);
    if (!items.length) return false;
    examples.push({ pieces: items, label, weight, likeness: lik(items) });
    if (label === 1) positiveKeys.add([...ids].sort().join('|'));
    return true;
  };

  // Saved outfits, and ideas saved or skipped (a saved idea is also a saved outfit: count it once).
  const savedKeys = new Set<string>();
  for (const o of src.outfits) {
    const key = [...o.itemIds].sort().join('|');
    if (savedKeys.has(key)) continue;
    savedKeys.add(key);
    if (addOutfit(o.itemIds, 1, 1)) counts.saved++;
  }
  for (const f of src.feedback) {
    if (f.verdict === 'saved') {
      if (savedKeys.has(f.id)) continue;
      savedKeys.add(f.id);
      if (addOutfit(f.id.split('|'), 1, 1)) counts.saved++;
    } else if (addOutfit(f.id.split('|'), 0, 1)) counts.skipped++;
  }
  // Days she wore something: what she actually puts on.
  for (const d of src.diary) {
    if (d.itemIds.length && addOutfit(d.itemIds, 1, 0.6)) counts.worn++;
  }
  // Hearted pieces, on their own.
  for (const item of src.items) {
    if (!item.favorite) continue;
    examples.push({ pieces: [item], label: 1, weight: 0.3, likeness: lik([item]) });
    counts.hearted++;
  }
  // Outfit photos: what photo matching found in them, or just their colours.
  for (const photo of src.photos) {
    const found = src.photoPieces?.get(photo.id);
    if (found?.length) {
      const pieces: TastePiece[] = found.map((p) => ({
        category: PHOTO_KIND_CATEGORY[p.kind],
        colors: [p.color],
        primaryHex: p.hex,
      }));
      // A photo is as alike to itself as it gets.
      examples.push({ pieces, label: 1, weight: 0.7, likeness: 0.95 });
      counts.photos++;
    } else if (photo.colors.length >= 2) {
      examples.push({ pieces: photo.colors.map((c) => ({ category: 'any' as const, colors: [c] })), label: 1, weight: 0.4 });
      counts.photos++;
    }
  }

  // Outfits she never chose, as mild "no"s, so the model learns what sets her choices apart.
  const positives = examples.filter((e) => e.label === 1).length;
  const tops = src.items.filter((i) => i.category === 'tops');
  const bottoms = src.items.filter((i) => i.category === 'bottoms');
  if (positives && tops.length && bottoms.length) {
    const random = rng(src.items.length * 31 + positives);
    const want = Math.max(8, Math.min(60, Math.round(positives * 1.5)));
    for (let tries = 0, made = 0; made < want && tries < want * 5; tries++) {
      const t = tops[Math.floor(random() * tops.length)];
      const b = bottoms[Math.floor(random() * bottoms.length)];
      if (positiveKeys.has([t.id, b.id].sort().join('|'))) continue;
      examples.push({ pieces: [t, b], label: 0, weight: 0.35, likeness: lik([t, b]) });
      made++;
    }
  }
  return { examples, counts };
}

/** Trains on everything she has done. Null until she has taught it something. */
export function learnTaste(src: TasteSources): TasteModel | null {
  const { examples, counts } = buildTasteExamples(src);
  if (!examples.some((e) => e.label === 1)) return null;
  return trainTasteModel(examples, counts);
}

const title = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());
const SLOT_WORDS: Record<string, string> = { upper: 'tops', lower: 'bottoms', dress: 'dresses', shoes: 'shoes', accessories: 'accessories' };
const TONE_WORDS: Record<string, string> = { light: 'Light', mid: 'mid-tone', dark: 'dark' };

/** A feature in plain words, or null for ones not worth showing. */
function describe(key: string, items: ReadonlyMap<string, WardrobeItem>): string | null {
  const [kind, rest] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  switch (kind) {
    case 'col': {
      const [s, color] = rest.split(':');
      return `${title(color)} ${SLOT_WORDS[s] ?? s}`;
    }
    case 'pair':
      return rest.split('+').map(title).join(' with ');
    case 'tone': {
      const [a, b] = rest.split('>');
      return `${title(TONE_WORDS[a])} top, ${TONE_WORDS[b]} bottoms`;
    }
    case 'kind':
      return rest.split('+').map(title).join(' with ');
    case 'piece':
      return items.get(rest)?.name ?? null;
    case 'pat':
      return `${title(rest)} pattern`;
    default:
      return key === 'photo' ? 'Looks like your photos' : null;
  }
}

/** What the model learned, in words: the strongest likes and dislikes. */
export function explainTaste(model: TasteModel, items: WardrobeItem[], max = 5): { likes: string[]; dislikes: string[] } {
  const byId = new Map(items.map((i) => [i.id, i]));
  const ranked = Object.entries(model.weights)
    .map(([k, w]) => ({ text: describe(k, byId), w }))
    .filter((e): e is { text: string; w: number } => Boolean(e.text));
  const pick = (list: typeof ranked) => [...new Set(list.map((e) => e.text))].slice(0, max);
  return {
    likes: pick(ranked.filter((e) => e.w > 0.15).sort((a, b) => b.w - a.w)),
    // Until she skips an idea, the only "no"s are made-up pairings she never chose, which aren't
    // things she passes on.
    dislikes: model.counts.skipped > 0 ? pick(ranked.filter((e) => e.w < -0.15).sort((a, b) => a.w - b.w)) : [],
  };
}
