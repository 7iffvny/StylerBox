import type { Box, OcrLine, ParsedOrderItem } from './orderParse';
import {
  findMainBlock,
  findTextColumnLeft,
  columnFromAnchors,
  findNameLines,
  itemColumnLeft,
  removeThinLines,
  trimRunOnLines,
  isCentredIn,
  isPanelTrim,
  photoMargin,
  smoothSeams,
  photoRegions,
} from './orderParse';
import { loadImageElement } from './vision';
import { pairPhotos, photoBlocks } from './photoFinder';
import { hasOwnText, readPageText, type PageRead } from './orderRead';

/**
 * Reads an order screenshot on the device with Tesseract.js (free, open source, no account).
 * The reader and its English data are served from this app's own site (copied into
 * public/ocr by scripts/copy-ocr-assets.mjs), so nothing is sent anywhere and, once used,
 * the service worker keeps them for offline use.
 */

export interface ReadOrderResult {
  items: Array<ParsedOrderItem & { screenshotPhoto: string | null }>;
  store?: string;
  /** The day the order was placed, as YYYY-MM-DD, when the screenshot shows it. */
  orderDate?: string;
  /** All the text that was read, shown when no pieces were found. */
  text: string;
  /**
   * The photos beside pieces found another way (by AI from the text), by their names: each is
   * cut from beside the line its name is on. Null where a name isn't found.
   */
  photosFor: (names: string[]) => Array<string | null>;
  /** The lines the pieces were read from, to ask AI about one piece using its own text. */
  lines: OcrLine[];
}

/** What a PDF page adds to its picture. */
export interface PdfPageExtras {
  /** The same page drawn bigger, to cut sharper photos from. */
  sharp?: string | null;
  /** Where the page draws its pictures. */
  pictures?: Box[];
  /** The page's own text, in the picture's pixels. */
  text?: OcrLine[];
}

export type ProgressFn = (label: string, fraction: number) => void;

interface TesseractLine {
  text: string;
  confidence: number;
  bbox: Box;
  words?: Array<{ text: string; confidence: number; bbox: Box }>;
}
interface TesseractPage {
  text: string;
  blocks: Array<{ paragraphs: Array<{ lines: TesseractLine[] }> }> | null;
}

function linesOf(page: TesseractPage): OcrLine[] {
  return (page.blocks ?? []).flatMap((b) =>
    b.paragraphs.flatMap((p) => p.lines.map((l) => ({ text: l.text.trim(), bbox: l.bbox, confidence: l.confidence })))
  );
}

function ocrBase(): string {
  return new URL(`${import.meta.env.BASE_URL}ocr/`, window.location.href).toString();
}

/** The picture on a canvas at its own size. */
function naturalCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  canvas.getContext('2d')?.drawImage(img, 0, 0);
  return canvas;
}

/** Small screenshots read better when enlarged first. */
function toCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const scale = w < 1400 ? 2 : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

