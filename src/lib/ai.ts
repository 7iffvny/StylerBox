import type {
  AppSettings,
  Category,
  DetectedAttributes,
  DuplicateCheckResult,
  ItemMatch,
  Occasion,
  Pattern,
  Season,
  StyleCues,
  WardrobeItem,
} from '../types';
import { getColorHexByName } from './vision';
import { GEMINI_FREE_MODELS, NAMED_COLORS } from './constants';

/** Thrown when the free daily or per-minute AI limit is used up. */
export class AILimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AILimitError';
  }
}

/** The chosen Gemini model first, then up to two other free ones to fall back on. */
export function geminiModelsToTry(chosen: string): string[] {
  const first = chosen.trim() || GEMINI_FREE_MODELS[0].id;
  const rest = GEMINI_FREE_MODELS.map((m) => m.id).filter((id) => id !== first);
  return [first, ...rest].slice(0, 3);
}

const VALID_CATEGORIES: Category[] = [
  'tops',
  'bottoms',
  'outerwear',
  'dresses',
  'shoes',
  'accessories',
];
const VALID_PATTERNS: Pattern[] = [
  'solid',
  'striped',
  'plaid',
  'floral',
  'graphic',
  'textured',
  'knit',
  'denim',
  'animal',
  'polka-dot',
  'colorblock',
];

const PATTERN_SYNONYMS: Record<string, Pattern> = {
  stripes: 'striped',
  stripe: 'striped',
  check: 'plaid',
  checked: 'plaid',
  tartan: 'plaid',
  gingham: 'plaid',
  leopard: 'animal',
  zebra: 'animal',
  snake: 'animal',
  snakeskin: 'animal',
  cheetah: 'animal',
  cow: 'animal',
  animalprint: 'animal',
  polkadot: 'polka-dot',
  polkadots: 'polka-dot',
  dots: 'polka-dot',
  dotted: 'polka-dot',
  colorblock: 'colorblock',
  colourblock: 'colorblock',
  colorblocked: 'colorblock',
  colourblocked: 'colorblock',
};

/** Maps what an AI model says ("Polka Dots", "color-block", "leopard") to one of the app's patterns. */
export function toPattern(value: unknown): Pattern | undefined {
  if (typeof value !== 'string') return undefined;
  const lower = value.trim().toLowerCase();
  if (VALID_PATTERNS.includes(lower as Pattern)) return lower as Pattern;
  const squashed = lower.replace(/[^a-z]/g, '');
  if (VALID_PATTERNS.includes(squashed as Pattern)) return squashed as Pattern;
  return PATTERN_SYNONYMS[squashed] ?? PATTERN_SYNONYMS[squashed.replace(/print$/, '')];
}
const VALID_SEASONS: Season[] = ['spring', 'summer', 'fall', 'winter'];
const VALID_OCCASIONS: Occasion[] = ['casual', 'work', 'evening', 'athletic', 'weekend'];

const COLOR_NAMES = NAMED_COLORS.map((c) => c.name);
const COLOR_SYNONYMS: Record<string, string> = {
  turquoise: 'Light Blue',
  aqua: 'Light Blue',
  cyan: 'Light Blue',
  'sky blue': 'Light Blue',
  'baby blue': 'Light Blue',
  'royal blue': 'Blue',
  cobalt: 'Blue',
  grey: 'Gray',
  ivory: 'Cream',
  'off-white': 'Cream',
  khaki: 'Tan',
  camel: 'Tan',
  maroon: 'Burgundy',
  wine: 'Burgundy',
  orange: 'Terracotta',
  purple: 'Lavender',
  lilac: 'Lavender',
  'hot pink': 'Pink',
  blush: 'Pink',
  gold: 'Mustard',
  'forest green': 'Green',
  'army green': 'Olive',
  chocolate: 'Espresso',
};

