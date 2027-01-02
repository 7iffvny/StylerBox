// Stores whose own sharp product photos the app can fetch, and the one engine that does it.
//
// Each store is plain data (no code), so adding a store is one entry here, and the list can
// later come from a server without an app update. An entry says which brand names are the
// store, which codes on a piece name its photo (and how to read them from a product link),
// and where the photo is, as address templates like ".../{storeImageId}_f?wid=1400".
// A template is used only when every code it names is known and looks right.
import type { Box } from './orderParse';
import type { PageLink } from './orderPdf';
import { productOnWhite } from './vision';
import { fetchImageAsDataUrl, fetchLinkPreview, proxiedImageUrl } from './linkImport';

type CodeKey = 'productCode' | 'colorCode' | 'storeImageId';
export type PhotoCodes = Partial<Record<CodeKey, string>>;

export interface StoreSpec {
  name: string;
  /** Brand names that are this store (a case-insensitive pattern). */
  brands: string;
  /** The shape of its photos (width / height), to tell its own photo from a small crop. */
  ratio: number;
  /** Its image server doesn't let other sites download, so go through the free image proxy. */
  proxy?: boolean;
  /** Codes are all capitals ("w9060eei" is W9060EEI). */
  capitals?: boolean;
  /**
   * Its photos at least this wide (width / height) are cut-outs right up to their edges, like a
   * shoe, so they're set on a white 3:4 with some room. Others are kept as they are.
   */
  cutoutMinRatio?: number;
  /** Photos whose address matches this are cut-outs whatever their shape. */
  cutoutPhotos?: string;
  /**
   * An address that never has a photo, for a server that answers an unknown code with a drawing
   * instead of an error. A photo that's the same as this one is the drawing, not the piece.
   */
  noPhoto?: string;
  /** How its photos write the product code, when that isn't how the maker does. */
  rewriteProductCode?: { from: string; to: string };
  /** What each code must look like to be used (after colorDigits is applied). */
  codes: Partial<Record<CodeKey, string>>;
  /** Colour codes are the last this many digits, padded with zeros ("Color: 057" → "57"). */
  colorDigits?: number;
  /** Product link patterns; named groups (productCode, colorCode, storeImageId) give the codes. */
  links?: string[];
  /** Photo addresses, best first. */
  photos: string[];
  /**
   * Photos for single pieces its photo server doesn't have, by product code as `photos` writes
   * it. Whole addresses the app can download straight from the maker, tried before `photos`.
   */
  pieces?: Record<string, string>;
  /** Product page addresses; the first one whose codes are known is used. */
  pages?: string[];
  /** Also try the photo the product page shows (via the free link preview), if its address has this. */
  pagePhotoMustContain?: string;
  /** Tried last: a photo that may not be the exact colour. */
  lastResortPhotos?: string[];
}

