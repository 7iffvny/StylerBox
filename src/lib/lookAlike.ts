// Photo matching: finds the pieces in an outfit photo and the pieces in her closet that look
// like them. Two free, open-source models run on the device (see scripts/copy-bg-assets.mjs):
//  - SegFormer B2 "clothes" marks which pixels are the top, bottoms, shoes, hat or bag,
//  - Marqo FashionCLIP's image half turns a clothing photo into 512 numbers, a "look"; two
//    photos of pieces that look alike get looks that point the same way.
// Nothing leaves the device.
import type { Category, WardrobeItem } from '../types';
import { loadModel } from './onnxModels';
import { findPanels, joinedParts, splitLayers, type Part, type Panel } from './photoPanels';
import { findNearestColorName, loadImageElement } from './vision';

const CLIP_FILE = 'fashion-clip-vision-int8.onnx';
const SEG_FILE = 'segformer-b2-clothes-q8.onnx';
/** Both models together, for the one-time download note. */
export const LOOK_ALIKE_MB = 116;

const CLIP_SIZE = 224;
const CLIP_MEAN = [0.48145466, 0.4578275, 0.40821073];
const CLIP_STD = [0.26862954, 0.26130258, 0.27577711];
/** Outfit photos are read at full size; closet photos only need the piece's rough outline. */
const SEG_SIZE = 512;
const SEG_SIZE_ITEM = 320;
const SEG_MEAN = [0.485, 0.456, 0.406];
const SEG_STD = [0.229, 0.224, 0.225];
/** Longest side the photo is read at; more only slows it down. */
const READ_MAX = 900;

export type PieceKind = 'top' | 'bottom' | 'dress' | 'shoes' | 'hat' | 'bag' | 'scarf';

/** The SegFormer labels worth matching. Hair, skin, sunglasses and belts are left out. */
const LABEL_KIND: Record<number, PieceKind> = {
  1: 'hat',
  4: 'top',
  5: 'bottom',
  6: 'bottom',
  7: 'dress',
  9: 'shoes',
  10: 'shoes',
  16: 'bag',
  17: 'scarf',
};
/** The model's labels for bare legs. */
const LEG_LABELS = new Set([12, 13]);

/** Which of her categories a piece in a photo can be. An upper piece may be a top or a jacket. */
export const KIND_CATEGORIES: Record<PieceKind, Category[]> = {
  top: ['tops', 'outerwear'],
  bottom: ['bottoms'],
  dress: ['dresses'],
  shoes: ['shoes'],
  hat: ['accessories'],
  bag: ['accessories'],
  scarf: ['accessories'],
};

const KIND_LABEL: Record<PieceKind, string> = {
  top: 'Top',
  bottom: 'Bottoms',
  dress: 'Dress',
  shoes: 'Shoes',
  hat: 'Hat',
  bag: 'Bag',
  scarf: 'Scarf',
};

/** The least share of the photo a piece must cover to count; shoes and hats are small. */
const MIN_SHARE: Record<PieceKind, number> = {
  top: 0.015,
  bottom: 0.015,
  dress: 0.03,
  shoes: 0.002,
  hat: 0.002,
  // A coffee cup in hand reads as a very small bag.
  bag: 0.012,
  scarf: 0.004,
};

/** The kind of piece a closet item is, to find it in its own photo when someone is wearing it. */
export function itemKind(item: Pick<WardrobeItem, 'category' | 'subcategory'>): PieceKind | null {
  switch (item.category) {
    case 'tops':
    case 'outerwear':
      return 'top';
    case 'bottoms':
      return 'bottom';
    case 'dresses':
      return 'dress';
    case 'shoes':
      return 'shoes';
    default: {
      const sub = (item.subcategory || '').toLowerCase();
      if (/hat|cap|beanie/.test(sub)) return 'hat';
      if (/bag|tote|purse|backpack/.test(sub)) return 'bag';
      if (/scarf/.test(sub)) return 'scarf';
      return null;
    }
  }
}