/** The most common colour along the four edges of an RGBA image. */
export function edgeColor(data: ArrayLike<number>, w: number, h: number): [number, number, number] {
  const counts = new Map<string, { n: number; r: number; g: number; b: number }>();
  const add = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const key = `${r >> 4},${g >> 4},${b >> 4}`;
    const e = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++;
    e.r += r;
    e.g += g;
    e.b += b;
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

/**
 * A copy made for reading: on a light page, light grey text (SKUs, sizes) is darkened and the
 * background turned white, so faint lines aren't skipped. Photos are cut from the original.
 */
function forReading(source: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = source.getContext('2d');
  if (!ctx) return source;
  const image = ctx.getImageData(0, 0, source.width, source.height);
  const d = image.data;
  const lum = (i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  let light = 0;
  let samples = 0;
  for (let i = 0; i < d.length; i += 4 * 97) {
    samples++;
    if (lum(i) > 200) light++;
  }
  if (light / samples < 0.6) return source;
  for (let i = 0; i < d.length; i += 4) {
    const g = lum(i);
    const v = g > 215 ? 255 : Math.round(g * 0.55);
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  const out = document.createElement('canvas');
  out.width = source.width;
  out.height = source.height;
  out.getContext('2d')?.putImageData(image, 0, 0);
  return out;
}

/** The picture inside an area, trimmed of the plain background around it, in canvas coordinates. */
function mainBlockIn(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  inset = 0,
  pageBg?: number[]
): { box: Box; bg: number[] } | null {
  if (w < 40 || h < 40) return null;
  const { data } = ctx.getImageData(x, y, w, h);
  // The background is the most common colour along the area's edges.
  const edge = new Map<string, number>();
  const sample = (px: number, py: number) => {
    const i = (py * w + px) * 4;
    const key = `${data[i] >> 3},${data[i + 1] >> 3},${data[i + 2] >> 3}`;
    edge.set(key, (edge.get(key) ?? 0) + 1);
  };
  // Inset a little when looking inside a framed thumbnail, so the frame isn't taken as the background.
  const e = Math.min(inset, Math.floor(Math.min(w, h) / 4));
  for (let px = e; px < w - e; px += 3) {
    sample(px, e);
    sample(px, h - 1 - e);
  }
  for (let py = e; py < h - e; py += 3) {
    sample(e, py);
    sample(w - 1 - e, py);
  }
  const [bgKey] = [...edge.entries()].sort((a, b) => b[1] - a[1])[0];
  const bg = pageBg ?? bgKey.split(',').map((v) => Number(v) * 8 + 4);
  const mask = new Uint8Array(w * h);
  for (let i = 0, p = 0; p < w * h; i += 4, p++) {
    const diff = Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]);
    mask[p] = diff > 24 ? 1 : 0;
  }
  // Lines (a button's outline, a divider) can touch a photo; take them out first.
  const before = mask.slice();
  removeThinLines(mask, w, h);
  // A gap of a few plain pixels is enough to split two gallery photos or a photo and a divider.
  const found = findMainBlock(mask, w, h, 3);
  if (!found) return null;
  // A line resting right on the photo is part of the block; trim it off where it runs on past.
  const block = trimRunOnLines(before, w, found);
  return { box: { x0: x + block.x0, y0: y + block.y0, x1: x + block.x1, y1: y + block.y1 }, bg };
}

/**
 * Cuts a piece's photo out of the screenshot: the biggest picture in the area left of its
 * text, trimmed to the product. When that picture is a photo on its own tinted panel (a
 * product page gallery), it's trimmed again inside the panel.
 */
/**
 * Cuts a piece's photo out of the page. With `sharp` (the same page drawn bigger), the photo's
 * outline is still found on `source`, and only its pixels are copied from `sharp`.
 */
export function cropPhoto(
  source: HTMLCanvasElement,
  region: Box,
  sharp?: HTMLCanvasElement | null,
  /** Filled with the size of what was cut, in `source` pixels. */
  cut?: { w: number; h: number }
): string | null {
  const ctx = source.getContext('2d');
  if (!ctx) return null;
  const x = Math.max(0, Math.floor(region.x0));
  const y = Math.max(0, Math.floor(region.y0));
  const w = Math.min(source.width, Math.ceil(region.x1)) - x;
  const h = Math.min(source.height, Math.ceil(region.y1)) - y;
  if (w < 40 || h < 40) return null;
  // The page colour: the strip just left of the text is page, even when the photo runs to the
  // screenshot's edge.
  const strip = Math.min(6, w);
  const pageBg = edgeColor(ctx.getImageData(x + w - strip, y, strip, h).data, strip, h);
  let found = mainBlockIn(ctx, x, y, w, h, 0, pageBg);
  if (!found) return null;
  const outer = found.box;
  const area = (b: Box) => (b.x1 - b.x0) * (b.y1 - b.y0);
  // The panel's colour: what's most common round the edge of the picture found.
  const ow = outer.x1 - outer.x0 + 1;
  const oh = outer.y1 - outer.y0 + 1;
  const panel = edgeColor(ctx.getImageData(outer.x0, outer.y0, ow, oh).data, ow, oh);
  const outerFound = found;
  for (const inset of [4, 10, 18]) {
    const inner = mainBlockIn(ctx, outer.x0, outer.y0, ow, oh, inset);
    // Only a centred trim that sees the panel as its background counts, or a white tee loses half.
    if (inner && isPanelTrim(inner.bg, panel, pageBg) && isCentredIn(inner.box, outer) && area(inner.box) > area(outer) * 0.15 && area(inner.box) < area(found.box) * 0.92) found = inner;
  }
  const onPanel = isPanelTrim(panel, panel, pageBg);
  const pad = photoMargin(found.box, found !== outerFound, onPanel);
  const bx = Math.max(x, found.box.x0 - pad);
  const by = Math.max(y, found.box.y0 - pad);
  const cw = Math.min(x + w - 1, found.box.x1 + pad) - bx;
  const ch = Math.min(y + h - 1, found.box.y1 + pad) - by;
  if (cw < 40 || ch < 40) return null;
  if (cut) {
    cut.w = cw + 1;
    cut.h = ch + 1;
  }
  const k = sharp && sharp.width > source.width * 1.05 ? sharp.width / source.width : 1;
  const from = k > 1 && sharp ? sharp : source;
  const out = document.createElement('canvas');
  out.width = Math.round((cw + 1) * k);
  out.height = Math.round((ch + 1) * k);
  const octx = out.getContext('2d');
  if (octx) {
    const bg = found.bg;
    octx.fillStyle = `rgb(${bg[0]},${bg[1]},${bg[2]})`;
    octx.fillRect(0, 0, out.width, out.height);
    // Only the photo itself is copied; the margin round it is the background colour, so
    // nothing next to the photo on the page (a status tab, the page's white) comes along.
    const fx = Math.max(bx, found.box.x0);
    const fy = Math.max(by, found.box.y0);
    const fw = Math.min(bx + cw, found.box.x1) - fx + 1;
    const fh = Math.min(by + ch, found.box.y1) - fy + 1;
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(from, fx * k, fy * k, fw * k, fh * k, (fx - bx) * k, (fy - by) * k, fw * k, fh * k);
    const pixels = octx.getImageData(0, 0, out.width, out.height);
    if (smoothSeams(pixels.data, out.width, out.height, bg, Math.round(16 * k))) octx.putImageData(pixels, 0, 0);
  }
  return out.toDataURL('image/jpeg', 0.88);
}

/**
 * Reads one screenshot or PDF page. `sharpDataUrl` is the same page drawn bigger (PDFs whose
 * photos hold more detail than the page shows); photos are cut from it when given.
 */
export async function readOrderScreenshot(
  dataUrl: string,
  onProgress?: ProgressFn,
  /** For a page of a PDF; undefined for a screenshot. */
  pdf?: PdfPageExtras
): Promise<ReadOrderResult> {
  const sharpDataUrl = pdf?.sharp;
  onProgress?.('Getting the text reader ready…', 0.05);
  const img = await loadImageElement(dataUrl);
  const canvas = toCanvas(img);
  // A small picture is read enlarged; a PDF's spots and text are scaled to match.
  const k = canvas.width / (img.naturalWidth || img.width || canvas.width);
  const scaled = (b: Box): Box => ({ x0: b.x0 * k, y0: b.y0 * k, x1: b.x1 * k, y1: b.y1 * k });
  const knownPhotos = pdf ? (pdf.pictures ?? []).map(scaled) : undefined;
  const pdfText = pdf?.text?.map((l) => ({ ...l, bbox: scaled(l.bbox) }));
  const sharp = sharpDataUrl ? await loadImageElement(sharpDataUrl).then(naturalCanvas).catch(() => null) : null;
  let read: PageRead;
  if (hasOwnText(pdfText)) {
    // The PDF has its own text: exact, and no need to read the picture.
    onProgress?.('Finding each piece…', 0.95);
    read = { width: canvas.width, height: canvas.height, lines: [], text: '', pdfText, pictures: knownPhotos };
  } else {
    read = await readPicture(canvas, onProgress);
    read.pdfText = pdfText;
    read.pictures = knownPhotos;
  }
  const page = readPageText(read);
  const { lines, columnLeft } = page;
  {
    const parsed = page.items;
    // A page that is mostly an order summary has no text column by its lines; use the pieces' own.
    const photoColumn = columnLeft ?? itemColumnLeft(parsed, canvas.width);
    const regions = photoColumn !== null ? photoRegions(parsed, photoColumn, canvas.height) : [];
    // The photos on the page, whatever its layout, and the one beside each piece's text.
    let spots: { boxes: Box[]; exact: boolean } | null = null;
    const nearestPhotos = (texts: Array<Box | null>) => {
      spots ??= photoSpots(canvas, lines, knownPhotos);
      const { exact } = spots;
      // A PDF's own picture is taken whole, as it was drawn: trimming it to the product cut a
      // shoe out of its white backdrop into a thin strip.
      return pairPhotos(texts, spots.boxes, canvas.width).map((box) => {
        if (!box) return null;
        const cut = { w: 0, h: 0 };
        const trimmed = cropPhoto(canvas, around(box, canvas), sharp, cut);
        if (!exact) return trimmed;
        // Trimming takes off a label drawn onto the picture (Abercrombie's "Delivered"), so
        // it's kept when it keeps most of the picture.
        const kept = trimmed && cut.w >= (box.x1 - box.x0) * 0.75 && cut.h >= (box.y1 - box.y0) * 0.75;
        return kept ? trimmed : cropExact(canvas, box, sharp);
      });
    };
    const nearest = parsed.length ? nearestPhotos(parsed.map((item) => item.box)) : [];
    // Where the usual layout puts a photo, for a piece with nothing photo-like beside it.
    const items = parsed.map((item, i) => ({
      ...item,
      screenshotPhoto: nearest[i] ?? (regions[i] ? cropPhoto(canvas, regions[i], sharp) : null),
    }));
    const photosFor = (names: string[]) => {
      const boxes = findNameLines(names, lines);
      const out = nearestPhotos(boxes);
      if (out.every(Boolean)) return out;
      // Nothing photo-like beside a name: try where the usual layout puts it.
      const found = boxes
        .map((box, i) => (box && !out[i] ? { i, item: { box } as ParsedOrderItem } : null))
        .filter((f): f is { i: number; item: ParsedOrderItem } => f !== null)
        .sort((a, b) => a.item.box.y0 - b.item.box.y0);
      const column = columnLeft ?? itemColumnLeft(found.map((f) => f.item), canvas.width);
      if (column === null) return out;
      const areas = photoRegions(found.map((f) => f.item), column, canvas.height);
      found.forEach((f, k) => (out[f.i] = cropPhoto(canvas, areas[k], sharp)));
      return out;
    };
    return { items, photosFor, lines, store: page.store, orderDate: page.orderDate, text: page.text };
  }
}

/** Reads a page's picture with the text reader: the whole page, then its text column alone. */
async function readPicture(canvas: HTMLCanvasElement, onProgress?: ProgressFn): Promise<PageRead> {
  const readable = forReading(canvas);
  const { createWorker } = await import('tesseract.js');
  const base = ocrBase();
  let pass = 0;
  const worker = await createWorker('eng', 1, {
    workerPath: `${base}worker.min.js`,
    corePath: `${base}core`,
    langPath: `${base}lang`,
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') {
        onProgress?.('Reading your order…', 0.3 + 0.35 * (pass + m.progress));
      } else if (pass === 0) {
        onProgress?.('Getting the text reader ready…', 0.05 + 0.25 * (m.progress || 0));
      }
    },
  });
  try {
    const first = (await worker.recognize(readable, {}, { blocks: true, text: true })).data as unknown as TesseractPage;
    const lines = linesOf(first);
    const read: PageRead = { width: canvas.width, height: canvas.height, lines, text: first.text };
    const words = (first.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words ?? [])));
    const columnLeft =
      findTextColumnLeft(lines, canvas.width) ??
      columnFromAnchors(
        words.map((w) => ({ text: w.text, x0: w.bbox.x0, confidence: w.confidence })),
        canvas.width
      );
    if (columnLeft !== null) {
      // Read the text column again on its own, so photo edges don't leak into the words.
      pass = 1;
      const left = Math.max(0, columnLeft - 10);
      const second = (
        await worker.recognize(
          readable,
          { rectangle: { left, top: 0, width: canvas.width - left, height: canvas.height } },
          { blocks: true }
        )
      ).data as unknown as TesseractPage;
      read.column = { left, lines: linesOf(second) };
    }
    onProgress?.('Finding each piece…', 0.95);
    return read;
  } finally {
    await worker.terminate();
  }
}