export const STORES: StoreSpec[] = [
  {
    name: 'Uniqlo',
    brands: 'uniqlo',
    ratio: 3 / 4,
    codes: { productCode: '^\\d{6}$', colorCode: '^\\d{2}$' },
    colorDigits: 2,
    links: [
      'uniqlo\\.com/[^?#]*/products/E?(?<productCode>\\d{6})[^?#]*(?:\\?(?:[^#]*&)?color(?:Display)?Code=(?<colorCode>\\d+))?',
    ],
    // Newer products have a US photo; many basics only the shared Western one.
    photos: [
      'https://image.uniqlo.com/UQ/ST3/us/imagesgoods/{productCode}/item/usgoods_{colorCode}_{productCode}_3x4.jpg',
      'https://image.uniqlo.com/UQ/ST3/WesternCommon/imagesgoods/{productCode}/item/goods_{colorCode}_{productCode}_3x4.jpg',
    ],
    pages: [
      'https://www.uniqlo.com/us/en/products/E{productCode}-000/00?colorDisplayCode={colorCode}',
      'https://www.uniqlo.com/us/en/products/E{productCode}-000/00',
    ],
    // A missing product's page shows a generic picture; only its own photo counts.
    pagePhotoMustContain: '/imagesgoods/{productCode}/',
    lastResortPhotos: [
      'https://image.uniqlo.com/UQ/ST3/WesternCommon/imagesgoods/{productCode}/item/goods_{productCode}_3x4.jpg',
    ],
  },
  {
    // The photo id ("KIC_" + department, class, style, colour) can't be worked out from the
    // order, and the product pages are behind a bot check, so it's saved on the piece.
    name: 'Abercrombie & Fitch',
    brands: 'abercrombie|^a\\s*&\\s*f$',
    ratio: 4 / 5,
    proxy: true,
    codes: { storeImageId: '^KIC_\\d{3}-\\d{4,5}-\\d{4,5}-\\d{3}$' },
    photos: ['https://img.abercrombie.com/is/image/anf/{storeImageId}_prod1?policy=product-extra-large'],
  },
  {
    // The product link on each piece in an order PDF ends in the photo id (style and colour).
    name: 'American Eagle',
    brands: 'american\\s*eagle|^ae$|^aerie$',
    ratio: 1400 / 1796,
    codes: { storeImageId: '^\\d{4}_\\d{4}_\\d{3}$' },
    links: ['^https?://(?:www\\.)?ae\\.com/[^?#]*/p/(?:[^/?#]+/)*(?<storeImageId>\\d{4}_\\d{4}_\\d{3})(?:[/?#]|$)'],
    photos: ['https://s7d2.scene7.com/is/image/aeo/{storeImageId}_f?wid=1400&fmt=jpeg&qlt=88'],
    pages: ['https://www.ae.com/us/en/p/{storeImageId}'],
  },
  {
    // Named by the maker's style code (W9060EEI), which its order emails leave out: it's on the
    // shoe box, the tongue label and the end of the product link. New Balance's own colours are
    // here under the same code, and a shoe bought at Foot Locker has its maker as the brand.
    name: 'Foot Locker',
    brands: 'foot\\s*locker|new\\s*balance',
    ratio: 3 / 4,
    proxy: true,
    capitals: true,
    cutoutMinRatio: 1.2,
    codes: { productCode: '^[A-Z]{1,3}\\d{3,4}[A-Z0-9]{1,4}$' },
    links: ['^https?://(?:www\\.)?footlocker\\.com/(?:[^/?#]+/)*product/[^/?#]+/(?<productCode>[A-Z0-9]+)\\.html'],
    photos: ['https://images.footlocker.com/is/image/EBFL2/{productCode}?wid=1400'],
    noPhoto: 'https://images.footlocker.com/is/image/EBFL2/NOPHOTO?wid=1400',
  },
  {
    // nike.com's own photos have random addresses, but Foot Locker has most Nike and Jordan
    // pieces, clothes too, under Nike's style code without its first letter (DD1391-100 is
    // D1391100). "_a1" is the garment with nobody in it, when there is one.
    name: 'Nike',
    brands: '\\bnike\\b|\\bjordan\\b',
    ratio: 3 / 4,
    proxy: true,
    capitals: true,
    cutoutMinRatio: 1.2,
    cutoutPhotos: '_a1\\?',
    rewriteProductCode: { from: '^[A-Z0-9]([A-Z0-9]\\d{4})-?(\\d{3})$', to: '$1$2' },
    codes: { productCode: '^[A-Z0-9]\\d{7}$' },
    links: [
      '^https?://(?:www\\.)?nike\\.com/(?:[^?#]*/)?t/[^/?#]+/(?<productCode>[A-Z0-9]{6}-\\d{3})',
      '^https?://(?:www\\.)?footlocker\\.com/(?:[^/?#]+/)*product/[^/?#]+/(?<productCode>[A-Z0-9]+)\\.html',
    ],
    photos: [
      'https://images.footlocker.com/is/image/EBFL2/{productCode}_a1?wid=1400',
      'https://images.footlocker.com/is/image/EBFL2/{productCode}?wid=1400',
    ],
    // From Nike's own launch pages for these exact codes (DZ5485-106 and FV5029-141).
    pieces: {
      Z5485106: 'https://static.nike.com/a/images/w_1600,c_limit/4caf3277-8878-4559-aa37-eef8c708a39b/image.jpg',
      V5029141: 'https://static.nike.com/a/images/w_1600,c_limit/73682086-2e6b-4ce1-b2be-ce0f97a27442/image.jpg',
    },
    noPhoto: 'https://images.footlocker.com/is/image/EBFL2/NOPHOTO?wid=1400',
  },
];

/** Photos that aren't a store's own are judged against this shape. */
export const DEFAULT_RATIO = 3 / 4;

const CODE_KEYS: CodeKey[] = ['productCode', 'colorCode', 'storeImageId'];

