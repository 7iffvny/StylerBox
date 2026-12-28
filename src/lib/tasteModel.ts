// A small model of Tiffany's taste, trained on her device from what she does: outfits she saves
// or wears are "yes", ideas she skips are "no", and hearted pieces and the outfit photos she
// likes are weaker "yes" signals. It is a logistic regression: each feature of an outfit
// (colours by where they're worn, colour pairs, light-over-dark, kinds of piece, particular
// pieces, likeness to her photos, and, once photo matching is on, how the pieces look) gets a
// weight, learned so that her "yes" outfits score high and her "no" outfits low.
//
// How the pieces look: photo matching gives every piece 512 numbers describing its look. Too many
// to learn from a few dozen answers, so the model first finds the few directions her own closet
// varies along most (boxy or slim, heavy or light, plain or busy: whatever they turn out to be,
// by principal components) and learns a weight for where her tops and bottoms sit on each. A new
// piece is then judged by its look before she has ever saved an outfit with it. It retrains whenever she gives it something new, in a few
// milliseconds. Nothing leaves the device.
import type { Category, DiaryEntry, InspirationPhoto, Outfit, Pattern, PieceDetails, StyleFeedback, WardrobeItem } from '../types';
import type { FoundPiece } from './lookAlike';
import { colorFamily, NAMED_COLORS } from './constants';
import { isCropped, volumeOf } from './pieceDetails';
import { hexToHsl } from './vision';

/** What the model needs to know about a piece; photo pieces have no id. */
export interface TastePiece {
  id?: string;
  category: Category | 'any';
  subcategory?: string;
  colors: string[];
  primaryHex?: string;
  pattern?: Pattern;
  /** Its look from photo matching, for photo pieces (closet pieces are looked up by id). */
  look?: ArrayLike<number>;
  /** What its photo showed (fit, fabric, how dressy), for closet pieces that have been looked at. */
  details?: PieceDetails;
  name?: string;
}

/** The directions her closet's looks vary along most, to describe a piece's look in a few numbers. */
export interface LookAxes {
  mean: Float32Array;
  axes: Float32Array[];
  /** How far pieces usually sit along each axis, so every axis counts the same. */
  spread: number[];
}

/** What the model needs to read looks: the axes and her pieces' looks by id. */
export interface LookContext {
  axes: LookAxes;
  looks: ReadonlyMap<string, ArrayLike<number>>;
}

interface TasteExample {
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
  /** For reading looks, when photo matching is on. Kept in memory only, like the model. */
  look?: LookContext | null;
}

/** How many look directions to learn: enough to tell shapes apart, few enough to learn quickly. */
const LOOK_AXES = 6;

/**
 * The directions a set of looks varies along most (principal components, by power iteration).
 * Null when there are too few pieces to tell.
 */
export function lookAxes(looks: ArrayLike<number>[], count = LOOK_AXES): LookAxes | null {
  const n = looks.length;
  if (n < Math.max(8, count + 2)) return null;
  const dim = looks[0].length;
  const mean = new Float32Array(dim);
  for (const v of looks) for (let i = 0; i < dim; i++) mean[i] += v[i] / n;
  const rows = looks.map((v) => {
    const r = new Float32Array(dim);
    for (let i = 0; i < dim; i++) r[i] = v[i] - mean[i];
    return r;
  });
  const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => {
    let t = 0;
    for (let i = 0; i < a.length; i++) t += a[i] * b[i];
    return t;
  };
  const random = rng(n * 131 + dim);
  const axes: Float32Array[] = [];
  const spread: number[] = [];
  for (let k = 0; k < count; k++) {
    let v = new Float32Array(dim).map(() => random() - 0.5);
    for (let iter = 0; iter < 60; iter++) {
      // v = Xᵀ X v, then take out the axes already found and rescale.
      const next = new Float32Array(dim);
      for (const r of rows) {
        const p = dot(r, v);
        for (let i = 0; i < dim; i++) next[i] += p * r[i];
      }
      for (const a of axes) {
        const p = dot(next, a);
        for (let i = 0; i < dim; i++) next[i] -= p * a[i];
      }
      const len = Math.sqrt(dot(next, next));
      if (!len) break;
      v = next.map((x) => x / len);
    }
    const proj = rows.map((r) => dot(r, v));
    const sd = Math.sqrt(proj.reduce((t, p) => t + p * p, 0) / n);
    if (!(sd > 1e-6)) break;
    axes.push(v);
    spread.push(sd);
  }
  return axes.length ? { mean, axes, spread } : null;
}