/** A photo's spot with a little page round it, so the crop can find the photo's own edges. */
function around(box: Box, canvas: HTMLCanvasElement): Box {
  const pad = Math.max(8, Math.round(Math.min(box.x1 - box.x0, box.y1 - box.y0) * 0.06));
  return {
    x0: Math.max(0, box.x0 - pad),
    y0: Math.max(0, box.y0 - pad),
    x1: Math.min(canvas.width, box.x1 + pad),
    y1: Math.min(canvas.height, box.y1 + pad),
  };
}

/**
 * Where the photos are on a page. A PDF says where it draws its pictures; tiny ones (icons,
 * logos) and ones as big as the page (a background) are left out. A screenshot is searched
 * by its pixels on a small copy, then scaled back.
 */
function photoSpots(canvas: HTMLCanvasElement, lines: OcrLine[], known?: Box[]): { boxes: Box[]; exact: boolean } {
  const W = canvas.width;
  if (known?.length) {
    const fit = known.filter((b) => {
      const w = b.x1 - b.x0;
      const h = b.y1 - b.y0;
      return Math.min(w, h) >= W * 0.05 && w < W * 0.9 && w / h < 3 && h / w < 3;
    });
    if (fit.length) return { boxes: fit, exact: true };
  }
  const k = Math.min(1, 480 / W);
  const w = Math.max(1, Math.round(W * k));
  const h = Math.max(1, Math.round(canvas.height * k));
  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const ctx = small.getContext('2d');
  if (!ctx) return { boxes: [], exact: false };
  ctx.drawImage(canvas, 0, 0, w, h);
  const text = lines
    .filter((l) => /[a-z0-9]{2}/i.test(l.text) && (l.confidence ?? 100) >= 60)
    .map((l) => ({ x0: l.bbox.x0 * k, y0: l.bbox.y0 * k, x1: l.bbox.x1 * k, y1: l.bbox.y1 * k }));
  const boxes = photoBlocks(ctx.getImageData(0, 0, w, h).data, w, h, text).map((b) => ({
    x0: b.x0 / k,
    y0: b.y0 / k,
    x1: (b.x1 + 1) / k,
    y1: (b.y1 + 1) / k,
  }));
  return { boxes, exact: false };
}

