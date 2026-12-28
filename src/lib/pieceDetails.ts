// The stylist's eyes: Gemini looks at each piece's photo once and notes what its name doesn't say
// (fit, length, fabric, warmth, how dressy). The notes are saved on the piece, so they sync and go
// into backups with it, and the stylist reads them instead of the photos. Nothing is sent until the
// person whose closet it is says yes (settings.stylistPhotos).
import type { AppSettings, PieceDetails, WardrobeItem } from '../types';
import { askAIAboutPhotos, isAIConfigured, readJson } from './ai';
import { getAllItems, saveItem } from './db';
import { hammingDistanceHex } from './vision';

/** Photos in one question: few enough to be read well, enough to save free uses. */
export const PHOTOS_PER_ASK = 6;
/** Up to this many bits apart it's the same photo, trimmed or sharpened. */
const SAME_PHOTO_BITS = 12;

const photoOf = (item: WardrobeItem) => item.thumbnailDataUrl || item.imageDataUrl;

/** Only for Gemini, whose reading is free. An OpenAI key would be charged for it. */
export function canReadPhotos(settings: AppSettings): boolean {
  return settings.aiProvider === 'gemini' && isAIConfigured(settings);
}

/** Pieces with a real photo that hasn't been read yet. A drawn color swatch is not a photo. */
export function unreadPieces(items: WardrobeItem[]): WardrobeItem[] {
  return items.filter(
    (i) =>
      /^data:image\/(jpeg|png|webp)/.test(photoOf(i)) &&
      (!i.details || hammingDistanceHex(i.details.photo, i.fingerprint.dHash) > SAME_PHOTO_BITS)
  );
}

export function detailsPrompt(pieces: WardrobeItem[]): string {
  const list = pieces.map((i, n) => `${n + 1}. ${i.name} (${[i.subcategory || i.category, i.colors.join('/')].join(', ')})`);
  return `You are helping a personal stylist who can't see these clothes. There are ${pieces.length} photos, in this order:
${list.join('\n')}

A photo may show a model in a whole outfit: describe only the piece named for it. Say only what the photo and the name really show.
Return ONLY a JSON object with one entry for each photo:
{ "pieces": [ {
  "n": photo number,
  "fit": "one or two words, like slim, fitted, relaxed, boxy, oversized, straight, wide-leg, baggy, tapered; empty for shoes and accessories",
  "length": "cropped", "regular" or "long" for tops, layers, bottoms and dresses (cropped tops end at the waist or higher), otherwise "",
  "fabric": "one to three words, like cotton jersey, fleece, rigid denim, leather, nylon",
  "warmth": 1 to 5 (1 = for hot days, 2 = light, 3 = midweight, 4 = warm, 5 = for freezing days),
  "dressy": 1 to 5 (1 = gym or lounge, 2 = casual, 3 = smart casual, 4 = dressy, 5 = formal),
  "looks": "under 10 words on anything else that matters in an outfit, like sleeve length, a big logo, high-top, distressed, shiny; empty if nothing"
} ] }`;
}

const words = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const scale = (value: unknown) => {
  const n = Math.round(Number(value));
  return n >= 1 && n <= 5 ? n : 0;
};

/** The details in an answer, by piece id. An entry without both scales is left out and read again later. */
export function parseDetails(raw: string, pieces: WardrobeItem[]): Map<string, PieceDetails> {
  const { pieces: rows } = readJson<{ pieces?: unknown }>(raw);
  const out = new Map<string, PieceDetails>();
  for (const row of Array.isArray(rows) ? (rows as Array<Record<string, unknown> | null>) : []) {
    const item = pieces[Number(row?.n) - 1];
    const [warmth, dressy] = [scale(row?.warmth), scale(row?.dressy)];
    if (!row || !item || !warmth || !dressy) continue;
    const length = words(row.length, 10).toLowerCase();
    out.set(item.id, {
      fit: words(row.fit, 24).toLowerCase(),
      length: length === 'cropped' || length === 'regular' || length === 'long' ? length : '',
      fabric: words(row.fabric, 32).toLowerCase(),
      warmth,
      dressy,
      looks: words(row.looks, 90),
      photo: item.fingerprint.dHash,
    });
  }
  return out;
}

