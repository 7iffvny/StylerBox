// The stylist behind Today: one full outfit for the day, picked from her closet. StylerBox picks
// it itself, on the device (ownStylist.ts). The rest of this file is the second opinion she can
// ask Gemini or OpenAI for: it asks for a few outfits at once, so "Something else" is instant and
// spends no extra free calls. It sends only the pieces' names, types, colors and saved details (pieceDetails.ts), never
// photos. With Gemini the smartest free models are asked first, and a second question checks the
// outfits before she sees them. The code checks them too: her own pieces, whole, warm enough.
import type { AppSettings, Category, DayWeather, DiaryEntry, Occasion, Outfit, Season, StyleFeedback, WardrobeItem } from '../types';
import { AILimitError, askAI, geminiFirstAnswer, isAIConfigured, readJson } from './ai';
import { STYLIST_MODELS } from './constants';
import { bestSwap, canLeaveOut, describe, ownPicks } from './ownStylist';
import { describeDetails, isCropped } from './pieceDetails';
import { buildTitle, describeOutfit, isOpenLayer, pieceLabel, skippedPairings } from './outfits';
import { outfitKey, type StyleProfile } from './styleProfile';
import type { TasteModel } from './tasteModel';
import { addDays, formatTemp, weatherLabel, type TempUnit } from './weather';
import { isLightJacket, isRainy, isSnowy, isWarmTop, needsLayer, suitsDay, tempBand, warmEnough } from './weatherStyle';

export interface OutfitPick {
  itemIds: string[];
  title: string;
  why: string;
  /** How to wear each piece, by item id. Only where there's something real to say. */
  notes: Record<string, string>;
  by: 'ai' | 'app';
  /** Whether the stylist had details from the photos to go on when it picked this. */
  sawDetails?: boolean;
  /** Pieces she took off it for today, so she can put them back. */
  leftOut?: string[];
  /** Pieces she swapped away, so the next swap brings one she hasn't seen. */
  swappedOut?: string[];
}

/** What a piece she can leave out is for: a layer, a hat or a bag. */
const extraKind = (i: WardrobeItem) => (i.category === 'accessories' ? i.subcategory : 'layer');

/** The outfit without these pieces, or whole again with none, with its words to match. */
export function leaveOut(pick: OutfitPick, ids: readonly string[], ctx: StylistContext): OutfitPick {
  const byId = new Map(ctx.items.map((i) => [i.id, i]));
  const all = [...pick.itemIds, ...(pick.leftOut ?? [])];
  const pieces = all.filter((id) => !ids.includes(id)).map((id) => byId.get(id)).filter((i): i is WardrobeItem => Boolean(i));
  const { itemIds, why, notes } = describe(ctx, pieces);
  return { ...pick, itemIds, why, notes, leftOut: ids.length ? [...ids] : undefined };
}

/** The outfit with another piece in this one's place, or as it is when there's no other. */
export function swapPiece(pick: OutfitPick, id: string, ctx: StylistContext): OutfitPick {
  const byId = new Map(ctx.items.map((i) => [i.id, i]));
  const pieces = pick.itemIds.map((p) => byId.get(p)).filter((i): i is WardrobeItem => Boolean(i));
  const piece = byId.get(id);
  const tried = [...(pick.swappedOut ?? []), id];
  const other = piece && bestSwap(ctx, todaysPool(ctx), pieces, piece, tried);
  if (!other) return pick;
  const { itemIds, title, why, notes } = describe(ctx, pieces.map((i) => (i === piece ? other : i)));
  // Once every one has been round, they all count as new again.
  return { ...pick, itemIds, title, why, notes, swappedOut: tried.includes(other.id) ? [id] : tried };
}

