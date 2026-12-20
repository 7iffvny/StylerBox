import type { Category } from '../types';
import { extractColorsFromText, guessCategoryAndSub } from './catalogSearch';

/**
 * Turns the text read from an order screenshot (an order email, a "My orders" page, a receipt)
 * into separate wardrobe pieces. Pure functions only, so it can be tested without a browser.
 *
 * Orders list each piece as a name followed by labelled details, like Uniqlo's:
 *   Cargo Shorts | 10.5"
 *   Product ID: 482942
 *   Color: 69 NAVY
 *   Size: MEN M
 *   $19.90
 *   Quantity: 1
 */

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrLine {
  text: string;
  bbox: Box;
  /** 0..100 */
  confidence?: number;
}

export interface ParsedOrderItem {
  name: string;
  productCode?: string;
  colorCode?: string;
  /** Colour as the store wrote it, e.g. "NAVY" or "Heather Grey". */
  colorName?: string;
  /** The app's colour names that match, e.g. ["Navy"]. */
  colors: string[];
  size?: string;
  sku?: string;
  price?: number;
  quantity?: number;
  category: Category;
  subcategory: string;
  /** Where the piece's text sits in the screenshot, used to find its photo. */
  box: Box;
}

type Field = 'productCode' | 'sku' | 'color' | 'size' | 'quantity' | 'price' | 'total';

