import { describe, expect, it } from 'vitest';
import { isOrderFile, isPdfFile, pageScale } from './orderPdf';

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