/** The next outfit, without the kinds of piece she left out of the last one: no hoodie today means none on the next idea either. */
export function leaveOutLike(next: OutfitPick, last: OutfitPick | undefined, ctx: StylistContext): OutfitPick {
  if (!last?.leftOut?.length) return next;
  const byId = new Map(ctx.items.map((i) => [i.id, i]));
  const pieces = next.itemIds.map((id) => byId.get(id)).filter((i): i is WardrobeItem => Boolean(i));
  const kinds = new Set(last.leftOut.map((id) => byId.get(id)).filter((i): i is WardrobeItem => Boolean(i)).map(extraKind));
  const ids = pieces.filter((i) => canLeaveOut(i, pieces) && kinds.has(extraKind(i))).map((i) => i.id);
  return ids.length ? leaveOut(next, ids, ctx) : next;
}

/** Why asking the AI brought nothing. */
export type StylistProblem = 'limit' | 'failed' | 'rejected';

export interface StylistContext {
  items: WardrobeItem[];
  /** Today, YYYY-MM-DD. */
  date: string;
  day: DayWeather | null;
  unit: TempUnit;
  plan: Occasion;
  rules: string;
  profile: StyleProfile;
  tasteModel?: TasteModel | null;
  likeness?: ReadonlyMap<string, number>;
  diary: DiaryEntry[];
  feedback: StyleFeedback[];
  outfits: Outfit[];
  styleWords: string[];
}

export const DAY_PLANS: Array<{ id: Occasion; label: string }> = [
  { id: 'casual', label: 'Regular day' },
  { id: 'work', label: 'Work' },
  { id: 'evening', label: 'Going out' },
  { id: 'weekend', label: 'Weekend' },
  { id: 'athletic', label: 'Workout' },
];

const OUTFITS_PER_ASK = 4;
/** How long each question may take. The smart models are often busy, so the backup joins in time. */
const PICK_WAIT = { stepMs: 5_000, backupAfterMs: 22_000, giveUpMs: 45_000 };
/** The second check is worth a short wait. Without an answer, the outfits show as they are. */
const CHECK_WAIT = { stepMs: 4_000, backupAfterMs: 10_000, giveUpMs: 20_000 };
/** An OpenAI model that hangs. After this long the on-device outfit maker picks. */
const OPENAI_WAIT_MS = 30_000;

function seasonOf(date: string): Season {
  const month = Number(date.slice(5, 7));
  return month <= 2 || month === 12 ? 'winter' : month <= 5 ? 'spring' : month <= 8 ? 'summer' : 'fall';
}

/** Whether these pieces make at least one outfit. */
function dressable(pieces: WardrobeItem[]): boolean {
  const has = (c: string) => pieces.some((i) => i.category === c);
  return has('dresses') || (has('tops') && has('bottoms'));
}

/** Ids worn in the `days` before today (today itself doesn't count). */
function wornLately(diary: DiaryEntry[], date: string, days: number): Set<string> {
  const from = addDays(date, -days);
  return new Set(diary.filter((d) => d.date >= from && d.date < date).flatMap((d) => d.itemIds));
}

/** The pieces that suit today: right for the weather or the season, tops worn lately left out. */
export function todaysPool({ items, date, day, diary, plan }: Pick<StylistContext, 'items' | 'date' | 'day' | 'diary'> & { plan?: Occasion }): WardrobeItem[] {
  const season = seasonOf(date);
  const band = day && tempBand(day);
  // A fall jacket still beats no jacket in the cold: it goes over a hoodie (see `underdressed`).
  const layered = band === 'cold' || band === 'freezing';
  const fits = items.filter((i) => (day ? suitsDay(i, day, plan) || (layered && isLightJacket(i)) : !i.seasons.length || i.seasons.includes(season)));
  // Thick jeans on a 90 degree day only when there's little else to wear.
  const heavy = (i: WardrobeItem) => i.category === 'bottoms' && (i.details?.warmth ?? 0) >= 3;
  const lighter = fits.filter((i) => i.category === 'bottoms' && !heavy(i)).length;
  const suits = band === 'hot' && lighter >= OUTFITS_PER_ASK ? fits.filter((i) => !heavy(i)) : fits;
  const pool = dressable(suits) ? suits : items;
  const lately = wornLately(diary, date, 3);
  const rested = pool.filter((i) => (i.category !== 'tops' && i.category !== 'dresses') || !lately.has(i.id));
  return dressable(rested) ? rested : pool;
}