const PRODUCT_CODE =
  /\b(?:product\s*(?:id|no\.?|number|code|#)|item\s*(?:id|no\.?|number|code|#)|style\s*(?:no\.?|number|code|#)|style|article\s*(?:no\.?|number)?|model\s*(?:no\.?|number))\s*[:#.]?\s*((?=[A-Z-]*\d)[A-Z0-9][A-Z0-9-]{3,})/i;
const SKU = /\bsku\s*[:#.]?\s*((?=[A-Z-]*\d)[A-Z0-9][A-Z0-9-]{2,})/i;
const COLOR = /\bcolou?r\s*[:-]\s*(.+)$/i;
const SIZE = /\bsize\s*[:-]\s*(.+)$|^\s*size\s+([a-z0-9/.]+(?:\s[a-z0-9/.]+)?)\s*$/i;
const QUANTITY = /\b(?:quantity|qty)\s*[:.-]?\s*(\d{1,3})\b/i;
const TOTAL = /\b(?:sub\s*total|total|amount)\b/i;
// "$19.90", "USD 19.90", or "S19.90" when the reader mistakes the $ for an S.
const MONEY = /(?:[$£€]|USD\s?|\bS(?=\d{1,4}\.\d{2}\b))\s?(\d{1,5}(?:,\d{3})*(?:\.\d{2})?)/g;
const BARE_PRICE = /^\s*(\d{1,4}\.\d{2})\s*$/;
/** Order-level lines that are never part of a piece. */
const SKIP = /\b(shipping|delivery|tax|discount|savings|promo|coupon|order\s*(?:number|no\.?|#|date|summary)|payment|billing|tracking|estimated|return)\b/i;

/**
 * Button and link text that order pages show around a piece ("WRITE A REVIEW", "Buy it again").
 * Never part of a piece's name.
 */
const BUTTON_TEXT =
  /\b(?:write\s+a\s+review|leave\s+a\s+review|rate\s+(?:this\s+)?(?:item|product)|reviews?|buy\s+(?:it\s+)?again|reorder|add\s+to\s+(?:cart|bag|basket|wish\s*list|favou?rites)|view\s+(?:item|product|details|order)|see\s+(?:details|item)|item\s+details|product\s+details|track\s+(?:package|order|shipment)|return\s+(?:or\s+replace\s+)?items?|start\s+a\s+return|cancel\s+item|remove|move\s+to\s+wish\s*list|save\s+for\s+later)\b/gi;

/** Drops button and link text from a line; empty when the line was only that. */
export function stripButtonText(text: string): string {
  return text.replace(BUTTON_TEXT, ' ').replace(/\s+/g, ' ').trim();
}

function moneyValues(text: string): number[] {
  return [...text.matchAll(MONEY)].map((m) => Number(m[1].replace(/,/g, ''))).filter((n) => Number.isFinite(n));
}

/** Tidies a captured value: drops stray symbols the reader picks up at the edges. */
function tidy(value: string): string {
  return value
    .replace(/^[\s:;|.,\-–—]+/, '')
    .replace(/[\s|;,]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** What a line says, if it's one of a piece's labelled details. */
export function readField(text: string): { field: Field; value: string } | null {
  const t = text.trim();
  let m: RegExpMatchArray | null;
  if ((m = t.match(SKU))) return { field: 'sku', value: m[1].toUpperCase() };
  if ((m = t.match(PRODUCT_CODE))) return { field: 'productCode', value: m[1].toUpperCase() };
  if ((m = t.match(QUANTITY))) return { field: 'quantity', value: m[1] };
  if ((m = t.match(COLOR))) return { field: 'color', value: tidy(m[1]) };
  if ((m = t.match(SIZE)) && !/size\s*guide|size\s*chart/i.test(t)) return { field: 'size', value: tidy(m[1] ?? m[2] ?? '') };
  if (TOTAL.test(t) && moneyValues(t).length) return { field: 'total', value: String(moneyValues(t)[0]) };
  // A price on its own line ("$19.90", "Price: $19.90", or a sale "$29.90 $19.90").
  if ((m = t.match(BARE_PRICE))) return { field: 'price', value: String(Number(m[1])) };
  const prices = moneyValues(t);
  if (prices.length && t.replace(MONEY, '').replace(/\b(price|each|now|was|sale)\b/gi, '').replace(/[^a-z]/gi, '').length <= 2) {
    return { field: 'price', value: String(Math.min(...prices)) };
  }
  return null;
}

/** "69 NAVY" → code 69, name NAVY. "Heather Grey" → just a name. */
export function splitColor(value: string): { colorCode?: string; colorName?: string } {
  const m = value.match(/^(\d{1,3})\s*[-–:]?\s*(.*)$/);
  if (m) return { colorCode: m[1], colorName: tidy(m[2]) || undefined };
  return { colorName: value || undefined };
}

/** Removes junk the reader picks up before a name, e.g. a stray "|" from a photo edge. */
const hasWordChars = (t: string) => /[A-Za-z0-9]/.test(t);
/** Characters a real name word can hold: letters, digits and a few marks ("SUPIMA®", "10.5\"", "2-Pack"). */
const NAME_TOKEN = /^[A-Za-z0-9®™'"’&.,()\-/+%]+$/;

/**
 * Removes junk the reader picks up next to a name, e.g. from a photo or logo beside it:
 * "ull = GE Wide Cargo Pants" → "Wide Cargo Pants". Real short words at the start, like
 * "UV Protection Parka", are kept unless they come right after junk.
 */
export function cleanName(text: string): string {
  const tokens = stripButtonText(text).replace(MONEY, ' ').split(/\s+/).filter(Boolean);
  let junk = false;
  while (tokens.length > 1) {
    const [t, next] = tokens;
    const bare = t.replace(/[^A-Za-z0-9]/g, '');
    const isJunk =
      !hasWordChars(t) ||
      !NAME_TOKEN.test(t) ||
      (/^[a-z]{1,3}$/.test(t) && (/^[A-Z0-9]/.test(next) || !hasWordChars(next) || !NAME_TOKEN.test(next))) ||
      (junk && bare.length <= 2 && !/\d/.test(bare));
    if (!isJunk) break;
    tokens.shift();
    junk = true;
  }
  while (tokens.length > 1) {
    const t = tokens[tokens.length - 1];
    if (hasWordChars(t) && NAME_TOKEN.test(t) && !/^[a-z]$/.test(t)) break;
    tokens.pop();
  }
  return tidy(tokens.join(' ').replace(/^[^A-Za-z0-9"']+/, ''));
}

/** Letters in a name once junk is removed; lines with almost none are noise, not a name. */
function nameLetters(text: string): number {
  return cleanName(text).replace(/[^a-z]/gi, '').length;
}

function isNameLike(text: string): boolean {
  const letters = stripButtonText(text).replace(/[^a-z]/gi, '');
  return letters.length >= 3 && !SKIP.test(text);
}

function union(a: Box, b: Box): Box {
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}

interface Draft {
  nameLines: OcrLine[];
  fields: Partial<Record<Field, string>>;
  box: Box;
}

/**
 * Splits read lines into pieces. A piece starts with its name (up to two lines that aren't
 * details), and takes every detail line after it until the next name.
 */
export function parseOrderLines(lines: OcrLine[]): ParsedOrderItem[] {
  const sorted = [...lines]
    .filter((l) => l.text.trim() && (l.confidence ?? 100) >= 50)
    .sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0);
  const drafts: Draft[] = [];
  let current: Draft | null = null;
  let pendingName: OcrLine[] = [];

  for (const line of sorted) {
    const found = readField(line.text);
    if (!found) {
      if (isNameLike(line.text)) {
        pendingName.push(line);
        if (pendingName.length > 2) pendingName.shift();
      } else if (SKIP.test(line.text)) {
        pendingName = [];
      }
      continue;
    }
    const startsNew =
      !current ||
      pendingName.length > 0 ||
      (found.field !== 'total' && found.field !== 'price' && current.fields[found.field] !== undefined);
    if (startsNew) {
      current = {
        nameLines: pendingName,
        fields: {},
        box: pendingName.reduce((box, l) => union(box, l.bbox), line.bbox),
      };
      drafts.push(current);
      pendingName = [];
    }
    const draft = current as Draft;
    if (draft.fields[found.field] === undefined) draft.fields[found.field] = found.value;
    // A price sharing a line with another detail ("Quantity: 1  $49.90").
    if (found.field !== 'price' && found.field !== 'total' && draft.fields.price === undefined && !TOTAL.test(line.text)) {
      const prices = moneyValues(line.text);
      if (prices.length) draft.fields.price = String(Math.min(...prices));
    }
    draft.box = union(draft.box, line.bbox);
  }

  return drafts.map(toItem).filter((item): item is ParsedOrderItem => item !== null);
}

function toItem(d: Draft): ParsedOrderItem | null {
  const f = d.fields;
  const details = [f.productCode, f.color, f.size, f.price ?? f.total, f.sku].filter(Boolean).length;
  // A price on the name line ("Wide Cargo Pants $49.90").
  if (f.price === undefined) {
    const prices = d.nameLines.flatMap((l) => moneyValues(l.text));
    if (prices.length) f.price = String(Math.min(...prices));
  }
  const nameLines = d.nameLines.filter((l) => nameLetters(l.text) >= 3);
  const name = cleanName(nameLines.map((l) => cleanName(l.text)).join(' '));
  if (details < 2 || (!name && !f.productCode)) return null;
  const { colorCode, colorName } = splitColor(f.color ?? '');
  const finalName = name || `Item ${f.productCode}`;
  const guessed = guessCategoryAndSub(finalName);
  const price = f.price ?? f.total;
  return {
    name: finalName,
    productCode: f.productCode,
    colorCode,
    colorName,
    colors: colorName ? extractColorsFromText(colorName.toLowerCase().replace(/\bgrey\b/g, 'gray')) : [],
    size: f.size,
    sku: f.sku,
    price: price !== undefined ? Number(price) : undefined,
    quantity: f.quantity ? Number(f.quantity) : undefined,
    category: guessed.category,
    subcategory: guessed.subcategory,
    box: d.box,
  };
}

/**
 * Where the text column starts, when product photos sit to its left (as in Uniqlo orders).
 * Found from the detail lines, which line up on one left edge. Null when the text isn't
 * clearly to the right of something.
 */
export function findTextColumnLeft(lines: OcrLine[], imageWidth: number): number | null {
  const lefts = lines
    .filter((l) => (l.confidence ?? 100) >= 80 && readField(l.text))
    .map((l) => l.bbox.x0)
    .sort((a, b) => a - b);
  if (lefts.length < 2) return null;
  const median = lefts[Math.floor(lefts.length / 2)];
  return median > imageWidth * 0.15 ? median : null;
}

/** The area where a piece's photo should be: left of its text, from its name down to the next piece. */
export function photoRegions(items: ParsedOrderItem[], columnLeft: number, imageHeight: number): Box[] {
  return items.map((item, i) => {
    const next = items[i + 1];
    const top = Math.max(0, item.box.y0 - 40);
    const bottom = next ? Math.max(item.box.y1, next.box.y0 - 40) : Math.min(imageHeight, item.box.y1 + (item.box.y1 - item.box.y0) * 0.6);
    return { x0: 0, y0: top, x1: Math.max(0, columnLeft - 8), y1: bottom };
  });
}

/** Store name, when the order text names one or the codes follow Uniqlo's pattern. */
export function detectStore(allText: string, items: ParsedOrderItem[]): string | undefined {
  const t = allText.toLowerCase();
  const known: Array<[RegExp, string]> = [
    [/uniqlo/, 'Uniqlo'],
    [/\bzara\b/, 'Zara'],
    [/\bh\s?&\s?m\b/, 'H&M'],
    [/\bcos\b/, 'COS'],
    [/\bgap\b/, 'Gap'],
    [/aritzia/, 'Aritzia'],
    [/everlane/, 'Everlane'],
    [/madewell/, 'Madewell'],
    [/levi/, "Levi's"],
    [/lululemon/, 'lululemon'],
  ];
  for (const [re, name] of known) if (re.test(t)) return name;
  const uniqloLike =
    items.length > 0 &&
    items.every((i) => /^\d{6}$/.test(i.productCode ?? '')) &&
    items.some((i) => /^\d{2}$/.test(i.colorCode ?? ''));
  return uniqloLike ? 'Uniqlo' : undefined;
}