export function storeFor(brand: string | undefined, stores = STORES): StoreSpec | undefined {
  const name = brand?.trim();
  if (!name) return undefined;
  return stores.find((s) => new RegExp(s.brands, 'i').test(name));
}

/** The store a product link belongs to, by its link patterns. */
export function storeForLink(url: string | undefined, stores = STORES): StoreSpec | undefined {
  if (!url) return undefined;
  return stores.find((s) => s.links?.some((p) => new RegExp(p, 'i').test(url)));
}

/** The codes a product link gives, as the store's link patterns read them. */
export function codesFromLink(store: StoreSpec, url: string | undefined): PhotoCodes {
  if (!url) return {};
  for (const pattern of store.links ?? []) {
    const groups = new RegExp(pattern, 'i').exec(url)?.groups;
    if (!groups) continue;
    const out: PhotoCodes = {};
    for (const key of CODE_KEYS) if (groups[key]) out[key] = groups[key];
    return out;
  }
  return {};
}

export interface PieceRef extends PhotoCodes {
  brand?: string;
  purchaseUrl?: string;
}

/**
 * The piece's codes for its store, tidied and checked: the piece's own first, then any its
 * product link gives. A code that doesn't look right for the store is left out.
 */
export function storeCodes(store: StoreSpec, piece: PieceRef): PhotoCodes {
  const fromLink = codesFromLink(store, piece.purchaseUrl);
  const out: PhotoCodes = {};
  for (const key of CODE_KEYS) {
    let value = (piece[key]?.trim() || fromLink[key]?.trim()) ?? '';
    if (key === 'colorCode' && store.colorDigits && value) {
      const digits = value.match(/\d+/)?.[0] ?? '';
      value = digits ? digits.slice(-store.colorDigits).padStart(store.colorDigits, '0') : '';
    }
    if (store.capitals) value = value.toUpperCase();
    if (key === 'productCode' && store.rewriteProductCode) {
      value = value.replace(new RegExp(store.rewriteProductCode.from), store.rewriteProductCode.to);
    }
    const pattern = store.codes[key];
    if (value && pattern && new RegExp(pattern).test(value)) out[key] = value;
  }
  return out;
}

/** The template with its codes filled in, or undefined when one it names isn't known. */
export function fillTemplate(template: string, codes: PhotoCodes): string | undefined {
  let missing = false;
  const out = template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = codes[key as CodeKey];
    if (!value) missing = true;
    return encodeURIComponent(value ?? '');
  });
  return missing ? undefined : out;
}

function fillAll(templates: string[] | undefined, codes: PhotoCodes): string[] {
  return (templates ?? []).map((t) => fillTemplate(t, codes)).filter((u): u is string => Boolean(u));
}

export interface StorePhotoPlan {
  store: StoreSpec;
  /** The one photo known to be this exact piece, from the store's `pieces`. */
  known?: string;
  photos: string[];
  page?: { url: string; mustContain: string };
  lastResort: string[];
}

/** Where to look for a piece's store photo, or null when its store or codes aren't known. */
export function storePhotoPlan(piece: PieceRef): StorePhotoPlan | null {
  const store = storeFor(piece.brand) ?? storeForLink(piece.purchaseUrl);
  if (!store) return null;
  const codes = storeCodes(store, piece);
  const photos = fillAll(store.photos, codes);
  const pageUrl = fillAll(store.pages, codes)[0];
  const mustContain = store.pagePhotoMustContain && fillTemplate(store.pagePhotoMustContain, codes);
  const plan: StorePhotoPlan = {
    store,
    known: codes.productCode ? store.pieces?.[codes.productCode] : undefined,
    photos,
    page: pageUrl && mustContain ? { url: pageUrl, mustContain: decodeURIComponent(mustContain) } : undefined,
    lastResort: fillAll(store.lastResortPhotos, codes),
  };
  return plan.photos.length || plan.page || plan.lastResort.length ? plan : null;
}

export function canFindStorePhoto(piece: PieceRef): boolean {
  return storePhotoPlan(piece) !== null;
}

/** The product page for a piece, from its store's codes. */
export function storeProductPage(piece: PieceRef): string | undefined {
  const store = storeFor(piece.brand) ?? storeForLink(piece.purchaseUrl);
  return store ? fillAll(store.pages, storeCodes(store, piece))[0] : undefined;
}

