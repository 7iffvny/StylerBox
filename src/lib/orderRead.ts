// What happens to an order page's text once it has been read: no pictures, no browser. The
// text reader (orderOcr.ts) or a PDF's own text gives the lines; this decides which lines
// count and turns them into pieces. Kept apart so it can be tested without a browser, and so
// the import screen can ask AI about one piece using only that piece's text.
import type { Box, OcrLine, ParsedOrderItem } from './orderParse';
import {
  detectStore,
  findOrderDate,
  findTextColumnLeft,
  isPrintMark,
  isStatusLine,
  parseOrderLines,
  splitSideBySide,
} from './orderParse';

/** Everything read off one page: enough to read it again exactly, with no picture. */
export interface PageRead {
  width: number;
  height: number;
  /** The whole page read at once. */
  lines: OcrLine[];
  /** The whole page's text, as read at once. */
  text: string;
  /** The text column read again on its own, when the page has one (photos to its left). */
  column?: { left: number; lines: OcrLine[] } | null;
  /** The PDF's own text, exact, when the page is from a PDF that has some. */
  pdfText?: OcrLine[];
  /** Where a PDF page draws its pictures. Undefined for a screenshot. */
  pictures?: Box[];
}

export interface PageText {
  /** The lines the pieces were read from. */
  lines: OcrLine[];
  items: ParsedOrderItem[];
  /** Where the text column starts, when photos sit to its left. */
  columnLeft: number | null;
  store?: string;
  orderDate?: string;
  text: string;
}

/** True when a PDF page's own text holds the order, not only the browser's header and footer. */
export function hasOwnText(pdfText: OcrLine[] | undefined): pdfText is OcrLine[] {
  // A pop-up drawn over a page saved as a picture (a cashback extension's "Get 4% Cash Back")
  // is text too, but holds no order: the order's own text has several lines and a price.
  const body = (pdfText ?? []).filter((l) => !isPrintMark(l.text));
  const words = body.filter((l) => /[a-z]{3}/i.test(l.text));
  return words.length >= 4 && body.some((l) => /[$£€]\s?\d/.test(l.text));
}

/** Turns a page's read into pieces. */
export function readPageText(read: PageRead): PageText {
  // A PDF that has its own text: that text is exact, so the picture's reading isn't used.
  if (hasOwnText(read.pdfText)) {
    const lines = withoutPrintedMargins(read.pdfText, read.pdfText, read.height);
    const text = read.pdfText.map((l) => l.text).join('\n');
    const items = parseOrderLines(lines);
    return {
      lines,
      items,
      columnLeft: findTextColumnLeft(lines, read.width),
      store: detectStore(text, items),
      orderDate: findOrderDate(text),
      text,
    };
  }
  let lines = read.lines;
  const columnLeft = read.column ? read.column.left : null;
  if (read.column?.lines.length) {
    // A status label above a photo ("Returned" on Abercrombie) is left of the text column,
    // so it's kept from the whole-page read.
    const statuses = read.lines.flatMap(splitSideBySide).filter((l) => l.bbox.x0 < read.column!.left && isStatusLine(l.text));
    // The column is read from 10 px left of where its text starts, so a line starting right at
    // that edge is a wider line cut in two (Nike's "Tracking updates as each item ships." read as
    // "s each item ships."), not the column's own.
    const own = read.column.lines.filter((l) => l.bbox.x0 > read.column!.left + 3 && !isCutLine(l, read.lines, read.column!.left));
    lines = [...withoutPhotoScraps(own), ...statuses];
  }
  lines = withoutPrintedMargins(lines, [...read.lines, ...(read.pdfText ?? [])], read.height);
  const drawnOver = read.pdfText as OcrLine[] | undefined;
  if (drawnOver?.length) lines = withoutOverlays(lines, drawnOver, read.height);
  const items = parseOrderLines(lines);
  return {
    lines,
    items,
    columnLeft,
    store: detectStore(read.text, items),
    orderDate: findOrderDate(read.text),
    text: read.text.trim(),
  };
}

