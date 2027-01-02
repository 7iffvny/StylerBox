import { describe, expect, it } from 'vitest';
import {
  brandFor,
  cleanName,
  colorsFromStoreName,
  detectStore,
  columnFromAnchors,
  storeFromAddress,
  isDateOnlyLine,
  itemColumnLeft,
  removeThinLines,
  trimRunOnLines,
  findMainBlock,
  isCentredIn,
  isPanelTrim,
  photoMargin,
  smoothSeams,
  findOrderDate,
  isPrintMark,
  findTextColumnLeft,
  colorsForPiece,
  isColourwayLine,
  isColourLine,
  isDateFragment,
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
  findNameLines,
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
      // A black cap with a white logo: the logo isn't the cap's colour.
      ["New York Yankees '47 Clean Up", 'One Size', 'BLACK/WHITE', ['Black'], 'accessories', 'Hat', undefined],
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

  it("names Nike from a saved order page's printed address and title (it isn't on the list by name)", () => {
    const page = ['12/20/26, 9:12 PM', 'Member Orders. Nike.com', 'Nike Swoosh', 'https://www.nike.com/orders/sales/X/', '2/5'];
    expect(detectStore(page.join('\n'), [])).toBe('Nike');
    expect(detectStore('Member Orders. Nike.com', [])).toBe('Nike');
    // A screenshot has no address, but Nike's style codes are its own.
    expect(detectStore('Air Jordan 4 Retro', [{ name: 'Air Jordan 4 Retro', productCode: 'DH6927-161' } as never])).toBe('Nike');
  });
});

