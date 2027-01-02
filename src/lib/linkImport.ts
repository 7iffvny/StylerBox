import type { OnlineProductResult } from '../types';
import {
  extractColorsFromText,
  guessCategoryAndSub,
  POPULAR_BRANDS,
  tryFetchShopifyProduct,
} from './catalogSearch';
import { blobToDataUrl } from './vision';

/**
 * Turns a pasted product link into a wardrobe-ready result, using only free, no-account services.
 *
 * Browsers can't read most store pages from another site (CORS), which is why a Uniqlo link used
 * to come back with no photo. So, in order:
 *  1. Shopify stores: their own `/products/<handle>.json` (CORS-open).
 *  2. Any other store: Microlink's free plan (no key, ~50 links a day) reads the page's
 *     share tags (og:title, og:image), the same ones a link preview in iMessage uses.
 *  3. If that's out for the day: name from the link's words.
 * Uniqlo links also give the product ID and colour code, which point straight at the exact photo.
 * Photos from sites that block other apps are fetched through images.weserv.nl, a free,
 * open-source image proxy, so the app can store them and read their colours.
 */

const MICROLINK_ENDPOINT = 'https://api.microlink.io/';
const IMAGE_PROXY = 'https://images.weserv.nl/';
const FETCH_TIMEOUT_MS = 12000;

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A saved product link, ready to open: web addresses only, with https:// added when it was typed
 * without (the browser would look for "uniqlo.com/..." inside StylerBox).
 */