/**
 * A page saved as a PDF from a browser has its header and footer printed in the margins:
 * print time and page title ("12/20/26, 7:40 PM  Member Orders. Nike.com"), then the link and
 * page count. Reading the text column can cut the time off, leaving the title to join a name,
 * so everything on those lines' rows is left out. `marks` are where to look for them (the
 * whole-page read, and a PDF's own text, which has them exactly). Pages without them keep all.
 */
export function withoutPrintedMargins(lines: OcrLine[], marks: OcrLine[], height: number): OcrLine[] {
  const printed = marks.filter((l) => isPrintMark(l.text));
  const head = printed.filter((l) => l.bbox.y1 < height * 0.08).reduce((y, l) => Math.max(y, l.bbox.y1), -1);
  const foot = printed.filter((l) => l.bbox.y0 > height * 0.92).reduce((y, l) => Math.min(y, l.bbox.y0), Infinity);
  if (head < 0 && foot === Infinity) return lines;
  return lines.filter((l) => l.bbox.y0 > head + 2 && l.bbox.y1 < foot - 2);
}

/**
 * True when a line of the text column is the end of a wider line on the page, cut in two where
 * the column starts: Foot Locker's "You'll get a tracking number as each package ships." read
 * as "cking number as each package ships." Scraps of a photo before a piece's own line
 * ("= By Size 08.5") aren't a wider line: what was cut off has to read as words.
 */
