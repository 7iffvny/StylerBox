import { describe, expect, it } from 'vitest';
import { aeImageIdFromUrl, aeImageIdNear, aePhotoUrl, isAeImageId, isAmericanEagle } from './aePhotos';

describe('aePhotos', () => {
  it('knows the brand however it was typed', () => {
    expect(isAmericanEagle('American Eagle')).toBe(true);
    expect(isAmericanEagle('american eagle outfitters')).toBe(true);
    expect(isAmericanEagle('Aerie')).toBe(true);
    expect(isAmericanEagle('Abercrombie & Fitch')).toBe(false);
    expect(isAmericanEagle(undefined)).toBe(false);
  });

  it('reads the photo id from a product link, and nothing from other links', () => {
    expect(aeImageIdFromUrl('https://www.ae.com/us/en/p/0123_5477_342')).toBe('0123_5477_342');
    expect(aeImageIdFromUrl('https://www.ae.com/us/en/p/men/cargo-pants/0123_5477_342?menu=cat4840004')).toBe(
      '0123_5477_342'
    );
    expect(aeImageIdFromUrl('https://www.ae.com/us/en/c/aerie/cat4840006')).toBeUndefined();
    expect(aeImageIdFromUrl('https://www.ae.com/us/en/myaccount/purchase-history/0540023846')).toBeUndefined();
    expect(aeImageIdFromUrl('https://evil.example/ae.com/us/en/p/0123_5477_342')).toBeUndefined();
    expect(isAeImageId('0123_5477_342')).toBe(true);
    expect(isAeImageId('0123-5477-342')).toBe(false);
  });

  it('builds the sharp photo address', () => {
    expect(aePhotoUrl('0123_5477_342')).toBe(
      'https://s7d2.scene7.com/is/image/aeo/0123_5477_342_f?wid=1400&fmt=jpeg&qlt=88'
    );
  });

  // Where the links sit on page 1 of a real AE order PDF (drawn 1600 px wide): each piece's
  // photo and name are links, one piece every 248 px.
  const links = [
    { url: 'https://www.ae.com/us/en/p/0123_5477_342', top: 1376, bottom: 1577 },
    { url: 'https://www.ae.com/us/en/p/0123_5477_342', top: 1374, bottom: 1401 },
    { url: 'https://www.ae.com/us/en/p/0123_5425_064', top: 1624, bottom: 1825 },
    { url: 'https://www.ae.com/us/en/p/0123_5425_064', top: 1622, bottom: 1649 },
    { url: 'https://www.ae.com/us/en/p/1114_7473_913', top: 1872, bottom: 2073 },
    { url: 'https://www.ae.com/us/en/c/aerie/cat4840006', top: 2300, bottom: 2330 },
  ];

  it("matches each piece's text to its own link, not a neighbour's", () => {
    expect(aeImageIdNear({ x0: 282, y0: 1374, x1: 900, y1: 1560 }, links)).toBe('0123_5477_342');
    // Text running a little past its photo still picks its own piece.
    expect(aeImageIdNear({ x0: 282, y0: 1622, x1: 900, y1: 1840 }, links)).toBe('0123_5425_064');
    expect(aeImageIdNear({ x0: 282, y0: 1870, x1: 900, y1: 2060 }, links)).toBe('1114_7473_913');
    expect(aeImageIdNear({ x0: 282, y0: 2295, x1: 900, y1: 2340 }, links)).toBeUndefined();
  });
});
