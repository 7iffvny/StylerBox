// Photo matching: finds the pieces in an outfit photo and the pieces in her closet that look
// like them. Two free, open-source models run on the device (see scripts/copy-bg-assets.mjs):
//  - SegFormer B2 "clothes" marks which pixels are the top, bottoms, shoes, hat or bag,
//  - Marqo FashionCLIP's image half turns a clothing photo into 512 numbers, a "look"; two
//    photos of pieces that look alike get looks that point the same way.
// Nothing leaves the device.
import type { Category, WardrobeItem } from '../types';
import { loadModel } from './onnxModels';
import { findNearestColorName, loadImageElement } from './vision';

export const CLIP_FILE = 'fashion-clip-vision-int8.onnx';
export const SEG_FILE = 'segformer-b2-clothes-q8.onnx';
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
/** Labels that mean a person is in the photo: hair, face, legs and arms. */
const PERSON_LABELS = new Set([2, 11, 12, 13, 14, 15]);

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

export const KIND_LABEL: Record<PieceKind, string> = {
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
  bag: 0.004,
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

/**
 * Turns the model's label grid into one region per kind of piece: left and right shoes count as
 * one, and so do a skirt and pants. Tiny specks are dropped.
 */
export function regionsFromLabels(labels: ArrayLike<number>, w: number, h: number): PieceRegion[] {
  const found = new Map<PieceKind, PieceRegion & { count: number }>();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const kind = LABEL_KIND[labels[y * w + x]];
      if (!kind) continue;
      const r = found.get(kind);
      if (!r) {
        found.set(kind, { kind, x0: x, y0: y, x1: x, y1: y, share: 0, count: 1 });
      } else {
        r.x0 = Math.min(r.x0, x);
        r.y0 = Math.min(r.y0, y);
        r.x1 = Math.max(r.x1, x);
        r.y1 = Math.max(r.y1, y);
        r.count++;
      }
    }
  }
  const out: PieceRegion[] = [];
  for (const r of found.values()) {
    const share = r.count / (w * h);
    if (share < MIN_SHARE[r.kind]) continue;
    out.push({ kind: r.kind, x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1, share: Number(share.toFixed(4)) });
  }
  const order: PieceKind[] = ['top', 'dress', 'bottom', 'shoes', 'hat', 'bag', 'scarf'];
  return out.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

/** Whether the label grid shows a person (face, hair, arms or legs) and not just a garment. */
export function showsPerson(labels: ArrayLike<number>): boolean {
  let n = 0;
  for (let i = 0; i < labels.length; i++) if (PERSON_LABELS.has(labels[i])) n++;
  return n / labels.length > 0.01;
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
  /** Its main colour, by name from the app's colour list. */
  color: string;
  hex: string;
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
  return { labels: argmaxLabels(logits.data as Float32Array, n, gh * gw), size: gw };
}

/** Cuts one piece out of the photo onto white, with its main colour. */
function cutOut(
  src: HTMLCanvasElement,
  labels: Uint8Array,
  grid: number,
  region: PieceRegion
): { piece: HTMLCanvasElement; hex: string; box: FoundPiece['box'] } {
  const sx = src.width / grid;
  const sy = src.height / grid;
  const pad = 1;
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
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let py = 0; py < h; py++) {
    const gy = Math.min(grid - 1, Math.floor((y + py) / sy));
    for (let px = 0; px < w; px++) {
      const gx = Math.min(grid - 1, Math.floor((x + px) / sx));
      const i = (py * w + px) * 4;
      if (LABEL_KIND[labels[gy * grid + gx]] === region.kind) {
        r += d[i];
        g += d[i + 1];
        b += d[i + 2];
        n++;
      } else {
        d[i] = d[i + 1] = d[i + 2] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  const hex = n
    ? `#${[r, g, b].map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('')}`.toUpperCase()
    : '#8F9299';
  const box: FoundPiece['box'] = [x / src.width, y / src.height, w / src.width, h / src.height].map((v) =>
    Number(v.toFixed(3))
  ) as FoundPiece['box'];
  return { piece: c, hex, box };
}

/** Finds the pieces in an outfit photo and reads how each one looks. */
export async function findPiecesInPhoto(dataUrl: string): Promise<FoundPiece[]> {
  const src = await photoCanvas(dataUrl);
  const { labels, size } = await labelGrid(src);
  const pieces: FoundPiece[] = [];
  for (const region of regionsFromLabels(labels, size, size)) {
    const { piece, hex, box } = cutOut(src, labels, size, region);
    pieces.push({
      kind: region.kind,
      box,
      share: region.share,
      color: findNearestColorName(hex).name,
      hex,
      look: await lookOf(piece),
    });
  }
  return pieces;
}

/**
 * The look of one closet piece from its photo. Store photos of the piece alone are read whole;
 * when someone is wearing it, only that piece is cut out, so a hoodie on a model in matching
 * shorts reads as the hoodie.
 */
export async function lookOfItem(item: WardrobeItem): Promise<Float32Array> {
  const src = await photoCanvas(item.thumbnailDataUrl || item.imageDataUrl);
  const kind = itemKind(item);
  if (kind) {
    const { labels, size } = await labelGrid(src, SEG_SIZE_ITEM);
    if (showsPerson(labels)) {
      const region = regionsFromLabels(labels, size, size).find((r) => r.kind === kind);
      if (region) return lookOf(cutOut(src, labels, size, region).piece);
    }
  }
  return lookOf(src);
}
