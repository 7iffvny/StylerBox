import type { Box, OcrLine } from './orderParse';
/**
 * Turns an order PDF (a receipt or order email saved as PDF) into one picture per page, so
 * each page goes through the same on-device reader as a screenshot: names, prices, photos
 * and the order date all come out the same way.
 *
 * Uses pdf.js (Mozilla, free and open source), bundled with the app and only loaded when
 * a PDF is picked. Nothing is sent anywhere.
 */


/** A long order PDF is read up to this many pages; past that it's rarely the order itself. */
export const MAX_PDF_PAGES = 10;

/** Page width in pixels to draw at: sharp enough to read small print, without enlarging. */
const TARGET_WIDTH_PX = 1600;

/**
 * Most phones refuse canvases past about 16.7 million pixels, so very tall pages are drawn
 * a little smaller to stay under that.
 */
const MAX_CANVAS_PIXELS = 16_000_000;

export function isPdfFile(file: Blob & { name?: string }): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name ?? '');
}

export function isOrderFile(file: Blob & { name?: string }): boolean {
  return file.type.startsWith('image/') || isPdfFile(file);
}

/** How much to enlarge a page (sized in PDF points) to draw it at the target width. */
export function pageScale(widthPt: number, heightPt: number): number {
  if (!(widthPt > 0) || !(heightPt > 0)) return 2;
  let scale = Math.min(4, Math.max(1, TARGET_WIDTH_PX / widthPt));
  const pixels = widthPt * heightPt * scale * scale;
  if (pixels > MAX_CANVAS_PIXELS) scale *= Math.sqrt(MAX_CANVAS_PIXELS / pixels);
  return scale;
}

/** A web link on an order page, placed in the page picture's pixels. */
export interface PageLink {
  url: string;
  top: number;
  bottom: number;
}

export interface PdfPages {
  /** One PNG data URL per page read, in order. */
  pages: string[];
  /** Each page's web links, placed in its picture's pixels (orders link pieces to their pages). */
  links: PageLink[][];
  /**
   * Each page drawn again, bigger, when its photos hold more detail than the page shows
   * (an order often embeds 200 px photos it draws at 157). Photos are cut from this one;
   * null when it would add nothing.
   */
  sharp: Array<string | null>;
  /** Where each page's pictures are drawn, in its picture's pixels: the product photos are among them. */
  photos: Box[][];
  /**
   * Each page's own text, as lines in its picture's pixels. Exact where a store's page was
   * saved as text (American Eagle); only the browser's header and footer where it was saved
   * as a picture (Nike, Abercrombie).
   */
  text: OcrLine[][];
  /** Pages in the file, including any past MAX_PDF_PAGES that weren't read. */
  totalPages: number;
}

export class PdfLockedError extends Error {
  constructor() {
    super('This PDF is password-protected.');
    this.name = 'PdfLockedError';
  }
}

export async function pdfToPageImages(
  file: Blob,
  onPage?: (done: number, total: number) => void
): Promise<PdfPages> {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    let doc;
    try {
      doc = await task.promise;
    } catch (err) {
      if ((err as { name?: string })?.name === 'PasswordException') throw new PdfLockedError();
      throw err;
    }
    const count = Math.min(doc.numPages, MAX_PDF_PAGES);
    const pages: string[] = [];
    const links: PageLink[][] = [];
    const sharp: Array<string | null> = [];
    const photos: Box[][] = [];
    const text: OcrLine[][] = [];
    for (let n = 1; n <= count; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: pageScale(base.width, base.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport, background: '#FFFFFF' }).promise;
      pages.push(canvas.toDataURL('image/png'));
      links.push(await pageLinks(page, viewport).catch(() => []));
      const embedded = await embeddedPhotos(page, viewport.transform, pdfjs.OPS).catch(() => ({ scale: 1, boxes: [] }));
      const extra = embedded.scale;
      photos.push(embedded.boxes);
      text.push(await pageTextLines(page, viewport).catch(() => []));
      sharp.push(extra > 1 ? await renderSharp(page, viewport.scale * extra).catch(() => null) : null);
      page.cleanup();
      onPage?.(n, count);
    }
    return { pages, links, sharp, photos, text, totalPages: doc.numPages };
  } finally {
    // Frees the document and stops its worker.
    await task.destroy();
  }
}

