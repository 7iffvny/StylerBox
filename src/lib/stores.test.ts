import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchImageAsDataUrl = vi.fn<(url: string) => Promise<string | null>>();
const fetchLinkPreview = vi.fn<(url: string) => Promise<{ imageUrl?: string } | null>>();
vi.mock('./linkImport', () => ({
  fetchImageAsDataUrl: (url: string) => fetchImageAsDataUrl(url),
  fetchLinkPreview: (url: string) => fetchLinkPreview(url),
  proxiedImageUrl: (url: string) => `proxy:${url}`,
}));

const productOnWhite = vi.fn<(photo: string, minRatio: number) => Promise<string | null>>();
vi.mock('./vision', () => ({ productOnWhite: (photo: string, r: number) => productOnWhite(photo, r) }));

const {
  STORES,
  canFindStorePhoto,
  codesFromLink,
  fillTemplate,
  findStorePhoto,
  isProductLink,
  productLinkNear,
  storeCodes,
  storeFor,
  storeForLink,
  storePhotoPlan,
  storeProductPage,
} = await import('./stores');

const store = (name: string) => STORES.find((s) => s.name === name)!;

beforeEach(() => {
  fetchImageAsDataUrl.mockReset();
  fetchLinkPreview.mockReset();
});

describe('the store list', () => {
  it('is plain data, so it can later come from a server', () => {
    expect(JSON.parse(JSON.stringify(STORES))).toEqual(STORES);
    // Every pattern compiles.
    for (const s of STORES) {
      new RegExp(s.brands, 'i');
      for (const p of [...Object.values(s.codes), ...(s.links ?? [])]) new RegExp(p!, 'i');
    }
  });

  it('knows each store however its name was typed', () => {
    expect(storeFor('UNIQLO')?.name).toBe('Uniqlo');
    expect(storeFor('Abercrombie & Fitch')?.name).toBe('Abercrombie & Fitch');
    expect(storeFor('abercrombie')?.name).toBe('Abercrombie & Fitch');
    expect(storeFor('A&F')?.name).toBe('Abercrombie & Fitch');
    expect(storeFor('American Eagle Outfitters')?.name).toBe('American Eagle');
    expect(storeFor('Aerie')?.name).toBe('American Eagle');
    expect(storeFor("'47")).toBeUndefined();
    expect(storeFor(undefined)).toBeUndefined();
  });

  it('fills a template only when every code it names is known', () => {
    expect(fillTemplate('https://x/{storeImageId}_f', { storeImageId: '0123_5477_342' })).toBe(
      'https://x/0123_5477_342_f'
    );
    expect(fillTemplate('https://x/{productCode}/{colorCode}', { productCode: '482942' })).toBeUndefined();
  });
});

describe('Uniqlo', () => {
  const uniqlo = store('Uniqlo');

  it('reads the product ID and colour from its links', () => {
    expect(codesFromLink(uniqlo, 'https://www.uniqlo.com/us/en/products/E482942-000/00?colorDisplayCode=57')).toEqual({
      productCode: '482942',
      colorCode: '57',
    });
    expect(codesFromLink(uniqlo, 'https://www.uniqlo.com/us/en/products/E482942-000/00')).toEqual({
      productCode: '482942',
    });
    expect(storeForLink('https://www.uniqlo.com/us/en/products/E482942-000/00')?.name).toBe('Uniqlo');
  });

  it('tidies colour codes and drops ones that are not codes', () => {
    expect(storeCodes(uniqlo, { productCode: '482942', colorCode: '057' })).toEqual({
      productCode: '482942',
      colorCode: '57',
    });
    expect(storeCodes(uniqlo, { productCode: '482942', colorCode: '9' }).colorCode).toBe('09');
    expect(storeCodes(uniqlo, { productCode: '48294', colorCode: 'NAVY' })).toEqual({});
  });

  it('tries the US photo, then the shared Western one, for the exact colour', () => {
    const plan = storePhotoPlan({ brand: 'Uniqlo', productCode: '482942', colorCode: '57' })!;
    expect(plan.photos).toEqual([
      'https://image.uniqlo.com/UQ/ST3/us/imagesgoods/482942/item/usgoods_57_482942_3x4.jpg',
      'https://image.uniqlo.com/UQ/ST3/WesternCommon/imagesgoods/482942/item/goods_57_482942_3x4.jpg',
    ]);
    expect(plan.page).toEqual({
      url: 'https://www.uniqlo.com/us/en/products/E482942-000/00?colorDisplayCode=57',
      mustContain: '/imagesgoods/482942/',
    });
    expect(plan.lastResort).toEqual([
      'https://image.uniqlo.com/UQ/ST3/WesternCommon/imagesgoods/482942/item/goods_482942_3x4.jpg',
    ]);
  });

  it('only accepts the product page photo when it is that product’s own', async () => {
    fetchImageAsDataUrl.mockImplementation(async (url) => (url.includes('/482942/') && url.includes('shown') ? 'data:shown' : null));
    fetchLinkPreview.mockResolvedValue({ imageUrl: 'https://image.uniqlo.com/UQ/ST3/us/imagesgoods/482942/shown.jpg' });
    expect(await findStorePhoto({ brand: 'Uniqlo', productCode: '482942', colorCode: '57' })).toBe('data:shown');

    fetchLinkPreview.mockResolvedValue({ imageUrl: 'https://image.uniqlo.com/generic/shown.jpg' });
    expect(await findStorePhoto({ brand: 'Uniqlo', productCode: '482942', colorCode: '57' })).toBeNull();
  });

  it('when importing, keeps the order photo rather than a photo that may be another colour', async () => {
    fetchImageAsDataUrl.mockImplementation(async (url) => (url.includes('goods_482942_3x4') ? 'data:shared' : null));
    expect(await findStorePhoto({ brand: 'Uniqlo', productCode: '482942', colorCode: '57' }, { thorough: false })).toBeNull();
    expect(fetchLinkPreview).not.toHaveBeenCalled();
    // With no colour to go on, the shared photo is all there is.
    expect(await findStorePhoto({ brand: 'Uniqlo', productCode: '482942' }, { thorough: false })).toBe('data:shared');
  });

  it('builds the product page from the codes', () => {
    expect(storeProductPage({ brand: 'Uniqlo', productCode: '482942', colorCode: '57' })).toBe(
      'https://www.uniqlo.com/us/en/products/E482942-000/00?colorDisplayCode=57'
    );
    expect(storeProductPage({ brand: 'Uniqlo', productCode: '482942' })).toBe(
      'https://www.uniqlo.com/us/en/products/E482942-000/00'
    );
  });
});