/** Two tops worn together: the shirt that's open, and the tee or tank under it. */
export type Layer = 'over' | 'under';

/** The name a piece goes by on screen. */
export const kindLabel = (piece: Pick<FoundPiece, 'kind' | 'layer'>): string =>
  piece.layer ? { over: 'Over', under: 'Under' }[piece.layer] : KIND_LABEL[piece.kind];

export interface PieceRegion {
  kind: PieceKind;
  /** Bounds on the label grid, inclusive. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Share of the photo it covers. */
  share: number;
}

/** A piece's cells on the label grid, with the bounds and share it covers. */
interface CutRegion extends PieceRegion {
  cells: number[];
  layer?: Layer;
}

function regionOf(kind: PieceKind, cells: number[], w: number, h: number, layer?: Layer): CutRegion {
  const r: CutRegion = { kind, x0: w, y0: h, x1: 0, y1: 0, share: Number((cells.length / (w * h)).toFixed(4)), cells };
  for (const c of cells) {
    const [x, y] = [c % w, Math.floor(c / w)];
    r.x0 = Math.min(r.x0, x);
    r.x1 = Math.max(r.x1, x);
    r.y0 = Math.min(r.y0, y);
    r.y1 = Math.max(r.y1, y);
  }
  if (layer) r.layer = layer;
  return r;
}

const KIND_ORDER: PieceKind[] = ['top', 'dress', 'bottom', 'shoes', 'hat', 'bag', 'scarf'];
/** Kinds where two shapes in one picture are two pieces. Shoes come in twos anyway. */
const APART_KINDS = new Set<PieceKind>(['top', 'dress', 'bottom']);

/**
 * Turns the model's label grid into the pieces it shows. Left and right shoes count as one, and
 * so do a skirt and pants; a shirt worn and another laid out beside it are two. Tiny specks are
 * dropped.
 */
export function regionsFromLabels(labels: ArrayLike<number>, w: number, h: number): CutRegion[] {
  const byKind = new Map<PieceKind, Uint8Array>();
  for (let i = 0; i < w * h; i++) {
    const kind = LABEL_KIND[labels[i]];
    if (!kind) continue;
    let grid = byKind.get(kind);
    if (!grid) byKind.set(kind, (grid = new Uint8Array(w * h)));
    grid[i] = 1;
  }
  const out: CutRegion[] = [];
  for (const [kind, grid] of byKind) {
    const parts: Part[] = joinedParts(grid, w, h, Math.max(1, Math.round(w / 32)));
    const groups = APART_KINDS.has(kind) ? parts.map((p) => p.cells) : [parts.flatMap((p) => p.cells)];
    for (const cells of groups) {
      if (cells.length / (w * h) >= MIN_SHARE[kind]) out.push(regionOf(kind, cells, w, h));
    }
  }
  return out.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || b.share - a.share);
}

export type BottomLength = 'short' | 'full';

/**
 * Whether bottoms in a photo are shorts or full length: bare leg showing below them means
 * shorts. Undefined when the photo can't tell (cut off at the knee, or no legs in sight).
 */
export function bottomLength(labels: ArrayLike<number>, w: number, h: number, region: PieceRegion): BottomLength | undefined {
  const span = region.x1 - region.x0 + 1;
  const x0 = Math.max(0, region.x0 - Math.round(span * 0.15));
  const x1 = Math.min(w - 1, region.x1 + Math.round(span * 0.15));
  let bottomArea = 0;
  for (let y = region.y0; y <= region.y1; y++) {
    for (let x = region.x0; x <= region.x1; x++) if (LABEL_KIND[labels[y * w + x]] === 'bottom') bottomArea++;
  }
  let legBelow = 0;
  for (let y = region.y1 - Math.round((region.y1 - region.y0) * 0.1); y < h; y++) {
    for (let x = x0; x <= x1; x++) if (LEG_LABELS.has(labels[y * w + x])) legBelow++;
  }
  if (!bottomArea) return undefined;
  if (legBelow / bottomArea >= 0.15) return 'short';
  // Running to the photo's edge, the bottoms could still be shorts cut off by the frame.
  if (region.y1 >= h - 2) return undefined;
  return 'full';
}

