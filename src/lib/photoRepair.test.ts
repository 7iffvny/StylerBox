import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeItem } from '../test/factories';
import type { WardrobeItem } from '../types';

// jsdom can't decode photos, so each test says what size the photo is and where the edge
// trim would cut.
const photo = { width: 0, height: 0, trimBox: null as null | { x: number; y: number; w: number; h: number } };
vi.mock('./vision', () => ({
  loadImageElement: async () => ({ naturalWidth: photo.width, naturalHeight: photo.height }),
  photoTrimBox: () => photo.trimBox,
  productOnWhite: async (p: string) => p,
  blobToDataUrl: async () => 'data:image/jpeg;base64,store',
  dataUrlToProcessedImages: async () => ({
    imageDataUrl: 'data:image/jpeg;base64,trimmed',
    thumbnailDataUrl: 'data:image/jpeg;base64,trimmed-thumb',
    fingerprint: { hist: [], avgColor: [0, 0, 0], dominantHex: '#000000', aspect: 1 },
  }),
}));

const { canFetchStorePhoto, findSmallStorePhotos, isStorePhoto, isStoreShaped, refitCutouts, swapInStorePhotos, trimItemPhoto } = await import('./photoRepair');

const uniqlo = (overrides = {}) =>
  makeItem({
    brand: 'Uniqlo',
    productCode: '475759',
    colorCode: '09',
    imageDataUrl: 'data:image/jpeg;base64,photo',
    ...overrides,
  });

const anf = (overrides = {}) =>
  makeItem({
    brand: 'Abercrombie & Fitch',
    productCode: '118-293-00264',
    colorCode: '336',
    storeImageId: 'KIC_118-5127-00264-336',
    imageDataUrl: 'data:image/jpeg;base64,photo',
    ...overrides,
  });

beforeEach(() => {
  localStorage.clear();
  photo.width = 0;
  photo.height = 0;
  photo.trimBox = null;
});

describe('isStoreShaped', () => {
  it('accepts 3:4 photos with rounding, and nothing cut narrower or shorter', () => {
    expect(isStoreShaped(1000, 1333)).toBe(true);
    expect(isStoreShaped(302, 403)).toBe(true);
    expect(isStoreShaped(675, 900)).toBe(true);
    // Real photos from the closet that had a strip cut off.
    expect(isStoreShaped(424, 654)).toBe(false);
    expect(isStoreShaped(914, 1333)).toBe(false);
    expect(isStoreShaped(527, 900)).toBe(false);
    expect(isStoreShaped(675, 876)).toBe(false);
    expect(isStoreShaped(0, 0)).toBe(false);
  });
});

describe('trimItemPhoto', () => {
  it("never trims a whole store photo, even when the trim thinks its backdrop is a border", async () => {
    photo.width = 1000;
    photo.height = 1333;
    photo.trimBox = { x: 86, y: 0, w: 914, h: 1333 };
    expect(await trimItemPhoto(uniqlo())).toBeNull();
  });

  it('still trims a screenshot crop with a white band', async () => {
    photo.width = 340;
    photo.height = 403;
    photo.trimBox = { x: 0, y: 0, w: 302, h: 403 };
    const trimmed = await trimItemPhoto(uniqlo());
    expect(trimmed?.imageDataUrl).toBe('data:image/jpeg;base64,trimmed');
  });

  it('still trims 3:4 photos of pieces that have no store photo to fall back on', async () => {
    photo.width = 1000;
    photo.height = 1333;
    photo.trimBox = { x: 0, y: 40, w: 1000, h: 1293 };
    expect(await trimItemPhoto(makeItem({ brand: 'Zara', imageDataUrl: 'data:image/jpeg;base64,photo' }))).not.toBeNull();
  });
});

