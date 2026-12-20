/**
 * Turns an order PDF (a receipt or order email saved as PDF) into one picture per page, so
 * each page goes through the same on-device reader as a screenshot: names, prices, photos
 * and the order date all come out the same way.
 *
 * Uses pdf.js (Mozilla, free and open source), bundled with the app and only loaded when
 * a PDF is picked. Nothing is sent anywhere.
 */

import type { PageLink } from './aePhotos';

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

export interface PdfPages {
  /** One PNG data URL per page read, in order. */
  pages: string[];
  /** Each page's web links, placed in its picture's pixels (orders link pieces to their pages). */
  links: PageLink[][];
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
      page.cleanup();
      onPage?.(n, count);
    }
    return { pages, links, totalPages: doc.numPages };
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
