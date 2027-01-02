// Fixes for photos already in the closet: trimming the white strips left around photos
// cropped from order screenshots, making every photo exactly 3:4, and swapping small screenshot photos for the store's own
// sharp photo, found by the store list in stores.ts from the piece's codes or product link.
import type { SaveChange, WardrobeItem } from '../types';
import { dataUrlToProcessedImages, loadImageElement, photoTrimBox } from './vision';
import { linkPreviewLimitReached } from './linkImport';
import { isFrameShaped, padBandsToRepaint } from './photoFit';
import { closetProblems } from './closetCheck';
import { DEFAULT_RATIO, canFindStorePhoto, findStorePhoto, storeFor, storeForLink, storePhotoPlan } from './stores';

/** Photos narrower than this look soft on a phone's sharp screen. */
const SMALL_PHOTO_PX = 700;
/**
 * A camera photo is saved 1400 px tall, and store photos are 1250 or more. One under this that nobody picked by hand was cut from
 * an order page: a phone screenshot is so wide that a blurry thumbnail comes out 1000 px tall,
 * so its size alone doesn't make it sharp.
 */
const ORDER_CROP_PX = 1250;

/** The shape of the store's photos for this piece (3:4 when its store isn't known). */
function storeRatio(item: WardrobeItem): number {
  return (storeFor(item.brand) ?? storeForLink(item.purchaseUrl))?.ratio ?? DEFAULT_RATIO;
}

/**
 * True when the piece's photo is the store's own: marked so when it was swapped in, or (for
 * photos swapped in before that) still in the store photo's own shape.
 */
export function isStorePhoto(item: WardrobeItem, img: { naturalWidth: number; naturalHeight: number }): boolean {
  if (item.photoSource === 'store') return true;
  return canFetchStorePhoto(item) && isStoreShaped(img.naturalWidth, img.naturalHeight, storeRatio(item));
}

/** True when a photo has the store photo's shape (3:4 unless given), give or take a pixel or two. */
export function isStoreShaped(width: number, height: number, ratio = DEFAULT_RATIO): boolean {
  return width > 0 && height > 0 && Math.abs(width / height - ratio) <= 0.012;
}

// v4: every photo is also made exactly 3:4 (see frameFor), so each piece's photo is checked once more.
// v5: the side bands v4 padded some photos with are repainted in the photo's own backdrop.
const CHECKED_KEY = 'stylerbox_photo_checked_v5';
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
  save: SaveChange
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
    const trimmed = await tidyItemPhoto(item).catch(() => null);
    if (trimmed) {
      await save(trimmed, item);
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

/**
 * The piece with its photo tidied: plain borders trimmed off, and made exactly 3:4 so every
 * screen shows it the same way. Null when it was already right.
 */
async function tidyItemPhoto(item: WardrobeItem): Promise<WardrobeItem | null> {
  const repainted = await repaintPadBands(item);
  if (repainted) return repainted;
  const trimmed = await trimItemPhoto(item);
  if (trimmed) return trimmed;
  if (!isStoredPhoto(item.imageDataUrl)) return null;
  const img = await loadImageElement(item.imageDataUrl);
  if (isFrameShaped(img.naturalWidth, img.naturalHeight)) return null;
  // Not trimmed again: borders were already looked at above, and store photos are left whole.
  const next = await dataUrlToProcessedImages(item.imageDataUrl, { trim: false });
  return {
    ...item,
    imageDataUrl: next.imageDataUrl,
    thumbnailDataUrl: next.thumbnailDataUrl,
    fingerprint: next.fingerprint,
    updatedAt: new Date().toISOString(),
  };
}

/** The piece with plain borders trimmed off its photo (and made 3:4), or null when there were none. */
/**
 * Repaints the flat bands an older framing padded a 3:4 photo with, where they don't match
 * the photo's backdrop (see padBandsToRepaint). Only the bands change. Null when there are none.
 */
async function repaintPadBands(item: WardrobeItem): Promise<WardrobeItem | null> {
  if (!isStoredPhoto(item.imageDataUrl)) return null;
  const img = await loadImageElement(item.imageDataUrl);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h || !isFrameShaped(w, h)) return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  const plan = padBandsToRepaint(ctx.getImageData(0, 0, w, h).data, w, h);
  if (!plan) return null;
  plan.colors.forEach((color, k) => {
    if (!color) return;
    // Two more pixels: the column where the old band met the photo is a blend of both.
    const d = plan.depth[k] + 2;
    ctx.fillStyle = color;
    if (plan.axis === 'x') ctx.fillRect(k === 0 ? 0 : w - d, 0, d, h);
    else ctx.fillRect(0, k === 0 ? 0 : h - d, w, d);
  });
  const next = await dataUrlToProcessedImages(canvas.toDataURL('image/jpeg', 0.92), { trim: false });
  return {
    ...item,
    imageDataUrl: next.imageDataUrl,
    thumbnailDataUrl: next.thumbnailDataUrl,
    fingerprint: next.fingerprint,
    updatedAt: new Date().toISOString(),
  };
}