export function openableLink(raw: string | undefined): string | undefined {
  const text = raw?.trim();
  if (!text) return undefined;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
    return /^https?:$/.test(url.protocol) && url.hostname.includes('.') ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function hostOf(url: URL): string {
  return url.hostname.replace(/^www\d?\./, '');
}

/** Store name for a link: a known brand or store, else the site name ("thereformation.com" → "Thereformation"). */
export function brandFromUrl(url: URL): string {
  const host = hostOf(url);
  const known = POPULAR_BRANDS.find((b) => host.endsWith(b.domain.replace(/^www\d?\./, '')))?.name;
  if (known) return known;
  const parts = host.split('.');
  const site = parts.length > 1 ? parts[parts.length - 2] : parts[0];
  return site.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Cleans a page title down to the product name:
 * "Kids DRY Sweatpants | Cargo | UNIQLO US" → "Kids DRY Sweatpants | Cargo".
 */
export function cleanProductTitle(title: string, brand: string, publisher?: string): string {
  const names = [brand, publisher, hostOfBrandWords(brand)]
    .filter((n): n is string => Boolean(n && n.trim()))
    .map((n) => n.trim().toLowerCase());
  const isSiteName = (part: string) => {
    const p = part.trim().toLowerCase();
    return names.some((n) => p === n || p.startsWith(`${n} `) || p.endsWith(` ${n}`)) || /^(shop|official site|online store)$/.test(p);
  };
  const parts = title.split(/\s+[|–—-]\s+/);
  while (parts.length > 1 && isSiteName(parts[parts.length - 1])) parts.pop();
  while (parts.length > 1 && isSiteName(parts[0])) parts.shift();
  return parts.join(' | ').trim() || title.trim();
}

function hostOfBrandWords(brand: string): string {
  return brand.replace(/[^a-z0-9]/gi, '');
}

/** Name from the link's last readable path segment, e.g. ".../relaxed-linen-shirt-12345" → "Relaxed Linen Shirt". */
export function titleFromSlug(url: URL): string | null {
  const skip = new Set(['products', 'product', 'p', 'en', 'us', 'shop', 'items', 'dp', 'en_us', 'en-us']);
  const segs = url.pathname.split('/').filter((s) => s && !skip.has(s.toLowerCase()));
  const slug = (segs[segs.length - 1] || '')
    .replace(/\.html?$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b(?=[a-z]*\d)[a-z0-9]{5,}\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (slug.length < 3 || !/[a-z]{3}/i.test(slug)) return null;
  return slug.replace(/\b\w/g, (c) => c.toUpperCase());
}

export interface UniqloCodes {
  /** 6-digit product ID, as on Uniqlo order emails ("Product ID: 482942"). */
  productCode: string;
  /** 2-digit colour code ("Color: 57 OLIVE" → "57"), when known. */
  colorCode?: string;
  region: string;
}

/** Reads the product ID and colour from a Uniqlo link: ".../products/E482942-000/00?colorDisplayCode=57". */
export function uniqloCodesFromUrl(url: URL): UniqloCodes | null {
  if (!hostOf(url).endsWith('uniqlo.com')) return null;
  const productCode = url.pathname.match(/\/products\/E?(\d{6})/i)?.[1];
  if (!productCode) return null;
  const rawColor = url.searchParams.get('colorDisplayCode') || url.searchParams.get('colorCode') || '';
  const colorCode = rawColor.replace(/\D/g, '').slice(-2) || undefined;
  const region = url.pathname.match(/^\/([a-z]{2})\//i)?.[1]?.toLowerCase() || 'us';
  return { productCode, colorCode: colorCode?.padStart(2, '0'), region };
}

type UniqloPhotoCodes = Partial<UniqloCodes> & { productCode: string };

/**
 * Uniqlo photos follow a fixed pattern, so the product ID and colour code from an order
 * are enough to find the exact photo, with no page access at all.
 */
export function uniqloImageUrl(codes: UniqloPhotoCodes): string {
  return uniqloImageUrls(codes)[0];
}

/**
 * Every place the photo can be, best first. Newer products have a photo per region; many
 * others (basics, older lines) only have the shared Western one under the same colour.
 */
export function uniqloImageUrls({ productCode, colorCode, region = 'us' }: UniqloPhotoCodes): string[] {
  const base = 'https://image.uniqlo.com/UQ/ST3';
  if (!colorCode) return [`${base}/WesternCommon/imagesgoods/${productCode}/item/goods_${productCode}_3x4.jpg`];
  const color = colorCode.padStart(2, '0');
  return [
    `${base}/${region}/imagesgoods/${productCode}/item/${region}goods_${color}_${productCode}_3x4.jpg`,
    `${base}/WesternCommon/imagesgoods/${productCode}/item/goods_${color}_${productCode}_3x4.jpg`,
  ];
}

/** Downloads the first of a Uniqlo product's photos that exists. */
export async function findUniqloPhoto(codes: UniqloPhotoCodes): Promise<{ url: string; dataUrl: string } | null> {
  for (const url of uniqloImageUrls(codes)) {
    const dataUrl = await fetchImageAsDataUrl(url);
    if (dataUrl) return { url, dataUrl };
  }
  return null;
}

export function uniqloProductUrl(productCode: string, colorCode?: string): string {
  const base = `https://www.uniqlo.com/us/en/products/E${productCode}-000/00`;
  return colorCode ? `${base}?colorDisplayCode=${colorCode.padStart(2, '0')}` : base;
}

export function isUniqlo(brand: string | undefined): boolean {
  return /uniqlo/i.test(brand ?? '');
}

export interface LinkPreview {
  title?: string;
  imageUrl?: string;
  publisher?: string;
}

/** Set once the free link-preview helper says today's free requests are used up. */
let previewLimitReached = false;

export function linkPreviewLimitReached(): boolean {
  return previewLimitReached;
}

/** For tests: forget that the limit was reached. */
export function resetLinkPreviewLimit(): void {
  previewLimitReached = false;
}

export async function fetchLinkPreview(url: string): Promise<LinkPreview | null> {
  if (previewLimitReached) return null;
  try {
    const res = await fetchWithTimeout(`${MICROLINK_ENDPOINT}?url=${encodeURIComponent(url)}`);
    if (res.status === 429) {
      previewLimitReached = true;
      return null;
    }
    if (!res.ok) return null;
    const json = (await res.json()) as {
      status?: string;
      data?: { title?: string | null; publisher?: string | null; image?: { url?: string } | null };
    };
    if (json.status !== 'success' || !json.data) return null;
    const imageUrl = json.data.image?.url;
    return {
      title: json.data.title?.trim() || undefined,
      imageUrl: imageUrl && /^https?:\/\//.test(imageUrl) ? imageUrl : undefined,
      publisher: json.data.publisher?.trim() || undefined,
    };
  } catch {
    return null;
  }
}

/** Through the free image proxy, on white where the picture is see-through (black otherwise). */
export function proxiedImageUrl(imageUrl: string, width = 1000): string {
  return `${IMAGE_PROXY}?url=${encodeURIComponent(imageUrl)}&w=${width}&output=jpg&bg=white`;
}

async function fetchImage(url: string): Promise<string | null> {
  try {
    const res = await fetchWithTimeout(url, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return null;
    return await blobToDataUrl(blob);
  } catch {
    return null;
  }
}

/**
 * Downloads a product photo so it can be saved and colour-matched. Tries the store directly,
 * then the free image proxy (twice, since its first fetch of a new photo can time out).
 */
export async function fetchImageAsDataUrl(imageUrl: string): Promise<string | null> {
  if (imageUrl.startsWith('data:image/')) return imageUrl;
  const direct = await fetchImage(imageUrl);
  if (direct) return direct;
  const proxied = proxiedImageUrl(imageUrl);
  return (await fetchImage(proxied)) ?? (await fetchImage(proxied));
}

/** Why a link came back without a photo. */
export type PhotoMiss = 'blocked' | 'limit' | 'notFound';

export interface ImportedLink {
  product: OnlineProductResult;
  imageDataUrl: string | null;
  /** Set when there's no photo, so the app can say why. */
  photoMiss?: PhotoMiss;
}

/**
 * Stores whose pages sit behind a bot check that the free link reader can't get past (it asks
 * for its paid plan). Asking it anyway only uses up the day's free lookups.
 */
const BLOCKED_STORE = /(^|\.)(abercrombie\.com|hollisterco\.com)$/i;

function isBlockedStore(url: URL): boolean {
  return BLOCKED_STORE.test(url.hostname);
}

/** What to tell her when a link brought no photo. */
export function photoMissMessage(miss: PhotoMiss | undefined, brand = 'This store'): string {
  if (miss === 'blocked') {
    return `${brand}'s site blocks link readers, so the photo can't come from the link. Add the piece and upload a photo with Replace.`;
  }
  if (miss === 'limit') {
    return "The free link reader is used up for today, so the photo couldn't be fetched. Try the link again tomorrow, or add the piece and upload a photo with Replace.";
  }
  return "Couldn't find a photo on that page. Add the piece and upload a photo with Replace.";
}

/** Throws only for a link that isn't a web address; anything else comes back with what could be found. */
export async function importProductLink(raw: string): Promise<ImportedLink> {
  const url = new URL(raw.trim());
  if (!/^https?:$/.test(url.protocol)) throw new Error('Not a web link');

  const uniqlo = uniqloCodesFromUrl(url);
  const shopify = uniqlo ? null : await tryFetchShopifyProduct(url.toString());
  if (shopify) {
    return {
      product: shopify,
      imageDataUrl: shopify.imageUrl ? await fetchImageAsDataUrl(shopify.imageUrl) : null,
    };
  }

  const brand = brandFromUrl(url);
  const blocked = isBlockedStore(url);
  const preview = blocked ? null : await fetchLinkPreview(url.toString());
  const title =
    (preview?.title && cleanProductTitle(preview.title, brand, preview.publisher)) ||
    titleFromSlug(url) ||
    `${brand} Item`;
  // For Uniqlo, the photo of the exact colour beats the page's default share photo.
  const exact = uniqlo?.colorCode ? await findUniqloPhoto(uniqlo) : null;
  const imageUrl =
    exact?.url ?? (uniqlo?.colorCode ? uniqloImageUrl(uniqlo) : preview?.imageUrl || (uniqlo ? uniqloImageUrl(uniqlo) : undefined));
  const guessed = guessCategoryAndSub(title.replace(/^kids\s+/i, ''));
  const imageDataUrl =
    exact?.dataUrl ?? (imageUrl && !uniqlo?.colorCode ? await fetchImageAsDataUrl(imageUrl) : null);
  const photoMiss: PhotoMiss | undefined = imageDataUrl
    ? undefined
    : blocked
      ? 'blocked'
      : linkPreviewLimitReached()
        ? 'limit'
        : 'notFound';

  return {
    product: {
      id: `url_${Date.now()}`,
      title,
      brand,
      productUrl: url.toString(),
      imageUrl,
      category: guessed.category,
      subcategory: guessed.subcategory,
      colors: extractColorsFromText(title),
      source: hostOf(url),
      productCode: uniqlo?.productCode,
      colorCode: uniqlo?.colorCode,
    },
    imageDataUrl,
    photoMiss,
  };
}