/** Exactly the area given, from the sharp copy when there is one. Part of a picture another covers isn't removed. */
function cropExact(source: HTMLCanvasElement, box: Box, sharp?: HTMLCanvasElement | null): string | null {
  const x = Math.max(0, Math.round(box.x0));
  let y = Math.max(0, Math.round(box.y0));
  const w = Math.min(source.width, Math.round(box.x1)) - x;
  let h = Math.min(source.height, Math.round(box.y1)) - y;
  if (w < 40 || h < 40) return null;
  // A label drawn into the top or bottom of the picture ("Delivered") sits on the page's own
  // colour; those rows are left off.
  const src = source.getContext('2d');
  if (src) {
    const page = edgeColor(src.getImageData(Math.max(0, x - 6), y, Math.min(6, x) || 1, h).data, Math.min(6, x) || 1, h);
    const { data } = src.getImageData(x, y, w, h);
    // A row of the photo itself: mostly not the page's colour.
    const solid = (row: number) => {
      let other = 0;
      for (let i = row * w * 4, end = i + w * 4; i < end; i += 4) {
        if (Math.abs(data[i] - page[0]) + Math.abs(data[i + 1] - page[1]) + Math.abs(data[i + 2] - page[2]) > 9) other++;
      }
      return other >= w * 0.8;
    };
    // Where the photo starts: four solid rows in a row, so a thin frame line doesn't count.
    const start = (rows: number[]) => rows.findIndex((_, k) => k + 4 <= rows.length && rows.slice(k, k + 4).every(solid));
    const limit = Math.floor(h * 0.2);
    const top = start(Array.from({ length: limit + 4 }, (_, k) => k));
    const bottom = start(Array.from({ length: limit + 4 }, (_, k) => h - 1 - k));
    if (top > 0) {
      y += top;
      h -= top;
    }
    if (bottom > 0) h -= bottom;
  }
  if (w < 40 || h < 40) return null;
  const k = sharp && sharp.width > source.width * 1.05 ? sharp.width / source.width : 1;
  const from = k > 1 && sharp ? sharp : source;
  const out = document.createElement('canvas');
  out.width = Math.round(w * k);
  out.height = Math.round(h * k);
  const ctx = out.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(from, x * k, y * k, w * k, h * k, 0, 0, out.width, out.height);
  return out.toDataURL('image/jpeg', 0.9);
}