describe('Abercrombie & Fitch', () => {
  it('accepts only whole KIC photo ids', () => {
    const anf = store('Abercrombie & Fitch');
    expect(storeCodes(anf, { storeImageId: 'KIC_118-5127-00264-336' }).storeImageId).toBe('KIC_118-5127-00264-336');
    expect(storeCodes(anf, { storeImageId: 'KIC_124-26912-01050-205' }).storeImageId).toBeDefined();
    // The Relaxed Essential Tee's style number has 4 digits.
    expect(storeCodes(anf, { storeImageId: 'KIC_124-8885-0146-100' }).storeImageId).toBeDefined();
    expect(storeCodes(anf, { storeImageId: '118-293-00264-336' })).toEqual({});
    expect(storeCodes(anf, { storeImageId: 'KIC_118-5127-00264' })).toEqual({});
  });

  it('goes through the image proxy, since its server refuses other sites', async () => {
    fetchImageAsDataUrl.mockResolvedValue('data:anf');
    const piece = { brand: 'Abercrombie & Fitch', storeImageId: 'KIC_118-5127-00264-336' };
    expect(await findStorePhoto(piece)).toBe('data:anf');
    expect(fetchImageAsDataUrl).toHaveBeenCalledWith(
      'proxy:https://img.abercrombie.com/is/image/anf/KIC_118-5127-00264-336_prod1?policy=product-extra-large'
    );
  });

  it('can do nothing without the photo id (its product links only carry a product number)', () => {
    expect(
      canFindStorePhoto({
        brand: 'Abercrombie & Fitch',
        purchaseUrl: 'https://www.abercrombie.com/shop/us/p/boxy-tee-62973330',
      })
    ).toBe(false);
  });
});

describe('American Eagle', () => {
  const ae = store('American Eagle');

  it('reads the photo id from a product link, and nothing from other links', () => {
    expect(codesFromLink(ae, 'https://www.ae.com/us/en/p/0123_5477_342')).toEqual({ storeImageId: '0123_5477_342' });
    expect(codesFromLink(ae, 'https://www.ae.com/us/en/p/men/cargo-pants/0123_5477_342?menu=cat4840004')).toEqual({
      storeImageId: '0123_5477_342',
    });
    expect(codesFromLink(ae, 'https://www.ae.com/us/en/c/aerie/cat4840006')).toEqual({});
    expect(codesFromLink(ae, 'https://evil.example/ae.com/us/en/p/0123_5477_342')).toEqual({});
  });

  it('finds the sharp photo from the saved product link alone', async () => {
    fetchImageAsDataUrl.mockResolvedValue('data:ae');
    const piece = { brand: 'American Eagle', purchaseUrl: 'https://www.ae.com/us/en/p/0123_5477_342' };
    expect(canFindStorePhoto(piece)).toBe(true);
    expect(await findStorePhoto(piece)).toBe('data:ae');
    expect(fetchImageAsDataUrl).toHaveBeenCalledWith(
      'https://s7d2.scene7.com/is/image/aeo/0123_5477_342_f?wid=1400&fmt=jpeg&qlt=88'
    );
  });

  it('knows the store from the link when the brand is blank', () => {
    expect(canFindStorePhoto({ purchaseUrl: 'https://www.ae.com/us/en/p/0123_5477_342' })).toBe(true);
  });
});

