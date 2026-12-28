// Finds the product photos on an order page and pairs them with the pieces, whatever the
// store's layout: photos left of the text, above it, in a grid, on a card or on a tinted
// panel. Screenshots are searched by their pixels; PDFs say where their pictures are, and
// those spots are used instead. Nothing here depends on a particular store.
import type { Box } from './orderParse';
import { removeThinLines } from './orderParse';

/** The most common colour along the four edges of an RGBA image (the page's background). */
export function pageColor(rgba: ArrayLike<number>, w: number, h: number): [number, number, number] {
  const counts = new Map<number, { n: number; r: number; g: number; b: number }>();
  const add = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    const key = ((rgba[i] >> 4) << 8) | ((rgba[i + 1] >> 4) << 4) | (rgba[i + 2] >> 4);
    const e = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++;
    e.r += rgba[i];
    e.g += rgba[i + 1];
    e.b += rgba[i + 2];
    counts.set(key, e);
  };
  for (let x = 0; x < w; x++) {
    add(x, 0);
    add(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    add(0, y);
    add(w - 1, y);
  }
  let best = { n: 0, r: 255, g: 255, b: 255 };
  for (const e of counts.values()) if (e.n > best.n) best = e;
  return best.n ? [best.r / best.n, best.g / best.n, best.b / best.n] : [255, 255, 255];
}

export interface PhotoBlockOptions {
  /** Smallest photo side, as a share of the page width. */
  minSide?: number;
  /** Least spread of brightness inside a block; flat buttons and bars have next to none. */
  minSpread?: number;
}

/**
 * The photo-like areas on a page (an RGBA image, best shrunk to about 480 px wide first):
 * anything that isn't the page's background, with the text taken out, thin lines (dividers,
 * card outlines) dropped, and only areas big enough, not too long and thin, and with real
 * light and shade in them, unlike a flat button.
 */
export function photoBlocks(
  rgba: ArrayLike<number>,
  w: number,
  h: number,
  textBoxes: Box[],
  { minSide = 0.05, minSpread = 5 }: PhotoBlockOptions = {}
): Box[] {
  const bg = pageColor(rgba, w, h);
  const mask = new Uint8Array(w * h);
  for (let p = 0, i = 0; p < w * h; p++, i += 4) {
    const diff = Math.abs(rgba[i] - bg[0]) + Math.abs(rgba[i + 1] - bg[1]) + Math.abs(rgba[i + 2] - bg[2]);
    mask[p] = diff > 24 ? 1 : 0;
  }
  // Text is never a photo. The reader sometimes stretches a line's box over the photo beside
  // it, so only the columns of a box that look like text (mostly page) are taken out; a
  // column that's mostly filled in is photo.
  const isText = new Uint8Array(w * h);
  for (const b of textBoxes) {
    const x0 = Math.max(0, Math.floor(b.x0) - 1);
    const x1 = Math.min(w - 1, Math.ceil(b.x1) + 1);
    const y0 = Math.max(0, Math.floor(b.y0) - 1);
    const y1 = Math.min(h - 1, Math.ceil(b.y1) + 1);
    for (let x = x0; x <= x1; x++) {
      let filled = 0;
      for (let y = y0; y <= y1; y++) filled += mask[y * w + x];
      if (filled > (y1 - y0 + 1) * 0.7) continue;
      for (let y = y0; y <= y1; y++) {
        isText[y * w + x] = 1;
        mask[y * w + x] = 0;
      }
    }
  }
  removeThinLines(mask, w, h, 1);
  // Close small gaps (a white collar, text printed on a photo) so a photo is one block.
  const r = 2;
  const grown = dilate(mask, w, h, r);
  // Each block shrunk back by what closing the gaps added.
  const blocks = components(grown, w, h).map((b) => ({
    x0: Math.min(b.x0 + r, b.x1),
    y0: Math.min(b.y0 + r, b.y1),
    x1: Math.max(b.x1 - r, b.x0),
    y1: Math.max(b.y1 - r, b.y0),
  }));
  const least = Math.max(12, Math.round(w * minSide));
  const kept: Box[] = [];
  for (const b of blocks) {
    const bw = b.x1 - b.x0 + 1;
    const bh = b.y1 - b.y0 + 1;
    if (bw < least || bh < least) continue;
    if (bw / bh > 3 || bh / bw > 3) continue;
    if (brightnessSpread(rgba, w, b, isText) < minSpread) continue;
    kept.push(b);
  }
  // A block inside another (a logo on a banner) isn't a photo of its own.
  return kept.filter((b) => !kept.some((o) => o !== b && contains(o, b)));
}