/** The label with the highest score at each point of the model's [labels, h, w] output. */
export function argmaxLabels(logits: ArrayLike<number>, labels: number, area: number): Uint8Array {
  const out = new Uint8Array(area);
  for (let i = 0; i < area; i++) {
    let best = 0;
    let bestScore = logits[i];
    for (let c = 1; c < labels; c++) {
      const v = logits[c * area + i];
      if (v > bestScore) {
        bestScore = v;
        best = c;
      }
    }
    out[i] = best;
  }
  return out;
}

/** How much surer of "hat" than "hair" the model must be: a real cap scores over 4, black hair read as a hat about 1. */
const HAT_MARGIN = 2.5;

/** Turns a hat back into hair when the model could hardly tell which it was. */
export function dropDoubtfulHat(labels: Uint8Array, logits: ArrayLike<number>): Uint8Array {
  const [HAT, HAIR] = [1, 2];
  const area = labels.length;
  let n = 0;
  let sum = 0;
  for (let i = 0; i < area; i++) {
    if (labels[i] !== HAT) continue;
    n++;
    sum += logits[HAT * area + i] - logits[HAIR * area + i];
  }
  return n && sum / n < HAT_MARGIN ? labels.map((l) => (l === HAT ? HAIR : l)) : labels;
}

/** RGBA pixels to the normalised channels-first numbers a model expects. */
export function toModelInput(rgba: ArrayLike<number>, size: number, mean: number[], std: number[]): Float32Array {
  const area = size * size;
  const out = new Float32Array(3 * area);
  for (let i = 0; i < area; i++) {
    for (let c = 0; c < 3; c++) out[c * area + i] = (rgba[i * 4 + c] / 255 - mean[c]) / std[c];
  }
  return out;
}

/** Scales a look to length 1, so comparing two is a plain dot product. */
export function normalizeVec(v: ArrayLike<number>): Float32Array {
  let sum = 0;
  for (let i = 0; i < v.length; i++) sum += v[i] * v[i];
  const len = Math.sqrt(sum) || 1;
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] / len;
  return out;
}