export interface FindOptions {
  /**
   * Also ask the product page (uses the free link preview's small daily allowance) and, after
   * that, a photo that may not be the exact colour. Off when importing, where the order's own
   * photo is the better fallback.
   */
  thorough?: boolean;
}

const drawings = new Map<string, string>();

/** A server's "no photo" drawing, downloaded once and kept while the app is open. */
async function noPhotoDrawing(address: string, get: (a: string) => Promise<string | null>): Promise<string | null> {
  const known = drawings.get(address);
  if (known) return known;
  const drawing = await get(address);
  if (drawing) drawings.set(address, drawing);
  return drawing;
}

/** Downloads the piece's store photo, trying each place in turn. Null when none has it. */
export async function findStorePhoto(piece: PieceRef, { thorough = true }: FindOptions = {}): Promise<string | null> {
  const plan = storePhotoPlan(piece);
  if (!plan) return null;
  const known = plan.known && (await fetchImageAsDataUrl(plan.known));
  // A square one is set on a taller white frame: cropping it to 3:4 cut off the heel.
  if (known) return productOnWhite(known, 0.9);
  const download = async (url: string) => {
    const { proxy, noPhoto, cutoutMinRatio, cutoutPhotos } = plan.store;
    const get = (address: string) => fetchImageAsDataUrl(proxy ? proxiedImageUrl(address) : address);
    const photo = await get(url);
    if (!photo) return null;
    if (noPhoto) {
      const drawing = await noPhotoDrawing(noPhoto, get);
      // Without the drawing to compare with, a photo can't be trusted to be the piece.
      if (!drawing || drawing === photo) return null;
    }
    if (cutoutPhotos && new RegExp(cutoutPhotos).test(url)) return productOnWhite(photo, 0);
    return cutoutMinRatio ? productOnWhite(photo, cutoutMinRatio) : photo;
  };
  for (const url of plan.photos) {
    const photo = await download(url);
    if (photo) return photo;
  }
  if (!thorough && plan.photos.length) return null;
  if (thorough && plan.page) {
    const preview = await fetchLinkPreview(plan.page.url);
    if (preview?.imageUrl?.includes(plan.page.mustContain)) {
      const shown = await fetchImageAsDataUrl(preview.imageUrl);
      if (shown) return shown;
    }
  }
  for (const url of plan.lastResort) {
    const photo = await download(url);
    if (photo) return photo;
  }
  return null;
}

/**
 * Parts of a store link that mean it's not a product page (account, help, tracking…). Whole
 * parts only, so "track-pant" or "return-to-sender-tee" still count as products.
 */
const NOT_A_PRODUCT =
  /^(?:my-?account|account|help|returns?|return-policy|track(?:ing|detail)?|reviews?|write-a-review|favou?rites|wish-?list|log-?in|sign-?in|cart|checkout|rewards|settings|privacy(?:-policy)?|terms(?:-and-conditions)?|[\w-]*refer-a-friend|mobile-app|purchase-history|order-?history|unsubscribe|preferences)$/i;
const NOT_A_STORE = /facebook|instagram|pinterest|tiktok|snapchat|twitter|x\.com|youtube|substack|narvar|syf\.com|apple\.com|google\.com/i;

/** A web link that could be a product page. */
export function isProductLink(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (!/^https?:$/.test(parsed.protocol) || NOT_A_STORE.test(parsed.hostname)) return false;
  const parts = parsed.pathname.split('/').filter(Boolean);
  // A product page's address names it: a slug or id ("boxy-tee-62973330", "0123_5477_342").
  // Home pages ("/us/en", "/shop/us") don't.
  if (!parts.some((part) => part.length >= 5 && /[-_\d]/.test(part))) return false;
  return !parts.some((part) => NOT_A_PRODUCT.test(part));
}

/**
 * The product link beside a piece read off an order page. Order emails and PDFs link each
 * piece's photo and name to its page; the link covering most of the piece's text wins, and
 * one a known store can read wins over one it can't.
 */
export function productLinkNear(box: Box, links: PageLink[], stores = STORES): string | undefined {
  let best: { url: string; score: number } | undefined;
  for (const link of links) {
    if (!isProductLink(link.url)) continue;
    const overlap = Math.min(box.y1, link.bottom) - Math.max(box.y0, link.top);
    if (overlap <= 0) continue;
    const score = overlap + (storeForLink(link.url, stores) ? 1e6 : 0);
    if (!best || score > best.score) best = { url: link.url, score };
  }
  return best?.url;
}
