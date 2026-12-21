import { FRAME_RATIO, frameFor, growIntoBackdrop, isFrameShaped, type FrameFor } from './photoFit';
import type {
  DetectedAttributes,
  DominantColor,
  DuplicateCheckResult,
  ItemMatch,
  VisualFingerprint,
  WardrobeItem,
} from '../types';
import { NAMED_COLORS, PATTERN_LABEL } from './constants';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h, s, l];
}

/** Hue, saturation and lightness of a hex colour, each from 0 to 1. */
export function hexToHsl(hex: string): [number, number, number] {
  return rgbToHsl(...hexToRgb(hex));
}

function colorDist(a: [number, number, number], b: [number, number, number]): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  // Redmean weighted distance for closer perceptual accuracy
  const rMean = (a[0] + b[0]) / 2;
  return Math.sqrt(
    (2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db
  );
}

export function findNearestColorName(hex: string): { name: string; hex: string } {
  const rgb = hexToRgb(hex);
  let best = NAMED_COLORS[0];
  let bestD = Infinity;
  for (const c of NAMED_COLORS) {
    const d = colorDist(rgb, hexToRgb(c.hex));
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return { name: best.name, hex: best.hex };
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image.'));
    img.src = src;
  });
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(blob);
  });
}

/** A plain colour swatch with a label, used as the photo when a piece has none. */
export function swatchImage(label: string, hex: string): string {
  const safe = (label || 'Item').replace(/[<>&"]/g, '').slice(0, 26);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">
    <rect width="400" height="400" fill="#F2EFEA"/>
    <circle cx="200" cy="176" r="70" fill="${hex}" stroke="rgba(28,25,23,0.14)" stroke-width="4"/>
    <text x="200" y="302" text-anchor="middle" font-family="Inter, sans-serif" font-size="22" font-weight="600" fill="#57534E">${safe}</text>
  </svg>`;
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
}

export async function fileToCompressedImages(file: File | Blob): Promise<{
  imageDataUrl: string;
  thumbnailDataUrl: string;
  fingerprint: VisualFingerprint;
}> {
  return dataUrlToProcessedImages(await blobToDataUrl(file));
}

/** Longest side of a saved photo, and of the thumbnail used in grids (sharp on retina screens). */
export const PHOTO_MAX = 1400;
export const THUMB_MAX = 720;

export interface TrimBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Finds the photo inside a plain border: the white page around a photo cropped from a
 * screenshot, or a lighter frame. A side is trimmed only when its plain strip stops at a
 * different plain colour (the photo's own backdrop), so a product photo's uniform
 * background is never eaten into. Returns null when there is nothing to trim.
 */
export function findTrimBox(data: ArrayLike<number>, w: number, h: number): TrimBox | null {
  const px = (x: number, y: number): [number, number, number] => {
    const i = (y * w + x) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };
  const close = (a: number[], b: number[], tol: number) =>
    Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) <= tol;

  // The box still being looked at; each side's lines only span it, so a strip along one
  // side doesn't stop the side next to it from being seen as plain.
  let x0 = 0;
  let y0 = 0;
  let x1 = w; // exclusive
  let y1 = h;

  const lineRange = (horizontal: boolean) => (horizontal ? [x0, x1] : [y0, y1]);

  /** The most common colour on a line (bucketed), with the share of the line it covers. */
  const lineMode = (horizontal: boolean, index: number): { color: number[]; share: number } | null => {
    const [start, end] = lineRange(horizontal);
    const len = end - start;
    if (len <= 0) return null;
    const step = Math.max(1, Math.floor(len / 160));
    const buckets = new Map<string, { n: number; r: number; g: number; b: number }>();
    for (let k = start; k < end; k += step) {
      const c = horizontal ? px(k, index) : px(index, k);
      const key = `${c[0] >> 4},${c[1] >> 4},${c[2] >> 4}`;
      const e = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
      e.n++;
      e.r += c[0];
      e.g += c[1];
      e.b += c[2];
      buckets.set(key, e);
    }
    let best = { n: 0, r: 0, g: 0, b: 0 };
    for (const e of buckets.values()) if (e.n > best.n) best = e;
    const color = [best.r / best.n, best.g / best.n, best.b / best.n];
    return { color, share: lineShare(horizontal, index, color) };
  };

  /** Share of a line within tolerance of a colour. */
  const lineShare = (horizontal: boolean, index: number, color: number[]): number => {
    const [start, end] = lineRange(horizontal);
    const len = end - start;
    if (len <= 0) return 0;
    const step = Math.max(1, Math.floor(len / 160));
    let n = 0;
    let match = 0;
    for (let k = start; k < end; k += step) {
      n++;
      if (close(horizontal ? px(k, index) : px(index, k), color, 18)) match++;
    }
    return match / n;
  };

  /**
   * True where the border clearly stops: the next few lines are mostly (65%+) not the
   * border colour. That's the photo's own backdrop, or a garment running right up to the
   * edge. A product on a backdrop the same colour as the border fades in gradually, so
   * it keeps its backdrop.
   */
  const borderEnds = (horizontal: boolean, index: number, dir: 1 | -1, edge: number[]): boolean => {
    for (let k = 0; k < 3; k++) {
      const line = index + dir * k;
      if (line < 0 || line >= (horizontal ? h : w)) break;
      if (lineShare(horizontal, line, edge) >= 0.35) return false;
    }
    return true;
  };

  /**
   * How many lines to cut from one side. The border is the edge line's main colour; lines
   * count as border while 90% of them is that colour, and up to 3 odd lines in a row (a
   * divider, a bit of text) are skipped over. It's cut only where the border clearly
   * stops, and never when the plain colour runs on (that's the backdrop itself).
   */
  const trimSide = (horizontal: boolean, from: number, dir: 1 | -1, limit: number): number => {
    const edgeMode = lineMode(horizontal, from);
    if (!edgeMode || edgeMode.share < 0.9) return 0;
    const edge = edgeMode.color;
    // Only a page colour (near white, or near black in dark mode) counts as a border, so a
    // photo's own gray or coloured backdrop is never cut into.
    const pageLike = Math.min(...edge) >= 238 || Math.max(...edge) <= 24;
    if (!pageLike) return 0;
    let lastBorder = 0; // lines from the edge that are border, counting the edge line
    let gap = 0;
    let depth = 1;
    for (; depth < limit; depth++) {
      if (lineShare(horizontal, from + dir * depth, edge) >= 0.9) {
        lastBorder = depth;
        gap = 0;
      } else if (++gap > 3) {
        break;
      }
    }
    if (lastBorder >= limit - 1) return 0; // all border colour: it's the photo's backdrop
    const cut = lastBorder + 1;
    return borderEnds(horizontal, from + dir * cut, dir, edge) ? cut : 0;
  };

  for (let pass = 0; pass < 2; pass++) {
    let changed = false;
    const top = trimSide(true, y0, 1, Math.floor(h * 0.45) - y0);
    if (top) { y0 += top; changed = true; }
    const bottom = trimSide(true, y1 - 1, -1, Math.floor(h * 0.45) - (h - y1));
    if (bottom) { y1 -= bottom; changed = true; }
    const left = trimSide(false, x0, 1, Math.floor(w * 0.45) - x0);
    if (left) { x0 += left; changed = true; }
    const right = trimSide(false, x1 - 1, -1, Math.floor(w * 0.45) - (w - x1));
    if (right) { x1 -= right; changed = true; }
    if (!changed) break;
  }
  if (x0 === 0 && y0 === 0 && x1 === w && y1 === h) return null;
  const box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  return box.w > w * 0.4 && box.h > h * 0.4 ? box : null;
}

/** Where the photo sits once plain borders are trimmed, in the image's own pixels. */
export function photoTrimBox(img: HTMLImageElement): TrimBox | null {
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  if (!W || !H) return null;
  // Look at a smaller copy: borders are big, so this is plenty and quick.
  const scale = Math.min(1, 400 / Math.max(W, H));
  const w = Math.max(1, Math.round(W * scale));
  const h = Math.max(1, Math.round(H * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const box = findTrimBox(ctx.getImageData(0, 0, w, h).data, w, h);
  if (!box) return null;
  // Back to full size, pulling in a pixel so no border line is left behind.
  const x = Math.min(W - 1, Math.ceil(box.x / scale) + (box.x ? 1 : 0));
  const y = Math.min(H - 1, Math.ceil(box.y / scale) + (box.y ? 1 : 0));
  const right = Math.max(x + 1, Math.floor((box.x + box.w) / scale) - (box.x + box.w < w ? 1 : 0));
  const bottom = Math.max(y + 1, Math.floor((box.y + box.h) / scale) - (box.y + box.h < h ? 1 : 0));
  return { x, y, w: right - x, h: bottom - y };
}

export async function dataUrlToProcessedImages(
  dataUrl: string,
  /**
   * Make it exactly 3:4, the shape of every frame a piece's photo is shown in, so no screen
   * has to fit it (see frameFor). Off for photos that aren't of one piece (My Style boards).
   */
  { frame = true, trim = true }: { frame?: boolean; /** Trim plain borders first. */ trim?: boolean } = {}
): Promise<{
  imageDataUrl: string;
  thumbnailDataUrl: string;
  fingerprint: VisualFingerprint;
}> {
  const loaded = await loadImageElement(dataUrl);
  const box = trim ? photoTrimBox(loaded) : null;
  // The part of the picture that is the photo, once borders are trimmed.
  let sx = box ? box.x : 0;
  let sy = box ? box.y : 0;
  let sw = box ? box.w : loaded.naturalWidth || 400;
  let sh = box ? box.h : loaded.naturalHeight || 400;
  if (frame && box && !isFrameShaped(sw, sh)) ({ x: sx, y: sy, w: sw, h: sh } = regrowIntoBackdrop(loaded, box));
  const plan = frame ? planFrame(loaded, sx, sy, sw, sh) : ({ kind: 'keep' } as FrameFor);
  if (plan.kind === 'crop') {
    if (plan.wide) {
      const w = sw * plan.keep;
      sx += (sw - w) / 2;
      sw = w;
    } else {
      const h = sh * plan.keep;
      sy += (sh - h) / 2;
      sh = h;
    }
  }
  // The saved photo's shape: the photo itself, or the 3:4 frame it's padded out to.
  const outW = plan.kind === 'pad' && !plan.wide ? sh * FRAME_RATIO : sw;
  const outH = plan.kind === 'pad' && plan.wide ? sw / FRAME_RATIO : sh;

  const resize = (maxDim: number, quality: number) => {
    const scale = Math.min(1, maxDim / Math.max(outW, outH, 1));
    const h = Math.max(1, Math.round(outH * scale));
    // A framed photo is exactly 3:4 to the pixel.
    const w = frame && plan.kind !== 'keep' ? Math.max(1, Math.round(h * FRAME_RATIO)) : Math.max(1, Math.round(outW * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingQuality = 'high';
      if (plan.kind === 'pad') {
        // Where the photo sits in the frame, and the space either side of it.
        const pw = plan.wide ? w : Math.round((sw / sh) * h);
        const ph = plan.wide ? Math.round((sh / sw) * w) : h;
        const px = Math.round((w - pw) / 2);
        const py = Math.round((h - ph) / 2);
        const sides: Array<[number, number, number, number, number, number, number, number]> = plan.wide
          ? [
              [sx, sy, sw, 1, 0, 0, w, py],
              [sx, sy + sh - 1, sw, 1, 0, py + ph, w, h - py - ph],
            ]
          : [
              [sx, sy, 1, sh, 0, 0, px, h],
              [sx + sw - 1, sy, 1, sh, px + pw, 0, w - px - pw, h],
            ];
        sides.forEach((side, k) => {
          if (plan.plain[k]) {
            // A plain edge stretched outward: seamless, shading and all.
            ctx.drawImage(loaded, ...side);
          } else {
            ctx.fillStyle = plan.colors[k];
            ctx.fillRect(side[4], side[5], side[6], side[7]);
          }
        });
        ctx.drawImage(loaded, sx, sy, sw, sh, px, py, pw, ph);
      } else {
        ctx.drawImage(loaded, sx, sy, sw, sh, 0, 0, w, h);
      }
    }
    return canvas.toDataURL('image/jpeg', quality);
  };

  const imageDataUrl = resize(PHOTO_MAX, 0.88);
  const thumbnailDataUrl = resize(THUMB_MAX, 0.84);
  const fingerprint = computeFingerprintFromImage(box || plan.kind !== 'keep' ? await loadImageElement(imageDataUrl) : loaded);

  return { imageDataUrl, thumbnailDataUrl, fingerprint };
}

/** How to make the photo part of a picture 3:4, read from a small copy of it. */
/** The trim box grown back into the photo's own backdrop toward 3:4 (see growIntoBackdrop). */
function regrowIntoBackdrop(img: HTMLImageElement, box: TrimBox): TrimBox {
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const scale = Math.min(1, 400 / Math.max(W, H));
  const w = Math.max(1, Math.round(W * scale));
  const h = Math.max(1, Math.round(H * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return box;
  ctx.drawImage(img, 0, 0, w, h);
  const small = {
    x: Math.round(box.x * scale),
    y: Math.round(box.y * scale),
    w: Math.max(1, Math.min(w, Math.round(box.w * scale))),
    h: Math.max(1, Math.min(h, Math.round(box.h * scale))),
  };
  const grown = growIntoBackdrop(ctx.getImageData(0, 0, w, h).data, w, h, small);
  if (grown.w === small.w && grown.h === small.h) return box;
  // Back to full size; the grown side is the only one that changed.
  const x = grown.x === small.x ? box.x : Math.max(0, grown.x / scale);
  const y = grown.y === small.y ? box.y : Math.max(0, grown.y / scale);
  const right = grown.x + grown.w === small.x + small.w ? box.x + box.w : Math.min(W, (grown.x + grown.w) / scale);
  const bottom = grown.y + grown.h === small.y + small.h ? box.y + box.h : Math.min(H, (grown.y + grown.h) / scale);
  return { x, y, w: right - x, h: bottom - y };
}

function planFrame(img: HTMLImageElement, sx: number, sy: number, sw: number, sh: number): FrameFor {
  if (isFrameShaped(sw, sh)) return { kind: 'keep' };
  const w = 64;
  const h = Math.max(8, Math.round((w * sh) / sw));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { kind: 'keep' };
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  return frameFor(ctx.getImageData(0, 0, w, h).data, w, h);
}

/**
 * Each row's own backdrop colour, from its two ends, for studio shots that shade from dark to
 * light (one average for the whole border fits no part of those). Null where a row's ends
 * differ, as where the piece reaches the edge. `data` is RGBA, `size` square.
 */
export function rowBackdrops(data: ArrayLike<number>, size: number): Array<[number, number, number] | null> {
  const out: Array<[number, number, number] | null> = [];
  for (let y = 0; y < size; y++) {
    const end = (x0: number): [number, number, number] => {
      let r = 0, g = 0, b = 0;
      for (let x = x0; x < x0 + 4; x++) {
        const i = (y * size + x) * 4;
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
      }
      return [r / 4, g / 4, b / 4];
    };
    const left = end(0);
    const right = end(size - 4);
    out.push(colorDist(left, right) < 24 ? [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2, (left[2] + right[2]) / 2] : null);
  }
  return out;
}

export function computeFingerprintFromImage(img: HTMLImageElement): VisualFingerprint {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      dominantColors: [{ hex: '#8F9299', weight: 1 }],
      colorHistogram: Array.from({ length: 48 }, () => 0),
      dHash: '0000000000000000',
      aspectRatio: 1,
      brightness: 0.5,
      saturation: 0.1,
      edgeDensity: 0.1,
    };
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(img, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);

  // Sample border colors to optionally down-weight studio background
  let bgR = 0, bgG = 0, bgB = 0, bgCount = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (x < 4 || x >= size - 4 || y < 4 || y >= size - 4) {
        const i = (y * size + x) * 4;
        bgR += data[i];
        bgG += data[i + 1];
        bgB += data[i + 2];
        bgCount++;
      }
    }
  }
  const bgRgb: [number, number, number] = [bgR / bgCount, bgG / bgCount, bgB / bgCount];
  const bgIsUniform = (() => {
    let sum = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (x < 4 || x >= size - 4 || y < 4 || y >= size - 4) {
          const i = (y * size + x) * 4;
          sum += colorDist([data[i], data[i + 1], data[i + 2]], bgRgb);
        }
      }
    }
    return sum / bgCount < 32;
  })();

  const rowBg = rowBackdrops(data, size);

  // Color histogram (16 bins per R,G,B = 48 bins) + quantized color buckets
  const hist = Array.from({ length: 48 }, () => 0);
  const buckets = new Map<string, { r: number; g: number; b: number; w: number }>();
  let totalW = 0;
  let lumSum = 0;
  let satSum = 0;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a < 32) continue;

      // Center bias weight
      const dx = (x - size / 2) / (size / 2);
      const dy = (y - size / 2) / (size / 2);
      let w = Math.max(0.2, 1.35 - Math.sqrt(dx * dx + dy * dy));

      // Down-weight uniform background pixels (common in product photos & flat-lays)
      const row = rowBg[y];
      if (bgIsUniform && colorDist([r, g, b], bgRgb) < 28) {
        w *= 0.08;
      } else if (row && colorDist([r, g, b], row) < 20) {
        // A shaded backdrop covers most of a shoe or bag photo, so it's all but left out, or
        // its greys crowd out a small red heel.
        w *= 0.01;
      }

      const [, s, l] = rgbToHsl(r, g, b);
      lumSum += l * w;
      satSum += s * w;
      totalW += w;

      hist[Math.min(15, r >> 4)] += w;
      hist[16 + Math.min(15, g >> 4)] += w;
      hist[32 + Math.min(15, b >> 4)] += w;

      // 24-level quantization for dominant color clusters
      const qr = Math.round(r / 28) * 28;
      const qg = Math.round(g / 28) * 28;
      const qb = Math.round(b / 28) * 28;
      const key = `${qr},${qg},${qb}`;
      const existing = buckets.get(key);
      if (existing) {
        existing.r += r * w;
        existing.g += g * w;
        existing.b += b * w;
        existing.w += w;
      } else {
        buckets.set(key, { r: r * w, g: g * w, b: b * w, w });
      }
    }
  }

  // Normalize histogram
  const norm = totalW > 0 ? totalW * 3 : 1;
  const colorHistogram = hist.map((v) => Number((v / norm).toFixed(5)));

  // Top 5 dominant colors merged by closeness
  const sortedBuckets = Array.from(buckets.values()).sort((a, b) => b.w - a.w);
  const merged: Array<{ r: number; g: number; b: number; w: number }> = [];
  for (const b of sortedBuckets) {
    const avg: [number, number, number] = [b.r / b.w, b.g / b.w, b.b / b.w];
    const close = merged.find(
      (m) => colorDist([m.r / m.w, m.g / m.w, m.b / m.w], avg) < 42
    );
    if (close) {
      close.r += b.r;
      close.g += b.g;
      close.b += b.b;
      close.w += b.w;
    } else {
      merged.push({ ...b });
    }
    if (merged.length >= 6) break;
  }

  const domTotal = merged.reduce((acc, m) => acc + m.w, 0) || 1;
  const dominantColors: DominantColor[] = merged.slice(0, 5).map((m) => ({
    hex: rgbToHex(m.r / m.w, m.g / m.w, m.b / m.w),
    weight: Number((m.w / domTotal).toFixed(3)),
  }));

  // 64-bit dHash (9x8 grayscale grid)
  const hashCanvas = document.createElement('canvas');
  hashCanvas.width = 9;
  hashCanvas.height = 8;
  const hctx = hashCanvas.getContext('2d');
  let dHash = '0000000000000000';
  if (hctx) {
    hctx.fillStyle = '#FFFFFF';
    hctx.fillRect(0, 0, 9, 8);
    hctx.drawImage(img, 0, 0, 9, 8);
    const hd = hctx.getImageData(0, 0, 9, 8).data;
    const gray: number[] = [];
    for (let i = 0; i < hd.length; i += 4) {
      gray.push(0.299 * hd[i] + 0.587 * hd[i + 1] + 0.114 * hd[i + 2]);
    }
    let bits = '';
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        bits += gray[y * 9 + x] > gray[y * 9 + x + 1] ? '1' : '0';
      }
    }
    let hex = '';
    for (let i = 0; i < 64; i += 4) {
      hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
    }
    dHash = hex;
  }

  // Edge density proxy for stripes/patterns
  let edges = 0;
  let edgeSamples = 0;
  for (let y = 8; y < size - 8; y += 2) {
    for (let x = 8; x < size - 8; x += 2) {
      const i = (y * size + x) * 4;
      const right = (y * size + x + 2) * 4;
      const down = ((y + 2) * size + x) * 4;
      const l0 = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const lr = 0.299 * data[right] + 0.587 * data[right + 1] + 0.114 * data[right + 2];
      const ld = 0.299 * data[down] + 0.587 * data[down + 1] + 0.114 * data[down + 2];
      if (Math.abs(l0 - lr) > 22 || Math.abs(l0 - ld) > 22) edges++;
      edgeSamples++;
    }
  }

  const aspectRatio =
    img.naturalWidth && img.naturalHeight
      ? Number((img.naturalWidth / img.naturalHeight).toFixed(3))
      : 1;

  return {
    dominantColors,
    colorHistogram,
    dHash,
    aspectRatio,
    brightness: Number((totalW > 0 ? lumSum / totalW : 0.5).toFixed(3)),
    saturation: Number((totalW > 0 ? satSum / totalW : 0.1).toFixed(3)),
    edgeDensity: Number((edgeSamples > 0 ? edges / edgeSamples : 0.1).toFixed(3)),
  };
}

export function inferColorsFromFingerprint(fp: VisualFingerprint): {
  colors: string[];
  primaryHex: string;
} {
  const names: string[] = [];
  for (const dc of fp.dominantColors) {
    const nearest = findNearestColorName(dc.hex);
    if (!names.includes(nearest.name)) {
      names.push(nearest.name);
    }
    if (names.length >= 2) break;
  }
  const primaryHex = fp.dominantColors[0]?.hex || '#8F9299';
  return { colors: names.length > 0 ? names : ['Gray'], primaryHex };
}

function hammingDistanceHex(a: string, b: string): number {
  let dist = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

function histogramIntersection(a: number[], b: number[]): number {
  let sum = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    sum += Math.min(a[i], b[i]);
  }
  return Math.min(1, sum);
}

function dominantColorSimilarity(a: DominantColor[], b: DominantColor[]): number {
  if (!a.length || !b.length) return 0.5;
  let score = 0;
  let weightSum = 0;
  for (const ca of a.slice(0, 3)) {
    const rgbA = hexToRgb(ca.hex);
    let best = 0;
    for (const cb of b.slice(0, 4)) {
      const d = colorDist(rgbA, hexToRgb(cb.hex));
      // Max perceptually relevant distance ~400
      const sim = Math.max(0, 1 - d / 260);
      if (sim > best) best = sim;
    }
    score += best * ca.weight;
    weightSum += ca.weight;
  }
  return weightSum > 0 ? score / weightSum : 0;
}

export function compareFingerprints(
  query: VisualFingerprint,
  candidate: VisualFingerprint
): { colorScore: number; structureScore: number; total: number } {
  const histSim = histogramIntersection(query.colorHistogram, candidate.colorHistogram);
  const domSim = dominantColorSimilarity(query.dominantColors, candidate.dominantColors);
  const colorScore = Math.max(0, Math.min(1, domSim * 0.65 + histSim * 0.35));

  const dHashSim = Math.max(0, 1 - hammingDistanceHex(query.dHash, candidate.dHash) / 64);
  const edgeSim = Math.max(0, 1 - Math.abs(query.edgeDensity - candidate.edgeDensity) * 1.8);
  const lumSim = Math.max(0, 1 - Math.abs(query.brightness - candidate.brightness) * 1.5);
  const structureScore = Math.max(0, Math.min(1, dHashSim * 0.55 + edgeSim * 0.25 + lumSim * 0.2));

  const total = Math.max(0, Math.min(1, colorScore * 0.62 + structureScore * 0.38));
  return { colorScore, structureScore, total };
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !['the', 'and', 'for', 'with', 'this', 'own', 'have', 'shirt', 'top', 'item'].includes(w));
}

/** "an" before percentages read with a vowel sound (8, 11, 18, 80–89), "a" before the rest. */
export function percentArticle(n: number): 'a' | 'an' {
  return /^(8\d?|11|18)$/.test(String(Math.round(n))) ? 'an' : 'a';
}

export function computeVisualMatches(
  queryFingerprint: VisualFingerprint | null,
  queryText: string,
  items: WardrobeItem[],
  categoryHint?: string,
  threshold = 68
): DuplicateCheckResult {
  if (items.length === 0) {
    return {
      verdict: 'no',
      confidence: 100,
      headline: 'No — your wardrobe is empty',
      explanation: 'Add a few pieces to your closet first, then check items anytime before buying.',
      source: queryFingerprint ? 'visual' : 'text',
      matches: [],
    };
  }

  const queryLower = queryText.toLowerCase();
  const queryTokens = tokenize(queryText);
  const rawTokens = queryLower
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1);

  const detected: DetectedAttributes | undefined = queryFingerprint
    ? (() => {
        const inferred = inferColorsFromFingerprint(queryFingerprint);
        return {
          colors: inferred.colors,
          primaryHex: inferred.primaryHex,
          pattern: queryFingerprint.edgeDensity > 0.32 ? 'striped' : 'solid',
        };
      })()
    : undefined;

  const matches: ItemMatch[] = items
    .map((item) => {
      const reasons: string[] = [];
      let colorScore = 0;
      let structureScore = 0;

      if (queryFingerprint) {
        const cmp = compareFingerprints(queryFingerprint, item.fingerprint);
        colorScore = cmp.colorScore;
        structureScore = cmp.structureScore;
        if (colorScore >= 0.78) reasons.push('Very similar color palette');
        else if (colorScore >= 0.58) reasons.push('Matching color tones');
        if (structureScore >= 0.72) reasons.push('Similar silhouette / texture');
      }

      // Text / attribute matching
      let tagHits = 0;
      let tagChecks = 0;
      const haystack = `${item.name} ${item.category} ${item.subcategory} ${item.brand || ''} ${item.colors.join(' ')} ${item.pattern} ${PATTERN_LABEL[item.pattern] ?? ''} ${item.notes || ''}`.toLowerCase();

      if (rawTokens.length > 0) {
        for (const tok of rawTokens) {
          if (['do', 'already', 'own', 'this', 'have', 'is', 'in', 'my', 'closet', 'wardrobe', 'a', 'an', 'the', 'like'].includes(tok)) {
            continue;
          }
          tagChecks++;
          if (haystack.includes(tok)) {
            tagHits++;
          }
        }
        // Check color names explicitly
        const colorMatches = item.colors.filter((c) => queryLower.includes(c.toLowerCase()));
        if (colorMatches.length > 0) {
          reasons.push(`Same color (${colorMatches.join(', ')})`);
        }
        if (item.subcategory && queryLower.includes(item.subcategory.toLowerCase())) {
          reasons.push(`Both are ${item.subcategory.toLowerCase()}`);
        }
        if (item.brand && queryLower.includes(item.brand.toLowerCase())) {
          reasons.push(`Same brand (${item.brand})`);
        }
        const patternWords = PATTERN_LABEL[item.pattern]?.toLowerCase() ?? item.pattern;
        if (
          item.pattern !== 'solid' &&
          (queryLower.includes(item.pattern) || queryLower.includes(patternWords) ||
            queryLower.replace(/[\s-]/g, '').includes(patternWords.replace(/[\s-]/g, '')))
        ) {
          reasons.push(`Both are ${patternWords}`);
        }
      }

      // Token overlap boost
      const extraNameHits = queryTokens.filter((t) => item.name.toLowerCase().includes(t)).length;
      const tagScore =
        tagChecks > 0 ? Math.min(1, (tagHits + extraNameHits * 0.35) / tagChecks) : 0;

      // Category hint bonus
      const categoryMatch = categoryHint && categoryHint !== 'all' ? item.category === categoryHint : true;
      const categoryMultiplier = categoryMatch ? 1 : 0.76;

      let combined: number;
      if (queryFingerprint && tagChecks > 0) {
        combined = (colorScore * 0.42 + structureScore * 0.25 + tagScore * 0.33) * categoryMultiplier;
      } else if (queryFingerprint) {
        combined = (colorScore * 0.62 + structureScore * 0.38) * categoryMultiplier;
      } else {
        combined = tagScore * categoryMultiplier;
      }

      const score = Math.round(Math.max(0, Math.min(100, combined * 100)));
      return {
        item,
        score,
        colorScore: Math.round(colorScore * 100),
        structureScore: Math.round(structureScore * 100),
        tagScore: Math.round(tagScore * 100),
        reasons: Array.from(new Set(reasons)).slice(0, 3),
      };
    })
    .sort((a, b) => b.score - a.score);

  const top = matches[0];
  const maybeThreshold = Math.max(42, threshold - 18);

  let verdict: 'yes' | 'maybe' | 'no' = 'no';
  let headline = 'No — looks new to your closet';
  let explanation = top
    ? `Closest piece is "${top.item.name}" at ${top.score}% similarity, which is well below your ${threshold}% match threshold.`
    : 'No close matches found in your wardrobe.';
  let confidence = top ? Math.min(96, Math.max(55, 100 - top.score)) : 90;

  if (top && top.score >= threshold) {
    verdict = 'yes';
    headline = `Yes — you likely already own this`;
    explanation = `"${top.item.name}" is ${percentArticle(top.score)} ${top.score}% match${
      top.reasons.length ? ` (${top.reasons.join(' · ').toLowerCase()})` : ''
    }.`;
    confidence = Math.min(98, top.score);
  } else if (top && top.score >= maybeThreshold) {
    verdict = 'maybe';
    headline = 'Maybe — you own something similar';
    explanation = `"${top.item.name}" is ${percentArticle(top.score)} ${top.score}% partial match. Compare them side by side below to decide if you need another.`;
    confidence = top.score;
  }

  return {
    verdict,
    confidence,
    headline,
    explanation,
    source: queryFingerprint ? 'visual' : 'text',
    matches: matches.slice(0, 5),
    detected,
  };
}

export function getColorHexByName(name: string): string {
  const found = NAMED_COLORS.find((c) => c.name.toLowerCase() === name.toLowerCase());
  return found ? found.hex : '#8F9299';
}
