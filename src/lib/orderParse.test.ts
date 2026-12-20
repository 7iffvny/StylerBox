import { describe, expect, it } from 'vitest';
import {
  cleanName,
  detectStore,
  findMainBlock,
  isCentredIn,
  isPanelTrim,
  photoMargin,
  smoothSeams,
  findOrderDate,
  isPrintMark,
  findTextColumnLeft,
  parseOrderLines,
  photoRegions,
  normalizeSize,
  piecesFromAI,
  readCommaVariant,
  splitStoreItem,
  splitSideBySide,
  readField,
  readVariantLine,
  sizeWithoutColor,
  splitColor,
  stripStoreNotices,
  type OcrLine,
} from './orderParse';

const L = (text: string, x0: number, y0: number, x1 = x0 + 200, y1 = y0 + 24, confidence = 96): OcrLine => ({
  text,
  bbox: { x0, y0, x1, y1 },
  confidence,
});

// What the reader returns for the text column of Tiffany's Uniqlo order screenshot.
const uniqloOrder: OcrLine[] = [
  L('Cargo Shorts | 10.5"', 386, 61, 690, 95),
  L('Product ID: 482942', 387, 121),
  L('Color: 69 NAVY', 386, 161),
  L('Size: MEN M', 386, 203),
  L('$19.90', 386, 243),
  L('Quantity: 1', 386, 286),
  L('Subtotal: $19.90', 386, 345),
  L('Stretch Easy Shorts | 8"', 386, 628, 742, 662),
  L('Product ID: 481582', 387, 688),
  L('Color: 57 OLIVE', 386, 729),
  L('Size: MEN S', 386, 770),
  L('$19.90', 386, 810),
  L('Quantity: 1', 386, 853),
  L('Subtotal: $19.90', 386, 912),
  L('Cargo Pants', 386, 1197, 573, 1229),
  L('Product ID: 482936', 387, 1255),
  L('Color: 56 OLIVE', 386, 1296),
  L('Size: MEN S', 386, 1338),
  L('$39.90', 386, 1377),
  L('Quantity: 1', 386, 1421),
  L('Subtotal: $39.90', 386, 1479),
];

// The first, full-width read, where the photos leak stray marks into the words.
const noisyRead: OcrLine[] = [
  L('a Cargo Shorts | 10.5"', 61, 61, 690, 95, 83),
  L('Product ID: 482942', 387, 121),
  L('Color: 69 NAVY', 386, 161),
  L('Size: MEN M', 386, 203),
  L('$19.90', 386, 243),
  L('Quantity: 1', 386, 286),
  L('Subtotal: $19.90', 386, 345),
  L('wy | Sam "Sem', 160, 410, 342, 458, 30),
  L('Stretch Easy Shorts | 8"', 386, 628, 742, 662),
  L('Product ID: 481582', 387, 688),
  L('| Color: 57 OLIVE', 165, 721, 585, 795, 75),
  L('] Size: MEN S', 208, 770, 540, 792, 71),
  L('j $19.90', 163, 806, 470, 836, 72),
  L('Quantity: 1', 386, 853),
];

describe('readField', () => {
  it('reads labelled details', () => {
    expect(readField('Product ID: 482942')).toEqual({ field: 'productCode', value: '482942' });
    expect(readField('Color: 69 NAVY')).toEqual({ field: 'color', value: '69 NAVY' });
    expect(readField('Size: MEN M')).toEqual({ field: 'size', value: 'MEN M' });
    expect(readField('Quantity: 1')).toEqual({ field: 'quantity', value: '1' });
    expect(readField('$19.90')).toEqual({ field: 'price', value: '19.9' });
    expect(readField('Subtotal: $19.90')).toEqual({ field: 'total', value: '19.9' });
    expect(readField('SKU: 139696-1277719')).toEqual({ field: 'sku', value: '139696-1277719' });
    expect(readField('Qty 2')).toEqual({ field: 'quantity', value: '2' });
    expect(readField('Style # AB1234')).toEqual({ field: 'productCode', value: 'AB1234' });
  });

  it('takes the sale price when two prices are shown', () => {
    expect(readField('$29.90 $19.90')).toEqual({ field: 'price', value: '19.9' });
  });

  it("doesn't mistake names for details", () => {
    expect(readField('Cargo Shorts | 10.5"')).toBeNull();
    expect(readField('Color Block Tee')).toBeNull();
    expect(readField('Plus Size Relaxed Jeans')).toBeNull();
    expect(readField('Style Relaxed Fit Shirt')).toBeNull();
  });
});

