// Spots an order screenshot uploaded as a piece's photo (Add to wardrobe), so the piece is
// read out of it instead of the whole screenshot, address and all, becoming its photo.
import { readOrderScreenshot, type ReadOrderResult } from './orderOcr';
import { blobToDataUrl, loadImageElement } from './vision';

/** An order found in an uploaded picture, with what was read, so it isn't read twice. */
export interface SpottedOrder {
  file: Blob;
  read: ReadOrderResult;
}

/**
 * Whether a picture could be a screenshot, and so is worth reading: a phone's screen is far
 * taller than any camera photo (16:9 at most), and phones and computers save screenshots as PNG.
 */
export function maybeScreenshot(type: string, width: number, height: number): boolean {
  return type === 'image/png' || height / Math.max(1, width) >= 1.9;
}

const ORDER_WORDS = [
  /\border\s*(?:number|no\b|#|:|summary|date|status|details|total|confirmation)/i,
  /\bpurchase\s+date\b|\bordered\s+on\b/i,
  /\bsub\s*total\b/i,
  /\b(?:shipping|ship|deliver(?:ed|y)?)\s+(?:to|address|method)\b|\btracking\s+number\b/i,
  /\b(?:qty|quantity)\b/i,
  /\bpayment\s+method\b|\bbilling\b/i,
];

/** Whether what was read is an order: pieces were found, or it has an order's words. */
export function isOrder(read: Pick<ReadOrderResult, 'items' | 'text'>): boolean {
  return read.items.length > 0 || ORDER_WORDS.filter((re) => re.test(read.text)).length >= 3;
}

/** The order in an uploaded picture, or null when it's a plain photo or couldn't be read. */
export async function spotOrder(file: Blob, onReading?: () => void): Promise<SpottedOrder | null> {
  try {
    const dataUrl = await blobToDataUrl(file);
    const img = await loadImageElement(dataUrl);
    if (!maybeScreenshot(file.type, img.naturalWidth, img.naturalHeight)) return null;
    onReading?.();
    const read = await readOrderScreenshot(dataUrl);
    return isOrder(read) ? { file, read } : null;
  } catch (err) {
    // No reader (offline the first time): it stays a plain photo, as before.
    console.warn('Could not check the picture for an order', err);
    return null;
  }
}

/**
 * The photo in an order for a piece that already has a name: the piece of that name, or the
 * only piece there is. Null when it isn't clear which.
 */
export function photoFromOrder(read: Pick<ReadOrderResult, 'items'>, name: string): string | null {
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const named = read.items.filter((i) => key(i.name) === key(name));
  const pick = named.length === 1 ? named[0] : read.items.length === 1 ? read.items[0] : null;
  return pick?.screenshotPhoto ?? null;
}