interface LinkAnnotation {
  url?: string;
  rect?: number[];
}

interface PageLike {
  getAnnotations(): Promise<LinkAnnotation[]>;
}

interface ViewportLike {
  convertToViewportPoint(x: number, y: number): number[];
}

/** A page's web links, with where each sits on the drawn page. */
export async function pageLinks(page: PageLike, viewport: ViewportLike): Promise<PageLink[]> {
  const out: PageLink[] = [];
  for (const a of await page.getAnnotations()) {
    if (!a.url || !/^https?:/i.test(a.url) || a.rect?.length !== 4) continue;
    const [, y1] = viewport.convertToViewportPoint(a.rect[0], a.rect[1]);
    const [, y2] = viewport.convertToViewportPoint(a.rect[2], a.rect[3]);
    out.push({ url: a.url, top: Math.min(y1, y2), bottom: Math.max(y1, y2) });
  }
  return out;
}

/** A photo in the PDF: its own size, and the size it's drawn at on the page picture. */
export interface EmbeddedPhoto {
  width: number;
  height: number;
  drawnWidth: number;
  drawnHeight: number;
}

/** Most a page is enlarged for its photos: twice is plenty, and keeps phones' memory safe. */
const MAX_PHOTO_SCALE = 2;

/**
 * How much bigger to draw a page so its photos show all their detail: the most any photo is
 * shrunk by, ignoring icons and logos. 1 when that would gain little (under 15%).
 */
export function photoScaleFor(photos: EmbeddedPhoto[]): number {
  let scale = 1;
  for (const p of photos) {
    if (p.drawnWidth < 60 || p.drawnHeight < 60) continue;
    scale = Math.max(scale, Math.min(p.width / p.drawnWidth, p.height / p.drawnHeight));
  }
  scale = Math.min(MAX_PHOTO_SCALE, scale);
  return scale >= 1.15 ? scale : 1;
}

type Matrix = number[];
const multiply = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];

interface OperatorPage {
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[][] }>;
  objs: { get(id: string, callback: (data: { width?: number; height?: number } | null) => void): void };
  commonObjs: { get(id: string, callback: (data: { width?: number; height?: number } | null) => void): void };
}

interface OpCodes {
  save: number;
  restore: number;
  transform: number;
  paintImageXObject: number;
}

function imageSize(page: OperatorPage, id: string): Promise<{ width?: number; height?: number } | null> {
  const store = id.startsWith('g_') ? page.commonObjs : page.objs;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 2000);
    store.get(id, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

/**
 * The page's photos, from its drawing instructions (each photo is drawn into a unit square):
 * how much sharper they could be drawn, and where each one sits on the drawn page.
 */
async function embeddedPhotos(
  page: OperatorPage,
  viewportTransform: Matrix,
  ops: OpCodes
): Promise<{ scale: number; boxes: Box[] }> {
  const { fnArray, argsArray } = await page.getOperatorList();
  const photos: EmbeddedPhoto[] = [];
  const boxes: Box[] = [];
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const saved: Matrix[] = [];
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    const args = argsArray[i];
    if (fn === ops.save) saved.push(ctm);
    else if (fn === ops.restore) ctm = saved.pop() ?? ctm;
    else if (fn === ops.transform) ctm = multiply(ctm, args as Matrix);
    else if (fn === ops.paintImageXObject && typeof args?.[0] === 'string') {
      const m = multiply(viewportTransform, ctm);
      boxes.push(unitSquareBox(m));
      let [width, height] = [args[1], args[2]] as unknown[];
      if (typeof width !== 'number' || typeof height !== 'number') {
        const size = await imageSize(page, args[0]);
        width = size?.width;
        height = size?.height;
      }
      if (typeof width === 'number' && typeof height === 'number') {
        photos.push({ width, height, drawnWidth: Math.hypot(m[0], m[1]), drawnHeight: Math.hypot(m[2], m[3]) });
      }
    }
  }
  return { scale: photoScaleFor(photos), boxes };
}