describe('splitColor', () => {
  it('splits a colour code from its name', () => {
    expect(splitColor('69 NAVY')).toEqual({ colorCode: '69', colorName: 'NAVY' });
    expect(splitColor('Heather Grey')).toEqual({ colorName: 'Heather Grey' });
  });
});

describe('cleanName', () => {
  it('drops stray marks before a name', () => {
    expect(cleanName('a Cargo Shorts | 10.5"')).toBe('Cargo Shorts | 10.5"');
    expect(cleanName('| ® Cargo Pants')).toBe('Cargo Pants');
  });
});

describe('parseOrderLines', () => {
  it('splits a Uniqlo order into its three pieces with every detail', () => {
    const items = parseOrderLines(uniqloOrder);
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({
      name: 'Cargo Shorts | 10.5"',
      productCode: '482942',
      colorCode: '69',
      colorName: 'NAVY',
      colors: ['Navy'],
      size: 'MEN M',
      price: 19.9,
      quantity: 1,
      category: 'bottoms',
      subcategory: 'Shorts',
    });
    expect(items[1]).toMatchObject({ name: 'Stretch Easy Shorts | 8"', productCode: '481582', colorCode: '57', colors: ['Olive'], size: 'MEN S' });
    expect(items[2]).toMatchObject({ name: 'Cargo Pants', productCode: '482936', colorCode: '56', price: 39.9, subcategory: 'Trousers' });
  });

  it('copes with the noisy full-width read', () => {
    const items = parseOrderLines(noisyRead);
    expect(items.map((i) => [i.name, i.productCode, i.colorCode, i.size, i.price])).toEqual([
      ['Cargo Shorts | 10.5"', '482942', '69', 'MEN M', 19.9],
      ['Stretch Easy Shorts | 8"', '481582', '57', 'MEN S', 19.9],
    ]);
  });

  it('reads a single-piece screenshot', () => {
    const items = parseOrderLines(uniqloOrder.slice(0, 7));
    expect(items).toHaveLength(1);
    expect(items[0].colorCode).toBe('69');
  });

  it('works for stores that list pieces without a product ID', () => {
    const items = parseOrderLines([
      L('Order summary', 20, 0),
      L('Relaxed Linen Shirt', 20, 40),
      L('Colour: Heather Grey', 20, 70),
      L('Size: M', 20, 100),
      L('$58.00', 20, 130),
      L('Wide Leg Jeans', 20, 200),
      L('Color: Black', 20, 230),
      L('Size: 28', 20, 260),
      L('Qty: 1', 20, 290),
      L('$98.00', 20, 320),
      L('Shipping $0.00', 20, 400),
      L('Total $156.00', 20, 430),
    ]);
    expect(items.map((i) => [i.name, i.colors, i.size, i.price, i.category])).toEqual([
      ['Relaxed Linen Shirt', ['Gray'], 'M', 58, 'tops'],
      ['Wide Leg Jeans', ['Black'], '28', 98, 'bottoms'],
    ]);
  });

  it('ignores text that isn\'t a piece', () => {
    expect(parseOrderLines([L('Thanks for your order!', 0, 0), L('Order number: 1234567', 0, 30)])).toEqual([]);
  });
});

describe('button text around a piece', () => {
  it("keeps 'Write a review' and similar out of names", () => {
    const items = parseOrderLines([
      L('WRITE A REVIEW', 386, 20),
      L('Wide Cargo Pants', 386, 60),
      L('Product ID: 492574', 386, 100),
      L('Color: 58 GREEN', 386, 140),
      L('Size: MEN L', 386, 180),
      L('$49.90', 386, 220),
      L('BUY IT AGAIN', 386, 260),
      L('WRITE A REVIEW SUPIMA® Cotton T-Shirt', 386, 400),
      L('Product ID: 465185', 386, 440),
      L('Color: 09 BLACK', 386, 480),
      L('Size: MEN M', 386, 520),
      L('$14.90', 386, 560),
      L('Add to cart', 386, 600),
    ]);
    expect(items.map((i) => i.name)).toEqual(['Wide Cargo Pants', 'SUPIMA® Cotton T-Shirt']);
  });

  it('leaves real names alone', () => {
    expect(cleanName('Relaxed Linen Shirt')).toBe('Relaxed Linen Shirt');
    expect(cleanName('Ultra Light Down Vest')).toBe('Ultra Light Down Vest');
  });
});

