// The import's own check of what it read, before Tiffany sees it. Every piece is looked at
// beside its own text and its photo, whatever the store: a name holding page text (a date, a
// size, a price, a web address, order status), a category its name contradicts, a colour its
// photo contradicts, or a size or price the order shows but that wasn't read. A piece that
// fails is re-read by AI when a key is set (orderCheck's checks then decide whether to take the
// answer), and whatever still fails is marked for her on the import screen.
import type { Category } from '../types';
import { guessCategoryAndSub } from './catalogSearch';
import { NAMED_COLORS } from './constants';
import { isStatusLine } from './orderParse';

export type CheckField = 'name' | 'category' | 'color' | 'size' | 'price';

export interface Problem {
  field: CheckField;
  /** Says what looks wrong, in a few plain words, for the import screen. */
  message: string;
}

export interface PieceToCheck {
  name: string;
  category: Category;
  subcategory: string;
  colorName?: string;
  colors: string[];
  size?: string;
  price?: number | string;
}

export interface CheckContext {
  /** The piece's own lines from the order, when known. */
  text?: string;
  /** The main colours of the piece's photo, most first, with how much of it each covers (0..1). */
  photoColors?: Array<{ hex: string; weight: number }>;
}

const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
const NAME_DATE = new RegExp(`\\b${MONTH}\\s+\\d{1,2}\\b|\\b\\d{1,2}\\/\\d{1,2}\\/\\d{2,4}\\b|\\b\\d{1,2}:\\d{2}\\b`, 'i');
const NAME_MONEY = /[$£€]\s?\d|\b\d{1,4}\.\d{2}\b/;
const NAME_DETAILS = /\b(?:size|qty|quantity|style|colou?r|sku|item\s*(?:no|#|number))\s*[:#]|\bsize\s*[a-z]{0,2}\d|\bsize\s+(?:xxs|xs|s|m|l|xl|xxl)\b/i;
const NAME_WEB = /\b[a-z0-9-]+\.(?:com|net|org|co|shop|store|us|uk|ca)\b|https?:\/\/|www\./i;
const NAME_STATUS = /\b(?:arriv(?:es|ed|ing)|delivered|shipment|shipped|returned|refunded|cancell?ed|track(?:ing)?|order(?:ed)?|in transit)\b/i;
// Not "|": Uniqlo's own names have one ("Open Collar Shirt | Short Sleeve").
const NAME_JUNK = /[=~_{}[\]<>@#*^\\]|\|\s*\|/;
/** A stand-in name, given when the real one wasn't read: "Item 0123-5570". */
const STAND_IN = /^item\s+[\w-]+$/i;

/** What looks wrong with a name. */
export function nameProblems(name: string): string[] {
  const n = name.trim();
  if ((n.match(/[a-z]/gi) ?? []).length < 3) return ['No name was read'];
  if (STAND_IN.test(n)) return ["The piece's real name wasn't read"];
  const out: string[] = [];
  if (NAME_WEB.test(n)) out.push('Has a web address in it');
  if (NAME_DATE.test(n)) out.push('Has a date or time in it');
  if (NAME_MONEY.test(n)) out.push('Has a price in it');
  if (NAME_DETAILS.test(n)) out.push('Has order details (size, colour, style) in it');
  if (NAME_STATUS.test(n) || isStatusLine(n)) out.push('Has order status words in it');
  if (NAME_JUNK.test(n)) out.push('Has stray marks from the page in it');
  const words = n.split(/\s+/);
  if (words.length > 12) out.push('Looks like more than one line joined');
  else if (repeats(words)) out.push('Repeats itself');
  return out;
}

/** True when two words in a row come again later: "Club T-Shirt Nike Club T-Shirt". */
function repeats(words: string[]): boolean {
  const pairs = words.slice(1).map((w, i) => `${words[i]} ${w}`.toLowerCase());
  return pairs.some((p, i) => pairs.indexOf(p, i + 2) >= 0);
}

/** The category a name clearly says, or null when it names no garment. */
export function categoryFromName(name: string): { category: Category; subcategory: string } | null {
  const guess = guessCategoryAndSub(name);
  // The guess falls back to a tee when no word matches.
  const fallback = guess.category === 'tops' && guess.subcategory === 'T-Shirt' && !/\b(?:tee|t-?shirt)\b/i.test(name);
  return fallback ? null : guess;
}

function rgbOf(hex: string): [number, number, number] {
  const v = parseInt(hex.replace('#', ''), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** Lightness 0..100, how colourful 0..1, and hue 0..360. */
function tone(hex: string): { light: number; chroma: number; hue: number } {
  const [r, g, b] = rgbOf(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let hue = 0;
  if (d) {
    if (max === r) hue = ((g - b) / d) % 6;
    else if (max === g) hue = (b - r) / d + 2;
    else hue = (r - g) / d + 4;
    hue = (hue * 60 + 360) % 360;
  }
  return { light: ((0.299 * r + 0.587 * g + 0.114 * b) / 255) * 100, chroma: d / 255, hue };
}

/**
 * The photo's colour when it plainly contradicts the piece's, else null. A photo's palette is
 * unsure of dark and muted clothes (dark brown reads black, dark gray reads navy) and always
 * holds some backdrop, so only strong evidence counts: the photo's main colour is vivid and a
 * different hue (a blue tank read as White), or one is plainly light and the other dark.
 */
export function photoClash(color: string, photo: Array<{ hex: string; weight: number }>): string | null {
  const own = NAMED_COLORS.find((c) => c.name.toLowerCase() === color.toLowerCase());
  const main = [...photo].sort((a, b) => b.weight - a.weight)[0];
  if (!own || !main || main.weight < 0.3) return null;
  const piece = tone(own.hex);
  const seen = tone(main.hex);
  const name = () => nearestName(main.hex);
  if (seen.chroma >= 0.3) {
    const apart = Math.min(Math.abs(seen.hue - piece.hue), 360 - Math.abs(seen.hue - piece.hue));
    if (piece.chroma < 0.12 || apart > 50) return name();
  }
  // A pale photo of the opposite colour: a pale pink tee saved as Blue. Only for pieces saved as a
  // real colour, since the palette's faint tints on neutrals mean nothing.
  if (piece.chroma >= 0.19 && seen.chroma >= 0.1) {
    const apart = Math.min(Math.abs(seen.hue - piece.hue), 360 - Math.abs(seen.hue - piece.hue));
    if (apart > 110) return name();
  }
  // A light piece can't be a photo that's mostly near-black. (Not the other way round: a thin
  // dark piece on a white store backdrop is mostly backdrop.)
  if (main.weight >= 0.5 && piece.light > 80 && seen.light < 25) return name();
  return null;
}

function nearestName(hex: string): string {
  const [r, g, b] = rgbOf(hex);
  let best = NAMED_COLORS[0];
  let bestD = Infinity;
  for (const c of NAMED_COLORS) {
    const [x, y, z] = rgbOf(c.hex);
    const d = (x - r) ** 2 + (y - g) ** 2 + (z - b) ** 2;
    if (d < bestD) [best, bestD] = [c, d];
  }
  return best.name;
}

const ODD_SIZE = /[a-z]{5,}/i;

/** Everything that looks wrong with a piece. An empty list means it passed. */
export function checkPiece(piece: PieceToCheck, ctx: CheckContext = {}): Problem[] {
  const out: Problem[] = nameProblems(piece.name).map((message) => ({ field: 'name' as const, message }));
  const text = ctx.text ?? '';

  const named = categoryFromName(piece.name);
  if (named && named.category !== piece.category) {
    out.push({ field: 'category', message: `The name says ${named.subcategory.toLowerCase()}` });
  }

  const color = piece.colors[0];
  if (!color && piece.colorName?.trim()) {
    out.push({ field: 'color', message: `"${piece.colorName.trim()}" isn't a color the app knows` });
  } else if (color && ctx.photoColors?.length) {
    const clash = photoClash(color, ctx.photoColors);
    if (clash) out.push({ field: 'color', message: `The photo looks ${clash.toLowerCase()}` });
  }

  const size = String(piece.size ?? '').trim();
  if (!size && /\bsize\b/i.test(text)) out.push({ field: 'size', message: 'The order shows a size' });
  else if (size && (size.length > 14 || (ODD_SIZE.test(size) && !/^one size$/i.test(size)))) {
    out.push({ field: 'size', message: "Doesn't look like a size" });
  }

  const price = typeof piece.price === 'number' ? piece.price : parseFloat(String(piece.price ?? '').replace(/[^0-9.]/g, ''));
  if (!(price > 0) && /[$£€]\s?\d/.test(text)) out.push({ field: 'price', message: 'The order shows a price' });
  else if (price > 5000) out.push({ field: 'price', message: 'Looks too high' });

  return out;
}

/** True when every word of `value` is in `text`: AI's answer was read, not made up. */
function foundIn(value: string, text: string): boolean {
  const words = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const have = new Set(words(text));
  const want = words(value);
  return want.length > 0 && want.every((w) => have.has(w));
}

/**
 * Takes AI's re-reading of a piece where it fixes what failed, and nothing else: a field is
 * only changed when it had a problem, the new value passes, and its words are in the piece's
 * own text (so nothing made up gets in).
 */
export function takeFixes<T extends PieceToCheck>(
  piece: T,
  reread: PieceToCheck | null | undefined,
  ctx: CheckContext
): { piece: T; fixed: CheckField[] } {
  if (!reread) return { piece, fixed: [] };
  const failing = new Set(checkPiece(piece, ctx).map((p) => p.field));
  const text = ctx.text ?? '';
  let next = { ...piece };
  const fixed: CheckField[] = [];
  const tryField = (field: CheckField, patch: Partial<PieceToCheck>, wordsOf?: string) => {
    if (!failing.has(field)) return;
    if (wordsOf !== undefined && !foundIn(wordsOf, text)) return;
    const candidate = { ...next, ...patch };
    if (checkPiece(candidate, ctx).some((p) => p.field === field)) return;
    next = candidate;
    fixed.push(field);
  };
  if (reread.name) tryField('name', { name: reread.name }, reread.name);
  // A better name can settle the category on its own.
  if (failing.has('category') && !checkPiece(next, ctx).some((p) => p.field === 'category')) fixed.push('category');
  else tryField('category', { category: reread.category, subcategory: reread.subcategory });
  if (reread.colorName && reread.colors.length) tryField('color', { colorName: reread.colorName, colors: reread.colors }, reread.colorName);
  if (reread.size) tryField('size', { size: reread.size }, reread.size);
  const price = Number(reread.price);
  if (price > 0 && priceIn(price, text)) tryField('price', { price });
  return { piece: next, fixed };
}

/** True when the order's text shows this price: "$22.50" for 22.5, "$60" for 60. */
function priceIn(price: number, text: string): boolean {
  const t = text.replace(/,/g, '');
  return t.includes(price.toFixed(2)) || (Number.isInteger(price) && new RegExp(`[$£€]\\s?${price}(?![.\\d])`).test(t));
}
