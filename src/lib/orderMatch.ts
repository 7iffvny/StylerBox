import type { WardrobeItem } from '../types';

export interface PieceKey {
  name?: string;
  productCode?: string;
  colorCode?: string;
  size?: string;
  /** The store's SKU, which names one colour in one size. */
  sku?: string;
}

/** "E482942-000" and "482942" are the same Uniqlo product; "069" and "69" the same colour. */
function normCode(s: string | undefined): string {
  return (s ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/^E(?=\d{6}(?:-|$))/, '')
    .replace(/-0+$/, '');
}

function normColor(s: string | undefined): string {
  const c = normCode(s);
  return /^\d+$/.test(c) ? String(Number(c)) : c;
}

function normText(s: string | undefined): string {
  return (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Same piece when the product ID matches and the colour codes don't disagree. Without a
 * product ID on both, falls back to the same name, size and colour code. Two different SKUs
 * are never the same piece: a SKU names one colour in one size.
 */
export function isSamePiece(a: PieceKey, b: PieceKey): boolean {
  const skuA = normCode(a.sku);
  const skuB = normCode(b.sku);
  if (skuA && skuB && skuA !== skuB) return false;
  const codeA = normCode(a.productCode);
  const codeB = normCode(b.productCode);
  const colorA = normColor(a.colorCode);
  const colorB = normColor(b.colorCode);
  const colorsAgree = !colorA || !colorB || colorA === colorB;
  if (codeA && codeB) return codeA === codeB && colorsAgree;
  const nameA = normText(a.name);
  return (
    Boolean(nameA) &&
    nameA === normText(b.name) &&
    normText(a.size) === normText(b.size) &&
    colorsAgree
  );
}

/** A piece already in the wardrobe that matches, so an order imported twice isn't added again. */
export function findOwnedMatch(items: WardrobeItem[], piece: PieceKey): WardrobeItem | undefined {
  return items.find((item) => isSamePiece(item, piece));
}

export interface DuplicateInfo {
  /** The wardrobe piece it matches. */
  owned?: WardrobeItem;
  /** Index of an earlier piece in the same import that it repeats. */
  repeatOf?: number;
}

/** For each imported piece: whether it's already owned, or repeats an earlier piece in the same import. */
export function findDuplicates(items: WardrobeItem[], pieces: PieceKey[]): DuplicateInfo[] {
  return pieces.map((piece, i) => {
    const owned = findOwnedMatch(items, piece);
    if (owned) return { owned };
    const repeatOf = pieces.slice(0, i).findIndex((earlier) => isSamePiece(earlier, piece));
    return repeatOf >= 0 ? { repeatOf } : {};
  });
}

export interface OverlapKey extends PieceKey {
  price?: number | string;
}

function normPrice(p: number | string | undefined): string {
  if (p === undefined || p === '') return '';
  const n = Number(String(p).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n.toFixed(2) : '';
}

/**
 * The same order line seen in two overlapping screenshots: same Product ID and colour code,
 * or, without an ID, the same name and price (and size, when both show one).
 */
export function isSameOrderLine(a: OverlapKey, b: OverlapKey): boolean {
  const codeA = normCode(a.productCode);
  const codeB = normCode(b.productCode);
  if (codeA && codeB) return codeA === codeB && normColor(a.colorCode) === normColor(b.colorCode);
  const nameA = normText(a.name);
  if (!nameA || nameA !== normText(b.name)) return false;
  if (normPrice(a.price) !== normPrice(b.price)) return false;
  const sizeA = normText(a.size);
  const sizeB = normText(b.size);
  return !sizeA || !sizeB || sizeA === sizeB;
}

/**
 * Adds one screenshot's pieces to those from earlier screenshots of the same order, leaving
 * out pieces the earlier ones already show (where screenshots overlap). Repeats within the
 * one screenshot are kept, since an order can list the same piece twice.
 */
export function mergeScreenshotPieces<T extends OverlapKey>(earlier: OverlapKey[], incoming: T[]): { added: T[]; overlapping: number } {
  const added = incoming.filter((piece) => !earlier.some((seen) => isSameOrderLine(seen, piece)));
  return { added, overlapping: incoming.length - added.length };
}

/** Details an order screenshot can fill in on a piece that's already in the wardrobe. */
const FILLABLE: Array<{ key: keyof WardrobeItem; label: string }> = [
  { key: 'brand', label: 'Store' },
  { key: 'size', label: 'Size' },
  { key: 'price', label: 'Price' },
  { key: 'purchasedAt', label: 'Bought on' },
  { key: 'productCode', label: 'Product ID' },
  { key: 'colorCode', label: 'Color Code' },
  { key: 'sku', label: 'SKU' },
  { key: 'purchaseUrl', label: 'Product link' },
  { key: 'storeImageId', label: 'Store photo' },
];

/** A placeholder colour swatch rather than a real photo. */
export function isSwatchPhoto(url: string | undefined): boolean {
  return !url || url.startsWith('data:image/svg+xml');
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && !value.trim());
}

/**
 * What an imported piece would add to the one already owned: only fields the owned piece
 * leaves blank, plus the photo when the owned one is just a colour swatch. Nothing already
 * filled in is changed.
 */
export function missingDetails(
  owned: WardrobeItem,
  found: Partial<WardrobeItem> & { hasPhoto?: boolean }
): string[] {
  const labels = FILLABLE.filter(({ key }) => isBlank(owned[key]) && !isBlank(found[key])).map((f) => f.label);
  const photo = found.hasPhoto ?? !isSwatchPhoto(found.imageDataUrl);
  if (isSwatchPhoto(owned.imageDataUrl) && photo) labels.push('Photo');
  return labels;
}

/** The owned piece with its blanks filled from the imported one. */
export function fillMissingDetails(owned: WardrobeItem, found: WardrobeItem, now = new Date().toISOString()): WardrobeItem {
  const next: WardrobeItem = { ...owned };
  const target = next as unknown as Record<string, unknown>;
  for (const { key } of FILLABLE) {
    if (isBlank(owned[key]) && !isBlank(found[key])) target[key] = found[key];
  }
  if (isSwatchPhoto(owned.imageDataUrl) && !isSwatchPhoto(found.imageDataUrl)) {
    next.imageDataUrl = found.imageDataUrl;
    next.thumbnailDataUrl = found.thumbnailDataUrl;
    next.fingerprint = found.fingerprint;
  }
  next.updatedAt = now;
  return next;
}
