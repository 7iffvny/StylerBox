import { describe, expect, it } from 'vitest';
import { isOrderFile, isPdfFile, pageLinks, pageScale, photoScaleFor, unitSquareBox } from './orderPdf';

const file = (type: string, name = '') => Object.assign(new Blob(['x'], { type }), { name });

describe('isPdfFile / isOrderFile', () => {
  it('knows a PDF by its type, or by its name when the type is missing', () => {
    expect(isPdfFile(file('application/pdf', 'order.pdf'))).toBe(true);
    // Some phones hand over files with no type at all.
    expect(isPdfFile(file('', 'Order #1234.PDF'))).toBe(true);
    expect(isPdfFile(file('image/png', 'order.png'))).toBe(false);
  });

  it('takes screenshots and PDFs, nothing else', () => {
    expect(isOrderFile(file('image/jpeg', 'a.jpg'))).toBe(true);
    expect(isOrderFile(file('image/heic', 'a.heic'))).toBe(true);
    expect(isOrderFile(file('application/pdf', 'a.pdf'))).toBe(true);
    expect(isOrderFile(file('text/plain', 'a.txt'))).toBe(false);
  });
});

describe('pageScale', () => {
  it('draws a letter page about 1600 px wide, so small print reads well', () => {
    const scale = pageScale(612, 792);
    expect(Math.round(612 * scale)).toBe(1600);
  });

  it('never shrinks a page that is already wide, and never enlarges past 4x', () => {
    expect(pageScale(2400, 3000)).toBe(1);
    expect(pageScale(100, 100)).toBe(4);
  });

  it('keeps a very tall page (a long email saved as one page) under the phone canvas limit', () => {
    const scale = pageScale(612, 12000);
    expect(612 * scale * 12000 * scale).toBeLessThanOrEqual(16_000_000 + 1);
  });

  it('falls back to 2x for a page with no size', () => {
    expect(pageScale(0, 0)).toBe(2);
  });
});

describe('pageLinks', () => {
  it("places each web link on the drawn page, top down, and skips other kinds", async () => {
    // PDF points start at the bottom; the drawn page starts at the top, 2x bigger here.
    const viewport = { convertToViewportPoint: (x: number, y: number) => [x * 2, (792 - y) * 2] };
    const page = {
      getAnnotations: async () => [
        { url: 'https://www.ae.com/us/en/p/0123_5477_342', rect: [48, 92, 125, 104] },
        { url: 'mailto:help@example.com', rect: [0, 0, 10, 10] },
        { rect: [0, 0, 10, 10] },
      ],
    };
    expect(await pageLinks(page, viewport)).toEqual([
      { url: 'https://www.ae.com/us/en/p/0123_5477_342', top: 1376, bottom: 1400 },
    ]);
  });
});

describe('photoScaleFor', () => {
  it("draws the page big enough to show a photo's full detail", () => {
    // A real AE / Abercrombie order: 200 x 260 photos drawn at 155 x 201.
    expect(photoScaleFor([{ width: 200, height: 260, drawnWidth: 155, drawnHeight: 201 }])).toBeCloseTo(1.29, 2);
  });

  it('ignores icons, and never more than doubles the page', () => {
    expect(photoScaleFor([{ width: 112, height: 112, drawnWidth: 25, drawnHeight: 25 }])).toBe(1);
    expect(photoScaleFor([{ width: 800, height: 1000, drawnWidth: 210, drawnHeight: 263 }])).toBe(2);
  });

  it('leaves pages alone when the gain is small or the photos are already shown full size', () => {
    expect(photoScaleFor([{ width: 210, height: 260, drawnWidth: 200, drawnHeight: 248 }])).toBe(1);
    expect(photoScaleFor([{ width: 300, height: 400, drawnWidth: 600, drawnHeight: 800 }])).toBe(1);
    expect(photoScaleFor([])).toBe(1);
  });
});

describe('unitSquareBox', () => {
  it('places a picture where the PDF draws it, flipped right way up', () => {
    // A 157 pt picture drawn at (40, 300) on a page the viewport flips (PDF y runs upward).
    expect(unitSquareBox([157, 0, 0, -157, 40, 457])).toEqual({ x0: 40, y0: 300, x1: 197, y1: 457 });
  });
});