describe('storeFromAddress', () => {
  it('names any store from the address a browser prints on a saved page', () => {
    expect(storeFromAddress('https://www.everlane.com/account/orders/1')).toBe('Everlane');
    expect(storeFromAddress('https://www.abercrombie.com/shop/OrderDetail')).toBe('Abercrombie & Fitch');
    expect(storeFromAddress('https://www.ae.com/us/en/myaccount/orders')).toBe('American Eagle');
    expect(storeFromAddress('https://shop.example.co.uk/orders')).toBe('Example');
  });
  it("doesn't take a payment, mail or cashback site for the store", () => {
    expect(storeFromAddress('Get 4% Cash Back\nswagbucks.com\nhttps://mail.google.com/mail/u/0/')).toBeUndefined();
    expect(storeFromAddress('Questions? help@nike.com')).toBeUndefined();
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

describe('pageColor', () => {
  it("picks the page colour even when the photo sits in the area's corner", async () => {
    const { pageColor } = await import('./photoFinder');
    const w = 50;
    const h = 60;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const photo = x < 30 && y < 30;
        data.set(photo ? [234, 234, 237, 255] : [255, 255, 255, 255], (y * w + x) * 4);
      }
    }
    expect(pageColor(data, w, h)).toEqual([255, 255, 255]);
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

describe('American Eagle orders', () => {
  // The text column of Tiffany's American Eagle order PDF, as the reader returns it: the
  // arrival dates (their "Est. Arrival" label is left of the column) and the "Track Order"
  // button come just before the first piece of each shipment.
  const aeOrder: OcrLine[] = [
    L('November 6, 2026 04:34:06 PM', 300, 1290),
    L('AMAZON: TBA336221396257', 300, 1325),
    L('lovember 13 - November 14', 300, 1420),
    L('Track Order', 840, 1535),
    L('AE Flex Lived-In Cargo Pant', 324, 1594),
    L('$59.95 $17.30', 324, 1640),
    L('Style: 0123-5477', 324, 1690),
    L('Color: Olive Moss', 324, 1720),
    L('Size: 30 X 30', 324, 1750),
    L('Qty: 1', 324, 1780),
    L('AE Loose Jean', 324, 2180),
    L('$59.95 $28.83', 324, 2226),
    L('Style: 1114-7473', 324, 2276),
    L('Color: Dark Indigo Wash', 324, 2306),
    L('Size: 30 X 30', 324, 2336),
    L('Qty: 1', 324, 2366),
    L('1-Dec1', 300, 2470),
    L('Track Order', 840, 2540),
    L('AE 24/7 Jogger', 324, 2600),
    L('$49.95 $10.79', 324, 2646),
    L('Style: 1229-5168', 324, 2696),
    L('Color: Chocolate', 324, 2726),
    L('Size: §', 324, 2756),
    L('Qty: 1', 324, 2786),
  ];

  it("doesn't put the arrival dates into the first piece's name", () => {
    const items = parseOrderLines(aeOrder);
    expect(items.map((i) => i.name)).toEqual(['AE Flex Lived-In Cargo Pant', 'AE Loose Jean', 'AE 24/7 Jogger']);
  });

  it('reads "§" as size S and names the store colours', () => {
    const [cargo, jean, jogger] = parseOrderLines(aeOrder);
    expect(cargo.colors).toEqual(['Olive']);
    expect(jean.colors).toEqual(['Denim']);
    expect(jogger.colors).toEqual(['Brown']);
    expect(jogger.size).toBe('S');
    expect(cargo.size).toBe('30 X 30');
  });

  it('knows a line of dates, also as the reader garbles it', () => {
    for (const t of ['November 13 - November 14', 'lovember 13 - November 14', 'anuary 23 - January 29', 'Dec 1 - Dec 1', '1-Dec1', 'Jan 5']) {
      expect(isDateOnlyLine(t)).toBe(true);
    }
    for (const t of ['AE Flex Lived-In Cargo Pant', 'May Tee', 'Size: 30 X 30', '12 34', 'Junebug Shorts 2']) {
      expect(isDateOnlyLine(t)).toBe(false);
    }
  });

  it('turns store colour names into the colours they are', () => {
    expect(colorsFromStoreName('Sandalwood')).toEqual(['Tan']);
    expect(colorsFromStoreName('Light Vintage')).toEqual(['Light Blue']);
    expect(colorsFromStoreName('Dark Indigo Wash')).toEqual(['Denim']);
    expect(colorsFromStoreName('Camper Green')).toEqual(['Green']);
    expect(colorsFromStoreName('Light Heather Gray')).toEqual(['Gray']);
    expect(colorsFromStoreName('Stone Gray')).toEqual(['Gray']);
    expect(colorsFromStoreName('Bold Black')).toEqual(['Black']);
  });

  it("finds the photo column from the pieces when the page's other text runs full width", () => {
    // Page 2: one piece at the top, then an order summary starting at the page's left edge.
    const lines = [
      L('AE Baggy Jean', 324, 80),
      L('$59.95 $28.82', 324, 126),
      L('Style: 1114-7365', 324, 176),
      L('Color: Light Vintage', 324, 206),
      L('Size: 30 X 30', 324, 236),
      L('Qty: 1', 324, 266),
      ...['Order Summary', 'Shipping Address', 'Merchandise:', 'Discounts:', 'Shipping:', 'Tax:', 'Order Total:', 'Help'].map((t, i) =>
        L(t, 110, 700 + i * 60)
      ),
    ];
    expect(findTextColumnLeft(lines, 1840)).toBeNull();
    const items = parseOrderLines(lines);
    expect(itemColumnLeft(items, 1840)).toBe(324);
  });

  it("doesn't take the order summary's totals far below the last piece as its price", () => {
    const lines = [
      L('AE Flex Lived-In Cargo Pant', 281, 70, 533, 90),
      L('$59.95 $27.56', 281, 109, 448, 129),
      L('Style: 0123-5570', 282, 154, 419, 171),
      L('Color: Camper Green', 282, 180, 458, 197),
      L('Size: 30 X 30', 282, 207, 386, 221),
      L('Qty: 1', 282, 233, 328, 250),
      L('Order Summary', 96, 380, 308, 409),
      L('Merchandise: $131.35', 97, 867, 1505, 899),
      L('Tax: $8.20', 95, 1014, 1505, 1034),
      L('Order Total: $139.55', 96, 1071, 1505, 1096),
    ];
    const [item] = parseOrderLines(lines);
    expect(item.price).toBe(27.56);
    expect(itemColumnLeft([item], 1600)).toBe(281);
  });
});

describe('removeThinLines', () => {
  it("takes a button's edge off the top of a photo it touches, and keeps the photo's size", () => {
    const w = 60;
    const h = 60;
    const mask = new Uint8Array(w * h);
    // A 2 px button edge across the whole width, then the photo from 2 px below it.
    for (let y = 8; y < 10; y++) for (let x = 0; x < w; x++) mask[y * w + x] = 1;
    for (let y = 12; y < 50; y++) for (let x = 10; x < 40; x++) mask[y * w + x] = 1;
    // Without it, the edge and the photo are one block (gap 3, as cropPhoto uses).
    expect(findMainBlock(mask, w, h, 3)?.y0).toBe(8);
    removeThinLines(mask, w, h);
    expect(findMainBlock(mask, w, h, 3)).toEqual({ x0: 10, y0: 12, x1: 39, y1: 49 });
  });
});

describe('trimRunOnLines', () => {
  it("trims a line resting right on a photo's panel where it runs on past the photo", () => {
    const w = 60;
    const h = 60;
    const mask = new Uint8Array(w * h);
    // A 2 px button edge from x 0 to 59, and the photo's panel from the very next row.
    for (let y = 10; y < 12; y++) for (let x = 0; x < w; x++) mask[y * w + x] = 1;
    for (let y = 12; y < 50; y++) for (let x = 5; x < 40; x++) mask[y * w + x] = 1;
    expect(trimRunOnLines(mask, w, { x0: 5, y0: 10, x1: 39, y1: 49 })).toEqual({ x0: 5, y0: 12, x1: 39, y1: 49 });
  });

  it("trims a box's edge resting on a photo's panel that is wider than the panel", () => {
    const w = 80;
    const mask = new Uint8Array(w * 60);
    // The line from x 30 to the area's right edge (79); the panel x 5-60, then the photo
    // below it is wider (x 5-79), so the box reaches the edge too.
    for (let x = 30; x < w; x++) mask[10 * w + x] = mask[11 * w + x] = 1;
    for (let y = 12; y < 18; y++) for (let x = 5; x <= 60; x++) mask[y * w + x] = 1;
    for (let y = 18; y < 50; y++) for (let x = 5; x < w; x++) mask[y * w + x] = 1;
    expect(trimRunOnLines(mask, w, { x0: 5, y0: 10, x1: 79, y1: 49 }).y0).toBe(12);
  });

  it("keeps the top of a photo that is narrower than the rows below (a tee's shoulders)", () => {
    const w = 60;
    const mask = new Uint8Array(w * 60);
    for (let y = 12; y < 50; y++) {
      const half = Math.min(20, 6 + (y - 12) * 2);
      for (let x = 30 - half; x < 30 + half; x++) mask[y * w + x] = 1;
    }
    expect(trimRunOnLines(mask, w, { x0: 10, y0: 12, x1: 49, y1: 49 }).y0).toBe(12);
  });

  it('leaves a photo alone when nothing runs on past it', () => {
    const w = 60;
    const mask = new Uint8Array(w * 60);
    for (let y = 12; y < 50; y++) for (let x = 5; x < 40; x++) mask[y * w + x] = 1;
    expect(trimRunOnLines(mask, w, { x0: 5, y0: 12, x1: 39, y1: 49 })).toEqual({ x0: 5, y0: 12, x1: 39, y1: 49 });
  });
});

describe('detectStore for American Eagle', () => {
  it('knows the store by name, and on a page without it by the "AE" names', () => {
    expect(detectStore('AMERICAN EAGLE aerie Order #0537452175', [])).toBe('American Eagle');
    const page2 = parseOrderLines([L('AE Baggy Jean', 324, 80), L('Style: 1114-7365', 324, 176), L('Size: 30 X 30', 324, 236)]);
    expect(detectStore('Order Summary Merchandise: $131.35', page2)).toBe('American Eagle');
  });
});


describe('shoe colourways', () => {
  it('reads a colourway in its own order, main colour first', () => {
    expect(colorsFromStoreName('White/Varsity Red/Sail/Black')).toEqual(['White', 'Red', 'Cream', 'Black']);
    expect(colorsFromStoreName('Black/White')).toEqual(['Black', 'White']);
    expect(colorsFromStoreName('Sail')).toEqual(['Cream']);
  });
});

describe('findNameLines', () => {
  const line = (text: string, y: number) => ({ text, confidence: 95, bbox: { x0: 487, y0: y, x1: 1100, y1: y + 30 } });
  const lines = [
    line('Purchased Online - Feb 15, 2025', 60),
    line('Air Jordan 1 Retro High OG "Black Toe"', 725),
    line("Men's Shoes", 820),
  ];

  it('finds where an AI-read piece is on the page, so its photo can be cut out', () => {
    expect(findNameLines(['Air Jordan 1 Retro High OG "Black Toe"', 'Nowhere Tee'], lines)).toEqual([
      { x0: 487, y0: 725, x1: 1100, y1: 755 },
      null,
    ]);
  });
});

describe('Nike order layout', () => {
  // Product line and price first, then description, colourway, size and style; read as on her screenshots.
  const at = (text: string, y: number, confidence = 95) => ({ text, confidence, bbox: { x0: 490, y0: y, x1: 1100, y1: y + 30 } });

  it('keeps the product line, price and the details below them as one piece', () => {
    const items = parseOrderLines([
      at('Nike Swoosh', 550),
      at('$26.99 $75-66', 600),
      at("Men's Dri-FIT Fleece Fitness Joggers", 650),
      at('Aegean Storm/Aegean Storm', 700),
      at('Size S', 750),
      at('Style FV9946-494', 800),
      at('Nike Sportswear Tech Fleece', 1050),
      at('$22.49 $166-66', 1100),
      at("Women's Pants", 1150),
      at('Alligator/Black', 1200),
      at('Size S', 1250),
      at('Style CW4292-334', 1300),
    ]);
    expect(items.map((i) => [i.name, i.category, i.subcategory, i.price, i.size, i.colors])).toEqual([
      ['Nike Swoosh Dri-FIT Fleece Fitness Joggers', 'bottoms', 'Sweatpants', 26.99, 'S', ['Blue']],
      ['Nike Sportswear Tech Fleece Pants', 'bottoms', 'Trousers', 22.49, 'S', ['Green']],
    ]);
  });

  it('reads a shoe order: shipment heading left out, pale colourway and size kept', () => {
    const [item] = parseOrderLines([
      at('Shipment 1 of 1', 640),
      at('Air Jordan 1 Retro High OG "Black Toe"', 726),
      at('$180.00', 771),
      at("Men's Shoes", 823),
      at('White/ Varsity Red/Sail/Black', 871, 15),
      at('a Size M7/W 8.5', 919, 19),
      at('Style DZ5485-106', 967),
    ]);
    expect(item.name).toBe('Air Jordan 1 Retro High OG "Black Toe"');
    expect(item.size).toBe('M7/W 8.5');
    expect(item.colors).toEqual(['White', 'Red', 'Cream', 'Black']);
    expect(item.price).toBe(180);
  });

  it('keeps every colourway colour for shoes, only the main one for clothes', () => {
    expect(colorsForPiece('Black/Sail/Sail', 'tops')).toEqual(['Black']);
    expect(colorsForPiece('White/White/Black', 'shoes')).toEqual(['White', 'Black']);
    expect(colorsForPiece('Green Olive', 'bottoms')).toEqual(['Olive', 'Green']);
  });

  it('takes the first part of a clothing colourway, or leaves it to the photo', () => {
    expect(colorsForPiece('Game Royal/White', 'tops')).toEqual(['Blue']);
    expect(colorsForPiece('University Red/White', 'tops')).toEqual(['Red']);
    expect(colorsForPiece('Mystery Hue/White', 'tops')).toEqual([]);
  });

  it("keeps a printed page's title out of names", () => {
    const at = (text: string, y: number) => ({ text, confidence: 92, bbox: { x0: 392, y0: y, x1: 900, y1: y + 30 } });
    const [item] = parseOrderLines([
      at('Member Orders. Nike.com', 44),
      at('Nike Sportswear Club', 250),
      at('$18.97 $32-00', 290),
      at("Men's T-Shirt", 330),
      at('University Red/White', 370),
      at('Size XS', 410),
      at('Style AR4997-657', 450),
    ]);
    expect(item.name).toBe('Nike Sportswear Club T-Shirt');
    expect(item.colors).toEqual(['Red']);
  });

  it('knows a colourway line from a name', () => {
    expect(isColourwayLine('Aegean Storm/Aegean Storm')).toBe(true);
    expect(isColourwayLine('Alligator/Black')).toBe(true);
    expect(isColourwayLine('Shirt/Jacket')).toBe(false);
    expect(isColourwayLine('S/M')).toBe(false);
  });
});

describe('Nike order PDF', () => {
  // As read from her Nike PDF: the text column cuts "Arrives by Mon, Dec 9" to "on, Dec 9",
  // a pop-up's "Special Terms" lands on the hoodie's price line, and "Size" loses its space.
  const at = (text: string, y: number) => ({ text, confidence: 92, bbox: { x0: 392, y0: y, x1: 900, y1: y + 30 } });
  const items = parseOrderLines([
    at('e, Dec 10', 130),
    at('Nike Sportswear Club Fle:', 257),
    at('$41.98 $76.00 Special Terms d', 281),
    at("Men's Full-Zip Hoodie", 351),
    at('Dark Grey Heather/Matte Silver/White', 391),
    at('Size XS', 433),
    at('Style BV2645-063', 474),
    at('on, Dec 9', 718),
    at('Nike Dunk Low Retro', 846),
    at('$80.50 $120-60', 889),
    at("Men's Shoes", 939),
    at('White/White/Black', 980),
    at('SizeM7/W8.5', 1021),
    at('Style DD1391-100', 1062),
    at('on, Dec 9', 1307),
    at('Jordan Air', 1432),
    at('$20.98 $35-00', 1475),
    at("Men's T-Shirt", 1525),
    at('Black/Sail/Sail', 1566),
    at('Size XS', 1607),
    at('Style DM3182-010', 1648),
  ]);

  it('keeps dates, sizes and pop-up text out of names', () => {
    expect(items.map((i) => i.name)).toEqual(['Nike Sportswear Club Fle Full-Zip Hoodie', 'Nike Dunk Low Retro', 'Jordan Air T-Shirt']);
  });

  it('fills size, price, colours and the right category', () => {
    expect(items.map((i) => [i.category, i.subcategory, i.price, i.size, i.colors])).toEqual([
      ['tops', 'Hoodie', 41.98, 'XS', ['Gray']],
      ['shoes', 'Sneakers', 80.5, 'M7/W8.5', ['White', 'Black']],
      ['tops', 'T-Shirt', 20.98, 'XS', ['Black']],
    ]);
  });

  it('knows what is left of a delivery date', () => {
    expect(isDateFragment('on, Dec 9')).toBe(true);
    expect(isDateFragment('e, Dec 10')).toBe(true);
    expect(isDateFragment('Arrives by Tue, Dec 10')).toBe(true);
    expect(isDateFragment('Dec Knit Tee 9')).toBe(false);
  });

  it('never leaves a size or a date scrap in a name', () => {
    expect(cleanName('on, Dec 9 Nike Dunk Low Retro Shoes SizeM7/W8.5')).toBe('Nike Dunk Low Retro Shoes');
  });
});

describe('isColourLine', () => {
  it("knows Nike's one-name colour lines", () => {
    expect(isColourLine('Spring Green')).toBe(true);
    expect(isColourLine('Ashen Slate')).toBe(true);
  });
  it('never takes a name, a department or a size for one', () => {
    expect(isColourLine("Men's Tank")).toBe(false);
    expect(isColourLine('Nike Sportswear Club')).toBe(false);
    expect(isColourLine('Black Tank')).toBe(false);
    expect(isColourLine('Size XS')).toBe(false);
  });
});

describe('columnFromAnchors', () => {
  const w = (text: string, x0: number, confidence = 90) => ({ text, x0, confidence });
  it("finds Nike's text column from the price, Size and Style words, past photo junk on the lines", () => {
    // A phone screenshot, 1780 wide: summary and tracking box above one piece.
    const words = [w('Purchased', 130), w('Track', 410), w('‘', 366, 30), w('$22.97', 991), w('|', 352, 20), w('Size', 991), w('Style', 991)];
    expect(columnFromAnchors(words, 1780)).toBe(991);
  });
  it('is null without two piece words lining up', () => {
    expect(columnFromAnchors([w('$24.81', 130), w('Size', 900)], 1780)).toBeNull();
  });
});

describe('a Foot Locker order email', () => {
  // The layout of a real one, with made-up details.
  const lines = [
    L('Foot Locker', 1041, 879, 1605, 957),
    L('Order: P0000000000000000000', 843, 1099, 1795, 1152),
    L("We're working on your order now", 614, 1386, 2023, 1482),
    L('Delivery', 1155, 2373, 1485, 2460),
    L('Processing Shipped Delivered', 556, 2550, 2045, 2611),
    L("New Balance 9060 - Women's", 783, 4103, 1779, 4164),
    L('Size 08.5', 780, 4239, 1011, 4284),
    L('Qty 1', 781, 4355, 901, 4411),
    L('$150.00', 783, 4471, 1019, 4527),
  ];

  it('keeps the delivery tracker out of the piece, so its icon is not taken as the photo', () => {
    const items = parseOrderLines(lines);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ name: 'New Balance 9060', size: '8.5', price: 150, category: 'shoes', subcategory: 'Sneakers' });
    expect(items[0].box.y0).toBe(4103);
    expect(items[0].returned).toBeUndefined();
  });

  it('leaves out any heading far above the name', () => {
    const odd = lines.map((l) => (l.text.startsWith('Processing') ? { ...l, text: 'Getting it ready for you' } : l));
    expect(parseOrderLines(odd)[0].name).toBe('New Balance 9060');
  });

  it('names the store, and the maker as the brand', () => {
    expect(detectStore(lines.map((l) => l.text).join('\n'), [])).toBe('Foot Locker');
    expect(brandFor('Foot Locker', 'New Balance 9060')).toBe('New Balance');
    expect(brandFor('Foot Locker', 'Air Jordan 1 Mid')).toBe('Jordan');
    expect(brandFor('Foot Locker', 'Crew Socks')).toBe('Foot Locker');
    expect(brandFor('Uniqlo', 'Coach Jacket')).toBe('Uniqlo');
  });
});