describe('reader noise next to a name', () => {
  it('cleans the junk from Tiffany\'s Wide Cargo Pants', () => {
    expect(cleanName('ull = GE Wide Cargo Pants')).toBe('Wide Cargo Pants');
    const items = parseOrderLines([
      L('ull = GE Wide Cargo Pants', 386, 20),
      L('Product ID: 492574', 386, 60),
      L('Color: 39 BROWN', 386, 100),
      L('Size: MEN S', 386, 140),
      L('S49.90', 386, 180),
      L('Quantity: 1', 386, 220),
    ]);
    expect(items[0]).toMatchObject({ name: 'Wide Cargo Pants', productCode: '492574', colorCode: '39', size: 'MEN S', price: 49.9 });
  });

  it('drops a noise line above the name', () => {
    const items = parseOrderLines([
      L('= ~ |', 386, 0),
      L('ull = GE', 386, 20),
      L('Wide Cargo Pants', 386, 50),
      L('Product ID: 492574', 386, 90),
      L('Color: 39 BROWN', 386, 130),
    ]);
    expect(items[0].name).toBe('Wide Cargo Pants');
  });

  it('keeps real short words and marks', () => {
    expect(cleanName('UV Protection Pocketable Parka')).toBe('UV Protection Pocketable Parka');
    expect(cleanName('SUPIMA® Cotton T-Shirt')).toBe('SUPIMA® Cotton T-Shirt');
    expect(cleanName('AIRism Cotton Oversized T-Shirt | Half-Sleeve')).toBe('AIRism Cotton Oversized T-Shirt | Half-Sleeve');
    expect(cleanName('3-Pack Socks')).toBe('3-Pack Socks');
    expect(cleanName('Cargo Shorts | 10.5"')).toBe('Cargo Shorts | 10.5"');
  });

  it('finds the price wherever the reader put it', () => {
    const base = [L('Wide Cargo Pants', 0, 0), L('Product ID: 492574', 0, 30), L('Color: 39 BROWN', 0, 60)];
    expect(parseOrderLines([...base, L('49.90', 0, 90)])[0].price).toBe(49.9);
    expect(parseOrderLines([...base, L('Quantity: 1 $49.90', 0, 90)])[0].price).toBe(49.9);
    expect(parseOrderLines([L('Wide Cargo Pants $49.90', 0, 0), ...base.slice(1)])[0]).toMatchObject({ name: 'Wide Cargo Pants', price: 49.9 });
  });
});

// Tiffany's '47 screenshots, as the text reader read them.
const fortySevenOrder = [
  "NEW YORK YANKEES '47 CLEAN UP – OSF / BLACK/WHITE / A",
  'D OSF / BLACK /A',
  'Dec 04, 2024',
  'Track Shipment',
  '30% off sitewide! (-$9.00)',
  "ATLANTA BRAVES '47 CLEAN UP – OSF / BLACK / A",
  '2 OSF / BLACK /A',
];
const fortySevenPage = [
  'Home / Hats',
  'New York Yankees ’47 Clean Up $35.00',
  '* Kk KJ (11945)',
  'COLOR: Black',
  'SIZE: One Size Fits All Size Guide',
  'ADD TO BAG',
  'Q zerointerest 2 payments of $17.50 with shop @®',
  "« FREE SHIPPING for '47 Family Members.",
  "« Not a '47 Family Member? Get FREE SHIPPING on orders $75+",
  'Details =',
  "The '47 CLEAN UP is a relaxed and curved adjustable strapback with raised embroidery on",
];
const asLines = (texts: string[]) => texts.map((t, i) => L(t, 0, i * 40));

