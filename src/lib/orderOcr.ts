import type { Box, OcrLine, ParsedOrderItem } from './orderParse';
import { detectStore, findTextColumnLeft, parseOrderLines, photoRegions } from './orderParse';
import { loadImageElement } from './vision';

/**
 * Reads an order screenshot on the device with Tesseract.js (free, open source, no account).
 * The reader and its English data are served from this app's own site (copied into
 * public/ocr by scripts/copy-ocr-assets.mjs), so nothing is sent anywhere and, once used,
 * the service worker keeps them for offline use.
 */

export interface ReadOrderResult {
  items: Array<ParsedOrderItem & { screenshotPhoto: string | null }>;
  store?: string;
  /** All the text that was read, shown when no pieces were found. */
  text: string;
}

export type ProgressFn = (label: string, fraction: number) => void;

interface TesseractLine {
  text: string;
  confidence: number;
  bbox: Box;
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

/** Small screenshots read better when enlarged first. */
function toCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const scale = w < 900 ? 2 : 1;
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
 * Rows of a photo block: given which rows have photo in them, the run of rows (small gaps
 * allowed) that holds the anchor row, or the run nearest to it.
 */
export function photoRowRun(rows: boolean[], anchor: number, maxGap = 3): [number, number] | null {
  const runs: Array<[number, number]> = [];
  let start = -1;
  let last = -1;
  rows.forEach((has, r) => {
    if (!has) return;
    if (start < 0 || r - last > maxGap + 1) {
      if (start >= 0) runs.push([start, last]);
      start = r;
    }
    last = r;
  });
  if (start >= 0) runs.push([start, last]);
  if (!runs.length) return null;
  const dist = ([a, b]: [number, number]) => (anchor < a ? a - anchor : anchor > b ? anchor - b : 0);
  return runs.reduce((best, run) => (dist(run) < dist(best) ? run : best));
}

/**
 * Cuts a piece's photo out of the screenshot: looks left of its text, finds the block of
 * photo beside the text (reaching above or below the text when the photo is taller), and
 * keeps just that block, so neither the page around it nor the next piece's photo comes along.
 */
export function cropPhoto(source: HTMLCanvasElement, region: Box): string | null {
  const x = Math.max(0, Math.floor(region.x0));
  const w = Math.min(source.width, Math.ceil(region.x1)) - x;
  const regionTop = Math.max(0, Math.floor(region.y0));
  const regionBottom = Math.min(source.height, Math.ceil(region.y1));
  if (w < 40 || regionBottom - regionTop < 40) return null;
  const ctx = source.getContext('2d');
  if (!ctx) return null;

  // The page colour: the strip just left of the text is page, whatever the photo does.
  const strip = Math.min(6, w);
  const bg = edgeColor(
    ctx.getImageData(x + w - strip, regionTop, strip, regionBottom - regionTop).data,
    strip,
    regionBottom - regionTop
  );

  // Look further up and down too: a photo can be taller than its text.
  const reach = regionBottom - regionTop;
  const y = Math.max(0, regionTop - reach);
  const h = Math.min(source.height, regionBottom + reach) - y;
  const { data } = ctx.getImageData(x, y, w, h);
  const differs = (i: number) =>
    Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]) > 18;

  const rows: boolean[] = [];
  for (let py = 0; py < h; py++) {
    let n = 0;
    let hit = 0;
    for (let px = 0; px < w; px += 3) {
      n++;
      if (differs((py * w + px) * 4)) hit++;
    }
    rows.push(hit / n >= 0.12);
  }
  const anchor = Math.round((regionTop + regionBottom) / 2) - y;
  const run = photoRowRun(rows, anchor);
  if (!run) return null;
  const [minY, maxY] = run;

  let minX = w;
  let maxX = -1;
  for (let py = minY; py <= maxY; py += 2) {
    for (let px = 0; px < w; px++) {
      if (differs((py * w + px) * 4)) {
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
      }
    }
  }
  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  if (cw < 60 || ch < 60) return null;
  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  out.getContext('2d')?.drawImage(source, x + minX, y + minY, cw, ch, 0, 0, cw, ch);
  return out.toDataURL('image/jpeg', 0.92);
}

export async function readOrderScreenshot(dataUrl: string, onProgress?: ProgressFn): Promise<ReadOrderResult> {
  onProgress?.('Getting the text reader ready…', 0.05);
  const img = await loadImageElement(dataUrl);
  const canvas = toCanvas(img);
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
    const first = (await worker.recognize(canvas, {}, { blocks: true, text: true })).data as unknown as TesseractPage;
    let lines = linesOf(first);
    const columnLeft = findTextColumnLeft(lines, canvas.width);
    if (columnLeft !== null) {
      // Read the text column again on its own, so photo edges don't leak into the words.
      pass = 1;
      const left = Math.max(0, columnLeft - 10);
      const second = (
        await worker.recognize(
          canvas,
          { rectangle: { left, top: 0, width: canvas.width - left, height: canvas.height } },
          { blocks: true }
        )
      ).data as unknown as TesseractPage;
      const columnLines = linesOf(second);
      if (columnLines.length) lines = columnLines;
    }
    onProgress?.('Finding each piece…', 0.95);
    const parsed = parseOrderLines(lines);
    const regions = columnLeft !== null ? photoRegions(parsed, columnLeft, canvas.height) : [];
    const items = parsed.map((item, i) => ({
      ...item,
      screenshotPhoto: regions[i] ? cropPhoto(canvas, regions[i]) : null,
    }));
    return { items, store: detectStore(first.text, parsed), text: first.text.trim() };
  } finally {
    await worker.terminate();
  }
}