function weatherWords(day: DayWeather, unit: TempUnit): string {
  const parts = [`${formatTemp(day.feelsMax, unit)}${unit} high and ${formatTemp(day.feelsMin, unit)}${unit} low (feels like)`, weatherLabel(day.code).toLowerCase()];
  if (isSnowy(day)) parts.push('snow likely');
  else if (isRainy(day)) parts.push('rain likely');
  if (day.windMax >= 30) parts.push('windy');
  parts.push(needsLayer(day) ? 'an outer layer is needed' : 'no jacket needed');
  return parts.join(', ');
}

export function stylistPrompt(ctx: StylistContext, pool: WardrobeItem[], shown: readonly string[] = [], problems: readonly string[] = []): string {
  const byId = new Map(ctx.items.map((i) => [i.id, i]));
  const words = (ids: string[]) =>
    ids.map((id) => byId.get(id)).filter((i): i is WardrobeItem => Boolean(i)).map((i) => pieceLabel(i).toLowerCase()).join(' + ');
  const list = (rows: string[]) => [...new Set(rows.filter(Boolean))].map((r) => `- ${r}`).join('\n');
  const byVerdict = (v: StyleFeedback['verdict']) =>
    ctx.feedback.filter((f) => f.verdict === v).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((f) => words(f.id.split('|')));
  const liked = list([...ctx.outfits.map((o) => words(o.itemIds)), ...byVerdict('saved')].slice(0, 12));
  const passed = list(byVerdict('skipped').slice(0, 14));
  const seen = list(shown.map((key) => words(key.split('|'))));
  const worn = list([...wornLately(ctx.diary, ctx.date, 7)].map((id) => words([id])));
  const weekday = new Date(`${ctx.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const closet = pool.map((i, n) => {
    const extra = [i.pattern !== 'solid' && i.pattern, i.details && describeDetails(i.details), i.favorite && 'a favorite', isOpenLayer(i) && 'can be worn open as a layer'].filter(Boolean);
    return `${n + 1}. ${i.name} (${[i.subcategory || i.category, i.colors.join('/'), ...extra].join(', ')})`;
  });
  const layer = ctx.day && needsLayer(ctx.day)
    ? 'a jacket or open layer in every outfit, because of the weather (use the same one again rather than leave it out)'
    : 'a jacket or open layer only when the weather or the look calls for it';
  const lightJackets = ctx.day && ['cold', 'freezing'].includes(tempBand(ctx.day)) && pool.some(isLightJacket) && pool.some(isWarmTop)
    ? '\nIt is too cold for a light jacket alone, so wear it over a hoodie or sweater. A hoodie under a jacket is a good look for one or two of the outfits. In the others, a zip hoodie over a tee is the layer, with no jacket.'
    : '';
  return `You are a sharp, practical personal stylist. Pick what this person should wear on ${weekday}, using only pieces from their own closet.
The day: ${DAY_PLANS.find((p) => p.id === ctx.plan)?.label ?? 'Regular day'}.
Weather: ${ctx.day ? weatherWords(ctx.day, ctx.unit) : `unknown, but it is ${seasonOf(ctx.date)}`}.
${ctx.rules.trim() ? `Their own rules, which always come first:\n${ctx.rules.trim()}\n` : ''}${ctx.styleWords.length ? `Their style leans: ${ctx.styleWords.slice(0, 8).join(', ')}.\n` : ''}${liked ? `Outfits they liked:\n${liked}\n` : ''}${passed ? `Outfits they turned down, so avoid ones like these:\n${passed}\n` : ''}${seen ? `Already suggested today, so pick a different top and bottoms:\n${seen}\n` : ''}${worn ? `Worn in the last week, so prefer other pieces:\n${worn}\n` : ''}${problems.length ? `Your last outfits were sent back, so don't repeat these mistakes:\n${list([...problems])}\n` : ''}
Their closet:
${closet.join('\n')}

Pick ${OUTFITS_PER_ASK} complete outfits, best first, each with a different top and different bottoms. Vary the layers and shoes: use the same jacket, shoes, bag or hat in no more than two outfits when there are others to choose from.
Each outfit has exactly one top and one bottom (or one dress), one pair of shoes, ${layer}, and at most one bag or hat, only if it adds something.
A piece that can be worn open as a layer (a zip hoodie, a cardigan) always goes over a top or dress, never on its own.${lightJackets}
Balance the shapes: wide or baggy bottoms want a fitted, cropped or tucked top. A cropped or boxy top is already short, so it stays untucked. Keep to two or three colors that clearly belong together, and let the shoes echo a color in the outfit or stay neutral.
Return ONLY a JSON object:
{ "outfits": [ { "title": "2 to 5 plain words", "why": "one sentence under 20 words on why these pieces work together and suit today's weather", "pieces": [ { "n": closet number, "note": "how to wear this piece in this outfit, or an empty string" } ] } ] }
A note is something to do with that piece that changes how the outfit looks or feels: half-tuck, cuff the hem over the shoes, roll the sleeves, zip it up against the rain. It must be true for that kind of piece and make sense in this weather, so no rolled sleeves or open jackets in the cold or rain. Never call a piece waterproof or warm unless its name says so. Under 12 words, casual, with no emojis and no closet numbers.
Most outfits need only two or three notes. Leave the note empty when there is nothing real to say, and never write filler like "keep clean", "pair with sneakers", "wear facing forward" or "wear crossbody".`;
}

const clean = (value: unknown, max: number): string => {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  return text.length <= max ? text : `${text.slice(0, max).replace(/\s+\S*$/, '')}…`;
};

/** Advice that can't be right: an open jacket in the cold or rain, zipping up buttons, tucking in pants or a top that's cut short. */
function badNote(item: WardrobeItem, note: string, day: DayWeather | null): boolean {
  const raw = day && (isRainy(day) || ['cold', 'freezing'].includes(tempBand(day)));
  if (raw && (item.category === 'outerwear' || isOpenLayer(item)) && /\b(open|unzip(ped)?|unbutton(ed)?)\b/i.test(note) && !/\b(don'?t|no|not|never)\b/i.test(note)) return true;
  const looks = `${item.name} ${item.details?.looks ?? ''}`;
  if (/\bzip/i.test(note) && /\bbutton/i.test(looks) && !/\bzip/i.test(looks)) return true;
  const odd = item.category === 'bottoms' ? !/\b(hems?|cuffs?|ankles?|socks?|boots?|shoes?|sneakers?|high[- ]tops?)\b/i.test(note) : item.category === 'tops' && isCropped(item);
  return odd && /\btuck/i.test(note) && !/\b(don'?t|no|not|never|without)\b/i.test(note);
}

/** Top or dress first, then bottoms, shoes, layers and extras: the order the screen shows. */
function inOrder(pieces: WardrobeItem[]): WardrobeItem[] {
  const tops = pieces.filter((i) => i.category === 'tops');
  const base = tops.find((i) => !isOpenLayer(i)) ?? tops[0];
  const places: Record<Category, number> = { dresses: 0, bottoms: 1, shoes: 2, tops: 3, outerwear: 4, accessories: 5 };
  const place = (i: WardrobeItem) => (i === base ? 0 : places[i.category]);
  return [...pieces].sort((a, b) => place(a) - place(b));
}

/** One top and bottoms (or a dress), shoes when she has any that suit, and no doubles. */
function isWhole(pieces: WardrobeItem[], pool: WardrobeItem[]): boolean {
  const of = (c: string) => pieces.filter((i) => i.category === c);
  const [tops, dresses] = [of('tops'), of('dresses')];
  const layers = tops.filter(isOpenLayer).length;
  // A zip hoodie goes over something, unless hoodies are all she has.
  const bare = !dresses.length && tops.length > 0 && tops.length === layers && pool.some((i) => i.category === 'tops' && !isOpenLayer(i));
  const base = dresses.length
    ? dresses.length === 1 && !of('bottoms').length && tops.length === layers && layers <= 1
    : of('bottoms').length === 1 && (tops.length === 1 || (tops.length === 2 && layers >= 1));
  const shoes = of('shoes').length === 1 || (!of('shoes').length && !pool.some((i) => i.category === 'shoes'));
  return base && !bare && shoes && of('outerwear').length <= 1 && of('accessories').length <= 2;
}

/** A light jacket straight over a tee in real cold, when there's a hoodie or sweater to put under it. */
function underdressed(pieces: WardrobeItem[], pool: WardrobeItem[], day: DayWeather): boolean {
  const band = tempBand(day);
  return (band === 'cold' || band === 'freezing') && pieces.some(isLightJacket) && !pieces.some(isWarmTop) && pool.some(isWarmTop);
}

/** Reads the model's answer, keeping only outfits that are whole, hers, warm enough, and not turned down before. */
export function readPicks(
  raw: string,
  pool: WardrobeItem[],
  skippedKeys: readonly string[],
  shown: readonly string[] = [],
  day: DayWeather | null = null
): OutfitPick[] {
  const { outfits } = readJson<{ outfits?: unknown }>(raw);
  const pairs = skippedPairings(skippedKeys, pool);
  const hasLayer = pool.some((i) => i.category === 'outerwear' || isOpenLayer(i));
  const out: OutfitPick[] = [];
  for (const o of Array.isArray(outfits) ? outfits : []) {
    const rows = Array.isArray(o?.pieces) ? (o.pieces as Array<{ n?: unknown; note?: unknown }>) : [];
    const found = rows.map((r) => ({ item: pool[Number(r?.n) - 1], note: clean(r?.note, 90) }));
    const pieces = found.map((f) => f.item);
    if (!pieces.length || pieces.some((i) => !i) || new Set(pieces).size !== pieces.length || !isWhole(pieces, pool)) continue;
    if (day && ((hasLayer && !warmEnough(pieces, day)) || underdressed(pieces, pool, day))) continue;
    const items = inOrder(pieces);
    const key = outfitKey(items);
    const pair = items.map((i) => i.id).slice(0, 2).join('|');
    if (skippedKeys.includes(key) || pairs.has(pair) || shown.includes(key) || out.some((p) => outfitKey(p.itemIds.map((id) => ({ id }))) === key)) continue;
    out.push({
      itemIds: items.map((i) => i.id),
      title: clean(o.title, 48) || buildTitle(items),
      why: clean(o.why, 170) || describeOutfit(items),
      notes: Object.fromEntries(found.filter((f) => f.note && !badNote(f.item, f.note, day)).map((f) => [f.item.id, f.note])),
      by: 'ai',
      sawDetails: items.some((i) => i.details),
    });
  }
  return out;
}

/** StylerBox's own picks, made on the device. Goes round again when a small closet has nothing new. */
export function appPicks(ctx: StylistContext, shown: readonly string[] = []): OutfitPick[] {
  const pool = todaysPool(ctx);
  const picks = ownPicks(ctx, pool, shown);
  return picks.length || !shown.length ? picks : ownPicks(ctx, pool);
}

function withinWait<T>(answer: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The stylist took too long.')), ms);
  });
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

/** The smartest free Gemini model that answers in good time, or the OpenAI one picked in Settings. */
function askSmart(settings: AppSettings, prompt: string, temperature: number, wait: typeof PICK_WAIT): Promise<string> {
  if (settings.aiProvider !== 'gemini') return withinWait(askAI(settings, prompt, temperature), OPENAI_WAIT_MS);
  const request = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature, responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'low' } },
  };
  return geminiFirstAnswer(settings, request, STYLIST_MODELS, wait);
}

export function checkPrompt(ctx: StylistContext, picks: OutfitPick[]): string {
  const byId = new Map(ctx.items.map((i) => [i.id, i]));
  const outfits = picks.map((p, n) => {
    const rows = p.itemIds.map((id, k) => {
      const i = byId.get(id)!;
      const about = [i.subcategory || i.category, i.colors.join('/'), i.details && describeDetails(i.details)].filter(Boolean).join(', ');
      return `  ${k + 1}. ${i.name} (${about})${p.notes[id] ? ` Tip: "${p.notes[id]}"` : ''}`;
    });
    return `Outfit ${n + 1}: ${p.why}\n${rows.join('\n')}`;
  });
  return `You check a stylist's work before the person sees it. Be fair: reject an outfit only for a real mistake, not because you'd have picked something else. Relaxed, sporty and streetwear looks are fine unless the day or the rules say otherwise.
The day: ${DAY_PLANS.find((p) => p.id === ctx.plan)?.label ?? 'Regular day'}.
Weather: ${ctx.day ? weatherWords(ctx.day, ctx.unit) : `unknown, but it is ${seasonOf(ctx.date)}`}.
${ctx.rules.trim() ? `Their rules. Breaking one is always a mistake:\n${ctx.rules.trim()}\n` : ''}
${outfits.join('\n\n')}

Real mistakes: breaking a rule, too cold or too warm for the weather, pieces far apart in how dressy they are, colors or patterns that fight, shapes that don't work together, or wrong for the day.
Also find tips that are wrong or say nothing useful, like tucking in a cropped top. List those in badTips; a bad tip alone is not a reason to reject the outfit.
Return ONLY a JSON object with one entry for each outfit:
{ "checks": [ { "outfit": outfit number, "ok": true or false, "problem": "the mistake in under 15 words, or empty", "badTips": [numbers of the pieces whose tip should go] } ] }`;
}

/** Takes out the outfits the check rejected, and the tips it found wrong. No verdict means it's fine. */
export function applyCheck(raw: string, picks: OutfitPick[]): { picks: OutfitPick[]; problems: string[] } {
  const { checks } = readJson<{ checks?: unknown }>(raw);
  const rows = Array.isArray(checks) ? (checks as Array<{ outfit?: unknown; ok?: unknown; problem?: unknown; badTips?: unknown } | null>) : [];
  const kept: OutfitPick[] = [];
  const problems: string[] = [];
  picks.forEach((pick, n) => {
    const row = rows.find((r) => Number(r?.outfit) === n + 1);
    if (row?.ok === false) {
      problems.push(clean(row.problem, 120) || 'The pieces did not work together');
      return;
    }
    const wrong = new Set((Array.isArray(row?.badTips) ? row.badTips : []).map((k) => pick.itemIds[Number(k) - 1]));
    kept.push({ ...pick, notes: Object.fromEntries(Object.entries(pick.notes).filter(([id]) => !wrong.has(id))) });
  });
  return { picks: kept, problems };
}

/** The second check. Only with Gemini, where it's free; an OpenAI key would be charged for it. */
async function secondCheck(ctx: StylistContext, settings: AppSettings, picks: OutfitPick[]): Promise<{ picks: OutfitPick[]; problems: string[] }> {
  if (settings.aiProvider !== 'gemini' || !picks.length) return { picks, problems: [] };
  try {
    return applyCheck(await askSmart(settings, checkPrompt(ctx, picks), 0.1, CHECK_WAIT), picks);
  } catch {
    return { picks, problems: [] };
  }
}

/** Asks the AI for a second opinion. `picks` is empty when it had none, with the reason in `problem`. */
export async function askStylist(
  ctx: StylistContext,
  settings: AppSettings,
  shown: readonly string[] = []
): Promise<{ picks: OutfitPick[]; problem?: StylistProblem }> {
  if (!isAIConfigured(settings) || !dressable(ctx.items)) return { picks: [], problem: 'failed' };
  const pool = todaysPool(ctx);
  const ask = async (problems: string[]) => {
    const answer = await askSmart(settings, stylistPrompt(ctx, pool, shown, problems), 0.8, PICK_WAIT);
    return secondCheck(ctx, settings, readPicks(answer, pool, ctx.profile.skippedKeys, shown, ctx.day));
  };
  try {
    let { picks, problems } = await ask([]);
    // Every outfit was sent back: one more try, told what was wrong.
    if (!picks.length && problems.length) ({ picks, problems } = await ask(problems));
    return picks.length ? { picks } : { picks, problem: problems.length ? 'rejected' : 'failed' };
  } catch (err) {
    return { picks: [], problem: err instanceof AILimitError ? 'limit' : 'failed' };
  }
}