describe("other stores' layouts", () => {
  it("reads a '47 order history with name - size / color lines", () => {
    const items = parseOrderLines(asLines(fortySevenOrder));
    expect(items.map((i) => [i.name, i.size, i.colorName, i.colors, i.category, i.subcategory, i.price])).toEqual([
      ["New York Yankees '47 Clean Up", 'One Size', 'BLACK/WHITE', ['Black', 'White'], 'accessories', 'Hat', undefined],
      ["Atlanta Braves '47 Clean Up", 'One Size', 'BLACK', ['Black'], 'accessories', 'Hat', undefined],
    ]);
    expect(detectStore(fortySevenOrder.join('\n'), items)).toBe("'47");
  });

  it('picks up the SKU line when the reader gets it', () => {
    const items = parseOrderLines(asLines([fortySevenOrder[0], 'OSF / BLACK / A', 'B-RGW17GWS-BKD', 'Dec 04, 2024']));
    expect(items[0]).toMatchObject({ sku: 'B-RGW17GWS-BKD', size: 'One Size' });
  });

  it("reads a '47 product page with the price beside the name", () => {
    const items = parseOrderLines(asLines(fortySevenPage));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: 'New York Yankees ’47 Clean Up',
      price: 35,
      colors: ['Black'],
      size: 'One Size',
      category: 'accessories',
      subcategory: 'Hat',
    });
  });

  it("reads Abercrombie's order email, with the price after the number and the colour before the size", () => {
    const items = parseOrderLines(
      asLines([
        "Men's",
        'Vintage-Inspired Tee',
        'SKU: 662841811',
        'Color: DARK GRAY wash',
        'Size: DARK GRAY wash S',
        'Price: 12.33 USD',
        "Men's",
        '3-Pack Premium Heavyweight 2.0',
        'Tees',
        'SKU: 661567848',
        'Color: GREEN MULTIPACK',
        'Size: GREEN MULTIPACK XS',
        'Price: 57.38 USD',
        'Order Summary',
        'Subtotal 196.77 USD',
      ])
    );
    expect(items.map((i) => [i.name, i.sku, i.colorName, i.size, i.price])).toEqual([
      ['Vintage-Inspired Tee', '662841811', 'DARK GRAY wash', 'S', 12.33],
      ['3-Pack Premium Heavyweight 2.0 Tees', '661567848', 'GREEN MULTIPACK', 'XS', 57.38],
    ]);
  });

  it('takes a repeated colour off the size, and leaves other sizes alone', () => {
    expect(sizeWithoutColor('EVENING GRAY M', 'EVENING GRAY')).toBe('M');
    expect(sizeWithoutColor('dark brown wash M', 'dark brown wash')).toBe('M');
    expect(sizeWithoutColor('MEN M', 'NAVY')).toBe('MEN M');
    expect(sizeWithoutColor('BLACK Large-ish', 'BLACK')).toBe('BLACK Large-ish');
    expect(sizeWithoutColor('S', undefined)).toBe('S');
  });

  it('reads "12.33 USD" as a price', () => {
    expect(readField('Price: 12.33 USD')).toEqual({ field: 'price', value: '12.33' });
    expect(readField('Subtotal 196.77 USD')).toEqual({ field: 'total', value: '196.77' });
  });

  it('reads size / color lines without mistaking breadcrumbs for sizes', () => {
    expect(readVariantLine('OSF / BLACK / A')).toEqual({ size: 'OSF', color: 'BLACK' });
    expect(readVariantLine('Home / Hats')).toBeNull();
    expect(readVariantLine('Cargo Shorts | 10.5"')).toBeNull();
    expect(readVariantLine('Linen Shirt - M / Navy')).toEqual({ name: 'Linen Shirt', size: 'M', color: 'Navy' });
  });
});

describe('photo areas', () => {
  it('finds the text column to the right of the photos', () => {
    expect(findTextColumnLeft(uniqloOrder, 842)).toBe(386);
    expect(findTextColumnLeft(uniqloOrder.map((l) => ({ ...l, bbox: { ...l.bbox, x0: 20 } })), 842)).toBeNull();
  });

  it('gives each piece the area left of its text, down to the next piece', () => {
    const items = parseOrderLines(uniqloOrder);
    const regions = photoRegions(items, 386, 1660);
    expect(regions[0]).toEqual({ x0: 0, y0: 0, x1: 378, y1: 588 });
    expect(regions[1]).toMatchObject({ y0: 588, y1: 1157 });
    expect(regions[2].y1).toBe(1660);
  });

  it("stops the last piece's area about a piece below it, above a big picture lower down", () => {
    // Two Abercrombie pieces, then a large placeholder image further down the page.
    const items = parseOrderLines(
      asLines(["Men's", 'Premium Heavyweight 2.0 Tee', 'SKU: 665207014', 'XS, BROWN wash, Qty:1', '$9.97', 'Boxy Tee', 'SKU: 671651971', 'XS, WHITE, Qty:1', '$12.50'])
    );
    expect(items).toHaveLength(2);
    const last = photoRegions(items, 300, 2400)[1];
    // Box from 200 to 344; the next 160 px at most, nowhere near the page bottom.
    expect(last.y1).toBeLessThanOrEqual(items[1].box.y1 + 160);
    expect(last.y1).toBeGreaterThan(items[1].box.y1);
  });
});

