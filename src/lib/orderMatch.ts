import type { WardrobeItem } from '../types';

export interface PieceKey {
  name?: string;
  productCode?: string;
  colorCode?: string;
  size?: string;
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
 * product ID on both, falls back to the same name, size and colour code.
 */
export function isSamePiece(a: PieceKey, b: PieceKey): boolean {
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
