import { describe, expect, it } from 'vitest';
import type { OcrLine } from './orderParse';
import { hasOwnText, pieceText, readPageText, withoutPrintedMargins } from './orderRead';
import { textLines, type TextPiece } from './orderPdf';

const line = (text: string, y: number, x = 100, h = 20): OcrLine => ({
  text,
  confidence: 95,
  bbox: { x0: x, y0: y, x1: x + text.length * 10, y1: y + h },
});

describe('withoutPrintedMargins', () => {
  const height = 2000;
  it("leaves out a browser's printed header and footer rows", () => {
    const marks = [line('12/20/26, 7:41 PM Member Orders. Nike.com', 30, 20), line('https://www.nike.com/orders/sales/X/ 2/4', 1960, 20)];
    const column = [line('Member Orders. Nike.com', 30, 400), line('Nike Sportswear Club T-Shirt', 120, 400), line('1/4', 1960, 1800)];
    expect(withoutPrintedMargins(column, marks, height).map((l) => l.text)).toEqual(['Nike Sportswear Club T-Shirt']);
  });
  it('keeps every line on a page with no printed header (a name at the very top)', () => {
    const column = [line('AE Flex Lived-In Cargo Pant', 35), line('Style: 0123-5570', 75)];
    expect(withoutPrintedMargins(column, column, height)).toHaveLength(2);
  });
});

describe('hasOwnText', () => {
  it('is false when the only text is the printed header and footer', () => {
    expect(hasOwnText([line('12/20/26, 7:41 PM', 10), line('Member Orders. Nike.com', 10, 600), line('https://www.nike.com/orders/x/', 1960), line('2/4', 1960, 1800)])).toBe(false);
  });
  it('is true for a page saved as text', () => {
    expect(hasOwnText([line('AE Baggy Jean', 100), line('Style: 1114-7363', 140), line('Color: Black', 170), line('Size: 30 X 30', 200)])).toBe(true);
  });
});

describe('readPageText', () => {
  it("reads a PDF's own text instead of the picture's", () => {
    const pdfText = [line('AE Baggy Jean', 100), line('$59.95 $33.29', 130), line('Style: 1114-7363', 160), line('Color: Black', 190), line('Size: 30 X 30', 220), line('Qty: 1', 250)];
    const page = readPageText({ width: 1200, height: 2000, lines: [line('AF Bagqy Jeen', 100)], text: 'AF Bagqy Jeen', pdfText, pictures: [] });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ name: 'AE Baggy Jean', productCode: '1114-7363', size: '30 X 30', price: 33.29, colors: ['Black'] });
    expect(pieceText(page.items[0], page.lines)).toContain('Style: 1114-7363');
  });
});

describe('textLines', () => {
  // A PDF point (x, y up from the bottom of an 800 pt page) drawn at twice the size.
  const viewport = { convertToViewportPoint: (x: number, y: number) => [x * 2, (800 - y) * 2] };
  const piece = (str: string, x: number, y: number, width: number): TextPiece => ({ str, transform: [10, 0, 0, 10, x, y], width, height: 10 });
  it('joins pieces on one baseline, and keeps far-apart columns apart', () => {
    const lines = textLines([piece('Style', 50, 700, 24), piece(':', 75, 700, 3), piece('0123-5570', 80, 700, 45), piece('Order total', 400, 700, 50), piece('Color', 50, 685, 24), piece(':', 75, 685, 3), piece('Camper Green', 80, 685, 60)], viewport);
    expect(lines.map((l) => l.text)).toEqual(['Style: 0123-5570', 'Order total', 'Color: Camper Green']);
    expect(lines[0].bbox).toEqual({ x0: 100, y0: 180, x1: 250, y1: 200 });
  });
});