describe('detectStore', () => {
  it('names the store from the text or from Uniqlo-style codes', () => {
    expect(detectStore('Your UNIQLO order', [])).toBe('Uniqlo');
    expect(detectStore('', parseOrderLines(uniqloOrder))).toBe('Uniqlo');
    expect(detectStore('Thanks for shopping', [])).toBeUndefined();
  });
});

describe('piecesFromAI', () => {
  it('checks and tidies what the AI returns', () => {
    const items = piecesFromAI([
      { name: "New York Yankees '47 Clean Up", colorName: 'Black', size: 'One Size Fits All', price: '$35.00', category: 'accessories', subcategory: 'hat' },
      { name: 'Wide Cargo Pants', productCode: '492574', colorCode: '39', colorName: 'BROWN', size: 'MEN S', price: 49.9, category: 'pants' },
      { name: '' },
      'junk',
    ]);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ category: 'accessories', subcategory: 'Hat', size: 'One Size', price: 35, colors: ['Black'] });
    expect(items[1]).toMatchObject({ category: 'bottoms', subcategory: 'Trousers', productCode: '492574', colorCode: '39', price: 49.9 });
  });
});

describe('normalizeSize', () => {
  it('saves every way of writing one size as "One Size"', () => {
    for (const s of ['OSF', 'osfa', 'OS', 'O/S', 'One Size', 'ONE SIZE FITS ALL', 'one size fits most']) {
      expect(normalizeSize(s)).toBe('One Size');
    }
    expect(normalizeSize('MEN M')).toBe('MEN M');
    expect(normalizeSize('')).toBeUndefined();
  });
});

describe('edgeColor', () => {
  it("picks the page colour even when the photo sits in the area's corner", async () => {
    const { edgeColor } = await import('./orderOcr');
    const w = 50;
    const h = 60;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const photo = x < 30 && y < 30;
        data.set(photo ? [234, 234, 237, 255] : [255, 255, 255, 255], (y * w + x) * 4);
      }
    }
    expect(edgeColor(data, w, h)).toEqual([255, 255, 255]);
  });
});

describe('findMainBlock', () => {
  const draw = (w: number, h: number, rects: Array<[number, number, number, number]>) => {
    const mask = new Uint8Array(w * h);
    for (const [x0, y0, x1, y1] of rects) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) mask[y * w + x] = 1;
    return mask;
  };

  it('picks one of two gallery photos side by side, not both and the gap', () => {
    const mask = draw(200, 100, [[0, 10, 89, 90], [100, 10, 159, 90]]);
    expect(findMainBlock(mask, 200, 100, 3)).toEqual({ x0: 0, y0: 10, x1: 89, y1: 90 });
  });

  it('leaves out a divider line under the photo', () => {
    const mask = draw(100, 200, [[10, 10, 80, 100], [0, 150, 99, 151]]);
    expect(findMainBlock(mask, 100, 200, 3)).toEqual({ x0: 10, y0: 10, x1: 80, y1: 100 });
  });

  it('finds nothing on a blank area', () => {
    expect(findMainBlock(new Uint8Array(50 * 50), 50, 50)).toBeNull();
  });
});

describe('store notices in names', () => {
  it('drops notices like "This product is discontinued." and fixes AIRism', () => {
    expect(stripStoreNotices('This product is discontinued. AlIRism Cotton Oversized T-Shirt | Half-Sleeve')).toBe(
      'AIRism Cotton Oversized T-Shirt | Half-Sleeve'
    );
    expect(stripStoreNotices('Sold out Wide Cargo Pants')).toBe('Wide Cargo Pants');
    expect(stripStoreNotices('Ultra Light Down Jacket - Only 2 left')).toBe('Ultra Light Down Jacket');
    expect(stripStoreNotices('AIRism Cotton T-Shirt | Sleeveless')).toBe('AIRism Cotton T-Shirt | Sleeveless');
  });

  it('keeps notices out of imported names', () => {
    const items = parseOrderLines([
      L('This product is discontinued.', 386, 0),
      L('AIRism Cotton Oversized T-Shirt | Half-Sleeve', 386, 30),
      L('Product ID: 475355', 386, 60),
      L('Color: 09 BLACK', 386, 90),
      L('$14.90', 386, 120),
    ]);
    expect(items[0].name).toBe('AIRism Cotton Oversized T-Shirt | Half-Sleeve');
  });
});