describe('Foot Locker', () => {
  const url = 'https://www.footlocker.com/product/new-balance-9060-womens/W9060EEI.html';

  it("finds a New Balance shoe by its style code, however it's typed, or by its link", async () => {
    fetchImageAsDataUrl.mockImplementation(async (u) => (u.includes('NOPHOTO') ? 'data:box' : 'data:shoe'));
    productOnWhite.mockResolvedValue('data:framed');
    for (const piece of [{ brand: 'New Balance', productCode: 'w9060eei' }, { brand: 'Foot Locker', purchaseUrl: url }, { purchaseUrl: url }]) {
      expect(await findStorePhoto(piece)).toBe('data:framed');
      expect(fetchImageAsDataUrl).toHaveBeenCalledWith('proxy:https://images.footlocker.com/is/image/EBFL2/W9060EEI?wid=1400');
    }
  });

  it('takes its shoebox drawing for an unknown code as no photo', async () => {
    fetchImageAsDataUrl.mockResolvedValue('data:box');
    productOnWhite.mockResolvedValue('data:framed');
    expect(await findStorePhoto({ brand: 'New Balance', productCode: 'W9060QQQ' })).toBeNull();
  });

  it('has nothing to go on without a code', () => {
    expect(canFindStorePhoto({ brand: 'New Balance' })).toBe(false);
    expect(canFindStorePhoto({ brand: 'New Balance', productCode: '482942' })).toBe(false);
  });
});

describe('Nike', () => {
  const at = (name: string) => `proxy:https://images.footlocker.com/is/image/EBFL2/${name}?wid=1400`;
  const serve = (photos: Record<string, string>) =>
    fetchImageAsDataUrl.mockImplementation(async (u) => photos[u] ?? 'data:box');

  it("writes Nike's style code the way the photo server does, from the code or either link", () => {
    for (const piece of [
      { brand: 'Nike', productCode: 'AR5193-100' },
      { brand: 'Nike', productCode: ' ar5193-100 ' },
      { brand: 'Nike', productCode: 'R5193100' },
      { brand: 'Nike', purchaseUrl: 'https://www.nike.com/t/sportswear-club-mens-long-sleeve-t-shirt-LJ1QzG/AR5193-100' },
      { purchaseUrl: 'https://www.nike.com/gb/t/sportswear-club-LJ1QzG/AR5193-100?x=1' },
      { brand: 'Jordan', purchaseUrl: 'https://www.footlocker.com/product/nike-club/R5193100.html' },
    ]) {
      expect(storePhotoPlan(piece)?.photos.map((p) => `proxy:${p}`)).toEqual([at('R5193100_a1'), at('R5193100')]);
    }
    expect(storePhotoPlan({ brand: 'Nike', productCode: '553558-063' })?.photos[1]).toContain('/53558063?');
    expect(canFindStorePhoto({ brand: 'Nike' })).toBe(false);
    expect(canFindStorePhoto({ brand: 'Nike', productCode: '482942' })).toBe(false);
  });

  it('takes the garment on its own first, then the worn photo, and never the shoebox drawing', async () => {
    productOnWhite.mockImplementation(async (photo, min) => (min === 0 ? `${photo}:framed` : photo));
    const piece = { brand: 'Nike', productCode: 'AR4997-657' };
    serve({ [at('R4997657_a1')]: 'data:flat', [at('R4997657')]: 'data:worn' });
    expect(await findStorePhoto(piece)).toBe('data:flat:framed');
    serve({ [at('R4997657')]: 'data:worn' });
    expect(await findStorePhoto(piece)).toBe('data:worn');
    serve({});
    expect(await findStorePhoto(piece)).toBeNull();
  });
});

