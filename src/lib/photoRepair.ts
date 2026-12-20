// Fixes for photos already in the closet: trimming the white strips left around photos
// cropped from order screenshots, and swapping small screenshot photos for the store's own
// sharp photo: Uniqlo's found from the Product ID and Color Code, Abercrombie's from the
// photo id saved on the piece, American Eagle's from the id its order PDF linked.
import type { WardrobeItem } from '../types';
import { anfPhotoUrl, isAbercrombie, isAnfImageId } from './anfPhotos';
import { AE_RATIO, aePhotoUrl, isAeImageId, isAmericanEagle } from './aePhotos';
import { dataUrlToProcessedImages, loadImageElement, photoTrimBox } from './vision';
import {
  fetchImageAsDataUrl,
  fetchLinkPreview,
  proxiedImageUrl,
  linkPreviewLimitReached,
  isUniqlo,
  findUniqloPhoto,
  uniqloProductUrl,
} from './linkImport';

/** Photos narrower than this look soft on a phone's sharp screen. */
export const SMALL_PHOTO_PX = 700;

/** Uniqlo's photos are all 3:4 (width / height); Abercrombie's are 4:5; American Eagle's 0.78. */
const UNIQLO_RATIO = 3 / 4;
const ANF_RATIO = 4 / 5;

/** The shape of the store's photos for this piece's brand. */
export function storeRatio(item: WardrobeItem): number {
  if (isAmericanEagle(item.brand)) return AE_RATIO;
  return isAbercrombie(item.brand) ? ANF_RATIO : UNIQLO_RATIO;
}

/** True when a photo has the store photo's shape (3:4 unless given), give or take a pixel or two. */
export function isStoreShaped(width: number, height: number, ratio = UNIQLO_RATIO): boolean {
  return width > 0 && height > 0 && Math.abs(width / height - ratio) <= 0.012;
}

const CHECKED_KEY = 'stylerbox_photo_checked_v3';
const DROP_KEY = 'stylerbox_store_photo_originals_dropped_v1';

/** "id@updatedAt" of photos already checked for borders, so each version is checked once. */
function checkedKey(item: WardrobeItem): string {
  return `${item.id}@${item.updatedAt}`;
}

function loadChecked(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(CHECKED_KEY) || '[]') as string[]);
  } catch {
    return new Set();
  }
}

/**
 * Trims borders off any photo not checked yet: new imports, pieces synced from another
 * device, and (once, after an update to the trimming) everything. Saves each piece it fixes
 * and returns how many that was.
 */
export async function tidyNewPhotos(
  items: WardrobeItem[],
  save: (item: WardrobeItem) => Promise<void>
): Promise<number> {
  const checked = loadChecked();
  const keep = new Set<string>();
  let fixed = 0;
  for (const item of items) {
    const key = checkedKey(item);
    if (checked.has(key)) {
      keep.add(key);
      continue;
    }
    const trimmed = await trimItemPhoto(item).catch(() => null);
    if (trimmed) {
      await save(trimmed);
      fixed++;
      keep.add(checkedKey(trimmed));
    } else {
      keep.add(key);
    }
  }
  try {
    // Only current pieces are remembered, so the list never grows past the closet.
    localStorage.setItem(CHECKED_KEY, JSON.stringify([...keep]));
  } catch {
    // Private mode: photos are just checked again next time.
  }
  return fixed;
}

function isStoredPhoto(url: string | undefined): url is string {
  return !!url && url.startsWith('data:image/') && !url.startsWith('data:image/svg');
}

