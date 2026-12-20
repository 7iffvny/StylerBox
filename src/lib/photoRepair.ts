// Fixes for photos already in the closet: trimming the white strips left around photos
// cropped from order screenshots, and swapping small screenshot photos of Uniqlo pieces for
// the store's own sharp photo, found from the Product ID and Color Code.
import type { WardrobeItem } from '../types';
import { dataUrlToProcessedImages, loadImageElement, photoTrimBox } from './vision';
import { fetchImageAsDataUrl, isUniqlo, uniqloImageUrl } from './linkImport';

/** Photos narrower than this look soft on a phone's sharp screen. */
export const SMALL_PHOTO_PX = 700;

const FIX_KEY = 'stylerbox_photo_fix_v1';
const DROP_KEY = 'stylerbox_store_photo_originals_dropped_v1';

export function photoFixDone(): boolean {
  try {
    return localStorage.getItem(FIX_KEY) === '1';
  } catch {
    return true;
  }
}

export function markPhotoFixDone(): void {
  try {
    localStorage.setItem(FIX_KEY, '1');
  } catch {
    // Private mode: it just runs again next time, which is harmless.
  }
}

function isStoredPhoto(url: string | undefined): url is string {
  return !!url && url.startsWith('data:image/') && !url.startsWith('data:image/svg');
}

/** The piece with plain borders trimmed off its photo, or null when there were none. */
export async function trimItemPhoto(item: WardrobeItem): Promise<WardrobeItem | null> {
  if (!isStoredPhoto(item.imageDataUrl)) return null;
  const img = await loadImageElement(item.imageDataUrl);
  if (!photoTrimBox(img)) return null;
  const next = await dataUrlToProcessedImages(item.imageDataUrl);
  return {
    ...item,
    imageDataUrl: next.imageDataUrl,
    thumbnailDataUrl: next.thumbnailDataUrl,
    fingerprint: next.fingerprint,
    updatedAt: new Date().toISOString(),
  };
}

/** True when the store's own photo can be found from the piece's codes. */
export function canFetchStorePhoto(item: WardrobeItem): boolean {
  return isUniqlo(item.brand) && /^\d{6}$/.test(item.productCode?.trim() ?? '');
}

/** Uniqlo pieces whose photo is small (usually cut from an order screenshot). */
export async function findSmallStorePhotos(items: WardrobeItem[]): Promise<WardrobeItem[]> {
  const out: WardrobeItem[] = [];
  for (const item of items) {
    if (!canFetchStorePhoto(item) || !isStoredPhoto(item.imageDataUrl)) continue;
    try {
      const img = await loadImageElement(item.imageDataUrl);
      if (Math.max(img.naturalWidth, img.naturalHeight) < SMALL_PHOTO_PX) out.push(item);
    } catch {
      // A photo that won't load can't be judged; leave it.
    }
  }
  return out;
}

/**
 * The piece with the store's own photo, replacing the old one outright (nothing is kept, to
 * save space on the device and in cloud sync). Null when the store photo can't be found.
 */
export async function fetchStorePhoto(item: WardrobeItem): Promise<WardrobeItem | null> {
  if (!canFetchStorePhoto(item)) return null;
  const productCode = item.productCode!.trim();
  const colorCode = item.colorCode?.trim().match(/^\d{1,2}/)?.[0];
  const photo =
    (colorCode ? await fetchImageAsDataUrl(uniqloImageUrl({ productCode, colorCode })) : null) ??
    (await fetchImageAsDataUrl(uniqloImageUrl({ productCode })));
  if (!photo) return null;
  const next = await dataUrlToProcessedImages(photo);
  return {
    ...item,
    imageDataUrl: next.imageDataUrl,
    thumbnailDataUrl: next.thumbnailDataUrl,
    fingerprint: next.fingerprint,
    originalImageDataUrl: undefined,
    updatedAt: new Date().toISOString(),
  };
}

export function storeOriginalsDropped(): boolean {
  try {
    return localStorage.getItem(DROP_KEY) === '1';
  } catch {
    return true;
  }
}

export function markStoreOriginalsDropped(): void {
  try {
    localStorage.setItem(DROP_KEY, '1');
  } catch {
    // Private mode: it just checks again next time.
  }
}

/**
 * For a piece that was swapped to the store photo while old photos were still being kept:
 * the piece without that old photo, or null when it has none to drop. A swap is told apart
 * from a background clean by a small kept photo next to a big store-sized one.
 */
export async function dropSwappedOriginal(item: WardrobeItem): Promise<WardrobeItem | null> {
  if (!canFetchStorePhoto(item) || !isStoredPhoto(item.originalImageDataUrl)) return null;
  try {
    const [kept, current] = await Promise.all([
      loadImageElement(item.originalImageDataUrl),
      loadImageElement(item.imageDataUrl),
    ]);
    const keptSize = Math.max(kept.naturalWidth, kept.naturalHeight);
    const currentSize = Math.max(current.naturalWidth, current.naturalHeight);
    if (keptSize >= SMALL_PHOTO_PX || currentSize < SMALL_PHOTO_PX) return null;
  } catch {
    return null;
  }
  return { ...item, originalImageDataUrl: undefined, updatedAt: new Date().toISOString() };
}