function contains(outer: Box, inner: Box): boolean {
  return outer.x0 <= inner.x0 && outer.y0 <= inner.y0 && outer.x1 >= inner.x1 && outer.y1 >= inner.y1;
}

function dilate(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const pass = (src: Uint8Array, horizontal: boolean) => {
    const out = new Uint8Array(src.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!src[y * w + x]) continue;
        for (let k = -r; k <= r; k++) {
          const nx = horizontal ? x + k : x;
          const ny = horizontal ? y : y + k;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h) out[ny * w + nx] = 1;
        }
      }
    }
    return out;
  };
  return pass(pass(mask, true), false);
}

/** The bounds of each joined-up area of a mask. */
function components(mask: Uint8Array, w: number, h: number): Box[] {
  const seen = new Uint8Array(w * h);
  const out: Box[] = [];
  const stack: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || seen[start]) continue;
    const box = { x0: w, y0: h, x1: 0, y1: 0 };
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % w;
      const y = (p - x) / w;
      if (x < box.x0) box.x0 = x;
      if (x > box.x1) box.x1 = x;
      if (y < box.y0) box.y0 = y;
      if (y > box.y1) box.y1 = y;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && mask[q] && !seen[q]) {
          seen[q] = 1;
          stack.push(q);
        }
      }
    }
    out.push(box);
  }
  return out;
}

/** How much brightness varies inside a box, leaving text out (a black button with white words is flat). */
function brightnessSpread(rgba: ArrayLike<number>, w: number, b: Box, isText: Uint8Array): number {
  let n = 0;
  let sum = 0;
  let sq = 0;
  for (let y = b.y0; y <= b.y1; y++) {
    for (let x = b.x0; x <= b.x1; x++) {
      const p = y * w + x;
      if (isText[p]) continue;
      const i = p * 4;
      const l = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      sum += l;
      sq += l * l;
      n++;
    }
  }
  if (!n) return 0;
  const mean = sum / n;
  return Math.sqrt(Math.max(0, sq / n - mean * mean));
}

/**
 * Pairs each piece (where its text is) with a photo, each photo used once. Photos sit left of
 * or above their piece's text on order pages, so distance is measured to where the text
 * starts: a photo beside the text (sharing some height) that starts left of it, else the
 * nearest above it in the same column, then below. A photo right of where the text starts is
 * the next piece's. Nearest pairs are settled first.
 */
export function pairPhotos(pieces: Array<Box | null>, photos: Box[], pageWidth: number): Array<Box | null> {
  const pairs: Array<{ piece: number; photo: number; d: number }> = [];
  pieces.forEach((t, i) => {
    if (!t) return;
    photos.forEach((q, j) => {
      const overlap = Math.min(t.y1, q.y1) - Math.max(t.y0, q.y0);
      let d: number;
      const sideways = Math.max(0, q.x0 - t.x1, t.x0 - q.x1);
      if (overlap > 0) d = q.x0 < t.x0 ? Math.abs(t.x0 - q.x1) : (q.x0 - t.x0) * 2;
      else if (q.y1 <= t.y0) d = t.y0 - q.y1 + sideways;
      // Below the text is the next piece's photo more often than this one's.
      else d = (q.y0 - t.y1) * 1.5 + sideways;
      if (d <= pageWidth * 0.5) pairs.push({ piece: i, photo: j, d });
    });
  });
  pairs.sort((a, b) => a.d - b.d);
  const out: Array<Box | null> = pieces.map(() => null);
  const used = new Set<number>();
  for (const { piece, photo } of pairs) {
    if (out[piece] || used.has(photo)) continue;
    out[piece] = photos[photo];
    used.add(photo);
  }
  return out;
}