export async function trimItemPhoto(item: WardrobeItem): Promise<WardrobeItem | null> {
  if (!isStoredPhoto(item.imageDataUrl)) return null;
  const img = await loadImageElement(item.imageDataUrl);
  // A whole store photo has no page border to trim. Older trims cut into the light backdrop
  // of these and shaved strips off the garment, so leave them alone.
  if (isStorePhoto(item, img)) return null;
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

/** True when the store's own photo can be found from the piece's codes, photo id or product link. */
export function canFetchStorePhoto(item: WardrobeItem): boolean {
  return canFindStorePhoto(item);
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
  const base = `${item.id}|${item.productCode?.trim() ?? ''}|${item.colorCode?.trim() ?? ''}`;
  // Pieces with a photo id or product link are keyed on those too, so a new one gets a new try.
  const extra = [item.storeImageId?.trim(), item.purchaseUrl?.trim()].filter(Boolean).join('|');
  return extra ? `${base}|${extra}` : base;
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
function storePhotoMissed(item: WardrobeItem): boolean {
  return loadMissed().has(missKey(item));
}

/** Swaps several pieces' photos, a few at a time, reporting progress as it goes. */
export async function fetchStorePhotos(
  items: WardrobeItem[],
  save: SaveChange,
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
        await save(next, item);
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
    if (!canFetchStorePhoto(item) || !isStoredPhoto(item.imageDataUrl)) continue;
    // A photo listed for this exact piece is worth asking for even after an earlier miss.
    if (storePhotoMissed(item) && !storePhotoPlan(item)?.known) continue;
    try {
      const img = await loadImageElement(item.imageDataUrl);
      // Every photo is saved 3:4 now, whatever the store's own shape, so shape can't tell a
      // store photo from a crop: a piece is offered one only while it has a small photo and
      // isn't marked as having the store's already.
      const size = Math.max(img.naturalWidth, img.naturalHeight);
      const handMade = item.photoSource === 'own' || Boolean(item.originalImageDataUrl);
      if (item.photoSource !== 'store' && size < (handMade ? SMALL_PHOTO_PX : ORDER_CROP_PX)) out.push(item);
    } catch {
      // A photo that won't load can't be judged; leave it.
    }
  }
  return out;
}

/**
 * Swaps small photos for the store's own without being asked, as pieces are added or given a
 * code. Only a photo of the exact piece and colour counts here; one that may be another colour
 * waits for the "Get sharp photos" button. `tried` holds what was looked at since the app
 * opened, so each piece is judged once until it changes. A photo that plainly shows another
 * colour than the piece's (and that she didn't pick or say looks right) is swapped the same way,
 * whatever its size, as long as the store's own doesn't clash too. Returns how many were swapped.
 */
export async function swapInStorePhotos(items: WardrobeItem[], save: SaveChange, tried: Set<string>): Promise<number> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;
  const key = (i: WardrobeItem) => `${i.id}@${i.updatedAt}`;
  const fresh = items.filter((i) => !tried.has(key(i)));
  for (const i of fresh) tried.add(key(i));
  let swapped = 0;
  const wrongColor = fresh.filter(hasWrongColorPhoto);
  for (const item of new Set([...wrongColor, ...(await findSmallStorePhotos(fresh))])) {
    const next = await fetchStorePhoto(item, { thorough: false }).catch(() => null);
    if (!next || (wrongColor.includes(item) && hasColorClash(next))) continue;
    await save(next, item);
    swapped++;
  }
  return swapped;
}

const hasColorClash = (item: WardrobeItem) => closetProblems(item).some((p) => p.field === 'color');

/** A photo nobody picked by hand that shows another colour than the piece's, with a store photo to ask for. */
function hasWrongColorPhoto(item: WardrobeItem): boolean {
  if (item.photoSource || item.originalImageDataUrl || !isStoredPhoto(item.imageDataUrl)) return false;
  return canFetchStorePhoto(item) && hasColorClash(item);
}

const REFIT_KEY = 'stylerbox_cutouts_refit_v1';

/**
 * Once: gets the store photo again for cut-outs swapped in while tall ones (a tank) were cut off
 * at the top and bottom. Tried again next time if any couldn't be downloaded.
 */
export async function refitCutouts(items: WardrobeItem[], save: SaveChange): Promise<number> {
  try {
    if (localStorage.getItem(REFIT_KEY) === '1' || navigator.onLine === false) return 0;
  } catch {
    return 0;
  }
  let fixed = 0;
  let failed = false;
  for (const item of items) {
    if (item.photoSource !== 'store' || !storeFor(item.brand)?.cutoutPhotos) continue;
    const next = await fetchStorePhoto(item, { thorough: false }).catch(() => null);
    if (!next) {
      failed = true;
      continue;
    }
    await save(next, item);
    fixed++;
  }
  if (!failed) localStorage.setItem(REFIT_KEY, '1');
  return fixed;
}

/**
 * The piece with the store's own photo, replacing the old one outright (nothing is kept, to
 * save space on the device and in cloud sync). Null when the store photo can't be found.
 */
export async function fetchStorePhoto(item: WardrobeItem, { thorough = true } = {}): Promise<WardrobeItem | null> {
  if (!canFetchStorePhoto(item)) return null;
  const photo = await findStorePhoto(item, { thorough });
  if (!photo) return null;
  // A store photo is whole: trimming cut into its light backdrop and shaved the garment.
  const next = await dataUrlToProcessedImages(photo, { trim: false });
  return {
    ...item,
    imageDataUrl: next.imageDataUrl,
    thumbnailDataUrl: next.thumbnailDataUrl,
    fingerprint: next.fingerprint,
    photoSource: 'store',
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
