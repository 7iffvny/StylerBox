import type { Category } from '../types';
import { extractColorsFromText, guessCategoryAndSub, POPULAR_BRANDS } from './catalogSearch';
import { SUBCATEGORIES } from './constants';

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
 *
 * or with size and colour on one line, like Abercrombie's:
 *   Delivered
 *   Men's
 *   Relaxed Button-Up Shirt
 *   SKU: 666429591
 *   Store Item: 125-294-00426-900
 *   S, BLACK, Qty:1
 *   $34.99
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
  /** The order marks it returned, refunded, exchanged or cancelled, so it isn't owned. */
  returned?: boolean;
  /** Where the piece's text sits in the screenshot, used to find its photo. */
  box: Box;
}

type Field = 'productCode' | 'sku' | 'color' | 'size' | 'quantity' | 'price' | 'total';

const PRODUCT_CODE =
  /\b(?:product\s*(?:id|no\.?|number|code|#)|item\s*(?:id|no\.?|number|code|#)|style\s*(?:no\.?|number|code|#)|style|article\s*(?:no\.?|number)?|model\s*(?:no\.?|number)|store\s*item(?:\s*(?:no\.?|number|#))?)\s*[:#.]?\s*((?=[A-Z-]*\d)[A-Z0-9][A-Z0-9-]{3,})/i;
const SKU = /\bsku\s*[:#.]?\s*((?=[A-Z-]*\d)[A-Z0-9][A-Z0-9-]{2,})/i;
const COLOR = /\bcolou?r\s*[:-]\s*(.+)$/i;
// "Size M", "Size M 7 / W 8.5", with a stray mark or two the reader picks up from a photo edge.
// "SizeM7/W8.5" when the reader drops the space: only with a digit, so "Sized" isn't a size.
const SIZE = /\bsize\s*[:-]\s*(.+)$|^\s*(?:\S{1,2}\s+)?size(?:\s+|(?=[a-z]{0,2}\d))([a-z0-9/.]+(?:\s*[a-z0-9/.]+){0,4})\s*$/i;
/** Shipment headings above a group of pieces ("Shipment 1 of 1", "Arrives by Mon, Feb 24"). */
const SHIPMENT = /^\s*(?:(?:shipment|package|parcel)\s+\d+\s+of\s+\d+|arrives?\s+(?:by|on)\b.*|arriving\b.*)\s*$/i;
const QUANTITY = /\b(?:quantity|qty)\s*[:.-]?\s*(\d{1,3})\b/i;
const TOTAL = /\b(?:sub\s*total|total|amount)\b/i;
// "$19.90", "USD 19.90", "S19.90" when the reader mistakes the $ for an S, or "19.90 USD" as
// Abercrombie's order emails write it.
const MONEY =
  /(?:[$£€]|USD\s?|\bS(?=\d{1,4}\.\d{2}\b))\s?(\d{1,5}(?:,\d{3})*(?:\.\d{2})?)|\b(\d{1,5}(?:,\d{3})*\.\d{2})\s?(?:USD|CAD|EUR|GBP)\b/g;
const BARE_PRICE = /^\s*(\d{1,4}\.\d{2})\s*$/;
/** Order-level lines that are never part of a piece. */
const SKIP = /\b(shipping|delivery|tax|discount|savings|promo|coupon|order\s*(?:number|no\.?|#|date|summary)|payment|billing|tracking|estimated|return|sitewide)\b|\d+\s*%\s*off\b|\(\s*-\s*[$£€]/i;
/** Dates like "Dec 04, 2024" or "12/04/2024". */
const DATE = /^\s*(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\/\d{1,2}\/\d{2,4})\s*$/i;
/** Breadcrumbs at the top of a product page: "Home / Hats". */
const BREADCRUMB = /^\s*home\s*[/>›]/i;
/** A department line above a piece's name ("Men's"). Never part of the name. */
const DEPARTMENT = /^\s*(?:men|women|kid|boy|girl|baby|toddler|unisex)[s'’]*\s*$/i;
/** A piece's delivery status on a line of its own ("Delivered", "Returned"), shown above it. */
const STATUS =
  /^\s*(?:delivered|returned|refunded|exchanged|cancell?ed|shipped|in\s+transit|processing|preparing|out\s+for\s+delivery|picked\s+up|ready\s+for\s+pick-?up)\s*$/i;
/** True for a piece's status on a line of its own ("Delivered", "Returned"). */
export function isStatusLine(text: string): boolean {
  return STATUS.test(text);
}

/**
 * A delivery tracker's steps read as one line ("Processing Shipped Delivered"), as Foot Locker
 * draws above the pieces: how far along the order is, not a piece's status and never a name.
 */
const TRACKER_STEPS =
  /^\W*(?:(?:order(?:ed)?|placed|confirmed|processing|preparing|packed|shipped|in\s+transit|out\s+for\s+delivery|delivered)\b\W*){2,}$/i;

/** Statuses that mean the piece didn't stay. */
const NOT_KEPT = /returned|refunded|exchanged|cancel/i;
/** A store's own SKU on a line of its own, e.g. '47's "B-RGW17GWS-BKD". */
const BARE_SKU = /^\s*((?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9]{1,6}(?:-[A-Z0-9]{2,12}){1,3})\s*$/;
/** Sizes as stores write them in variant lines. */
const SIZE_TOKEN = /^(?:XXS|XS|S|M|L|XL|XXL|XXXL|[2-5]XL|OSF|OSFA|OS|O\/S|ONE\s+SIZE(?:\s+FITS\s+(?:ALL|MOST))?|\d{1,2}(?:\.\d)?|\d{2}\s*[WX]\s*\d{2}|(?:MEN|WOMEN|KIDS)\s+(?:XXS|XS|S|M|L|XL|XXL))$/i;

/**
 * Button and link text that order pages show around a piece ("WRITE A REVIEW", "Buy it again").
 * Never part of a piece's name.
 */
const BUTTON_TEXT =
  /\b(?:write\s+a\s+review|leave\s+a\s+review|rate\s+(?:this\s+)?(?:item|product)|reviews?|buy\s+(?:it\s+)?again|reorder|add\s+to\s+(?:cart|bag|basket|wish\s*list|favou?rites)|view\s+(?:item|product|details|order)|see\s+(?:details|item)|item\s+details|product\s+details|track\s+(?:package|order|shipment)|return\s+(?:or\s+replace\s+)?items?|start\s+a\s+return|cancel\s+item|remove|move\s+to\s+wish\s*list|save\s+for\s+later)\b/gi;

/** Store notices shown on or next to a piece ("This product is discontinued.", "Sold out"). */
const STORE_NOTICE =
  /\b(?:this\s+(?:product|item)\s+(?:is|has\s+been)\s+(?:discontinued|sold\s+out|unavailable|no\s+longer\s+available)|(?:product\s+|item\s+)?(?:discontinued|sold\s+out|out\s+of\s+stock|no\s+longer\s+available|currently\s+unavailable)|only\s+\d+\s+left|low\s+in\s+stock|low\s+stock|final\s+sale|back\s+in\s+stock|new\s+arrival|online\s+exclusive)\b[.!:]?/gi;

/** Brand words the text reader often gets wrong ("AlIRism" → "AIRism"). */
function fixKnownWords(text: string): string {
  return text.replace(/\bA[lI1|]{1,3}R[il1]sm\b/g, 'AIRism').replace(/\bHEATTECH\b/gi, 'HEATTECH');
}

/** Removes store notices from a saved name, leaving the rest as it was. */
export function stripStoreNotices(name: string): string {
  return fixKnownWords(name.replace(STORE_NOTICE, ' ')).replace(/\s+/g, ' ').replace(/^[\s.,:;|–—-]+|[\s,:;|–—-]+$/g, '').trim();
}

/** Drops button and link text from a line; empty when the line was only that. */
function stripButtonText(text: string): string {
  return stripStoreNotices(text.replace(BUTTON_TEXT, ' ')).replace(/\s+/g, ' ').trim();
}

function moneyValues(text: string): number[] {
  return [...text.matchAll(MONEY)]
    .map((m) => Number((m[1] ?? m[2]).replace(/,/g, '')))
    .filter((n) => Number.isFinite(n));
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
  if ((m = t.match(SIZE))) {
    const value = tidy((m[1] ?? m[2] ?? '').replace(/\bsize\s*(?:guide|chart)\b/gi, ''));
    if (value) return { field: 'size', value };
  }
  if ((m = t.match(BARE_SKU))) return { field: 'sku', value: m[1] };
  if (TOTAL.test(t) && moneyValues(t).length) return { field: 'total', value: String(moneyValues(t)[0]) };
  // A price on its own line ("$19.90", "Price: $19.90", or a sale "$29.90 $19.90").
  if ((m = t.match(BARE_PRICE))) return { field: 'price', value: String(Number(m[1])) };
  const prices = moneyValues(t);
  // A line that starts with its price ("$41.98 $70.00"), whatever a pop-up laid over the rest.
  if (prices.length && /^\s*[$£€]\s?\d/.test(t) && !/\b(?:off|credit|reward|cash\s*back|gift\s*card)\b/i.test(t)) {
    return { field: 'price', value: String(Math.min(...prices)) };
  }
  if (prices.length && t.replace(MONEY, '').replace(/\b(price|each|now|was|sale)\b/gi, '').replace(/[^a-z]/gi, '').length <= 2) {
    return { field: 'price', value: String(Math.min(...prices)) };
  }
  return null;
}

export interface VariantLine {
  name?: string;
  size: string;
  color: string;
  quantity?: string;
}

/**
 * Size, colour and quantity on one line, as Abercrombie lists them: "S, BLACK, Qty:1" or
 * "M, EVENING GRAY wash, Qty:1". Text the reader ran in from the side of the page
 * ("Skip to Content XS, WHITE, Qty:1") is left out by taking the size from the end.
 */
export function readCommaVariant(text: string): VariantLine | null {
  const m = text.trim().match(/^(.*?),\s*([^,]{2,40}?),\s*(?:qty|quantity)\s*[:.]?\s*(\d{1,3})\s*$/i);
  if (!m) return null;
  const words = m[1].trim().split(/\s+/);
  for (let take = Math.min(4, words.length); take >= 1; take--) {
    const size = words.slice(-take).join(' ');
    if (SIZE_TOKEN.test(size)) return { size, color: tidy(m[2]), quantity: m[3] };
  }
  return null;
}

/**
 * Order lines that give size and colour with slashes instead of labels:
 *   "NEW YORK YANKEES '47 CLEAN UP - OSF / BLACK/WHITE / A"  (name - size / colour / style)
 *   "OSF / BLACK / A"                                        (size / colour / style)
 */
export function readVariantLine(text: string): VariantLine | null {
  const t = text.trim();
  const withName = t.match(/^(.+?)\s+[-–—]\s+([^/]{1,20}?)\s*\/\s*([^/]+?(?:\/[^/\s][^/]*?)?)(?:\s*\/\s*[A-Z0-9]{1,4})?\s*$/i);
  if (withName && SIZE_TOKEN.test(withName[2].trim()) && /[a-z]{3}/i.test(withName[1])) {
    return { name: withName[1].trim(), size: withName[2].trim(), color: tidy(withName[3]) };
  }
  // The reader can add a stray letter in front from the photo ("D OSF / BLACK /A").
  const bare = t.match(/^(?:\S\s+)?([^/]{1,20}?)\s*\/\s*([A-Za-z][A-Za-z ]{1,30}?(?:\/[A-Za-z][A-Za-z ]*?)?)\s*(?:\/\s*[A-Z0-9]{1,4})?\s*$/i);
  if (bare && SIZE_TOKEN.test(bare[1].trim())) return { size: bare[1].trim(), color: tidy(bare[2]) };
  return null;
}

/**
 * Abercrombie's order emails repeat the colour in front of the size ("Color: DARK GRAY wash",
 * "Size: DARK GRAY wash S"). Takes the colour off, leaving the size.
 */
export function sizeWithoutColor(size: string | undefined, color: string | undefined): string | undefined {
  if (!size || !color) return size;
  const c = color.trim();
  if (size.length <= c.length || size.slice(0, c.length).toLowerCase() !== c.toLowerCase()) return size;
  const rest = size.slice(c.length).trim();
  return SIZE_TOKEN.test(rest) ? rest : size;
}

/** "OSF", "O/S" and "One Size Fits All" all mean one size. */
export function normalizeSize(size: string | undefined): string | undefined {
  if (!size) return undefined;
  // The reader often reads a lone "S" as "§" or "$".
  if (/^\s*[§$]\s*$/.test(size)) return 'S';
  // Foot Locker pads shoe sizes: "08.5" is 8.5. ("00" is a size of its own.)
  const padded = /^\s*0([1-9](?:\.\d)?)\s*$/.exec(size);
  if (padded) return padded[1];
  return /^(?:osfa?|os|o\/s|one\s+size(?:\s+fits\s+(?:all|most))?)$/i.test(size.trim()) ? 'One Size' : size;
}

/**
 * Store colour names that name none of the app's colours, by the colour they are: American
 * Eagle's "Chocolate", "Sandalwood", "Dark Indigo Wash", "Light Vintage".
 */
const STORE_COLOR_WORDS: Array<[RegExp, string]> = [
  [/\blight\s+(?:vintage|wash|indigo|denim)\b|\bbleach(?:ed)?\b/, 'Light Blue'],
  [/\bindigo\b|\b(?:dark|medium|mid|rinse|raw)\s+(?:wash|vintage)\b|\bwash\b|\bdenim\b/, 'Denim'],
  [/\b(?:chocolate|cocoa|mocha|coffee|walnut|chestnut)\b/, 'Brown'],
  [/\b(?:sandalwood|camel|caramel|khaki|toffee|cognac)\b/, 'Tan'],
  [/\b(?:sand|oat(?:meal)?|stone|taupe|mushroom|latte)\b/, 'Beige'],
  [/\b(?:ivory|ecru|bone|natural|vanilla|sail|coconut milk|summit white|phantom)\b/, 'Cream'],
  [/\b(?:moss|army|forest|hunter|pine|camper|alligator|sequoia|oil green|grape leaf|leaf)\b/, 'Green'],
  [/\b(?:aegean|ocean|lagoon|cobalt|azure|marina|royal)\b/, 'Blue'],
  [/\b(?:heather|ash|slate|pewter)\b/, 'Gray'],
  [/\b(?:jet|onyx|ink)\b/, 'Black'],
];

/** The app's colours a store's colour name means: named outright, or by what it looks like. */
export function colorsFromStoreName(name: string): string[] {
  // A colourway ("White/Varsity Red/Sail/Black"): each part in turn, main colour first.
  if (name.includes('/')) {
    const out: string[] = [];
    for (const part of name.split('/')) {
      for (const c of colorsFromStoreName(part).slice(0, 1)) if (!out.includes(c)) out.push(c);
    }
    return out.slice(0, 4);
  }
  const s = name.toLowerCase().replace(/\bgrey\b/g, 'gray');
  const named = extractColorsFromText(s);
  if (named.length) return named;
  const hit = STORE_COLOR_WORDS.find(([re]) => re.test(s));
  return hit ? [hit[1]] : [];
}

/**
 * A piece's colours from the store's colour name. A colourway lists the main colour first, then
 * trim: on shoes every part shows ("White/Black" Dunks), but on clothes the rest is a logo or a
 * drawcord ("Black/Sail/Sail" is a black tee with a cream print), so only the first counts.
 */
export function colorsForPiece(colorName: string | undefined, category: Category): string[] {
  if (!colorName) return [];
  if (category === 'shoes' || !colorName.includes('/')) return colorsFromStoreName(colorName);
  // The main colour is the first part. When it isn't one we know ("Game Royal" before
  // there was a rule for it), the photo decides, rather than taking the trim's "White".
  return colorsFromStoreName(colorName.split('/')[0]).slice(0, 1);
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
  const tokens = stripButtonText(text)
    .replace(MONEY, ' ')
    // Never part of a name, whatever the layout: a size ("Size M7/W8.5", "SizeXS") and a date's scraps.
    .replace(/\bsize\s*:?\s*(?=[a-z]{0,3}\d|(?:xxs|xs|s|m|l|xl|xxl)\b)[a-z0-9/.]+(?:\s*\/\s*[a-z0-9.]+)*/gi, ' ')
    .replace(/^\W*(?:[a-z]{1,3},\s*)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b,?/i, ' ')
    .split(/\s+/)
    .filter(Boolean);
  let junk = false;
  while (tokens.length > 1) {
    const [t, next] = tokens;
    const bare = t.replace(/[^A-Za-z0-9]/g, '');
    const isJunk =
      !hasWordChars(t) ||
      !NAME_TOKEN.test(t) ||
      (/^[a-z]{1,3}$/.test(t) && (/^[A-Z0-9]/.test(next) || !hasWordChars(next) || !NAME_TOKEN.test(next))) ||
      // A lone digit read off the photo beside the name ("1 Boxy Tee"), but not "2 Pack Socks".
      (/^\d$/.test(t) && /^[A-Z][a-z]/.test(next) && !/^(?:pack|pk|pc|piece|pair)/i.test(next)) ||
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

const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** A word that is a month, also as the reader garbles it: "Dec", "lovember", "anuary". */
function isMonthWord(word: string): boolean {
  const w = word.toLowerCase().replace(/\.$/, '');
  if (w.length < 3) return false;
  return MONTH_NAMES.some((m) => {
    if (m.startsWith(w)) return true; // "dec", "sept"
    if (w.length >= 4 && m.endsWith(w)) return true; // "anuary": first letter lost
    // One letter misread: "lovember".
    return w.length === m.length && [...w].filter((c, i) => c !== m[i]).length <= 1;
  });
}

/**
 * A line of dates and nothing else: "November 13 - November 14", "Dec 1 - Dec 1" (read as
 * "1-Dec1"), the arrival dates American Eagle shows above each shipment's pieces.
 */
export function isDateOnlyLine(text: string): boolean {
  if (isDateFragment(text)) return true;
  const words = text.split(/[^A-Za-z0-9.]+|(?<=\d)(?=[A-Za-z])|(?<=[A-Za-z])(?=\d)/).filter(Boolean);
  if (!words.some((w) => /[a-z]/i.test(w) && isMonthWord(w))) return false;
  return words.every((w) => /^\d{1,4}(?:st|nd|rd|th)?\.?$/i.test(w) || isMonthWord(w));
}

const WEEKDAY = /^(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day)?\.?$/i;

/**
 * What's left of a delivery date when the text column cuts its start off: "on, Dec 9" from
 * "Arrives by Mon, Dec 9", "e, Dec 10" from "Tue, Dec 10". Every word is a date word, a number,
 * or a scrap of one or two letters, and there's a month and a day.
 */
export function isDateFragment(text: string): boolean {
  const words = text.split(/[\s,]+/).filter(Boolean);
  if (!words.some(isMonthWord) || !words.some((w) => /^\d{1,2}(?:st|nd|rd|th)?$/i.test(w))) return false;
  return words.every(
    (w) => isMonthWord(w) || WEEKDAY.test(w) || /^\d{1,4}(?:st|nd|rd|th)?\.?$/i.test(w) || /^[a-z]{1,2}$/i.test(w) || /^(?:arrives?|arriving|delivered|by|on|est\.?|estimated)$/i.test(w)
  );
}

/** A line that was only a button ("Track Order", "Write a Review"), which ends whatever came before. */
function isButtonOnly(text: string): boolean {
  return new RegExp(BUTTON_TEXT.source, 'i').test(text) && !stripButtonText(text);
}

/** A web address or page title with one ("Member Orders. Nike.com"): never part of a name. */
const WEB_ADDRESS = /\b[a-z0-9-]+\.(?:com|net|org|co|shop|store|us|uk|ca)\b|https?:\/\/|www\./i;

function isNameLike(text: string): boolean {
  const letters = stripButtonText(text).replace(/[^a-z]/gi, '');
  return letters.length >= 3 && !SKIP.test(text) && !DATE.test(text) && !BREADCRUMB.test(text) && !WEB_ADDRESS.test(text);
}

function union(a: Box, b: Box): Box {
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}

interface Draft {
  nameLines: OcrLine[];
  fields: Partial<Record<Field, string>>;
  box: Box;
  /** The status line shown above the piece, if any. */
  status?: string;
}

/** The kind of detail a line is, for telling two side-by-side copies of one apart. */
function lineKind(text: string): string | undefined {
  return readCommaVariant(text) ? 'variant' : readField(text)?.field;
}

/**
 * Two pieces shown side by side are read as one line each: "SKU: 666430568 SKU: 666430699",
 * "Relaxed Button-Up Shirt Relaxed Button-Up Shirt". Splits such a line where its first word
 * comes round again, when both halves are the same text or the same kind of detail, sharing
 * the line's width between them by length.
 */
export function splitSideBySide(line: OcrLine): OcrLine[] {
  const text = line.text.trim();
  const tokens = text.split(/\s+/);
  for (let k = 1; k < tokens.length; k++) {
    if (tokens[k] !== tokens[0]) continue;
    const left = tokens.slice(0, k).join(' ');
    const right = tokens.slice(k).join(' ');
    const kind = lineKind(left);
    if (left !== right && !(kind && kind === lineKind(right))) continue;
    const cut = line.bbox.x0 + Math.round(((line.bbox.x1 - line.bbox.x0) * (left.length + 1)) / (text.length + 1));
    return [
      { ...line, text: left, bbox: { ...line.bbox, x1: cut - 1 } },
      { ...line, text: right, bbox: { ...line.bbox, x0: cut } },
    ];
  }
  return [line];
}

/**
 * Lines top to bottom. Where pieces sit side by side, the left one's lines come first, then
 * the right one's, so each piece's lines stay together.
 */
function readingOrder(lines: OcrLine[]): OcrLine[] {
  const rights = new Set<OcrLine>();
  const all = lines.flatMap((l) => {
    const parts = splitSideBySide(l);
    if (parts.length === 2) rights.add(parts[1]);
    return parts;
  });
  const byPosition = (a: OcrLine, b: OcrLine) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0;
  all.sort(byPosition);
  if (!rights.size) return all;
  const right = [...rights];
  const splitX = Math.min(...right.map((l) => l.bbox.x0)) - 10;
  const rowHeight = Math.max(...right.map((l) => l.bbox.y1 - l.bbox.y0));
  const top = Math.min(...right.map((l) => l.bbox.y0)) - rowHeight;
  const bottom = Math.max(...right.map((l) => l.bbox.y1)) + rowHeight;
  const inBand = (l: OcrLine) => l.bbox.y0 >= top && l.bbox.y0 <= bottom;
  const before = all.filter((l) => l.bbox.y0 < top);
  const band = all.filter(inBand);
  const after = all.filter((l) => l.bbox.y0 > bottom);
  const isRight = (l: OcrLine) => rights.has(l) || l.bbox.x0 >= splitX;
  return [...before, ...band.filter((l) => !isRight(l)), ...band.filter(isRight), ...after];
}

/**
 * Splits read lines into pieces. A piece starts with its name (up to two lines that aren't
 * details), and takes every detail line after it until the next name.
 */
export function parseOrderLines(lines: OcrLine[]): ParsedOrderItem[] {
  const sorted = readingOrder(
    lines.filter(
      (l) =>
        l.text.trim() &&
        // Pale grey details (Nike's colourway and size) read with low confidence; lines this
        // exact in shape are kept anyway.
        ((l.confidence ?? 100) >= 50 || isColourwayLine(l.text) || SIZE.test(l.text)) &&
        !isPrintMark(l.text)
    )
  );
  const drafts: Draft[] = [];
  let current: Draft | null = null;
  let pendingName: OcrLine[] = [];
  let status: string | undefined;
  const start = (draft: Draft): Draft => {
    draft.status = status;
    status = undefined;
    drafts.push(draft);
    pendingName = [];
    return draft;
  };

  for (const line of sorted) {
    const variant = readCommaVariant(line.text) ?? (readField(line.text) ? null : readVariantLine(line.text));
    if (variant?.name) {
      // "NAME - SIZE / COLOUR" starts a piece by itself.
      current = start({ nameLines: [{ ...line, text: variant.name }], fields: { size: variant.size, color: variant.color }, box: line.bbox });
      continue;
    }
    if (variant) {
      if (!current || pendingName.length > 0) {
        current = start({ nameLines: pendingName, fields: {}, box: pendingName.reduce((box, l) => union(box, l.bbox), line.bbox) });
      }
      current.fields.size ??= variant.size;
      current.fields.color ??= variant.color;
      if (variant.quantity) current.fields.quantity ??= variant.quantity;
      current.box = union(current.box, line.bbox);
      continue;
    }
    const found = readField(line.text);
    if (!found) {
      if (isDateOnlyLine(line.text) || isButtonOnly(line.text) || SHIPMENT.test(line.text) || TRACKER_STEPS.test(line.text)) {
        // Arrival dates, a "Track Order" button, a tracker: whatever came before isn't part of a name.
        pendingName = [];
      } else if (STATUS.test(line.text) || DEPARTMENT.test(line.text)) {
        // Shown above a piece's name, so whatever came before isn't part of it.
        if (STATUS.test(line.text)) status = line.text.trim();
        pendingName = [];
      } else if (isNameLike(line.text)) {
        // A heading far up the page isn't the first line of this name.
        const last = pendingName[pendingName.length - 1];
        if (last && line.bbox.y0 - last.bbox.y1 > Math.max(1, line.bbox.y1 - line.bbox.y0) * 6) pendingName = [];
        pendingName.push(line);
        // A colourway line ("White/Varsity Red/Sail/Black") doesn't count toward the two name lines kept.
        if (pendingName.length > (pendingName.some((l) => isColourwayLine(l.text)) ? 3 : 2)) pendingName.shift();
      } else if (SKIP.test(line.text)) {
        pendingName = [];
      }
      continue;
    }
    if (current && pendingName.length === 0 && (found.field === 'price' || found.field === 'total')) {
      // An order summary far below the last piece ("Merchandise:", "Tax:", "Order Total:") isn't its price.
      const lineHeight = Math.max(1, line.bbox.y1 - line.bbox.y0);
      if (line.bbox.y0 - current.box.y1 > lineHeight * 6) continue;
    }
    // A product line and price first, then the description, colour and size (Nike): the lines
    // after the price belong to the same piece, not a new one.
    if (current && pendingName.length > 0 && hasOnlyPrice(current) && current.nameLines.length > 0) {
      const lineHeight = Math.max(1, pendingName[0].bbox.y1 - pendingName[0].bbox.y0);
      if (pendingName[0].bbox.y0 - current.box.y1 < lineHeight * 3) {
        current.nameLines.push(...pendingName);
        current.box = pendingName.reduce((box, l) => union(box, l.bbox), current.box);
        pendingName = [];
      }
    }
    const startsNew =
      !current ||
      pendingName.length > 0 ||
      (found.field !== 'total' && found.field !== 'price' && current.fields[found.field] !== undefined);
    if (startsNew) {
      current = start({
        nameLines: pendingName,
        fields: {},
        box: pendingName.reduce((box, l) => union(box, l.bbox), line.bbox),
      });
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

  const context = sorted.map((l) => l.text).join('\n');
  return drafts.map((d) => toItem(d, context)).filter((item): item is ParsedOrderItem => item !== null);
}

const HAT_WORDS = /['’]47\b|\bclean\s*up\b|strapback|snapback|trucker|dad\s*hat|ball\s*cap|\bfitted\b|59fifty|9forty|9fifty|\bbucket\b/i;

/** Category from the name, with hats recognised from brand and style words ('47, Clean Up, snapback). */
function categorize(name: string, size: string | undefined, context: string): { category: Category; subcategory: string } {
  const guessed = guessCategoryAndSub(name);
  const isDefault = guessed.category === 'tops' && guessed.subcategory === 'T-Shirt' && !/\b(tee|t-?shirt|shirt|top)\b/i.test(name);
  if (!isDefault) return guessed;
  const oneSize = normalizeSize(size) === 'One Size';
  if (HAT_WORDS.test(name) || (oneSize && /\b(hats?|caps?|headwear|strapback|snapback)\b/i.test(context))) {
    return { category: 'accessories', subcategory: 'Hat' };
  }
  return guessed;
}

/** "NEW YORK YANKEES '47 CLEAN UP" → "New York Yankees '47 Clean Up". Mixed-case names are left alone. */
function softenCaps(name: string): string {
  if (!/[A-Z]{3}/.test(name) || name !== name.toUpperCase()) return name;
  return name.toLowerCase().replace(/(^|[\s(/-])([a-z])/g, (_, pre: string, c: string) => pre + c.toUpperCase());
}

function hasOnlyPrice(d: Draft): boolean {
  const set = (Object.keys(d.fields) as Field[]).filter((k) => d.fields[k] !== undefined);
  return set.length > 0 && set.every((k) => k === 'price');
}

/**
 * A colourway on a line of its own: "Aegean Storm/Aegean Storm", "White/Varsity Red/Sail/Black".
 * Slash-separated words with no digits, where a part is a colour or the parts repeat.
 */
export function isColourwayLine(text: string): boolean {
  const parts = text.split('/').map((p) => p.trim());
  if (parts.length < 2 || parts.length > 4 || parts.some((p) => !/^[a-z][a-z '’.-]{1,24}$/i.test(p))) return false;
  return new Set(parts.map((p) => p.toLowerCase())).size === 1 || colorsFromStoreName(text).length > 0;
}

/**
 * A line that is only a colour's name, as Nike puts under a piece ("Spring Green", "Ashen
 * Slate"): a few plain words, at least one a colour, and none a garment.
 */
export function isColourLine(text: string): boolean {
  const t = text.trim();
  if (!/^[a-z][a-z '’-]{2,30}$/i.test(t) || t.split(/\s+/).length > 3 || DEPARTMENT.test(t)) return false;
  if (/\b(?:men|women|kid|boy|girl|unisex)[s'’]*\b/i.test(t)) return false;
  const guess = guessCategoryAndSub(t);
  const namesGarment = !(guess.category === 'tops' && guess.subcategory === 'T-Shirt' && !/\b(?:tee|t-?shirt)\b/i.test(t));
  return !namesGarment && colorsFromStoreName(t).length > 0;
}

function toItem(d: Draft, context: string): ParsedOrderItem | null {
  const f = d.fields;
  if (f.color === undefined) {
    // A colourway ("Game Royal/White"), or one colour on a line of its own below the name
    // ("Spring Green", "Ashen Slate").
    const colourway =
      d.nameLines.find((l) => isColourwayLine(l.text)) ?? d.nameLines.slice(1).find((l) => isColourLine(l.text));
    if (colourway) {
      f.color = colourway.text.trim();
      d = { ...d, nameLines: d.nameLines.filter((l) => l !== colourway) };
    }
  }
  f.size = sizeWithoutColor(f.size, f.color);
  const details = [f.productCode, f.color, f.size, f.price ?? f.total, f.sku].filter(Boolean).length;
  // A price on the name line ("Wide Cargo Pants $49.90").
  if (f.price === undefined) {
    const prices = d.nameLines.flatMap((l) => moneyValues(l.text));
    if (prices.length) f.price = String(Math.min(...prices));
  }
  const withoutDept = (text: string) => text.replace(/^\s*(?:men|women|kid|boy|girl)s?['’]?s?\s+/i, '');
  const nameLines = d.nameLines.filter((l, i) => {
    if (nameLetters(l.text) < 3) return false;
    // "Men's Shoes" under "Air Jordan 1 Retro High OG": one word the name already says.
    const rest = withoutDept(l.text).trim();
    if (i > 0 && /^[a-z]+$/i.test(rest)) {
      const first = guessCategoryAndSub(d.nameLines[0].text).category;
      if (guessCategoryAndSub(rest).category === first && first !== 'tops') return false;
    }
    return true;
  });
  // "Nike Swoosh" + "Men's Dri-FIT Fleece Fitness Joggers": the department adds nothing once joined.
  const name = cleanName(
    nameLines.map((l, i) => cleanName(i > 0 ? withoutDept(l.text) : l.text)).join(' ')
  )
    // Foot Locker puts the department after the name: "New Balance 9060 - Women's".
    .replace(/\s+[-–—]\s+(?:wo)?men['’]?s?$/i, '');
  if (details < 2 || (!name && !f.productCode)) return null;
  const split = splitColor(f.color ?? '');
  const storeItem = splitStoreItem(f.productCode);
  const productCode = storeItem?.productCode ?? f.productCode;
  const colorCode = split.colorCode ?? storeItem?.colorCode;
  const colorName = split.colorName;
  const finalName = softenCaps(name) || `Item ${productCode}`;
  const guessed = categorize(finalName, f.size, context);
  const price = f.price ?? f.total;
  return {
    name: finalName,
    productCode,
    colorCode,
    colorName,
    colors: colorsForPiece(colorName, guessed.category),
    size: normalizeSize(f.size),
    sku: f.sku,
    price: price !== undefined ? Number(price) : undefined,
    quantity: f.quantity ? Number(f.quantity) : undefined,
    category: guessed.category,
    subcategory: guessed.subcategory,
    ...(d.status && NOT_KEPT.test(d.status) ? { returned: true } : {}),
    box: d.box,
  };
}

/**
 * Abercrombie's (and Hollister's) store item number ends in the colour code:
 * "125-294-00426-900" is style 125-294-00426 in colour 900.
 */
export function splitStoreItem(code: string | undefined): { productCode: string; colorCode: string } | null {
  const m = code?.match(/^(\d{3}-\d{3}-\d{5})-(\d{3})$/);
  return m ? { productCode: m[1], colorCode: m[2] } : null;
}

/**
 * Where the text column starts, when product photos sit to its left (as in Uniqlo orders).
 * Found from the clearly read lines, which line up on one left edge. Null when the text isn't
 * clearly to the right of something.
 */
export function findTextColumnLeft(lines: OcrLine[], imageWidth: number): number | null {
  const lefts = lines
    .filter((l) => (l.confidence ?? 100) >= 80 && /[a-z0-9]{3}/i.test(l.text))
    .map((l) => l.bbox.x0)
    .sort((a, b) => a - b);
  if (lefts.length < 2) return null;
  const median = lefts[Math.floor(lefts.length / 2)];
  return median > imageWidth * 0.15 ? median : null;
}

/**
 * The text column from the words that only a piece's own text has: its price ("$22.97"),
 * "Size", "Style", "Color", "Qty". For a page where most lines are something else (Nike's
 * order summary and tracking box above a single piece), so findTextColumnLeft finds no
 * column, and where the photo's edges were read into the start of the piece's lines: those
 * words still sit on the column. Null with fewer than two that line up.
 */
export function columnFromAnchors(words: Array<{ text: string; x0: number; confidence: number }>, imageWidth: number): number | null {
  const anchors = words
    .filter((w) => w.confidence >= 70 && w.x0 > imageWidth * 0.15 && /^(?:[$£€]\d|(?:size|style|colou?r|qty|quantity):?$)/i.test(w.text))
    .map((w) => w.x0)
    .sort((a, b) => a - b);
  for (const x of anchors) {
    const lined = anchors.filter((y) => Math.abs(y - x) <= imageWidth * 0.02);
    if (lined.length >= 2) return Math.min(...lined);
  }
  return null;
}

/**
 * Where the photo column ends, from the pieces' own text: for a page where most lines are
 * something else (an order summary running the full width), so findTextColumnLeft finds no
 * column. Null when the pieces' text starts near the left edge (no photos beside it).
 */
export function itemColumnLeft(items: ParsedOrderItem[], imageWidth: number): number | null {
  const lefts = items.map((i) => i.box.x0).sort((a, b) => a - b);
  if (!lefts.length) return null;
  const median = lefts[Math.floor(lefts.length / 2)];
  return median > imageWidth * 0.15 ? median : null;
}

/**
 * Takes thin lines out of a mask (in place): a button's outline, a divider, text. Keeps only
 * pixels with a solid (2r+1)-square round them, then grows what's left back by r, so a photo
 * keeps its size and a 1-4 px line next to it is gone. American Eagle's "Track Order" button
 * sits 2 px above the first piece's photo, so without this its edge was cut out with the photo.
 */
export function removeThinLines(mask: Uint8Array, w: number, h: number, r = 2): void {
  const pass = (src: Uint8Array, horizontal: boolean, erode: boolean) => {
    const out = new Uint8Array(src.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let all = true;
        let any = false;
        for (let k = -r; k <= r; k++) {
          const xx = horizontal ? x + k : x;
          const yy = horizontal ? y : y + k;
          const v = xx >= 0 && yy >= 0 && xx < w && yy < h ? src[yy * w + xx] : 0;
          if (v) any = true;
          else all = false;
        }
        out[y * w + x] = (erode ? all : any) ? 1 : 0;
      }
    }
    return out;
  };
  // Erode, then dilate, each as a row pass and a column pass (a square window).
  mask.set(pass(pass(pass(pass(mask, true, true), false, true), true, false), false, false));
}

/**
 * Trims rows off the top and bottom of a found photo that are a line touching it, not part of
 * it: rows that run on past the photo's sides, or wider than the photo's rows just inside them
 * (a box's edge resting on a photo's panel, as on page 2 of an American Eagle order). Uses the
 * mask from before thin lines were taken out, where the line still runs on.
 */
export function trimRunOnLines(mask: Uint8Array, w: number, box: Box, maxRows = 6): Box {
  const extent = (y: number): [number, number] | null => {
    let first = -1;
    let last = -1;
    for (let x = box.x0; x <= box.x1; x++) {
      if (!mask[y * w + x]) continue;
      if (first < 0) first = x;
      last = x;
    }
    return first < 0 ? null : [first, last];
  };
  const runsOnPast = (y: number) => {
    const past = (from: number, step: number) => {
      for (let k = 1; k <= 4; k++) {
        const x = from + step * k;
        if (x < 0 || x >= w || !mask[y * w + x]) return false;
      }
      return true;
    };
    return past(box.x1, 1) || past(box.x0, -1);
  };
  const isLine = (y: number, inside: number) => {
    if (runsOnPast(y)) return true;
    const row = extent(y);
    const inner = extent(inside);
    return !!row && !!inner && (row[0] < inner[0] - 3 || row[1] > inner[1] + 3);
  };
  let { y0, y1 } = box;
  for (let n = 0; n < maxRows && y0 + 2 < y1 && isLine(y0, y0 + 2); n++) y0++;
  for (let n = 0; n < maxRows && y1 - 2 > y0 && isLine(y1, y1 - 2); n++) y1--;
  return { ...box, y0, y1 };
}

/** The area where a piece's photo should be: left of its text, from its name down to the next piece. */
export function photoRegions(items: ParsedOrderItem[], columnLeft: number, imageHeight: number): Box[] {
  return items.map((item, i) => {
    const next = items[i + 1];
    const prev = items[i - 1];
    // The first piece's photo can start above its name (a product page's gallery), and the
    // last one's can run past its details. The photo is then picked out of the area.
    const top = prev ? Math.max(prev.box.y1, item.box.y0 - 40) : 0;
    let bottom = next ? Math.max(item.box.y1, next.box.y0 - 40) : imageHeight;
    if (!next && prev) {
      // The last piece in a list: about one piece's height down, not the rest of the page,
      // where a banner or placeholder below can be bigger than its photo.
      const height = item.box.y1 - item.box.y0;
      const pitch = item.box.y0 - prev.box.y0;
      bottom = Math.min(imageHeight, Math.max(item.box.y1, Math.min(item.box.y0 + pitch, item.box.y1 + height * 0.75)));
    }
    return { x0: 0, y0: top, x1: Math.max(0, columnLeft - 8), y1: bottom };
  });
}

/** Stores recognised by name in an order's text (matched against lower case). */
const KNOWN_STORES: Array<[RegExp, string]> = [
  [/uniqlo/, 'Uniqlo'],
  [/['’]47\b/, "'47"],
  [/\bzara\b/, 'Zara'],
  [/\bh\s?&\s?m\b/, 'H&M'],
  [/\bcos\b/, 'COS'],
  [/\bgap\b/, 'Gap'],
  [/aritzia/, 'Aritzia'],
  [/everlane/, 'Everlane'],
  [/madewell/, 'Madewell'],
  [/levi/, "Levi's"],
  [/lululemon/, 'lululemon'],
  [/american\s*eagle|\baeo\b/, 'American Eagle'],
  [/\baerie\b/, 'Aerie'],
  [/abercrombie/, 'Abercrombie & Fitch'],
  [/hollister/, 'Hollister'],
  [/foot\s*locker/, 'Foot Locker'],
  [/nike\.com/, 'Nike'],
  [/\bae\.com\b/, 'American Eagle'],
];

/** Sites that show up on order pages but aren't the store: payments, mail, extensions. */
const NOT_A_STORE = /^(?:swagbucks|rakuten|honey|capitaloneshopping|paypal|klarna|afterpay|affirm|shopify|shop|google|gmail|mail|outlook|live|yahoo|icloud|apple|microsoft|bing|facebook|instagram|tiktok|pinterest|youtube|ups|usps|fedex|dhl|narvar|aftership|route|bit|t)$/;

/**
 * The store from the page's own address, which a browser prints at the foot of every page
 * it saves ("https://www.nike.com/orders/…"), or from a "Nike.com"-style page title. This
 * names any store, listed or not.
 */
export function storeFromAddress(allText: string): string | undefined {
  const lines = allText.split(/\r?\n/).map((l) => l.trim());
  const site = (host: string) => {
    const parts = host.toLowerCase().replace(/^www\d?\./, '').split('.');
    // "nike.com", "store.example.co.uk": the name is the part before the ending.
    const name = parts.length > 2 && /^(?:co|com)$/.test(parts[parts.length - 2]) ? parts[parts.length - 3] : parts[parts.length - 2];
    return name && !NOT_A_STORE.test(name) ? name : undefined;
  };
  const named = (name: string) => {
    for (const [re, store] of KNOWN_STORES) if (re.test(name) || re.test(`${name}.com`)) return store;
    return name.length <= 3 ? name.toUpperCase() : name[0].toUpperCase() + name.slice(1);
  };
  // The page's own address first: it's the store's, where a title could name anything.
  for (const l of lines) {
    const m = /^https?:\/\/([a-z0-9.-]+\.[a-z]{2,})(?:[/:?#]|\s|$)/i.exec(l);
    const name = m && site(m[1]);
    if (name) return named(name);
  }
  for (const l of lines) {
    const m = /\b([a-z0-9-]+)\.(?:com|co\.uk|ca|com\.au|store|shop)\b/i.exec(l);
    const name = m && !/@/.test(l) && site(`${m[1]}.com`);
    if (name) return named(name);
  }
  return undefined;
}

/** The date and time a browser stamps on a printed page: "12/19/26, 9:41 PM". */
const PRINT_STAMP = /^\s*\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?(?=\s|$)/i;
/** The page's link and page count a browser prints at the foot: "https://www.uniqlo.com/… 1/3". */
const PRINT_FOOTER = /^\s*(?:https?:\/\/\S+(?:\s+\d+\s*\/\s*\d+)?|\d+\s*\/\s*\d+)\s*$/i;

/**
 * True for the header and footer a browser adds when a web page is saved as a PDF: the
 * print date and time with the page's title ("12/19/26, 9:41 PM  Details | UNIQLO US"),
 * the title alone, and the link with the page count. They aren't part of the order, so
 * the title must not join a piece's name and the print date isn't when it was bought.
 */
export function isPrintMark(text: string): boolean {
  if (PRINT_STAMP.test(text) || PRINT_FOOTER.test(text)) return true;
  // A page title ends with the store's name after a bar: "Details | UNIQLO US".
  const tail = text.match(/\|\s*([^|]{2,30}?)\s*$/)?.[1].toLowerCase();
  if (!tail) return false;
  const store = tail.replace(/\.com$/, '').replace(/\s+(?:us|usa|uk|ca|eu|au|jp|official\s+(?:site|store)|online(?:\s+store)?)$/, '');
  return KNOWN_STORES.some(([re]) => re.test(store) && store.replace(re, '').trim() === '');
}

/** Stores that sell other makers' things, so the store isn't the piece's brand. */
const RETAILERS = /^(?:foot\s*locker|nordstrom(?:\s+rack)?|asos|urban\s+outfitters)$/i;
/** Shoe makers such stores sell that aren't in the brand list. */
const MORE_MAKERS = ['Jordan', 'Asics', 'Puma', 'Reebok', 'Hoka', 'UGG', 'Crocs', 'Salomon', 'Saucony', 'Brooks', 'Timberland', 'Champion'];

/** A piece's brand: the store, or at a store that sells many makers, the maker its name starts with. */
export function brandFor(store: string, name: string): string {
  if (!RETAILERS.test(store)) return store;
  const n = name.toLowerCase().replace(/^air\s+(?=jordan\b)/, '');
  const makers = [...POPULAR_BRANDS.map((b) => b.name), ...MORE_MAKERS];
  return makers.find((m) => n.startsWith(`${m.toLowerCase()} `)) ?? store;
}

/** Store name, when the order text names one or the codes follow Uniqlo's pattern. */
export function detectStore(allText: string, items: ParsedOrderItem[]): string | undefined {
  const t = allText.toLowerCase();
  for (const [re, name] of KNOWN_STORES) if (re.test(t)) return name;
  // A page with no store name on it (page 2 of a PDF): American Eagle names start with "AE".
  if (items.length > 0 && items.every((i) => /^AE\s/.test(i.name))) return 'American Eagle';
  const uniqloLike =
    items.length > 0 &&
    items.every((i) => /^\d{6}$/.test(i.productCode ?? '')) &&
    items.some((i) => /^\d{2}$/.test(i.colorCode ?? ''));
  if (uniqloLike) return 'Uniqlo';
  // Nike's style codes ("Style DH6927-161") on a screenshot, which has no address printed on it.
  if (items.length > 0 && items.every((i) => /^[A-Z]{2}\d{4}-\d{3}$/.test(i.productCode ?? ''))) return 'Nike';
  return storeFromAddress(allText);
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_WORD = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
/** Dates as order pages write them, each with the order of its parts. */
const DATE_FORMATS: Array<{ re: RegExp; parts: 'mdy' | 'dmy' | 'ymd' | 'num' }> = [
  // Dec 04, 2024 · December 4 2024
  { re: new RegExp(`\\b${MONTH_WORD}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'i'), parts: 'mdy' },
  // 4 Dec 2024 · 04 December, 2024
  { re: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_WORD},?\\s+(\\d{4})\\b`, 'i'), parts: 'dmy' },
  // 2024-12-04 · 2024/12/04 · 2024.12.04
  { re: /\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/, parts: 'ymd' },
  // 12/04/2024 · 12/04/24 (US order: month first)
  { re: /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/, parts: 'num' },
];
/** Words before a date that say it's when the order was placed. */
const ORDER_DATE_LABEL = /\b(?:order(?:ed)?\s*(?:date|on|placed(?:\s+on)?)|date\s+(?:ordered|placed|of\s+(?:order|purchase))|placed\s+on|purchase(?:d)?\s*(?:date|on)?|order\s+date)\b|\bplaced\s*:/i;
/** Words before a date that say it's about shipping, not buying. */
const OTHER_DATE_LABEL = /\b(?:deliver(?:y|ed)?|arriv(?:es?|ing|ed)|ship(?:s|ped|ping)?|estimated|expected|by|return(?:s|ed)?|refund(?:ed)?|exchange|cancel(?:l?ed)?|track|due|expires?|today)\b/i;

function isoDate(y: number, m: number, d: number): string | undefined {
  if (m < 1 || m > 12 || d < 1 || d > 31) return undefined;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1) return undefined;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** The first date in a line of text, as YYYY-MM-DD, and where it starts. */
function dateIn(text: string): { iso: string; index: number } | undefined {
  for (const { re, parts } of DATE_FORMATS) {
    const m = re.exec(text);
    if (!m) continue;
    let iso: string | undefined;
    if (parts === 'mdy') iso = isoDate(Number(m[3]), MONTHS.indexOf(m[1].toLowerCase().slice(0, 3)) + 1, Number(m[2]));
    else if (parts === 'dmy') iso = isoDate(Number(m[3]), MONTHS.indexOf(m[2].toLowerCase().slice(0, 3)) + 1, Number(m[1]));
    else if (parts === 'ymd') iso = isoDate(Number(m[1]), Number(m[2]), Number(m[3]));
    else {
      const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
      const a = Number(m[1]);
      const b = Number(m[2]);
      // Month first, as US stores write it, unless the first number can only be a day.
      iso = a > 12 ? isoDate(year, b, a) : isoDate(year, a, b);
    }
    if (iso) return { iso, index: m.index };
  }
  return undefined;
}

/**
 * When the order was placed, as YYYY-MM-DD, read from the screenshot's text. A date next to
 * "Order date" or "Ordered on" wins. Otherwise the first date that isn't about shipping or
 * delivery. Dates in the future or before 2000 are ignored.
 */
export function findOrderDate(allText: string, now: Date = new Date()): string | undefined {
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const ok = (iso: string) => iso >= '2000-01-01' && iso <= today;
  const lines = allText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !isPrintMark(l));
  let fallback: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const found = dateIn(lines[i]);
    if (!found || !ok(found.iso)) continue;
    const before = lines[i].slice(0, found.index);
    // The label can sit on the line above, as in "Order date" / "Dec 04, 2024".
    const above = before.trim() ? '' : lines[i - 1] ?? '';
    const label = `${above} ${before}`;
    if (ORDER_DATE_LABEL.test(label) && !/\b(?:deliver|arriv|ship)/i.test(before)) return found.iso;
    const aboveIsOther = !before.trim() && OTHER_DATE_LABEL.test(above) && !/[$£€]|\d/.test(above);
    if (!fallback && !aboveIsOther && !OTHER_DATE_LABEL.test(lines[i])) {
      fallback = found.iso;
    }
  }
  return fallback;
}

const VALID_CATEGORIES: Category[] = ['tops', 'bottoms', 'outerwear', 'dresses', 'shoes', 'accessories'];

/**
 * Turns pieces an AI model pulled from the order text into the same shape as the built-in
 * reader's, checking every value since the model can return anything.
 */
export function piecesFromAI(raw: unknown[], context = ''): ParsedOrderItem[] {
  const str = (v: unknown, max = 120) => (typeof v === 'string' || typeof v === 'number' ? tidy(String(v)).slice(0, max) : '');
  const num = (v: unknown) => {
    const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[^0-9.]/g, ''));
    return Number.isFinite(n) && n > 0 ? n : undefined;
  };
  return raw
    .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object')
    .map((p) => {
      const name = cleanName(str(p.name));
      if (!name) return null;
      const size = str(p.size, 30) || undefined;
      const colorName = str(p.colorName, 40) || undefined;
      let colorCode = str(p.colorCode, 6) || undefined;
      if (colorCode && !/^\d{1,3}$/.test(colorCode)) colorCode = undefined;
      const fallback = categorize(name, size, context);
      const category = VALID_CATEGORIES.includes(p.category as Category) ? (p.category as Category) : fallback.category;
      const sub = str(p.subcategory, 30);
      const known = SUBCATEGORIES[category].find((s) => s.toLowerCase() === sub.toLowerCase());
      const subcategory = known ?? (category === fallback.category ? fallback.subcategory : SUBCATEGORIES[category][0]);
      const item: ParsedOrderItem = {
        name,
        productCode: str(p.productCode, 30).toUpperCase() || undefined,
        colorCode,
        colorName,
        colors: colorsForPiece(colorName, category),
        size: normalizeSize(size),
        sku: str(p.sku, 40).toUpperCase() || undefined,
        price: num(p.price),
        quantity: num(p.quantity),
        category,
        subcategory,
        box: { x0: 0, y0: 0, x1: 0, y1: 0 },
      };
      return item;
    })
    .filter((i): i is ParsedOrderItem => i !== null);
}

function runs(counts: number[], min: number, gap: number): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  let start = -1;
  let last = -1;
  let sum = 0;
  counts.forEach((c, i) => {
    if (c >= min) {
      if (start >= 0 && i - last > gap) {
        out.push([start, last, sum]);
        start = -1;
      }
      if (start < 0) {
        start = i;
        sum = 0;
      }
      last = i;
      sum += c;
    }
  });
  if (start >= 0) out.push([start, last, sum]);
  return out;
}

/**
 * The main picture in an area of a screenshot, from a mask of pixels that differ from the
 * page background. Picks the biggest block separated by plain gaps, so a divider line or a
 * second gallery photo beside it isn't included.
 */
export function findMainBlock(mask: Uint8Array, w: number, h: number, gap = 6): Box | null {
  const biggest = (list: Array<[number, number, number]>) => list.reduce<[number, number, number] | null>((a, b) => (!a || b[2] > a[2] ? b : a), null);
  const rowCounts = (x0: number, x1: number, y0: number, y1: number) => {
    const counts: number[] = Array.from({ length: h }, () => 0);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) counts[y] += mask[y * w + x];
    return counts;
  };
  const colCounts = (x0: number, x1: number, y0: number, y1: number) => {
    const counts: number[] = Array.from({ length: w }, () => 0);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) counts[x] += mask[y * w + x];
    return counts;
  };
  let box: Box = { x0: 0, y0: 0, x1: w - 1, y1: h - 1 };
  // Rows, then columns, then rows again to tighten.
  for (let pass = 0; pass < 3; pass++) {
    if (pass % 2 === 0) {
      const minRow = Math.max(3, Math.round((box.x1 - box.x0 + 1) * 0.02));
      const r = biggest(runs(rowCounts(box.x0, box.x1, box.y0, box.y1), minRow, gap));
      if (!r) return null;
      box = { ...box, y0: r[0], y1: r[1] };
    } else {
      const minCol = Math.max(3, Math.round((box.y1 - box.y0 + 1) * 0.02));
      const c = biggest(runs(colCounts(box.x0, box.x1, box.y0, box.y1), minCol, gap));
      if (!c) return null;
      box = { ...box, x0: c[0], x1: c[1] };
    }
  }
  return box;
}

/**
 * Whether a trim inside a photo's tinted panel found the panel itself as the background. A
 * trim whose background is anything else (the page's white, or a white garment mixed with the
 * panel) has latched onto the garment and would keep only part of it.
 */
export function isPanelTrim(bg: ArrayLike<number>, panel: ArrayLike<number>, page: ArrayLike<number>): boolean {
  const diff = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  return diff(panel, page) > 24 && diff(bg, panel) <= 24;
}

/**
 * True when a trimmed box sits centred in the picture it was cut from, as a product does on
 * its panel. A box well off to one side has found only part of the garment (the bright half
 * of a white tee whose shaded half matches the panel), so the whole picture is kept instead.
 */
export function isCentredIn(inner: Box, outer: Box): boolean {
  const off = (a0: number, a1: number, b0: number, b1: number) => Math.abs((a0 + a1) / 2 - (b0 + b1) / 2) / Math.max(1, b1 - b0);
  return off(inner.x0, inner.x1, outer.x0, outer.x1) <= 0.1 && off(inner.y0, inner.y1, outer.y0, outer.y1) <= 0.1;
}

/**
 * The margin to leave round a photo cut from a screenshot. A product trimmed down inside its
 * panel gets a little room, filled with the panel's colour. A whole panel (a photo on its own
 * tinted backdrop that wasn't trimmed) gets none, and is pulled in by 2 px instead: its
 * outermost pixels are blended with the white page behind it when a PDF is drawn, and
 * would show as a faint light line along the photo's edge.
 */
export function photoMargin(box: Box, trimmedInPanel: boolean, onPanel: boolean): number {
  if (onPanel && !trimmedInPanel) return -2;
  return Math.max(6, Math.round(Math.min(box.x1 - box.x0, box.y1 - box.y0) * 0.04));
}

/**
 * Paints over a thin light seam near the edge of a cut-out photo: the line a store page
 * leaves where a product picture meets its grey panel. Near each edge it looks for one
 * light line (row or column) that runs nearly the whole way across, with backdrop on its
 * outer side and no light line on its inner side, and copies the backdrop line over it. A
 * white piece is left alone: its first light line is narrow, or the next one is light too.
 * Changes `data` (RGBA, as from getImageData) in place and returns how many lines it fixed.
 */
export function smoothSeams(data: Uint8ClampedArray, width: number, height: number, bg: ArrayLike<number>, depth = 16): number {
  const level = (i: number) => (data[i] + data[i + 1] + data[i + 2]) / 3;
  const base = (bg[0] + bg[1] + bg[2]) / 3;
  const lineAt = (horizontal: boolean, n: number) => {
    const len = horizontal ? width : height;
    let sum = 0;
    let light = 0;
    for (let k = 0; k < len; k++) {
      const v = level(horizontal ? (n * width + k) * 4 : (k * width + n) * 4);
      sum += v;
      if (v > base + 3) light++;
    }
    return { mean: sum / len, lightShare: light / len };
  };
  const copyLine = (horizontal: boolean, from: number, to: number) => {
    const len = horizontal ? width : height;
    for (let k = 0; k < len; k++) {
      const a = horizontal ? (from * width + k) * 4 : (k * width + from) * 4;
      const b = horizontal ? (to * width + k) * 4 : (k * width + to) * 4;
      data[b] = data[a];
      data[b + 1] = data[a + 1];
      data[b + 2] = data[a + 2];
    }
  };
  let fixed = 0;
  for (const horizontal of [true, false]) {
    const count = horizontal ? height : width;
    for (const fromEnd of [false, true]) {
      for (let k = 1; k < Math.min(depth, count - 1); k++) {
        const at = fromEnd ? count - 1 - k : k;
        const outer = fromEnd ? at + 1 : at - 1;
        const inner = fromEnd ? at - 1 : at + 1;
        const here = lineAt(horizontal, at);
        const out = lineAt(horizontal, outer);
        if (Math.abs(out.mean - base) > 4) break; // the piece starts here: stop looking
        if (here.mean - base > 5 && here.lightShare >= 0.8 && lineAt(horizontal, inner).mean - base <= 4) {
          copyLine(horizontal, outer, at);
          fixed++;
        }
      }
    }
  }
  return fixed;
}


const words = (text: string) => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/**
 * Where each piece's name is on the page, for pieces read by AI (which only sees the text):
 * the line holding most of the name's words. Null for a name not found.
 */
export function findNameLines(names: string[], lines: OcrLine[]): Array<Box | null> {
  return names.map((name) => {
    const want = words(name).filter((w) => w.length > 1);
    if (!want.length) return null;
    let best: { box: Box; score: number } | null = null;
    for (const line of lines) {
      const have = new Set(words(line.text));
      const score = want.filter((w) => have.has(w)).length / want.length;
      if (score >= 0.6 && (!best || score > best.score)) best = { box: line.bbox, score };
    }
    return best?.box ?? null;
  });
}