export function isCutLine(line: OcrLine, whole: OcrLine[], left: number): boolean {
  const words = (s: string) => s.toLowerCase().split(/\s+/).filter(Boolean);
  const cut = words(line.text);
  // The first word may be half a word, or misread where it was cut, so the rest must match.
  const rest = cut.slice(1).join(' ');
  if (rest.length < 4) return false;
  const h = line.bbox.y1 - line.bbox.y0 || 1;
  return whole.some((w) => {
    if (w.bbox.x0 >= left - h * 0.5 || Math.min(w.bbox.y1, line.bbox.y1) - Math.max(w.bbox.y0, line.bbox.y0) < h * 0.5) return false;
    const all = words(w.text);
    if (all.length < cut.length || all.slice(all.length - cut.length + 1).join(' ') !== rest) return false;
    const before = all.slice(0, all.length - cut.length);
    const joint = all[all.length - cut.length];
    const halved = joint.length > cut[0].length && joint.endsWith(cut[0].slice(1));
    return before.filter((b) => /^[a-z][a-z'’]{2,}[.,:]?$/.test(b)).length >= (halved ? 1 : 2);
  });
}

/** The text of one piece: its own lines, for asking AI about that piece alone. */
export function pieceText(item: ParsedOrderItem, lines: OcrLine[]): string {
  const { box } = item;
  return lines
    .filter((l) => {
      const mid = (l.bbox.y0 + l.bbox.y1) / 2;
      return mid >= box.y0 - 2 && mid <= box.y1 + 2 && l.bbox.x1 > box.x0 - 4 && l.bbox.x0 < box.x1 + 4;
    })
    .sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0)
    .map((l) => l.text)
    .join('\n');
}

/** A scrap the reader makes of a photo's edge: a mark, or one letter with marks round it. */
const SCRAP = /^[^A-Za-z0-9$£€]*[A-Za-z]?[^A-Za-z0-9$£€]*$/;

/**
 * Cuts scraps of a photo's edge off the start of lines ("x y Size M7.5/W9", "~ White/Black",
 * "A Men's Shoes"). A piece's lines start at one left edge; a line starting well left of the
 * lines round it has picked up part of the photo beside it, and only its short scraps are cut,
 * up to where the real text starts.
 */
export function withoutPhotoScraps(lines: OcrLine[]): OcrLine[] {
  const solid = lines.filter((l) => (l.confidence ?? 100) >= 80);
  /** Where the lines round this one start: the rightmost left edge at least two of them share. */
  const edgeNear = (l: OcrLine): number | null => {
    const h = l.bbox.y1 - l.bbox.y0 || 1;
    const near = solid.filter((o) => o !== l && Math.abs(o.bbox.y0 - l.bbox.y0) <= h * 10).map((o) => o.bbox.x0);
    const shared = near.filter((x) => near.filter((y) => Math.abs(x - y) <= h * 0.5).length >= 2);
    return shared.length ? Math.max(...shared) : null;
  };
  return lines.map((l) => {
    const h = l.bbox.y1 - l.bbox.y0 || 1;
    const edge = edgeNear(l);
    if (edge === null || l.bbox.x0 > edge - h * 0.6) return l;
    const words = l.text.split(/\s+/);
    let k = 0;
    while (k < words.length - 1 && words[k].length <= 3 && SCRAP.test(words[k])) k++;
    if (!k) return l;
    // Where the kept text starts, by its share of the characters (the reader gives no word boxes).
    const cut = words.slice(0, k).join(' ').length + 1;
    const x0 = l.bbox.x0 + ((l.bbox.x1 - l.bbox.x0) * cut) / Math.max(1, l.text.length);
    return { ...l, text: words.slice(k).join(' '), bbox: { ...l.bbox, x0: Math.max(x0, l.bbox.x0) } };
  });
}

/**
 * On a PDF saved as a picture of the page, the PDF's own text (apart from the browser's
 * header and footer) is something drawn over the picture: a browser extension's pop-up
 * ("Get 4% Cash Back", "Special Terms"). What the reader saw there isn't the order. A line
 * running under it is cut where it starts, and the word at its edge, half hidden, goes too;
 * a line that is the pop-up's own goes altogether.
 */
export function withoutOverlays(lines: OcrLine[], pdfText: OcrLine[], height: number): OcrLine[] {
  const overlays = pdfText.filter(
    (o) => !isPrintMark(o.text) && o.bbox.y0 > height * 0.04 && o.bbox.y1 < height * 0.96 && /[a-z]/i.test(o.text)
  );
  if (!overlays.length) return lines;
  const out: OcrLine[] = [];
  for (const l of lines) {
    const h = l.bbox.y1 - l.bbox.y0 || 1;
    const over = overlays.filter((o) => o.bbox.y0 < l.bbox.y1 + h * 0.3 && o.bbox.y1 > l.bbox.y0 - h * 0.3 && o.bbox.x1 > l.bbox.x0);
    if (!over.length) {
      out.push(l);
      continue;
    }
    const edge = Math.min(...over.map((o) => o.bbox.x0));
    // Starts under the pop-up: the pop-up's own text.
    if (edge <= l.bbox.x0 + h) continue;
    // The pop-up's own words read into the line: cut exactly where they start, and drop the
    // word before them, half hidden at the pop-up's edge.
    const words = l.text.split(' ');
    const firstWord = (o: OcrLine) => o.text.trim().split(/\s+/)[0].toLowerCase();
    const at = words.findIndex((w, i) => i > 0 && over.some((o) => w.toLowerCase() === firstWord(o)));
    if (at > 0) {
      const kept = words.slice(0, at - 1);
      if (kept.length) out.push({ ...l, text: kept.join(' '), bbox: { ...l.bbox, x1: Math.min(l.bbox.x1, edge) } });
      continue;
    }
    // Else where each word ends, by its share of the characters (the reader gives no word boxes).
    const perChar = (l.bbox.x1 - l.bbox.x0) / Math.max(1, l.text.length);
    const kept: string[] = [];
    let chars = 0;
    for (const w of words) {
      const end = l.bbox.x0 + (chars + w.length) * perChar;
      chars += w.length + 1;
      // A word ending past the pop-up's edge, or right at it, was partly hidden.
      if (end > edge - perChar * 1.5) break;
      kept.push(w);
    }
    if (kept.length) out.push({ ...l, text: kept.join(' '), bbox: { ...l.bbox, x1: Math.min(l.bbox.x1, edge) } });
  }
  return out;
}
