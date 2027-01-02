import { describe, expect, it } from 'vitest';
import { isOrder, maybeScreenshot, photoFromOrder } from './orderSpot';
import { parseOrderLines } from './orderParse';

const item = (name: string, screenshotPhoto: string | null) => ({ ...parseOrderLines([])[0], name, screenshotPhoto }) as never;

describe('spotting an order uploaded as a photo', () => {
  it('reads phone screenshots and PNGs, not camera photos', () => {
    expect(maybeScreenshot('image/jpeg', 1320, 2868)).toBe(true);
    expect(maybeScreenshot('image/png', 800, 600)).toBe(true);
    expect(maybeScreenshot('image/jpeg', 3024, 4032)).toBe(false);
    expect(maybeScreenshot('image/jpeg', 1080, 1920)).toBe(false);
  });

  it('is an order when pieces were found, or the words of one', () => {
    expect(isOrder({ items: [item('Tee', null)], text: '' })).toBe(true);
    expect(isOrder({ items: [], text: 'Order: 123\nPurchase date: July 1, 2025\nSubtotal $20' })).toBe(true);
    expect(isOrder({ items: [], text: 'JUST DO IT\norder now' })).toBe(false);
  });

  it('takes the photo of the named piece, or the only one', () => {
    expect(photoFromOrder({ items: [item('Boxy Tee', 'a')] }, 'My tee')).toBe('a');
    expect(photoFromOrder({ items: [item('Boxy Tee', 'a'), item('Cargo Shorts', 'b')] }, 'cargo shorts')).toBe('b');
    expect(photoFromOrder({ items: [item('Boxy Tee', 'a'), item('Cargo Shorts', 'b')] }, 'Hat')).toBeNull();
  });
});