describe('pages saved as a PDF from the browser', () => {
  const header = '12/19/26, 9:41 PM  Details | UNIQLO US';
  const footer = 'https://www.uniqlo.com/us/en/member/orders/online-store/0420077792412212044-1010497 2/3';

  it("keeps the page's title out of the first piece's name", () => {
    const items = parseOrderLines(
      asLines([header, 'Order summary', 'Sweat Oversized Pullover Hoodie', 'Product ID : 471808', 'Color : 09 BLACK', 'Size : MEN M', '$49.90', footer])
    );
    expect(items).toHaveLength(1);
    expect(items[0].name).toBe('Sweat Oversized Pullover Hoodie');
  });

  it('never takes the print date for the order date', () => {
    const now = new Date(2026, 11, 20);
    // Page 1 has the order date; page 2 only has the print stamp.
    expect(findOrderDate([header, 'Order number: 0420077792412212044', 'Order date', '12/21/2024'].join('\n'), now)).toBe('2024-12-21');
    expect(findOrderDate([header, 'Order summary', 'Sweat Oversized Pullover Hoodie', footer].join('\n'), now)).toBeUndefined();
  });

  it('tells print marks from product names that have a bar', () => {
    expect(isPrintMark('Details | UNIQLO US')).toBe(true);
    expect(isPrintMark('12/19/26, 9:41 PM')).toBe(true);
    expect(isPrintMark('1/3')).toBe(true);
    expect(isPrintMark('Cotton Linen Shirt | Short Sleeve')).toBe(false);
    expect(isPrintMark('Cargo Shorts | 10.5"')).toBe(false);
    expect(isPrintMark('Order date')).toBe(false);
    expect(isPrintMark('12/21/2024')).toBe(false);
  });
});

describe('findOrderDate', () => {
  const now = new Date(2026, 11, 20);

  it("reads the date on a '47 order", () => {
    const text = [
      "NEW YORK YANKEES '47 CLEAN UP - OSF / BLACK/WHITE / A",
      'D OSF / BLACK /A',
      'Dec 04, 2024',
      'Track Shipment',
      '30% off sitewide! (-$9.00)',
    ].join('\n');
    expect(findOrderDate(text, now)).toBe('2024-12-04');
  });

  it('prefers a labelled order date over delivery dates', () => {
    const text = 'Delivered Dec 10, 2024\nOrder placed: December 3, 2024\nOrder #123456';
    expect(findOrderDate(text, now)).toBe('2024-12-03');
    expect(findOrderDate('Order date\n2025/06/14', now)).toBe('2025-06-14');
    expect(findOrderDate('Ordered on 14 June 2025', now)).toBe('2025-06-14');
    expect(findOrderDate('Order Date: 11/02/2025', now)).toBe('2025-11-02');
    expect(findOrderDate('Purchase date 2025.07.09', now)).toBe('2025-07-09');
  });

  it('skips shipping and delivery dates when nothing is labelled', () => {
    expect(findOrderDate('Arriving Dec 22, 2026\nEstimated delivery 12/23/2026', now)).toBeUndefined();
    expect(findOrderDate('Shipped Nov 2, 2025\nNov 1, 2025', now)).toBe('2025-11-01');
    expect(findOrderDate('Delivered\nNov 5, 2025', now)).toBeUndefined();
  });

  it('ignores future, impossible and missing dates', () => {
    expect(findOrderDate('Order date: Jan 5, 2027', now)).toBeUndefined();
    expect(findOrderDate('Order date: Feb 30, 2025', now)).toBeUndefined();
    expect(findOrderDate('PRODUCT ID 482942 COLOR 57 OLIVE SIZE MEN M $19.90', now)).toBeUndefined();
    expect(findOrderDate('', now)).toBeUndefined();
  });

  it('reads a day-first date when the first number can only be a day', () => {
    expect(findOrderDate('Order date 25/03/2025', now)).toBe('2025-03-25');
  });
});