/**
 * Reads up to PHOTOS_PER_ASK pieces with one question and saves what it learned. Returns the ids
 * read. updatedAt stays as it was: she didn't edit the piece, so an edit on another device wins.
 */
export async function readDetails(pieces: WardrobeItem[], settings: AppSettings, stillAllowed: () => boolean = () => true): Promise<string[]> {
  const batch = pieces.slice(0, PHOTOS_PER_ASK);
  const found = parseDetails(await askAIAboutPhotos(settings, detailsPrompt(batch), batch.map(photoOf)), batch);
  if (!stillAllowed()) return [];
  // The closet can have changed while the AI was looking: add to the pieces as they are now.
  const saved: string[] = [];
  for (const item of await getAllItems()) {
    const details = found.get(item.id);
    if (!details) continue;
    await saveItem({ ...item, details });
    saved.push(item.id);
  }
  return saved;
}

const nameOf = (i: WardrobeItem) => `${i.name} ${i.subcategory}`;

/** How roomy a piece is: 0 fitted, 1 regular, 2 relaxed, 3 wide or oversized. From its photo, or its name. */
export function volumeOf(item: WardrobeItem): 0 | 1 | 2 | 3 {
  const fit = item.details?.fit || nameOf(item);
  if (/\b(wide|baggy|oversized)/i.test(fit)) return 3;
  if (/\b(relaxed|loose|boxy)/i.test(fit)) return 2;
  if (/\b(slim|fitted|skinny|tight|shrunken|legging|bra|ribbed)/i.test(fit)) return 0;
  return 1;
}

/** Whether a top is cut short. */
export function isCropped(item: WardrobeItem): boolean {
  return item.details?.length ? item.details.length === 'cropped' : /\b(crop(ped)?|boxy)\b/i.test(nameOf(item));
}

/** How warm a piece is, 1 to 5, from its photo or its kind. */
export function warmthOf(item: WardrobeItem): number {
  if (item.details?.warmth) return item.details.warmth;
  const name = nameOf(item);
  if (/\b(puffer|parka|shearling|insulated)\b/i.test(name)) return 5;
  if (/\b(hoodie|sweater|sweatshirt|fleece|wool|coat|pullover)\b/i.test(name)) return 4;
  if (/\b(shorts?|tank|linen|sleeveless|bra|skirt)\b/i.test(name)) return 1;
  return item.category === 'bottoms' || item.category === 'outerwear' ? 3 : 2;
}

/** How dressy a piece is, 1 to 5, from its photo or its kind. */
export function dressyOf(item: WardrobeItem): number {
  if (item.details?.dressy) return item.details.dressy;
  const name = nameOf(item);
  if (/\b(sweatpants|joggers?|leggings?|sports bra|hoodie|sweat)\b/i.test(name)) return 1;
  if (/\b(blazer|heels|loafers|gown|suit)\b/i.test(name)) return 4;
  if (/\b(button-down|blouse|chinos|trousers|polo|dress)\b/i.test(name)) return 3;
  return 2;
}

const DRESSY_WORDS = ['', 'gym or lounge', 'casual', 'smart casual', 'dressy', 'formal'];
const WARMTH_WORDS = ['', 'for hot days', 'light', 'midweight', 'warm', 'for freezing days'];

/** The details in words, for the stylist and for the piece's own page. */
export function describeDetails(d: PieceDetails): string {
  return [d.fit && `${d.fit} fit`, d.length && d.length !== 'regular' && d.length, d.fabric, WARMTH_WORDS[d.warmth], DRESSY_WORDS[d.dressy], d.looks]
    .filter(Boolean)
    .join(', ');
}