/** Maps a colour name from the AI onto the app's own colour list, so swatches and matching work. */
export function toAppColor(raw: string): string | null {
  const name = raw.trim().toLowerCase();
  if (!name) return null;
  const exact = COLOR_NAMES.find((c) => c.toLowerCase() === name);
  if (exact) return exact;
  if (COLOR_SYNONYMS[name]) return COLOR_SYNONYMS[name];
  // "Dark Navy" → Navy, "Light Gray" → Gray. Longest name first so "Light Blue" beats "Blue".
  const contained = [...COLOR_NAMES]
    .sort((a, b) => b.length - a.length)
    .find((c) => name.includes(c.toLowerCase()));
  if (contained) return contained;
  const synonym = Object.keys(COLOR_SYNONYMS).find((k) => name.includes(k));
  return synonym ? COLOR_SYNONYMS[synonym] : null;
}

function appColors(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const v of value) {
    const c = toAppColor(String(v));
    if (c && !out.includes(c)) out.push(c);
  }
  return out.slice(0, max);
}

export function isAIConfigured(settings: AppSettings): boolean {
  if (settings.aiProvider === 'gemini' && settings.geminiApiKey.trim().length > 8) {
    return true;
  }
  if (settings.aiProvider === 'openai' && settings.openaiApiKey.trim().length > 8) {
    return true;
  }
  return false;
}

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    return { mimeType: 'image/jpeg', base64: dataUrl };
  }
  return { mimeType: match[1], base64: match[2] };
}

/** The JSON object in a model's answer, with or without text or a code fence around it. */
export function readJson<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1) {
    throw new Error('AI response did not contain valid JSON.');
  }
  return JSON.parse(candidate.slice(start, end + 1)) as T;
}

const GEMINI_TRY_NEXT = new Set([404, 429, 500, 503]);
const GEMINI_TIMEOUT_MS = 45_000;
/** How long to wait for OpenAI before giving up, so a hung request can't spin forever. */
export const OPENAI_TIMEOUT_MS = 60_000;

async function callGemini(
  settings: AppSettings,
  prompt: string,
  images: string[],
  temperature: number
): Promise<string> {
  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  for (const dataUrl of images) {
    const { mimeType, base64 } = parseDataUrl(dataUrl);
    parts.push({ inline_data: { mime_type: mimeType, data: base64 } });
  }
  return geminiGenerate(settings, {
    contents: [{ parts }],
    generationConfig: {
      temperature,
      responseMimeType: 'application/json',
    },
  });
}

/**
 * Sends one request to Gemini, trying the next free model when one is used up,
 * retired, busy or hanging. Returns the answer's text.
 */