/** How alike two looks are: 1 the same, around 0.5 unrelated clothes. */
export function similarity(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

export type MatchLabel = 'close' | 'similar' | 'loose';

/**
 * Words for how alike two pieces look. Set on Uniqlo store photos against photos of people
 * wearing them: the same piece mostly scores 0.85 to 0.95, the same kind of piece in a like
 * colour 0.75 to 0.9, and a different kind or colour below 0.7.
 */
export const MATCH_THRESHOLDS: Record<MatchLabel, number> = { close: 0.88, similar: 0.8, loose: 0.72 };

export function matchLabel(sim: number): MatchLabel | null {
  if (sim >= MATCH_THRESHOLDS.close) return 'close';
  if (sim >= MATCH_THRESHOLDS.similar) return 'similar';
  if (sim >= MATCH_THRESHOLDS.loose) return 'loose';
  return null;
}

export const MATCH_WORDS: Record<MatchLabel, string> = {
  close: 'Very close',
  similar: 'Similar',
  loose: 'Loosely similar',
};

/** A piece found in an outfit photo. */
export interface FoundPiece {
  kind: PieceKind;
  /** Where it is in the photo, as shares of its width and height: [x, y, w, h]. */
  box: [number, number, number, number];
  share: number;
  /** Bottoms only: shorts or full length, when the photo shows which. */
  length?: BottomLength;
  /** Its main colour, by name from the app's colour list. */
  color: string;
  hex: string;
  /**
   * Its colours, main first: a second one only when it covers a good part of the piece (a
   * white tee under an open black shirt). Missing on pieces read before it was added.
   */
  colors?: string[];
  /** Tops worn in layers: which one this is. Missing when it's worn on its own. */
  layer?: Layer;
  look: Float32Array;
}

// ---------------------------------------------------------------- browser-only from here

/** Loads both models, telling how far the download is (0 to 1). */
export async function loadLookModels(onProgress?: (share: number) => void): Promise<void> {
  const parts = [0, 0];
  const sizes = [87.3, 28.8];
  const report = () => onProgress?.((parts[0] * sizes[0] + parts[1] * sizes[1]) / (sizes[0] + sizes[1]));
  await Promise.all([
    loadModel(CLIP_FILE, (s) => {
      parts[0] = s;
      report();
    }),
    loadModel(SEG_FILE, (s) => {
      parts[1] = s;
      report();
    }),
  ]);
  onProgress?.(1);
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas is not available.');
  return [c, ctx];
}

/** The photo at a readable size, on a canvas. */
async function photoCanvas(dataUrl: string): Promise<HTMLCanvasElement> {
  const img = await loadImageElement(dataUrl);
  const scale = Math.min(1, READ_MAX / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return c;
}

/** The look of a picture: fitted whole onto a white square, as store photos are. */
async function lookOf(src: HTMLCanvasElement): Promise<Float32Array> {
  const { ort, session } = await loadModel(CLIP_FILE);
  const [, ctx] = canvas(CLIP_SIZE, CLIP_SIZE);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, CLIP_SIZE, CLIP_SIZE);
  const scale = Math.min(CLIP_SIZE / src.width, CLIP_SIZE / src.height);
  const w = src.width * scale;
  const h = src.height * scale;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, (CLIP_SIZE - w) / 2, (CLIP_SIZE - h) / 2, w, h);
  const rgba = ctx.getImageData(0, 0, CLIP_SIZE, CLIP_SIZE).data;
  const input = new ort.Tensor('float32', toModelInput(rgba, CLIP_SIZE, CLIP_MEAN, CLIP_STD), [1, 3, CLIP_SIZE, CLIP_SIZE]);
  const out = await session.run({ [session.inputNames[0]]: input });
  return normalizeVec(out[session.outputNames[0]].data as Float32Array);
}

/** Which piece each part of the photo is, on the model's 128 × 128 grid. */
async function labelGrid(src: HTMLCanvasElement, size = SEG_SIZE): Promise<{ labels: Uint8Array; size: number }> {
  const { ort, session } = await loadModel(SEG_FILE);
  const [, ctx] = canvas(size, size);
  ctx.drawImage(src, 0, 0, size, size);
  const rgba = ctx.getImageData(0, 0, size, size).data;
  const input = new ort.Tensor('float32', toModelInput(rgba, size, SEG_MEAN, SEG_STD), [1, 3, size, size]);
  const out = await session.run({ [session.inputNames[0]]: input });
  const logits = out[session.outputNames[0]];
  const [, n, gh, gw] = logits.dims;
  const scores = logits.data as Float32Array;
  return { labels: dropDoubtfulHat(argmaxLabels(scores, n, gh * gw), scores), size: gw };
}

