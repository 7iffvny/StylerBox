import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  openableLink,
  brandFromUrl,
  cleanProductTitle,
  fetchImageAsDataUrl,
  findUniqloPhoto,
  importProductLink,
  photoMissMessage,
  resetLinkPreviewLimit,
  proxiedImageUrl,
  titleFromSlug,
  uniqloCodesFromUrl,
  uniqloImageUrl,
  uniqloImageUrls,
  uniqloProductUrl,
} from './linkImport';

// jsdom's FileReader can't read the Blobs Node's fetch returns, so stand in for it.
vi.mock('./vision', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./vision')>()),
  blobToDataUrl: async (blob: Blob) => `data:${blob.type};base64,AQID`,
}));

const UNIQLO_LINK = 'https://www.uniqlo.com/us/en/products/E482942-000/00?colorDisplayCode=57&sizeDisplayCode=004';

describe('openableLink', () => {
  it('opens a link typed without https:// at the store, not inside StylerBox', () => {
    expect(openableLink('www.uniqlo.com/us/en/products/E1')).toBe('https://www.uniqlo.com/us/en/products/E1');
    expect(openableLink(' https://www.ae.com/p/1 ')).toBe('https://www.ae.com/p/1');
  });

  it('opens nothing but web pages', () => {
    for (const bad of [undefined, '', 'javascript:alert(1)', 'data:text/html,x', 'file:///etc/hosts', 'red shirt', 'shirt']) {
      expect(openableLink(bad)).toBeUndefined();
    }
  });
});

describe('uniqlo codes', () => {
  it('reads the product ID and colour code from a Uniqlo link', () => {
    expect(uniqloCodesFromUrl(new URL(UNIQLO_LINK))).toEqual({ productCode: '482942', colorCode: '57', region: 'us' });
  });

  it('ignores other sites and links without a product', () => {
    expect(uniqloCodesFromUrl(new URL('https://www.zara.com/us/en/products/E482942-000'))).toBeNull();
    expect(uniqloCodesFromUrl(new URL('https://www.uniqlo.com/us/en/men'))).toBeNull();
  });

  it('builds the exact colour photo, matching an order line like "482942 · 57 OLIVE"', () => {
    expect(uniqloImageUrl({ productCode: '482942', colorCode: '57' })).toBe(
      'https://image.uniqlo.com/UQ/ST3/us/imagesgoods/482942/item/usgoods_57_482942_3x4.jpg'
    );
    expect(uniqloImageUrl({ productCode: '482942' })).toContain('/WesternCommon/imagesgoods/482942/item/goods_482942_3x4.jpg');
  });

  it('also tries the shared Western photo, which many basics only have', () => {
    expect(uniqloImageUrls({ productCode: '475355', colorCode: '0' })).toEqual([
      'https://image.uniqlo.com/UQ/ST3/us/imagesgoods/475355/item/usgoods_00_475355_3x4.jpg',
      'https://image.uniqlo.com/UQ/ST3/WesternCommon/imagesgoods/475355/item/goods_00_475355_3x4.jpg',
    ]);
  });

  it('builds a product page link from the codes', () => {
    expect(uniqloProductUrl('482942', '7')).toBe('https://www.uniqlo.com/us/en/products/E482942-000/00?colorDisplayCode=07');
  });
});

describe('titles and brands', () => {
  it('strips the site name from a page title', () => {
    expect(cleanProductTitle('Cargo Shorts | 10.5" | UNIQLO US', 'Uniqlo', 'UNIQLO')).toBe('Cargo Shorts | 10.5"');
    expect(cleanProductTitle('Linen Shirt - Reformation', 'Reformation')).toBe('Linen Shirt');
    expect(cleanProductTitle('Uniqlo', 'Uniqlo')).toBe('Uniqlo');
  });

  it('reads a name from the link words but skips codes', () => {
    expect(titleFromSlug(new URL('https://shop.example.com/products/relaxed-linen-shirt-a1b2c3d4'))).toBe('Relaxed Linen Shirt');
    expect(titleFromSlug(new URL('https://www.uniqlo.com/us/en/products/E482942-000/00'))).toBeNull();
  });

  it('names the store from the link', () => {
    expect(brandFromUrl(new URL(UNIQLO_LINK))).toBe('Uniqlo');
    expect(brandFromUrl(new URL('https://www2.hm.com/en_us/productpage.123.html'))).toBe('H&M');
    expect(brandFromUrl(new URL('https://www.someshop.co/item'))).toBe('Someshop');
  });
});