/** The piece with plain borders trimmed off its photo, or null when there were none. */
export async function trimItemPhoto(item: WardrobeItem): Promise<WardrobeItem | null> {
  if (!isStoredPhoto(item.imageDataUrl)) return null;
  const img = await loadImageElement(item.imageDataUrl);
  // A whole store photo has no page border to trim. Older trims cut into the light backdrop
  // of these and shaved strips off the garment, so leave them alone.
  if (canFetchStorePhoto(item) && isStoreShaped(img.naturalWidth, img.naturalHeight, storeRatio(item))) return null;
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

/** True when the store's own photo can be found from the piece's codes or saved photo id. */
export function canFetchStorePhoto(item: WardrobeItem): boolean {
  if (isAbercrombie(item.brand)) return isAnfImageId(item.storeImageId);
  if (isAmericanEagle(item.brand)) return isAeImageId(item.storeImageId);
  return isUniqlo(item.brand) && /^\d{6}$/.test(item.productCode?.trim() ?? '');
}

/**
 * Downloads Uniqlo's photo for a product: the exact colour first, then whatever photo the
 * product page shows (read through the free link-preview helper), then the shared photo.
 */
export async function findStorePhoto(productCode: string, colorCode?: string): Promise<string | null> {
  const color = colorCode?.trim().match(/\d{1,3}/)?.[0]?.slice(-2);
  if (color) {
    const exact = await findUniqloPhoto({ productCode, colorCode: color });
    if (exact) return exact.dataUrl;
  }
  const preview = await fetchLinkPreview(uniqloProductUrl(productCode, color));
  // Only trust the page's photo when it's this product's own (a missing product's page
  // shows a generic picture).
  if (preview?.imageUrl && preview.imageUrl.includes(`/imagesgoods/${productCode}/`)) {
    const shown = await fetchImageAsDataUrl(preview.imageUrl);
    if (shown) return shown;
  }
  return (await findUniqloPhoto({ productCode }))?.dataUrl ?? null;
}

export interface StorePhotoResult {
  updated: WardrobeItem[];
  missing: WardrobeItem[];
  /** Not tried because the free lookup's daily limit ran out; try again tomorrow. */
  later: WardrobeItem[];
}

// v2: misses from before the shared Western photo was tried get another go.
const MISSED_KEY = 'stylerbox_store_photo_missed_v2';

/** The codes a lookup was tried with, so a miss is only retried once the codes change. */
function missKey(item: WardrobeItem): string {
  return `${item.id}|${item.productCode?.trim() ?? ''}|${item.colorCode?.trim() ?? ''}`;
}

function loadMissed(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(MISSED_KEY) || '[]') as string[]);
  } catch {
    return new Set();
  }
}

function saveMissed(missed: Set<string>): void {
  try {
    localStorage.setItem(MISSED_KEY, JSON.stringify([...missed].slice(-500)));
  } catch {
    // Private mode: misses are just retried next time.
  }
}

/** True when the store photo was already looked for with these exact codes and not found. */
export function storePhotoMissed(item: WardrobeItem): boolean {
  return loadMissed().has(missKey(item));
}

/** Swaps several pieces' photos, a few at a time, reporting progress as it goes. */
export async function fetchStorePhotos(
  items: WardrobeItem[],
  save: (item: WardrobeItem) => Promise<void>,
  onProgress?: (done: number, total: number) => void
): Promise<StorePhotoResult> {
  const updated: WardrobeItem[] = [];
  const missing: WardrobeItem[] = [];
  const later: WardrobeItem[] = [];
  const missed = loadMissed();
  const queue = [...items];
  let done = 0;
  onProgress?.(0, items.length);
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const next = await fetchStorePhoto(item).catch(() => null);
      if (next) {
        await save(next);
        updated.push(next);
        missed.delete(missKey(item));
      } else if (linkPreviewLimitReached()) {
        // The page lookup was skipped, so this isn't a real miss: leave it for tomorrow.
        later.push(item);
      } else {
        missing.push(item);
        missed.add(missKey(item));
      }
      onProgress?.(++done, items.length);
    }
  };
  await Promise.all(Array.from({ length: 3 }, worker));
  saveMissed(missed);
  return { updated, missing, later };
}

/**
 * Pieces whose photo should be swapped for the store's: small ones (usually cut from
 * an order screenshot), and ones that aren't the store photo's shape any more because a
 * strip was cut off them.
 */
export async function findSmallStorePhotos(items: WardrobeItem[]): Promise<WardrobeItem[]> {
  const out: WardrobeItem[] = [];
  for (const item of items) {
    if (!canFetchStorePhoto(item) || !isStoredPhoto(item.imageDataUrl) || storePhotoMissed(item)) continue;
    try {
      const img = await loadImageElement(item.imageDataUrl);
      const small = Math.max(img.naturalWidth, img.naturalHeight) < SMALL_PHOTO_PX;
      if (small || !isStoreShaped(img.naturalWidth, img.naturalHeight, storeRatio(item))) out.push(item);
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
  const photo = isAbercrombie(item.brand)
    ? // Abercrombie's server doesn't allow other sites, so go straight through the free proxy.
      await fetchImageAsDataUrl(proxiedImageUrl(anfPhotoUrl(item.storeImageId!)))
    : isAmericanEagle(item.brand)
      ? await fetchImageAsDataUrl(aePhotoUrl(item.storeImageId!))
      : await findStorePhoto(item.productCode!.trim(), item.colorCode);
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