describe('Abercrombie orders', () => {
  // As the reader gave it for an order page saved as a PDF.
  const page = [
    '12/20/26, 12:32 AM Order Details | Abercrombie.com',
    'Order: 21371027123 © Delivered',
    'Placed: 11/24/2026',
    'Est. Delivery: 12/03/2026 Resend Delivery Confirmation Email',
    'Skip to Content Store: Abercrombie.com',
    'Order Total $170.03 Return / Exchange Items',
    'Return by Jan 31, 2027',
    'Package 1 of 2 Delivered',
    'Delivered',
    "Men's",
    'Premium Heavyweight Cropped Tee',
    'SKU: 660902456',
    'Store Item: 124-609-00406-900',
    'XS, BLACK, Qty:1',
    '$26.25',
    'Package 2 of 2 Delivered',
    'Delivered',
    "Men's",
    'YPB neoKNIT MAX Popover',
    'SKU: 664000214',
    'Store Item: 118-293-00212-945',
    'M, EVENING GRAY wash, Qty:1',
    '$60.00',
    'FINAL SALE: NO RETURNS OR EXCHANGES',
    'Returned',
    "Men's",
    '1 Boxy Tee',
    'SKU: 671651971',
    'Store Item: 124-609-00996-100',
    'Skip to Content XS, WHITE, Qty:1',
    '$12.50',
  ];

  it('reads each piece with its size, colour, codes and price', () => {
    const items = parseOrderLines(asLines(page));
    expect(items.map((i) => [i.name, i.size, i.colorName, i.productCode, i.colorCode, i.sku, i.price, i.quantity])).toEqual([
      ['Premium Heavyweight Cropped Tee', 'XS', 'BLACK', '124-609-00406', '900', '660902456', 26.25, 1],
      ['YPB neoKNIT MAX Popover', 'M', 'EVENING GRAY wash', '118-293-00212', '945', '664000214', 60, 1],
      ['Boxy Tee', 'XS', 'WHITE', '124-609-00996', '100', '671651971', 12.5, 1],
    ]);
    expect(items[1].colors).toContain('Gray');
  });

  it('marks pieces the order says were returned', () => {
    expect(parseOrderLines(asLines(page)).map((i) => i.returned ?? false)).toEqual([false, false, true]);
  });

  it('finds the store and the day it was placed', () => {
    const text = page.join('\n');
    expect(detectStore(text, [])).toBe('Abercrombie & Fitch');
    expect(findOrderDate(text, new Date(2026, 11, 20))).toBe('2026-11-24');
    expect(isPrintMark('Order Details | Abercrombie.com')).toBe(true);
  });

  it('reads two returned shirts shown side by side as two pieces', () => {
    // The reader runs the two columns together into one line each.
    const row = (text: string, y: number) => L(text, 290, y, 860, y + 24);
    const items = parseOrderLines([
      L('Boxy Tee', 290, 0),
      L('SKU: 669853072', 290, 40),
      L('XS, BLACK, Qty:1', 290, 80),
      L('$25.00', 290, 120),
      row('Returned Returned', 200),
      row("Men's Men's", 240),
      row('Relaxed Button-Up Shirt Relaxed Button-Up Shirt', 270),
      row('SKU: 666430568 SKU: 666430699', 320),
      row('Store Item: 125-294-00428-200 Store Item: 125-294-00426-900', 350),
      row('XS, blue, Qty:1 XS, BLACK, Qty:1', 380),
      row('$34.99 $34.99', 410),
    ]);
    expect(items.map((i) => [i.name, i.colorName, i.sku, i.price, i.returned ?? false])).toEqual([
      ['Boxy Tee', 'BLACK', '669853072', 25, false],
      ['Relaxed Button-Up Shirt', 'blue', '666430568', 34.99, true],
      ['Relaxed Button-Up Shirt', 'BLACK', '666430699', 34.99, true],
    ]);
  });

  it('only splits a line when both halves match', () => {
    expect(splitSideBySide(L('SKU: 1234567 SKU: 7654321', 0, 0, 400)).map((l) => l.text)).toEqual(['SKU: 1234567', 'SKU: 7654321']);
    expect(splitSideBySide(L('Pique Polo Pique', 0, 0)).map((l) => l.text)).toEqual(['Pique Polo Pique']);
    expect(splitSideBySide(L('$29.90 $19.90', 0, 0)).map((l) => l.text)).toEqual(['$29.90 $19.90']);
  });

  it('reads size, colour and quantity lines', () => {
    expect(readCommaVariant('S, DARK COFFEE, Qty:1')).toEqual({ size: 'S', color: 'DARK COFFEE', quantity: '1' });
    expect(readCommaVariant('Skip to Content XS, WHITE, Qty:1')).toEqual({ size: 'XS', color: 'WHITE', quantity: '1' });
    expect(readCommaVariant('Wide Cargo Pants, Navy, Qty:1')).toBeNull();
    expect(splitStoreItem('125-294-00426-900')).toEqual({ productCode: '125-294-00426', colorCode: '900' });
    expect(splitStoreItem('482942')).toBeNull();
  });
});