const positions = new WeakMap<LookAxes, WeakMap<object, number[]>>();

/** Where a look sits on each axis, in spreads, kept within ±2.5. */
export function lookPosition(look: ArrayLike<number>, axes: LookAxes): number[] {
  // Scoring a whole closet asks for the same few pieces thousands of times.
  const known = positions.get(axes) ?? new WeakMap<object, number[]>();
  positions.set(axes, known);
  const before = known.get(look);
  if (before) return before;
  const found = axes.axes.map((a, k) => {
    let t = 0;
    for (let i = 0; i < a.length; i++) t += (look[i] - axes.mean[i]) * a[i];
    return Math.max(-2.5, Math.min(2.5, t / axes.spread[k]));
  });
  known.set(look, found);
  return found;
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

const SHAPE_WORDS = ['fitted', 'regular', 'relaxed', 'wide'];
const FABRICS = ['denim', 'fleece', 'linen', 'twill', 'jersey', 'ribbed', 'nylon', 'knit', 'leather', 'wool', 'satin', 'corduroy'];

/** The features of an outfit, each with its value (mostly 1). */
export function outfitFeatures(pieces: TastePiece[], likeness?: number | null, look?: LookContext | null): Map<string, number> {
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
  // The shapes together, what they're made of and how dressy they are, so what she likes about
  // one pair of wide pants counts for the next one too.
  const shaped = (p?: TastePiece) => (p?.details?.fit ? (p as WardrobeItem) : undefined);
  const [top, bottoms] = [shaped(pieces.find((p) => p.category === 'tops')), shaped(lower)];
  if (top && bottoms) add(`shape:${isCropped(top) ? 'cropped' : SHAPE_WORDS[volumeOf(top)]}>${SHAPE_WORDS[volumeOf(bottoms)]}`);
  for (const p of [top, bottoms]) {
    const fabric = p && FABRICS.find((x) => p.details!.fabric.includes(x));
    if (p && fabric) add(`fab:${slot(p.category)}:${fabric}`, 0.6);
  }
  if (top && bottoms) add('dressy', Math.max(-1, Math.min(1, (top.details!.dressy + bottoms.details!.dressy) / 2 - 2)));
  if (look) {
    // How the top and the bottoms (or the dress) look, as their place on each look axis.
    for (const where of ['upper', 'lower', 'dress']) {
      const vecs = pieces
        .filter((p) => slot(p.category) === where)
        .map((p) => p.look ?? (p.id ? look.looks.get(p.id) : undefined))
        .filter((v): v is ArrayLike<number> => Boolean(v));
      if (!vecs.length) continue;
      const pos = vecs.map((v) => lookPosition(v, look.axes));
      for (let k = 0; k < pos[0].length; k++) {
        add(`look:${where}:${k}`, (pos.reduce((t, p) => t + p[k], 0) / pos.length) * 0.5);
      }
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
function trainTasteModel(
  examples: TasteExample[],
  counts: TasteModel['counts'],
  options: { epochs?: number; rate?: number; l2?: number; look?: LookContext | null } = {}
): TasteModel {
  const { epochs = 120, rate = 0.2, l2 = 0.02, look = null } = options;
  const data = examples.map((e) => ({ x: outfitFeatures(e.pieces, e.likeness, look), y: e.label, w: e.weight }));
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
  return { weights, bias: Number(bias.toFixed(4)), confidence: Number(Math.min(1, taught / 15).toFixed(3)), counts, look };
}

/** How much she'd like an outfit, 0 to 1. */
export function predictTaste(model: TasteModel, pieces: TastePiece[], likeness?: number | null): number {
  let z = model.bias;
  for (const [k, v] of outfitFeatures(pieces, likeness, model.look)) z += (model.weights[k] ?? 0) * v;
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
  /** Each piece's look from photo matching, by item id, when it's on. */
  itemLooks?: ReadonlyMap<string, ArrayLike<number>>;
}

/** Turns everything she has done into training examples. */
function buildTasteExamples(src: TasteSources): { examples: TasteExample[]; counts: TasteModel['counts'] } {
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
  const skippedKeys = new Set(src.feedback.filter((f) => f.verdict === 'skipped').map((f) => f.id));
  for (const d of src.diary) {
    if (d.itemIds.length && addOutfit(d.itemIds, 1, 0.6)) counts.worn++;
    // The ones she passed over that morning before wearing this: she liked them less, no more than that.
    for (const key of d.passedOver ?? []) {
      if (!skippedKeys.has(key) && !savedKeys.has(key)) addOutfit(key.split('|'), 0, 0.25);
    }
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
        look: p.look,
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
  const looks = src.itemLooks;
  const axes = looks?.size ? lookAxes(src.items.map((i) => looks.get(i.id)).filter((v): v is ArrayLike<number> => Boolean(v))) : null;
  return trainTasteModel(examples, counts, { look: axes && looks ? { axes, looks } : null });
}

const title = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());
const SLOT_WORDS: Record<string, string> = { upper: 'tops', lower: 'bottoms', dress: 'dresses', shoes: 'shoes', accessories: 'accessories' };
const TONE_WORDS: Record<string, string> = { light: 'Light', mid: 'mid-tone', dark: 'dark' };

/** A feature in plain words, or null for ones not worth showing. */
export function describeFeature(key: string, items: ReadonlyMap<string, WardrobeItem>): string | null {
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
    case 'shape': {
      const [a, b] = rest.split('>');
      return `${title(a)} top, ${b} bottoms`;
    }
    case 'fab':
      return rest.startsWith('upper') ? `${title(rest.slice(6))} tops` : `${title(rest.slice(6))} bottoms`;
    case 'piece':
      return items.get(rest)?.name ?? null;
    case 'pat':
      return `${title(rest)} pattern`;
    default:
      // Look axes have no words; lookFavorites shows them as pieces instead.
      if (key === 'dressy') return null;
      return key === 'photo' ? 'Looks like your photos' : null;
  }
}

/** What the model learned, in words: the strongest likes and dislikes. */
export function explainTaste(
  model: TasteModel,
  items: WardrobeItem[],
  max = 5,
  /** Features to leave out, without the next ones moving up into their place. */
  leaveOut: (feature: string, weight: number, text: string) => boolean = () => false
): { likes: string[]; dislikes: string[] } {
  const byId = new Map(items.map((i) => [i.id, i]));
  const ranked = Object.entries(model.weights)
    .map(([k, w]) => ({ k, text: describeFeature(k, byId), w }))
    .filter((e): e is { k: string; text: string; w: number } => Boolean(e.text));
  const pick = (list: typeof ranked) => {
    const top = [...new Set(list.map((e) => e.text))].slice(0, max);
    return top.filter((text) => list.some((e) => e.text === text && !leaveOut(e.k, e.w, text)));
  };
  return {
    likes: pick(ranked.filter((e) => e.w > 0.15).sort((a, b) => b.w - a.w)),
    // Until she skips an idea, the only "no"s are made-up pairings she never chose, which aren't
    // things she passes on.
    dislikes: model.counts.skipped > 0 ? pick(ranked.filter((e) => e.w < -0.15).sort((a, b) => a.w - b.w)) : [],
  };
}

/**
 * The pieces whose look fits what she likes best, judged by look alone (not colour or name),
 * strongest first. Empty until the model has learned from looks.
 */
export function lookFavorites(model: TasteModel, items: WardrobeItem[], max = 6): WardrobeItem[] {
  const look = model.look;
  if (!look) return [];
  const scored: Array<{ item: WardrobeItem; score: number }> = [];
  for (const item of items) {
    const where = slot(item.category);
    const v = look.looks.get(item.id);
    if (!v || (where !== 'upper' && where !== 'lower' && where !== 'dress')) continue;
    const pos = lookPosition(v, look.axes);
    let score = 0;
    pos.forEach((p, k) => (score += (model.weights[`look:${where}:${k}`] ?? 0) * p * 0.5));
    scored.push({ item, score });
  }
  return scored
    .filter((s) => s.score > 0.15)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((s) => s.item);
}

