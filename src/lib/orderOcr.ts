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

/**
 * Cuts a piece's photo out of the screenshot: takes the area left of its text, then trims
 * away the plain background around the photo.
 */
export function cropPhoto(source: HTMLCanvasElement, region: Box): string | null {
  const x = Math.max(0, Math.floor(region.x0));
  const y = Math.max(0, Math.floor(region.y0));
  const w = Math.min(source.width, Math.ceil(region.x1)) - x;
  const h = Math.min(source.height, Math.ceil(region.y1)) - y;
  if (w < 40 || h < 40) return null;
  const ctx = source.getContext('2d');
  if (!ctx) return null;
  const { data } = ctx.getImageData(x, y, w, h);
  const bg = [data[0], data[1], data[2]];
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let py = 0; py < h; py += 2) {
    for (let px = 0; px < w; px += 2) {
      const i = (py * w + px) * 4;
      const diff = Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]);
      if (diff > 36) {
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
  }
  const cw = maxX - minX;
  const ch = maxY - minY;
  if (cw < 60 || ch < 60) return null;
  const out = document.createElement('canvas');
  out.width = cw + 1;
  out.height = ch + 1;
  out.getContext('2d')?.drawImage(source, x + minX, y + minY, cw + 1, ch + 1, 0, 0, cw + 1, ch + 1);
  return out.toDataURL('image/jpeg', 0.88);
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