describe('importProductLink', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('uses the link preview for the name and the colour code for the photo', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url);
        if (url.startsWith('https://api.microlink.io/')) {
          return new Response(
            JSON.stringify({
              status: 'success',
              data: { title: 'Cargo Shorts | 10.5" | UNIQLO US', publisher: 'UNIQLO', image: { url: 'https://image.uniqlo.com/default.jpg' } },
            })
          );
        }
        return new Response('nope', { status: 404 });
      })
    );
    const { product } = await importProductLink(UNIQLO_LINK);
    expect(product).toMatchObject({
      title: 'Cargo Shorts | 10.5"',
      brand: 'Uniqlo',
      productCode: '482942',
      colorCode: '57',
      category: 'bottoms',
      subcategory: 'Shorts',
      imageUrl: 'https://image.uniqlo.com/UQ/ST3/us/imagesgoods/482942/item/usgoods_57_482942_3x4.jpg',
    });
    // Tried the photo directly, then through the free image proxy.
    expect(calls.some((c) => c.startsWith('https://images.weserv.nl/?url=https%3A%2F%2Fimage.uniqlo.com'))).toBe(true);
  });

  it('still returns codes and a photo address when the preview service is out', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('rate limited', { status: 429 })));
    const { product, imageDataUrl } = await importProductLink(UNIQLO_LINK);
    expect(product.title).toBe('Uniqlo Item');
    expect(product.productCode).toBe('482942');
    expect(product.imageUrl).toContain('usgoods_57_482942');
    expect(imageDataUrl).toBeNull();
  });

  it("says the free reader is used up when that's why there's no photo", async () => {
    resetLinkPreviewLimit();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('rate limited', { status: 429 })));
    const { imageDataUrl, photoMiss } = await importProductLink('https://www.zara.com/us/en/textured-t-shirt-p01165400.html');
    expect(imageDataUrl).toBeNull();
    expect(photoMiss).toBe('limit');
    resetLinkPreviewLimit();
  });

  it("doesn't spend a free lookup on Abercrombie, whose pages block link readers", async () => {
    const fetchMock = vi.fn(async () => new Response('nope', { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
    const { product, imageDataUrl, photoMiss } = await importProductLink(
      'https://www.abercrombie.com/shop/us/p/ypb-neoknit-max-full-zip-hoodie-58954820?faceout=model&seq=08&gridProductPosition=1'
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(imageDataUrl).toBeNull();
    expect(photoMiss).toBe('blocked');
    expect(product.title).toBe('Ypb Neoknit Max Full Zip Hoodie');
  });

  it('rejects things that are not web links', async () => {
    await expect(importProductLink('not a link')).rejects.toThrow();
    await expect(importProductLink('javascript:alert(1)')).rejects.toThrow();
  });
});

/** A store with photos only at the shared Western path, like 475355 AIRism Oversized T-Shirt. */
function westernOnlyStore() {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return decodeURIComponent(url).includes('/WesternCommon/imagesgoods/475355/item/goods_00_475355_3x4.jpg')
        ? new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/jpeg' } })
        : new Response('nope', { status: 404 });
    })
  );
  return calls;
}

describe('findUniqloPhoto', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('finds the shared Western photo when the US one is missing', async () => {
    westernOnlyStore();
    const found = await findUniqloPhoto({ productCode: '475355', colorCode: '00' });
    expect(found?.url).toContain('/WesternCommon/imagesgoods/475355/item/goods_00_475355_3x4.jpg');
    expect(found?.dataUrl).toMatch(/^data:image\/jpeg;base64,/);
  });

  it('is used by Add from Link too', async () => {
    westernOnlyStore();
    const { product, imageDataUrl } = await importProductLink(
      'https://www.uniqlo.com/us/en/products/E475355-000/00?colorDisplayCode=00'
    );
    expect(product.imageUrl).toContain('/WesternCommon/');
    expect(imageDataUrl).toMatch(/^data:image\/jpeg/);
  });

  it('gives up when neither place has it', async () => {
    westernOnlyStore();
    expect(await findUniqloPhoto({ productCode: '999999', colorCode: '09' })).toBeNull();
  });
});

describe('images', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('passes data URLs through and builds proxy addresses', async () => {
    expect(await fetchImageAsDataUrl('data:image/png;base64,AAA')).toBe('data:image/png;base64,AAA');
    expect(proxiedImageUrl('https://a.com/x.jpg', 500)).toBe('https://images.weserv.nl/?url=https%3A%2F%2Fa.com%2Fx.jpg&w=500&output=jpg&bg=white');
  });

  it('gives up quietly when neither the store nor the proxy answers', async () => {
    const fetchMock = vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')));
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchImageAsDataUrl('https://image.uniqlo.com/x.jpg')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe('link preview daily limit', () => {
  it('stops asking once the free helper says the limit is reached', async () => {
    const { fetchLinkPreview, linkPreviewLimitReached, resetLinkPreviewLimit } = await import('./linkImport');
    resetLinkPreviewLimit();
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchLinkPreview('https://www.uniqlo.com/us/en/products/E482942-000/00')).toBeNull();
    expect(linkPreviewLimitReached()).toBe(true);
    expect(await fetchLinkPreview('https://www.uniqlo.com/us/en/products/E492574-000/00')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    resetLinkPreviewLimit();
    vi.unstubAllGlobals();
  });
});

describe('photoMissMessage', () => {
  it('names the store that blocks link readers', () => {
    expect(photoMissMessage('blocked', 'Abercrombie & Fitch')).toContain("Abercrombie & Fitch's site blocks link readers");
  });

  it('says when the free lookups ran out for the day', () => {
    expect(photoMissMessage('limit')).toContain('used up for today');
  });
});