describe('findSmallStorePhotos', () => {
  it("doesn't offer a big photo again just for its shape: every photo is saved 3:4 now", async () => {
    photo.width = 914;
    photo.height = 1333;
    expect(await findSmallStorePhotos([uniqlo()])).toHaveLength(0);
  });

  it('leaves big, whole store photos alone', async () => {
    photo.width = 1000;
    photo.height = 1333;
    expect(await findSmallStorePhotos([uniqlo()])).toHaveLength(0);
  });

  it('still offers small ones', async () => {
    photo.width = 302;
    photo.height = 403;
    expect(await findSmallStorePhotos([uniqlo()])).toHaveLength(1);
  });

  it('offers a blurry crop from a wide phone screenshot, though it is 1200 px tall', async () => {
    photo.width = 900;
    photo.height = 1200;
    const nike = (more = {}) => uniqlo({ brand: 'Nike', productCode: 'AR5193-100', colorCode: undefined, ...more });
    expect(await findSmallStorePhotos([nike()])).toHaveLength(1);
    // Not one she picked or cleaned herself, or the store's own.
    expect(await findSmallStorePhotos([nike({ photoSource: 'own' }), nike({ photoSource: 'store' }), nike({ originalImageDataUrl: 'data:image/jpeg;base64,o' })])).toHaveLength(0);
  });
});

const ae = (overrides = {}) =>
  makeItem({
    brand: 'American Eagle',
    storeImageId: '0123_5477_342',
    imageDataUrl: 'data:image/jpeg;base64,photo',
    ...overrides,
  });

describe('American Eagle store photos', () => {
  it('can be fetched once the id from the order PDF is saved', () => {
    expect(canFetchStorePhoto(ae())).toBe(true);
    expect(canFetchStorePhoto(ae({ storeImageId: undefined }))).toBe(false);
    expect(canFetchStorePhoto(ae({ storeImageId: 'KIC_118-5127-00264-336' }))).toBe(false);
  });

  it('offers the small photo cut from an order PDF (200 x 260)', async () => {
    photo.width = 200;
    photo.height = 260;
    expect(await findSmallStorePhotos([ae()])).toHaveLength(1);
  });

  it('leaves its own sharp store photo alone', async () => {
    photo.width = 1091;
    photo.height = 1400;
    expect(await findSmallStorePhotos([ae()])).toHaveLength(0);
  });
});

describe('Abercrombie store photos', () => {
  it('can be fetched only once the photo id is saved', () => {
    expect(canFetchStorePhoto(anf())).toBe(true);
    expect(canFetchStorePhoto(anf({ storeImageId: undefined }))).toBe(false);
    expect(canFetchStorePhoto(anf({ storeImageId: '118-293-00264-336' }))).toBe(false);
  });

  it('offers a small crop from an order', async () => {
    photo.width = 150;
    photo.height = 160;
    expect(await findSmallStorePhotos([anf()])).toHaveLength(1);
  });

  it('never offers a store photo again once swapped in, though it was saved 3:4 (41 offered after every refresh)', async () => {
    photo.width = 1050;
    photo.height = 1400;
    expect(await findSmallStorePhotos([anf({ photoSource: 'store' })])).toHaveLength(0);
    photo.width = 525;
    photo.height = 700;
    photo.trimBox = { x: 10, y: 10, w: 500, h: 680 };
    expect(await findSmallStorePhotos([anf({ photoSource: 'store' })])).toHaveLength(0);
    expect(await trimItemPhoto(anf({ photoSource: 'store' }))).toBeNull();
  });

  it("leaves its whole 4:5 store photo alone, and doesn't trim its grey backdrop", async () => {
    photo.width = 1000;
    photo.height = 1250;
    photo.trimBox = { x: 40, y: 40, w: 920, h: 1170 };
    expect(await findSmallStorePhotos([anf()])).toHaveLength(0);
    expect(await trimItemPhoto(anf())).toBeNull();
  });
});


describe('isStorePhoto', () => {
  // An Abercrombie piece: its store photos are 4:5, but every photo is saved 3:4 now.
  const anf = { brand: 'Abercrombie & Fitch', storeImageId: 'KIC_125-6294-00426-900' } as WardrobeItem;
  it("knows a swapped-in store photo by its mark, though it's 3:4 and the store's are 4:5", () => {
    expect(isStorePhoto({ ...anf, photoSource: 'store' }, { naturalWidth: 1050, naturalHeight: 1400 })).toBe(true);
  });
  it('still knows one swapped in before the mark, by its 4:5 shape', () => {
    expect(isStorePhoto(anf, { naturalWidth: 1120, naturalHeight: 1400 })).toBe(true);
  });
  it('treats a 3:4 photo with no mark as not the store photo', () => {
    expect(isStorePhoto(anf, { naturalWidth: 300, naturalHeight: 400 })).toBe(false);
  });
});