describe('Nike pieces with a photo of their own', () => {
  it("uses Nike's photo of that exact colour, and the usual server when it can't be had", async () => {
    const piece = { brand: 'Jordan', productCode: 'FV5029-141' };
    const known = storePhotoPlan(piece)?.known ?? '';
    expect(known).toContain('https://static.nike.com/');
    fetchImageAsDataUrl.mockImplementation(async (u) => (u === known ? 'data:known' : 'data:box'));
    productOnWhite.mockImplementation(async (photo, min) => (min < 1 ? `${photo}:framed` : photo));
    expect(await findStorePhoto(piece)).toBe('data:known:framed');
    fetchImageAsDataUrl.mockImplementation(async (u) => (u === known ? null : 'data:box'));
    expect(await findStorePhoto(piece)).toBeNull();
    expect(storePhotoPlan({ brand: 'Jordan', productCode: 'FV5029-100' })?.known).toBeUndefined();
  });
});

describe('product links on an order page', () => {
  it('skips account, help, tracking and social links, but not products named like them', () => {
    expect(isProductLink('https://www.ae.com/us/en/p/0123_5477_342')).toBe(true);
    expect(isProductLink('https://www.abercrombie.com/shop/us/p/boxy-tee-62973330')).toBe(true);
    expect(isProductLink('https://www.example.com/products/track-pant-black')).toBe(true);
    expect(isProductLink('https://www.ae.com/us/en/myaccount/purchase-history/0540023846')).toBe(false);
    expect(isProductLink('https://www.ae.com/us/en/content/help/return-policy')).toBe(false);
    expect(isProductLink('https://www.abercrombie.com/shop/TrackDetail')).toBe(false);
    expect(isProductLink('https://www.abercrombie.com/shop/account/write-a-review')).toBe(false);
    expect(isProductLink('https://www.ae.com/us/en/content/ae-refer-a-friend')).toBe(false);
    expect(isProductLink('https://ae.narvar.com/ae/tracking/amazonshipping')).toBe(false);
    expect(isProductLink('https://www.instagram.com/americaneagle')).toBe(false);
    // Home pages, even with a country and language in the address.
    expect(isProductLink('https://www.ae.com/us/en')).toBe(false);
    expect(isProductLink('https://www.abercrombie.com/shop/us')).toBe(false);
    expect(isProductLink('https://www.ae.com/')).toBe(false);
    expect(isProductLink('https://www.uniqlo.com/us/en/products/E482942-000/00')).toBe(true);
    expect(isProductLink('mailto:help@example.com')).toBe(false);
  });

  // Where the links sit on page 1 of a real AE order PDF (drawn 1600 px wide): each piece's
  // photo and name are links, one piece every 248 px, with a tracking link just above.
  const aeLinks = [
    { url: 'https://ae.narvar.com/ae/tracking/amazonshipping', top: 1298, bottom: 1376 },
    { url: 'https://www.ae.com/us/en/p/0123_5477_342', top: 1376, bottom: 1577 },
    { url: 'https://www.ae.com/us/en/p/0123_5477_342', top: 1374, bottom: 1401 },
    { url: 'https://www.ae.com/us/en/p/0123_5425_064', top: 1624, bottom: 1825 },
    { url: 'https://www.ae.com/us/en/p/0123_5425_064', top: 1622, bottom: 1649 },
    { url: 'https://www.ae.com/us/en/p/1114_7473_913', top: 1872, bottom: 2073 },
  ];

  it("matches each piece's text to its own link, not a neighbour's", () => {
    expect(productLinkNear({ x0: 282, y0: 1374, x1: 900, y1: 1560 }, aeLinks)).toBe(
      'https://www.ae.com/us/en/p/0123_5477_342'
    );
    // Text running a little past its photo still picks its own piece.
    expect(productLinkNear({ x0: 282, y0: 1622, x1: 900, y1: 1840 }, aeLinks)).toBe(
      'https://www.ae.com/us/en/p/0123_5425_064'
    );
    expect(productLinkNear({ x0: 282, y0: 1870, x1: 900, y1: 2060 }, aeLinks)).toBe(
      'https://www.ae.com/us/en/p/1114_7473_913'
    );
    expect(productLinkNear({ x0: 282, y0: 2300, x1: 900, y1: 2340 }, aeLinks)).toBeUndefined();
  });

  it('keeps the link for a store not in the list too', () => {
    // A real Abercrombie PDF: only the photo is a link, beside the piece's text.
    const links = [
      { url: 'https://www.abercrombie.com/shop/account/rewards', top: 405, bottom: 427 },
      { url: 'https://www.abercrombie.com/shop/us/p/premium-heavyweight-cropped-tee-55001821', top: 1067, bottom: 1263 },
      { url: 'https://www.abercrombie.com/shop/us/p/ypb-neoknit-max-popover-57701319', top: 1442, bottom: 1639 },
    ];
    expect(productLinkNear({ x0: 300, y0: 1070, x1: 900, y1: 1250 }, links)).toBe(
      'https://www.abercrombie.com/shop/us/p/premium-heavyweight-cropped-tee-55001821'
    );
  });
});
