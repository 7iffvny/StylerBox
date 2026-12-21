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
  return !!pdfText && pdfText.filter((l) => !isPrintMark(l.text) && /[a-z]{3}/i.test(l.text)).length >= 4;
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
    lines = [...read.column.lines, ...statuses];
  }
  lines = withoutPrintedMargins(lines, [...read.lines, ...(read.pdfText ?? [])], read.height);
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