describe('a piece whose store photo was not found before', () => {
  it('is asked for again once its own photo is listed, and others stay left alone', async () => {
    photo.width = 300;
    photo.height = 400;
    const shoe = uniqlo({ id: 's', brand: 'Jordan', productCode: 'DZ5485-106', colorCode: undefined });
    const other = uniqlo({ id: 'o', brand: 'Jordan', productCode: 'DZ5485-100', colorCode: undefined });
    localStorage.setItem('stylerbox_store_photo_missed_v2', JSON.stringify(['s|DZ5485-106|', 'o|DZ5485-100|']));
    expect(await findSmallStorePhotos([shoe, other])).toEqual([shoe]);
    localStorage.removeItem('stylerbox_store_photo_missed_v2');
  });
});

describe('swapInStorePhotos', () => {
  const page = 'https://images.weserv.nl/';
  afterEach(() => vi.unstubAllGlobals());

  it('swaps a small photo by itself, asks only for the exact colour, and looks once', async () => {
    photo.width = 300;
    photo.height = 400;
    photo.trimBox = null;
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(String(url));
      // Not a real Response: it can't read jsdom's Blob.
      return { ok: true, status: 200, blob: async () => new Blob(['x'], { type: 'image/jpeg' }) };
    });
    const saved: Array<{ photoSource?: string }> = [];
    const tried = new Set<string>();
    const piece = uniqlo();
    const save = async (next: { photoSource?: string }) => void saved.push(next);
    expect(await swapInStorePhotos([piece], save as never, tried)).toBe(1);
    expect(saved[0].photoSource).toBe('store');
    expect(asked.every((u) => u.includes('image.uniqlo.com') || u.startsWith(page))).toBe(true);
    const before = asked.length;
    expect(await swapInStorePhotos([piece], save as never, tried)).toBe(0);
    expect(asked).toHaveLength(before);
  });

  it('never puts in a photo that may be another colour', async () => {
    photo.width = 300;
    photo.height = 400;
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(String(url));
      return new Response('', { status: 404 });
    });
    const save = vi.fn();
    expect(await swapInStorePhotos([uniqlo()], save, new Set())).toBe(0);
    expect(save).not.toHaveBeenCalled();
    expect(asked.some((u) => u.includes('microlink'))).toBe(false);
  });
});

describe('a photo of the wrong colour', () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is swapped for the store's own, unless she picked it or said it looks right", async () => {
    photo.width = 1050;
    photo.height = 1400;
    vi.stubGlobal('fetch', async () => ({ ok: true, status: 200, blob: async () => new Blob(['x'], { type: 'image/jpeg' }) }));
    // Her blue Crew Neck tee, saved with the pale pink one's photo.
    const pink = [{ hex: '#D8BBB7', weight: 0.51 }, { hex: '#C9AAA7', weight: 0.279 }];
    const tee = (more = {}) => uniqlo({ colors: ['Blue'], fingerprint: { ...makeItem().fingerprint, dominantColors: pink }, ...more });
    const save = vi.fn();
    expect(await swapInStorePhotos([tee({ photoSource: 'own' }), tee({ lookedRight: ['color:The photo looks beige'] }), tee({ colors: ['Pink'] })], save, new Set())).toBe(0);
    expect(await swapInStorePhotos([tee()], save, new Set())).toBe(1);
  });
});

describe('refitCutouts', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('gets cut-off Nike store photos again, once, and tries again when offline that time', async () => {
    const nike = uniqlo({ brand: 'Nike', productCode: 'BQ1260-410', colorCode: undefined, photoSource: 'store' });
    const save = vi.fn();
    vi.stubGlobal('fetch', async () => ({ ok: false, status: 500 }));
    expect(await refitCutouts([nike], save)).toBe(0);
    let n = 0;
    const answer = async () => ({ ok: true, status: 200, blob: async () => new Blob([String(n++)], { type: 'image/jpeg' }) });
    vi.stubGlobal('fetch', vi.fn(answer));
    // The mock reads every picture alike, so each passes for the "no photo" drawing: still unfixed.
    expect(await refitCutouts([nike], save)).toBe(0);
    expect(localStorage.getItem('stylerbox_cutouts_refit_v1')).toBeNull();
    // Nothing of that kind in the closet: done for good.
    expect(await refitCutouts([uniqlo({ photoSource: 'store' })], save)).toBe(0);
    expect(localStorage.getItem('stylerbox_cutouts_refit_v1')).toBe('1');
  });
});
