import { describe, expect, it } from 'vitest';
import type { OcrLine } from './orderParse';
import { isCutLine, hasOwnText, pieceText, readPageText, withoutOverlays, withoutPhotoScraps, withoutPrintedMargins } from './orderRead';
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
    const page = ['AE Baggy Jean', 'Style: 1114-7363', 'Color: Black', 'Size: 30 X 30', 'Qty: 1', '$49.95', 'AE Hoodie', 'Color: Gray'];
    expect(hasOwnText(page.map((t, i) => line(t, 100 + i * 40)))).toBe(true);
  });
  it("is false for a cashback pop-up drawn over a page saved as a picture (Nike's 'Special Terms')", () => {
    const popUp = ['12/20/26, 9:12 PM', 'Member Orders. Nike.com', 'Get 4% Cash Back', 'Remind me later', 'Special Terms', 'Open'];
    expect(hasOwnText(popUp.map((t, i) => line(t, 10 + i * 60)))).toBe(false);
  });
});

describe('withoutOverlays', () => {
  // Nike page 2: a Swagbucks pop-up's "Special Terms" sits over the line under the bra's name.
  const pdfText = [line('12/20/26, 9:12 PM', 38, 63), line('Special Terms', 298, 804, 27), line('2/5', 2005, 1510)];
  const read = (text: string, y: number, x0: number, x1: number): OcrLine => ({ text, confidence: 80, bbox: { x0, y0: y, x1, y1: y + 40 } });
  it("cuts the pop-up's words, and the half-hidden word before them, off an order line", () => {
    const out = withoutOverlays([read("Women's Medium-Support Noh Special Terms d", 281, 391, 1514)], pdfText, 2071);
    expect(out.map((l) => l.text)).toEqual(["Women's Medium-Support"]);
  });
  it('leaves lines away from the pop-up alone, and drops lines that are only the pop-up', () => {
    const lines = [read('Nike Swoosh', 212, 392, 579), read('Black/Black/White', 347, 392, 636), read('Special Terms Open', 298, 804, 1500)];
    expect(withoutOverlays(lines, pdfText, 2071).map((l) => l.text)).toEqual(['Nike Swoosh', 'Black/Black/White']);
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

describe('withoutPhotoScraps', () => {
  // The lines her Air Jordan 4 order screenshot gave: the text column's read began inside the
  // shoe photo, so the photo's edge came through as scraps before the real text.
  const at = (text: string, x: number, y: number, confidence = 95): OcrLine => ({ text, confidence, bbox: { x0: x, y0: y, x1: x + 900, y1: y + 60 } });
  const lines = [
    at('Air Jordan 4 Retro', 1013, 1313, 96),
    at('$210.00', 1015, 1401, 96),
    at("A Men's Shoes", 581, 1505),
    at('~ White/Black/Neutral Grey/Fire Red', 599, 1586, 89),
    at('x y Size M7.5/W9', 602, 1688, 54),
    at('“a : Style DH6927-161', 597, 1773, 56),
  ];
  it('cuts the scraps off, and the piece reads right', () => {
    expect(withoutPhotoScraps(lines).map((l) => l.text)).toEqual([
      'Air Jordan 4 Retro',
      '$210.00',
      "Men's Shoes",
      'White/Black/Neutral Grey/Fire Red',
      'Size M7.5/W9',
      'Style DH6927-161',
    ]);
    const page = readPageText({ width: 2272, height: 2200, lines, text: '', column: { left: 428, lines } });
    expect(page.items[0]).toMatchObject({ name: 'Air Jordan 4 Retro', size: 'M7.5/W9', price: 210, productCode: 'DH6927-161', colors: ['White', 'Black', 'Gray', 'Red'] });
  });
  it('leaves lines that start where the lines round them do', () => {
    const aligned = [at('A Line Skirt', 100, 100), at('$40.00', 100, 170), at('Size S', 100, 240)];
    expect(withoutPhotoScraps(aligned)).toEqual(aligned);
  });
});

describe('readPageText: a text column read on its own', () => {
  it('drops lines cut in two at the column edge ("s each item ships.")', () => {
    const at = (text: string, y: number, x: number): OcrLine => ({ text, confidence: 92, bbox: { x0: x, y0: y, x1: x + text.length * 20, y1: y + 40 } });
    const column = [at('s each item ships.', 344, 981), at('Nike Sportswear Club', 1309, 992), at('$22.97 $30.00', 1397, 991), at("Men's Tank", 1502, 993), at('Oil Green', 1597, 992), at('Size XS', 1693, 991), at('Style BQ1260-386', 1789, 991)];
    const page = readPageText({ width: 1780, height: 2176, lines: [], text: '', column: { left: 981, lines: column }, pictures: [] });
    expect(page.lines.map((l) => l.text)).not.toContain('s each item ships.');
    expect(page.items[0]).toMatchObject({ name: 'Nike Sportswear Club Tank', size: 'XS', price: 22.97, colorName: 'Oil Green' });
  });
});

describe('a wide line cut in two where the text column starts', () => {
  const at = (text: string, x0: number, y0: number, x1: number, y1 = y0 + 61) => ({ text, bbox: { x0, y0, x1, y1 }, confidence: 95 });
  const whole = [
    at("You'll get a tracking number as each package ships.", 120, 3558, 1580),
    at("New Balance 9060 - Women's", 744, 3898, 1690),
    at('= By Size 08.5', 560, 4027, 960),
    at('$150.00', 744, 4247, 968),
  ];
  const own = [at("New Balance 9060 - Women's", 744, 3898, 1690), at('Size 08.5', 741, 4027, 960), at('$150.00', 744, 4247, 968)];

  it("keeps Foot Locker's tracking notice out of the name", () => {
    const column = { left: 518, lines: [at('cking number as each package ships.', 522, 3558, 1580), ...own] };
    const { items } = readPageText({ width: 2508, height: 5450, lines: whole, text: '', column });
    expect(items.map((i) => [i.name, i.size, i.price])).toEqual([['New Balance 9060', '8.5', 150]]);
  });

  it("keeps a piece's own line when only photo scraps were cut off it", () => {
    expect(isCutLine(own[1], whole, 518)).toBe(false);
    expect(isCutLine(own[0], whole, 518)).toBe(false);
  });
});
