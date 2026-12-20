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