describe('isPanelTrim', () => {
  const white = [255, 255, 255];
  const panel = [234, 232, 235];

  it("trims inside Abercrombie's grey photo panel, but not onto a white tee", () => {
    expect(isPanelTrim([236, 232, 236], panel, white)).toBe(true); // found the panel
    expect(isPanelTrim([252, 252, 252], panel, white)).toBe(false); // the white tee
    expect(isPanelTrim([246, 245, 247], panel, white)).toBe(false); // the tee mixed with the panel
  });

  it('never trims a photo that sits straight on the page', () => {
    expect(isPanelTrim(white, white, white)).toBe(false);
  });
});

describe('isCentredIn', () => {
  const panel = { x0: 343, y0: 589, x1: 499, y1: 759 };

  it('keeps a trim to a garment centred on its panel', () => {
    expect(isCentredIn({ x0: 360, y0: 600, x1: 482, y1: 745 }, panel)).toBe(true);
  });

  it('turns down a trim to the bright half of a white tee', () => {
    expect(isCentredIn({ x0: 397, y0: 600, x1: 499, y1: 745 }, panel)).toBe(false);
  });
});

describe('photoMargin', () => {
  const box = { x0: 0, y0: 0, x1: 200, y1: 250 };

  it('leaves a little room round a product trimmed inside its panel', () => {
    expect(photoMargin(box, true, true)).toBe(8);
  });

  it("pulls a whole panel in, so neither the status tab above nor the page's white comes in", () => {
    expect(photoMargin(box, false, true)).toBe(-2);
  });

  it('keeps the margin for a photo straight on the page', () => {
    expect(photoMargin(box, false, false)).toBe(8);
  });
});


describe('smoothSeams', () => {
  const W = 20;
  const H = 30;
  const BG: [number, number, number] = [236, 236, 236];
  /** A grey panel; `paint` sets each pixel's level. */
  const picture = (paint: (x: number, y: number) => number) => {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const v = paint(x, y);
        data.set([v, v, v, 255], (y * W + x) * 4);
      }
    return data;
  };
  const at = (data: Uint8ClampedArray, x: number, y: number) => data[(y * W + x) * 4];

  it('paints over a light seam line above a dark piece', () => {
    const data = picture((x, y) => (y === 6 ? 246 : y >= 7 && y < 25 && x > 3 && x < 16 ? 60 : 236));
    expect(smoothSeams(data, W, H, BG)).toBe(1);
    expect(at(data, 10, 6)).toBe(236);
    expect(at(data, 10, 8)).toBe(60);
  });

  it('leaves a white tee alone: its top is narrow, and light all the way down', () => {
    const data = picture((x, y) => (y >= 6 && y < 25 && x > 3 && x < 16 ? 252 : 236));
    expect(smoothSeams(data, W, H, BG)).toBe(0);
    expect(at(data, 10, 6)).toBe(252);
  });

  it("leaves a white piece's top alone even when it runs the full width", () => {
    const data = picture((_x, y) => (y >= 6 && y < 25 ? 252 : 236));
    expect(smoothSeams(data, W, H, BG)).toBe(0);
  });

  it('finds a seam line down a side as well', () => {
    const data = picture((x) => (x === W - 3 ? 247 : x < 14 && x > 3 ? 70 : 236));
    expect(smoothSeams(data, W, H, BG)).toBe(1);
    expect(at(data, W - 3, 10)).toBe(236);
  });
});