/** Where a picture drawn into the unit square by matrix `m` lands. */
export function unitSquareBox(m: Matrix): Box {
  const xs = [0, 1].flatMap((u) => [0, 1].map((v) => m[0] * u + m[2] * v + m[4]));
  const ys = [0, 1].flatMap((u) => [0, 1].map((v) => m[1] * u + m[3] * v + m[5]));
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

interface RenderablePage {
  getViewport(options: { scale: number }): { width: number; height: number };
  render(options: { canvas: HTMLCanvasElement; viewport: never; background: string }): { promise: Promise<void> };
}

/** The page drawn at `scale`, kept under the size phones allow for a picture. */
async function renderSharp(page: RenderablePage, scale: number): Promise<string> {
  const base = page.getViewport({ scale: 1 });
  const pixels = base.width * base.height * scale * scale;
  const fitted = pixels > MAX_CANVAS_PIXELS ? scale * Math.sqrt(MAX_CANVAS_PIXELS / pixels) : scale;
  const viewport = page.getViewport({ scale: fitted });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, viewport: viewport as never, background: '#FFFFFF' }).promise;
  // Only photos are cut from it, so a JPEG does, at a fraction of a PNG's memory.
  return canvas.toDataURL('image/jpeg', 0.92);
}

/** A piece of a PDF page's text, as pdf.js gives it. */
export interface TextPiece {
  str: string;
  /** [a, b, c, d, x, y]: where it's drawn, in PDF points (y up). */
  transform: number[];
  width: number;
  height: number;
  hasEOL?: boolean;
}

interface TextPage {
  getTextContent(): Promise<{ items: unknown[] }>;
}

/** A page's own text as lines, in the drawn page's pixels. */
async function pageTextLines(page: TextPage, viewport: ViewportLike): Promise<OcrLine[]> {
  const { items } = await page.getTextContent();
  return textLines(items.filter((i): i is TextPiece => typeof (i as TextPiece).str === 'string'), viewport);
}

/**
 * Joins a PDF's text pieces into lines. Pieces on one baseline join with a space ("Style",
 * ":", "0123-5570"), unless far apart, when they're two columns side by side.
 */
export function textLines(pieces: TextPiece[], viewport: ViewportLike): OcrLine[] {
  const placed = pieces
    .filter((p) => p.str.trim())
    .map((p) => {
      const [x0, base] = viewport.convertToViewportPoint(p.transform[4], p.transform[5]);
      const [x1, top] = viewport.convertToViewportPoint(p.transform[4] + p.width, p.transform[5] + (p.height || Math.abs(p.transform[3])));
      return { text: p.str.trim(), x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0: Math.min(top, base), y1: Math.max(top, base) };
    })
    .sort((a, b) => a.y1 - b.y1 || a.x0 - b.x0);
  const lines: Array<{ parts: typeof placed }> = [];
  for (const p of placed) {
    const h = p.y1 - p.y0 || 1;
    const line = lines.find((l) => {
      const last = l.parts[l.parts.length - 1];
      return Math.abs(last.y1 - p.y1) < h * 0.5 && p.x0 - last.x1 < h * 2.5 && p.x0 >= last.x0;
    });
    if (line) line.parts.push(p);
    else lines.push({ parts: [p] });
  }
  return lines.map(({ parts }) => ({
    text: parts.map((p) => p.text).join(' ').replace(/\s+:/g, ':').replace(/\s+/g, ' '),
    confidence: 100,
    bbox: {
      x0: Math.min(...parts.map((p) => p.x0)),
      y0: Math.min(...parts.map((p) => p.y0)),
      x1: Math.max(...parts.map((p) => p.x1)),
      y1: Math.max(...parts.map((p) => p.y1)),
    },
  }));
}