export async function geminiGenerate(
  settings: AppSettings,
  request: Record<string, unknown>,
  /** Other models than the one in Settings, or a way to call the question off. */
  { models = geminiModelsToTry(settings.geminiModel), signal }: { models?: string[]; signal?: AbortSignal } = {}
): Promise<string> {
  const body = JSON.stringify(request);
  let sawLimit = false;
  for (const model of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        // The key goes in a header so it never shows up in URLs or logs.
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': settings.geminiApiKey.trim() },
        body,
        signal: signal ?? AbortSignal.timeout(GEMINI_TIMEOUT_MS),
      });
    } catch (err) {
      // A busy model can hang instead of answering. Try the next one.
      if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        continue;
      }
      throw err;
    }
    // 429: this model's free limit is used up. 404: retired, or closed to new keys.
    // 500/503: Google is overloaded. In each case the next free model may still work.
    if (GEMINI_TRY_NEXT.has(res.status)) {
      if (res.status === 429) sawLimit = true;
      continue;
    }
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini error (${res.status}): ${errText.slice(0, 180)}`);
    }
    const json = await res.json();
    // An answer can come back split over several parts.
    const parts: Array<{ text?: string }> = json?.candidates?.[0]?.content?.parts ?? [];
    const text = parts.map((part) => part.text ?? '').join('');
    if (!text.trim()) throw new Error('Gemini returned an empty response.');
    return text;
  }
  if (sawLimit) {
    throw new AILimitError(
      "Gemini's free limit is used up for now. It resets daily (midnight Pacific time); until then StylerBox uses on-device reading."
    );
  }
  throw new Error('Gemini is busy or unavailable right now. Try again in a minute, or pick another model in Settings.');
}

/**
 * Asks the smart models one after another without waiting out a hang: the next one starts when
 * those before it have failed, or after `stepMs` without an answer. The first answer wins and the
 * rest are called off. The models from Settings join last, after `backupAfterMs`.
 */
export async function geminiFirstAnswer(
  settings: AppSettings,
  request: Record<string, unknown>,
  smart: string[],
  { stepMs, backupAfterMs, giveUpMs }: { stepMs: number; backupAfterMs: number; giveUpMs: number }
): Promise<string> {
  const stop = new AbortController();
  const timers: Array<ReturnType<typeof setTimeout>> = [];
  const backup = geminiModelsToTry(settings.geminiModel).filter((m) => !smart.includes(m));
  const lanes = [
    ...smart.map((model, n) => ({ models: [model], at: n * stepMs })),
    { models: backup.length ? backup : geminiModelsToTry(settings.geminiModel), at: backupAfterMs },
  ];
  try {
    return await new Promise<string>((resolve, reject) => {
      let started = 0;
      let failed = 0;
      let limit: AILimitError | null = null;
      const startNext = () => {
        const lane = lanes[started++];
        if (!lane) return;
        geminiGenerate(settings, request, { models: lane.models, signal: stop.signal }).then(resolve, (err: unknown) => {
          if (stop.signal.aborted) return;
          failed++;
          if (err instanceof AILimitError) limit = err;
          if (failed === lanes.length) reject(limit ?? err);
          else if (failed === started) startNext();
        });
      };
      startNext();
      lanes.forEach((lane, n) => {
        if (n) timers.push(setTimeout(() => { if (started <= n) startNext(); }, lane.at));
      });
      timers.push(setTimeout(() => reject(new Error('Gemini took too long to answer.')), giveUpMs));
    });
  } finally {
    timers.forEach(clearTimeout);
    stop.abort();
  }
}

async function callOpenAI(
  settings: AppSettings,
  prompt: string,
  images: string[],
  temperature: number
): Promise<string> {
  const content: Array<Record<string, unknown>> = [{ type: 'text', text: prompt }];
  for (const dataUrl of images) {
    content.push({
      type: 'image_url',
      image_url: { url: dataUrl, detail: 'low' },
    });
  }

  let res: Response;
  try {
    res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${settings.openaiApiKey.trim()}`,
    },
    body: JSON.stringify({
      model: settings.openaiModel || 'gpt-4o-mini',
      temperature,
      response_format: { type: 'json_object' },
        messages: [{ role: 'user', content }],
      }),
      signal: AbortSignal.timeout(OPENAI_TIMEOUT_MS),
    });
  } catch (err) {
    if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw Object.assign(new Error('OpenAI took too long to answer. Try again in a minute.'), { cause: err });
    }
    throw err;
  }
  if (res.status === 429) {
    throw new AILimitError('OpenAI says this key is out of credit or over its limit right now.');
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI error (${res.status}): ${errText.slice(0, 180)}`);
  }
  const json = await res.json();
  const text = json?.choices?.[0]?.message?.content;
  if (!text) throw new Error('OpenAI returned an empty response.');
  return String(text);
}

async function callVisionAI(
  settings: AppSettings,
  prompt: string,
  images: string[],
  /** Low for reading what's there; higher when the answer should vary. */
  temperature = 0.2
): Promise<string> {
  if (settings.aiProvider === 'gemini') {
    return callGemini(settings, prompt, images, temperature);
  }
  if (settings.aiProvider === 'openai') {
    return callOpenAI(settings, prompt, images, temperature);
  }
  throw new Error('No AI provider configured.');
}

/** A question in words only, with no photos sent. */
export function askAI(settings: AppSettings, prompt: string, temperature?: number): Promise<string> {
  return callVisionAI(settings, prompt, [], temperature);
}

/** A question about some photos, in the order given. */
export function askAIAboutPhotos(settings: AppSettings, prompt: string, images: string[]): Promise<string> {
  return callVisionAI(settings, prompt, images);
}

export async function analyzeGarmentWithAI(
  imageDataUrl: string,
  settings: AppSettings,
  /** What the item is, when the store or the user already said (e.g. "Cargo Shorts, color 57 OLIVE"). */
  knownPiece = ''
): Promise<DetectedAttributes> {
  const piece = knownPiece.trim().slice(0, 120);
  const focus = piece
    ? `The item being added is: "${piece}". If the photo shows more than one garment (for example a whole outfit on a model), describe ONLY that item and ignore everything else.`
    : 'If the photo shows a whole outfit on a model, describe only the one piece the photo is mainly showing (usually the one in the center or in focus), not the whole outfit.';
  const prompt = `Analyze this clothing or fashion item photo for a personal wardrobe app.
${focus}
Return ONLY a JSON object with these fields:
{
  "name": "Short descriptive title (3-5 words, e.g. Navy Striped Knit Sweater)",
  "category": one of ${JSON.stringify(VALID_CATEGORIES)},
  "subcategory": "Specific type (e.g. T-Shirt, Button-Down, Jeans, Blazer, Sneakers)",
  "colors": ["1 to 2 color names of this item, main first, each the closest match from ${JSON.stringify(COLOR_NAMES)}"],
  "pattern": one of ${JSON.stringify(VALID_PATTERNS)} (use "animal" for leopard, zebra, snake or cow print, "polka-dot" for any dots, "colorblock" for big solid blocks of 2 or more colors),
  "seasons": subset of ${JSON.stringify(VALID_SEASONS)} - only the seasons it is realistically worn in, judged from its fabric weight, coverage and type (e.g. shorts and linen = spring/summer, wool coats and boots = fall/winter, basic tees and jeans = all four),
  "occasions": subset of ${JSON.stringify(VALID_OCCASIONS)},
  "brand": "Brand name only if clearly visible on label/logo, otherwise empty string",
  "notes": "Brief 1-sentence fit/material note"
}`;

  const raw = await callVisionAI(settings, prompt, [imageDataUrl]);
  const parsed = readJson<Record<string, unknown>>(raw);

  const category = VALID_CATEGORIES.includes(parsed.category as Category)
    ? (parsed.category as Category)
    : 'tops';
  const pattern = toPattern(parsed.pattern) ?? 'solid';
  const colors = appColors(parsed.colors, 3);
  const seasons = Array.isArray(parsed.seasons)
    ? (parsed.seasons.filter((s) => VALID_SEASONS.includes(s as Season)) as Season[])
    : [];
  const occasions = Array.isArray(parsed.occasions)
    ? (parsed.occasions.filter((o) => VALID_OCCASIONS.includes(o as Occasion)) as Occasion[])
    : [];

  return {
    name: typeof parsed.name === 'string' ? parsed.name.trim() : undefined,
    category,
    subcategory: typeof parsed.subcategory === 'string' ? parsed.subcategory.trim() : undefined,
    colors: colors.length ? colors : undefined,
    primaryHex: colors[0] ? getColorHexByName(colors[0]) : undefined,
    pattern,
    seasons: seasons.length ? seasons : undefined,
    occasions: occasions.length ? occasions : undefined,
    brand: typeof parsed.brand === 'string' && parsed.brand.trim() ? parsed.brand.trim() : undefined,
    notes: typeof parsed.notes === 'string' && parsed.notes.trim() ? parsed.notes.trim() : undefined,
  };
}

export async function checkDuplicateWithAI(
  queryImageDataUrl: string | null,
  queryText: string,
  candidates: ItemMatch[],
  allItems: WardrobeItem[],
  settings: AppSettings
): Promise<DuplicateCheckResult> {
  const topCandidates = candidates.slice(0, 6);
  const catalogSummary = allItems.map((it) => ({
    id: it.id,
    name: it.name,
    category: it.category,
    subcategory: it.subcategory,
    colors: it.colors,
    pattern: it.pattern,
    brand: it.brand || '',
    ...(it.details?.fit && { fit: it.details.fit }),
  }));

  const images: string[] = [];
  if (queryImageDataUrl) {
    images.push(queryImageDataUrl);
  }
  const visualCompareNote =
    queryImageDataUrl && topCandidates.length > 0
      ? `Image 1 is the item I am considering buying. The remaining ${Math.min(
          4,
          topCandidates.length
        )} images correspond in order to these wardrobe item IDs: ${topCandidates
          .slice(0, 4)
          .map((m, idx) => `Image ${idx + 2} = ${m.item.id} ("${m.item.name}")`)
          .join(', ')}.`
      : '';

  if (queryImageDataUrl) {
    for (const m of topCandidates.slice(0, 4)) {
      if (m.item.thumbnailDataUrl.startsWith('data:image/jpeg') || m.item.thumbnailDataUrl.startsWith('data:image/png') || m.item.thumbnailDataUrl.startsWith('data:image/webp')) {
        images.push(m.item.thumbnailDataUrl);
      }
    }
  }

  const prompt = `You are a wardrobe duplicate checker. The user is browsing an item and asking: "Do I already own this?"
${queryText ? `User description: "${queryText}"` : ''}
${visualCompareNote}

Full wardrobe catalog (JSON):
${JSON.stringify(catalogSummary)}

Compare in this order: brand, type of clothing, color, then fit (boxy, cropped, oversized, slim). Read the brand from the description, or from a logo, label or shop page in the photo.
- "yes": a piece in the catalog has the same type, color and fit, and the same brand when the brand is known.
- "maybe": same type and color, but the brand or the fit is unknown or can't be told.
- "no": the brand, type or color is different from every piece. Say which closest piece they do own.
In the explanation, name the brand and type of the piece they own.
Return ONLY a JSON object:
{
  "verdict": "yes" | "maybe" | "no",
  "confidence": integer 0 to 100,
  "headline": "Short clear headline starting with Yes, Maybe, or No",
  "explanation": "1-2 concise sentences comparing neckline/color/pattern/style to what they already own",
  "matchedIds": ["array of matching wardrobe item IDs, most similar first, up to 3"],
  "matchReasons": { "<itemId>": ["short reason 1", "short reason 2"] }
}`;

  const raw = await callVisionAI(settings, prompt, images);
  const parsed = readJson<{
    verdict?: string;
    confidence?: number;
    headline?: string;
    explanation?: string;
    matchedIds?: string[];
    matchReasons?: Record<string, string[]>;
  }>(raw);

  const verdict: 'yes' | 'maybe' | 'no' =
    parsed.verdict === 'yes' || parsed.verdict === 'maybe' || parsed.verdict === 'no'
      ? parsed.verdict
      : 'no';

  const byId = new Map(allItems.map((it) => [it.id, it]));
  const aiMatched: ItemMatch[] = [];
  const seen = new Set<string>();

  if (Array.isArray(parsed.matchedIds)) {
    for (let i = 0; i < parsed.matchedIds.length; i++) {
      const id = parsed.matchedIds[i];
      const item = byId.get(id);
      if (!item || seen.has(id)) continue;
      seen.add(id);
      const existing = candidates.find((c) => c.item.id === id);
      const baseScore =
        typeof parsed.confidence === 'number'
          ? Math.max(40, parsed.confidence - i * 12)
          : existing?.score ?? 70;
      aiMatched.push({
        item,
        score: Math.round(baseScore),
        colorScore: existing?.colorScore ?? Math.round(baseScore),
        structureScore: existing?.structureScore ?? Math.round(baseScore),
        tagScore: existing?.tagScore ?? Math.round(baseScore),
        reasons:
          parsed.matchReasons && Array.isArray(parsed.matchReasons[id])
            ? parsed.matchReasons[id].slice(0, 3)
            : existing?.reasons ?? ['AI visual match'],
      });
    }
  }

  for (const c of candidates) {
    if (!seen.has(c.item.id) && aiMatched.length < 5) {
      aiMatched.push(c);
    }
  }

  return {
    verdict,
    confidence:
      typeof parsed.confidence === 'number'
        ? Math.max(0, Math.min(100, Math.round(parsed.confidence)))
        : 75,
    headline:
      typeof parsed.headline === 'string' && parsed.headline.trim()
        ? parsed.headline.trim()
        : verdict === 'yes'
        ? 'Yes — you already own this'
        : verdict === 'maybe'
        ? 'Maybe — very close to something you own'
        : 'No — this looks new to your closet',
    explanation:
      typeof parsed.explanation === 'string' && parsed.explanation.trim()
        ? parsed.explanation.trim()
        : 'Compared visually and by tags against your saved wardrobe.',
    source: 'ai',
    matches: aiMatched,
  };
}

function cleanList(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) => String(v).trim())
    .filter((v) => v.length > 0 && v.length < 40)
    .slice(0, max);
}

/** Reads the style of an outfit photo: colours, patterns, shapes, vibe and key pieces. */
export async function analyzeStyleWithAI(
  imageDataUrl: string,
  settings: AppSettings
): Promise<StyleCues> {
  const prompt = `This is a photo of an outfit someone likes, saved as style inspiration.
Describe only the clothes and accessories, not the person or the background.
Return ONLY a JSON object:
{
  "colors": ["2 to 4 colors of the main garments only (tops, bottoms, dresses, outerwear, shoes), main first, each the closest match from ${JSON.stringify(COLOR_NAMES)}. Skip bags, sunglasses and jewelry."],
  "patterns": subset of ${JSON.stringify(VALID_PATTERNS)} (use "animal" for leopard, zebra, snake or cow print, "polka-dot" for any dots, "colorblock" for big solid blocks of 2 or more colors; leave out "solid" if any garment has a print),
  "silhouettes": ["1 to 4 short shape or fit words, like oversized, wide-leg, cropped, tailored, flowy"],
  "vibes": ["1 to 3 short style words, like minimal, streetwear, preppy, cozy, y2k, classic"],
  "keyPieces": ["2 to 5 garment types in the look, like blazer, baggy jeans, loafers, mini skirt"]
}`;
  const raw = await callVisionAI(settings, prompt, [imageDataUrl]);
  const parsed = readJson<Record<string, unknown>>(raw);
  return {
    colors: appColors(parsed.colors, 4),
    patterns: Array.isArray(parsed.patterns)
      ? [...new Set(parsed.patterns.map(toPattern).filter((p): p is Pattern => !!p))]
      : [],
    silhouettes: cleanList(parsed.silhouettes, 4).map((w) => w.toLowerCase()),
    vibes: cleanList(parsed.vibes, 3).map((w) => w.toLowerCase()),
    keyPieces: cleanList(parsed.keyPieces, 5).map((w) => w.toLowerCase()),
  };
}

/** Two or three short, practical styling tips for an outfit from her closet. Text only, no photos sent. */
export async function styleTipsWithAI(
  items: WardrobeItem[],
  settings: AppSettings,
  styleWords: string[] = []
): Promise<string[]> {
  const pieces = items.map((it) => ({
    name: it.name,
    type: it.subcategory || it.category,
    colors: it.colors,
    pattern: it.pattern,
  }));
  const prompt = `You are a friendly personal stylist. Here is an outfit made from pieces someone already owns:
${JSON.stringify(pieces)}
${styleWords.length ? `Their style leans: ${styleWords.slice(0, 8).join(', ')}.` : ''}
Give 2 or 3 short, specific styling tips for wearing THIS outfit well (how to tuck, roll, layer, proportion, or finish it).
Only talk about the pieces listed. Do not suggest adding, swapping or buying any other piece.
Each tip under 14 words, plain and casual, no emojis.
Return ONLY a JSON object: { "tips": ["tip 1", "tip 2"] }`;
  const raw = await callVisionAI(settings, prompt, []);
  const parsed = readJson<{ tips?: unknown }>(raw);
  const tips = Array.isArray(parsed.tips)
    ? parsed.tips
        .map((t) => String(t).trim())
        .filter((t) => t.length > 0 && t.length < 160)
        .slice(0, 3)
    : [];
  if (!tips.length) throw new Error('No tips came back. Try again.');
  return tips;
}

/**
 * Pulls the pieces out of the text read from an order screenshot, for layouts the built-in
 * reader doesn't know. Sends only that text, never the screenshot.
 */
export async function extractOrderPiecesWithAI(orderText: string, settings: AppSettings): Promise<unknown[]> {
  const prompt = `Below is text read (with OCR, so it may have stray characters) from a screenshot of an online clothing order or product page.
List each clothing, shoe or accessory piece in it. Ignore buttons, shipping, discounts, totals, dates, ratings and descriptions.
Return ONLY a JSON object:
{ "pieces": [ {
  "name": "the product name only, no store buttons or stray characters",
  "productCode": "product ID or style number if shown, else omit",
  "sku": "SKU if shown, else omit",
  "colorCode": "numeric color code if shown (e.g. 69 in '69 NAVY'), else omit",
  "colorName": "color as written, else omit",
  "size": "size as written, else omit",
  "price": number price paid for one, else omit,
  "quantity": number, else omit,
  "category": one of ${JSON.stringify(VALID_CATEGORIES)},
  "subcategory": a short garment type like "Hat", "Jeans", "Hoodie", "Sneakers"
} ] }
Text:
"""
${orderText.slice(0, 6000)}
"""`;
  const raw = await callVisionAI(settings, prompt, []);
  const parsed = readJson<{ pieces?: unknown }>(raw);
  return Array.isArray(parsed.pieces) ? parsed.pieces : [];
}

/**
 * Re-reads ONE piece of an order whose first reading failed the import's own check. Sends
 * only that piece's lines of text, what was read and what looked wrong; never a picture.
 */
export async function recheckOrderPieceWithAI(
  pieceText: string,
  read: Record<string, unknown>,
  problems: string[],
  settings: AppSettings
): Promise<unknown> {
  const prompt = `Below are the lines of ONE piece from an online clothing order, read with OCR (so there may be stray characters or lines from the page around it).
An app read the piece as:
${JSON.stringify(read)}
These parts look wrong:
${problems.map((p) => `- ${p}`).join('\n')}
Read the lines again and return ONLY a JSON object for this one piece:
{ "name": "the product name only, exactly as written: no dates, sizes, prices, colours, web addresses, store notices or stray characters",
  "colorName": "colour as written, else omit",
  "size": "size as written, else omit",
  "price": number price paid for one, else omit,
  "category": one of ${JSON.stringify(VALID_CATEGORIES)},
  "subcategory": a short garment type like "Hat", "Jeans", "Hoodie", "Sneakers" }
Use only words that are in the lines. Leave out anything you can't find.
Lines:
"""
${pieceText.slice(0, 2000)}
"""`;
  return readJson<unknown>(await callVisionAI(settings, prompt, []));
}