/** Cuts one piece out of the photo onto white, with its main colour. */
function cutOut(
  src: HTMLCanvasElement,
  grid: number,
  region: CutRegion
): { piece: HTMLCanvasElement; hex: string; colors: string[]; box: FoundPiece['box'] } {
  const sx = src.width / grid;
  const sy = src.height / grid;
  const pad = 1;
  const mine = new Set(region.cells);
  const gx0 = Math.max(0, region.x0 - pad);
  const gy0 = Math.max(0, region.y0 - pad);
  const gx1 = Math.min(grid - 1, region.x1 + pad);
  const gy1 = Math.min(grid - 1, region.y1 + pad);
  const x = Math.floor(gx0 * sx);
  const y = Math.floor(gy0 * sy);
  const w = Math.max(1, Math.ceil((gx1 + 1) * sx) - x);
  const h = Math.max(1, Math.ceil((gy1 + 1) * sy) - y);
  const [c, ctx] = canvas(w, h);
  ctx.drawImage(src, x, y, w, h, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  // Every few pixels of the piece, for its shades (plenty, and quick on a phone).
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 6000)));
  const samples: number[] = [];
  for (let py = 0; py < h; py++) {
    const gy = Math.min(grid - 1, Math.floor((y + py) / sy));
    for (let px = 0; px < w; px++) {
      const gx = Math.min(grid - 1, Math.floor((x + px) / sx));
      const i = (py * w + px) * 4;
      if (mine.has(gy * grid + gx)) {
        if (px % step === 0 && py % step === 0) samples.push(d[i], d[i + 1], d[i + 2]);
      } else {
        d[i] = d[i + 1] = d[i + 2] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  const { hex: mainHex, colors } = colorsOfShades(mainShades(samples));
  const hex = colors.length > 1 ? mainHex : litColor(samples);
  const box: FoundPiece['box'] = [x / src.width, y / src.height, w / src.width, h / src.height].map((v) =>
    Number(v.toFixed(3))
  ) as FoundPiece['box'];
  return { piece: c, hex, colors, box };
}

export interface Shade {
  rgb: [number, number, number];
  share: number;
}

const toHex = (rgb: readonly number[]) =>
  `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

/**
 * The main shades among a piece's pixels (flat r, g, b), biggest first: a few rounds of
 * k-means from spread-out starting points, so a small highlight or shadow gets its own group
 * instead of pulling the main colour off.
 */
export function mainShades(pixels: ArrayLike<number>, k = 3, rounds = 8): Shade[] {
  const n = Math.floor(pixels.length / 3);
  if (!n) return [];
  const px = (i: number): [number, number, number] => [pixels[i * 3], pixels[i * 3 + 1], pixels[i * 3 + 2]];
  const dist = (a: readonly number[], b: readonly number[]) =>
    (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  // Start from the middle brightness, then each next start is the pixel farthest from those so far.
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => {
    const la = pixels[a * 3] + pixels[a * 3 + 1] + pixels[a * 3 + 2];
    const lb = pixels[b * 3] + pixels[b * 3 + 1] + pixels[b * 3 + 2];
    return la - lb;
  });
  const centres: number[][] = [px(order[Math.floor(n / 2)])];
  while (centres.length < Math.min(k, n)) {
    let far = 0;
    let farD = -1;
    for (let i = 0; i < n; i++) {
      const d = Math.min(...centres.map((c) => dist(px(i), c)));
      if (d > farD) {
        farD = d;
        far = i;
      }
    }
    if (farD <= 0) break;
    centres.push(px(far));
  }
  const groups = new Int32Array(n);
  for (let round = 0; round < rounds; round++) {
    const sums = centres.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      const p = px(i);
      let best = 0;
      for (let c = 1; c < centres.length; c++) if (dist(p, centres[c]) < dist(p, centres[best])) best = c;
      groups[i] = best;
      const sum = sums[best];
      sum[0] += p[0];
      sum[1] += p[1];
      sum[2] += p[2];
      sum[3]++;
    }
    sums.forEach((sum, c) => {
      if (sum[3]) centres[c] = [sum[0] / sum[3], sum[1] / sum[3], sum[2] / sum[3]];
    });
  }
  const counts = centres.map(() => 0);
  for (let i = 0; i < n; i++) counts[groups[i]]++;
  return centres
    .map((c, i) => ({ rgb: c.map((v) => Math.round(v)) as [number, number, number], share: counts[i] / n }))
    .filter((s) => s.share > 0)
    .sort((a, b) => b.share - a.share);
}

/**
 * The colour of a one-colour piece as a store photo would show it: its brighter half, less the
 * very brightest, so folds and a dim room don't turn an olive shirt nearly black.
 */
export function litColor(pixels: ArrayLike<number>): string {
  const n = Math.floor(pixels.length / 3);
  if (!n) return '#8F9299';
  const light = (i: number) => pixels[i * 3] * 0.3 + pixels[i * 3 + 1] * 0.59 + pixels[i * 3 + 2] * 0.11;
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => light(a) - light(b));
  const lit = order.slice(Math.floor(n * 0.5), Math.max(Math.floor(n * 0.5) + 1, Math.floor(n * 0.9)));
  return toHex([0, 1, 2].map((c) => lit.reduce((sum, i) => sum + pixels[i * 3 + c], 0) / lit.length));
}

/**
 * The name for one shade of fabric. Muted shades are named by their tint and how light they
 * are, since fabric in real light rarely looks like the colour list's swatches: pale washed
 * jeans are a greyish blue (the swatch "Light Blue" is far bluer), khaki in shade is a dull
 * warm brown (nearest swatch: Olive), and a lit black bag is a dark grey (nearest: Espresso).
 * Clear colours use the nearest swatch.
 */
export function nameOfShade(rgb: readonly number[]): string {
  const [r, g, b] = rgb;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const chroma = max - min;
  const light = (max + min) / 2;
  // No tint: black, charcoal, grey or white by lightness.
  if (chroma < 12) return light < 70 ? 'Black' : light < 115 ? 'Charcoal' : light < 205 ? 'Gray' : 'White';
  // Olive in real light is nearly grey or brown, but its red never pulls ahead of its green.
  if (b === min && r - b >= 8 && r - g <= (r - b) * 0.2 && g - r < 30 && light < 140) return 'Olive';
  // White in a cool room has a faint blue cast.
  if (chroma < 25 && b === max && light >= 205) return 'White';
  // A cool blue tint: washed denim and faded navy.
  if (chroma < 40 && b === max && b - r >= 12) return light < 80 ? 'Navy' : light < 125 ? 'Denim' : 'Light Blue';
  // A warm tint (red over green over blue): khaki, tan, camel and browns.
  if (chroma < 70 && r >= g && g >= b && r - b >= 15) {
    if (light >= 205) return 'Cream';
    if (light >= 150) return 'Beige';
    if (light >= 90) return 'Tan';
    return light >= 55 ? 'Brown' : 'Espresso';
  }
  return findNearestColorName(toHex(rgb)).name;
}

/** Shades of one colour from dark to light: next to each other, they're one fabric in light and shade. */
const SHADE_STEPS = [
  ['Black', 'Charcoal', 'Gray', 'White'],
  ['Navy', 'Denim', 'Light Blue'],
  ['Espresso', 'Brown', 'Tan', 'Beige', 'Cream'],
];

/** True when two names are one step apart on the same scale (white sneakers' shaded side reads Gray). */
export function isShadeOf(a: string, b: string): boolean {
  return SHADE_STEPS.some((steps) => {
    const i = steps.indexOf(a);
    const j = steps.indexOf(b);
    return i >= 0 && j >= 0 && Math.abs(i - j) === 1;
  });
}

/** A colour as CIELAB, where distances match how different two colours look. */
function hexToLab(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16) || 0;
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92;
  });
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047);
  const y = f(r * 0.2126 + g * 0.7152 + b * 0.0722);
  const z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** How different two colours are. Tint counts for more than lightness, which changes with the light in the room. */
export function colorDistance(a: string, b: string): number {
  const [p, q] = [hexToLab(a), hexToLab(b)];
  return Math.hypot((p[0] - q[0]) * 0.7, (p[1] - q[1]) * 1.3, (p[2] - q[2]) * 1.3);
}

const OFF_WHITES = new Set(['White', 'Cream']);

/** Whether two colour names could be one piece in different light: white jeans read cream by a warm lamp. */
export function alikeInName(a: string, b: string): boolean {
  return a === b || isShadeOf(a, b) || (OFF_WHITES.has(a) && OFF_WHITES.has(b));
}

/** A second colour is named only when it covers at least this share of the piece. */
const SECOND_COLOR_SHARE = 0.3;
/** And differs from the main one by this much, so the folds of a dark shirt aren't a second colour. */
const SECOND_COLOR_GAP = 80;

/**
 * A piece's colour names from its shades, main first. Shades with the same name count
 * together (a light and a shaded side of the same jeans), and a second colour is named only
 * when it covers a good part of the piece.
 */
export function colorsOfShades(shades: Shade[]): { colors: string[]; hex: string } {
  const byName = new Map<string, { share: number; best: Shade }>();
  for (const shade of shades) {
    const name = nameOfShade(shade.rgb);
    const entry = byName.get(name);
    if (entry) entry.share += shade.share;
    else byName.set(name, { share: shade.share, best: shade });
  }
  const named = [...byName.entries()].sort((a, b) => b[1].share - a[1].share);
  if (!named.length) return { colors: [], hex: '#8F9299' };
  const colors = [named[0][0]];
  const main = named[0][1].best.rgb;
  const second = named.find(
    ([name, { share, best }], i) =>
      i > 0 &&
      share >= SECOND_COLOR_SHARE &&
      !isShadeOf(name, named[0][0]) &&
      Math.hypot(best.rgb[0] - main[0], best.rgb[1] - main[1], best.rgb[2] - main[2]) >= SECOND_COLOR_GAP
  );
  if (second) colors.push(second[0]);
  return { colors, hex: toHex(main) };
}

/** The most rows of one kind a photo gets: a collage of tops shouldn't fill the screen. */
const MAX_OF_KIND: Record<PieceKind, number> = { top: 3, bottom: 2, dress: 2, shoes: 1, hat: 1, bag: 1, scarf: 1 };

/** How far apart two photos of one piece can be in colour: olive in the sun and in a dim room. */
const NEAR_COLOR = 40;

/** Whether two pieces found in one picture are the same piece, or as good as: same kind, same colour. */
function samePiece(a: FoundPiece, b: FoundPiece): boolean {
  if (a.kind !== b.kind) return false;
  // An open shirt can be the plain top of the next photo, but never the tee under it.
  if (a.layer && b.layer && a.layer !== b.layer) return false;
  if (a.length && b.length && a.length !== b.length) return false;
  return alikeInName(a.color, b.color);
}

/**
 * The pieces of a whole picture with repeats joined: the olive shirt in all four photos of a
 * collage, or the jeans worn and laid out beside the outfit, are one piece whose look is the
 * average of what each photo showed. The kinds stay in order, the piece seen most first.
 */
export function joinSamePieces(pieces: FoundPiece[]): FoundPiece[] {
  const groups: FoundPiece[][] = [];
  for (const piece of [...pieces].sort((a, b) => b.share - a.share)) {
    const group = groups.find((g) => g.some((p) => samePiece(p, piece)) && colorDistance(g[0].hex, piece.hex) < NEAR_COLOR);
    if (group) group.push(piece);
    else groups.push([piece]);
  }
  const joined = groups.map((group): FoundPiece => {
    const main = group[0];
    if (group.length === 1) return main;
    const sum = new Float32Array(main.look.length);
    // The bigger it is in the picture, the more its look says.
    for (const p of group) p.look.forEach((v, i) => (sum[i] += v * Math.sqrt(p.share)));
    return {
      ...main,
      share: Number(group.reduce((n, p) => n + p.share, 0).toFixed(4)),
      length: group.find((p) => p.length)?.length,
      layer: group.find((p) => p.layer)?.layer,
      look: normalizeVec(sum),
    };
  });
  const counts = new Map<PieceKind, number>();
  return joined
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || b.share - a.share)
    .filter((p) => {
      const n = (counts.get(p.kind) ?? 0) + 1;
      counts.set(p.kind, n);
      return n <= MAX_OF_KIND[p.kind];
    });
}

/**
 * The colours of an outfit photo from the pieces found in it, biggest pieces first, so the
 * wall, the floor and an app's buttons in a screenshot never count.
 */
export function colorsFromPieces(pieces: FoundPiece[], max = 4): string[] {
  const out: string[] = [];
  for (const piece of [...pieces].sort((a, b) => b.share - a.share)) {
    for (const color of piece.colors ?? [piece.color]) {
      if (!out.includes(color)) out.push(color);
    }
  }
  return out.slice(0, max);
}

/** The average colour of each cell of a label grid laid over a picture. */
function cellColors(src: HTMLCanvasElement, grid: number): (cell: number) => [number, number, number] {
  const [, ctx] = canvas(grid, grid);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, grid, grid);
  const d = ctx.getImageData(0, 0, grid, grid).data;
  return (cell) => [d[cell * 4], d[cell * 4 + 1], d[cell * 4 + 2]];
}

/** One photo of a collage, on its own canvas. */
function cropPanel(src: HTMLCanvasElement, p: Panel): HTMLCanvasElement {
  const [c, ctx] = canvas(p.w, p.h);
  ctx.drawImage(src, p.x, p.y, p.w, p.h, 0, 0, p.w, p.h);
  return c;
}

/** The least share of the whole picture a piece needs for its look to be read. */
const SMUDGE = 0.001;

/** Finds the pieces in an outfit photo and reads how each one looks. */
export async function findPiecesInPhoto(dataUrl: string): Promise<FoundPiece[]> {
  const src = await photoCanvas(dataUrl);
  const whole = src.getContext('2d')!.getImageData(0, 0, src.width, src.height).data;
  const pieces: FoundPiece[] = [];
  const panels = findPanels(whole, src.width, src.height);
  for (const panel of panels) {
    const part = cropPanel(src, panel);
    const { labels, size } = await labelGrid(part);
    const colorAt = cellColors(part, size);
    const regions = regionsFromLabels(labels, size, size).flatMap((region) => {
      const layers = region.kind === 'top' ? splitLayers(region, colorAt, size, size) : null;
      if (!layers) return [region];
      return [regionOf('top', layers.over, size, size, 'over'), regionOf('top', layers.under, size, size, 'under')];
    });
    // A strip of an app with a profile picture in it can hold a tiny hat, but no outfit.
    if (panels.length > 1 && !regions.some((r) => APART_KINDS.has(r.kind))) continue;
    const [fx, fy] = [panel.w / src.width, panel.h / src.height];
    for (const region of regions) {
      // The shoes of someone small in one corner of a collage are a smudge: nothing can match them.
      if (region.share * fx * fy < SMUDGE) continue;
      const { piece, hex, colors, box } = cutOut(part, size, region);
      pieces.push({
        kind: region.kind,
        box: [panel.x / src.width + box[0] * fx, panel.y / src.height + box[1] * fy, box[2] * fx, box[3] * fy].map((v) =>
          Number(v.toFixed(3))
        ) as FoundPiece['box'],
        share: Number((region.share * fx * fy).toFixed(4)),
        length: region.kind === 'bottom' ? bottomLength(labels, size, size, region) : undefined,
        color: colors[0] ?? findNearestColorName(hex).name,
        hex,
        colors,
        layer: region.layer,
        look: await lookOf(piece),
      });
    }
  }
  return joinSamePieces(pieces);
}

/**
 * The look of one closet piece from its photo, and its colour there. The piece is cut out as
 * the ones in outfit photos are, so a shirt laid flat on a wide grey backdrop compares fairly
 * with one on a model, and a hoodie worn with matching shorts reads as the hoodie. Pieces the
 * model can't find are read whole.
 */
export async function lookOfItem(item: WardrobeItem): Promise<{ look: Float32Array; hex?: string }> {
  const src = await photoCanvas(item.thumbnailDataUrl || item.imageDataUrl);
  const kind = itemKind(item);
  if (kind) {
    const { labels, size } = await labelGrid(src, SEG_SIZE_ITEM);
    const region = regionsFromLabels(labels, size, size).find((r) => r.kind === kind);
    if (region) {
      const { piece, hex } = cutOut(src, size, region);
      return { look: await lookOf(piece), hex };
    }
  }
  return { look: await lookOf(src) };
}
