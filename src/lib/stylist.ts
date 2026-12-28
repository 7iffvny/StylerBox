// The stylist behind Today: one full outfit for the day, picked from her closet. With an AI key
// it asks the model for three at once, so "Something else" is instant and spends no extra free
// calls. It sends only the pieces' names, types and colors, never photos. Whatever comes back is
// checked against the closet before she sees it. With no key, or when the free limit is used up,
// the on-device outfit maker picks instead.
import type { AppSettings, Category, DayWeather, DiaryEntry, Occasion, Outfit, Season, StyleFeedback, WardrobeItem } from '../types';
import { AILimitError, askAI, isAIConfigured, readJson } from './ai';
import { buildTitle, describeOutfit, generateOutfitSuggestions, isOpenLayer, pieceLabel, skippedPairings } from './outfits';
import { outfitKey, type StyleProfile } from './styleProfile';
import type { TasteModel } from './tasteModel';
import { addDays, formatTemp, weatherLabel, type TempUnit } from './weather';
import { generateWeatherOutfits, isRainy, isSnowy, needsLayer, suitsDay, warmEnough } from './weatherStyle';

export interface OutfitPick {
  itemIds: string[];
  title: string;
  why: string;
  /** How to wear each piece, by item id. The on-device picks have few of these. */
  notes: Record<string, string>;
  by: 'ai' | 'app';
}

/** Why the on-device outfit maker picked although an AI key is set. */
export type StylistProblem = 'limit' | 'failed';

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

const OUTFITS_PER_ASK = 3;
/** A busy model can hang. After this long the on-device outfit maker picks, so she isn't left waiting. */
const STYLIST_WAIT_MS = 30_000;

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
  const suits = items.filter((i) => (day ? suitsDay(i, day, plan) : !i.seasons.length || i.seasons.includes(season)));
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

export function stylistPrompt(ctx: StylistContext, pool: WardrobeItem[], shown: readonly string[] = []): string {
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
    const extra = [i.pattern !== 'solid' && i.pattern, i.favorite && 'a favorite', isOpenLayer(i) && 'can be worn open as a layer'].filter(Boolean);
    return `${n + 1}. ${i.name} (${[i.subcategory || i.category, i.colors.join('/'), ...extra].join(', ')})`;
  });
  const layer = ctx.day && needsLayer(ctx.day)
    ? 'a jacket or open layer in every outfit, because of the weather (use the same one again rather than leave it out)'
    : 'a jacket or open layer only when the weather or the look calls for it';
  return `You are a sharp, practical personal stylist. Pick what this person should wear on ${weekday}, using only pieces from their own closet.
The day: ${DAY_PLANS.find((p) => p.id === ctx.plan)?.label ?? 'Regular day'}.
Weather: ${ctx.day ? weatherWords(ctx.day, ctx.unit) : `unknown, but it is ${seasonOf(ctx.date)}`}.
${ctx.rules.trim() ? `Their own rules, which always come first:\n${ctx.rules.trim()}\n` : ''}${ctx.styleWords.length ? `Their style leans: ${ctx.styleWords.slice(0, 8).join(', ')}.\n` : ''}${liked ? `Outfits they liked:\n${liked}\n` : ''}${passed ? `Outfits they turned down, so avoid ones like these:\n${passed}\n` : ''}${seen ? `Already suggested today, so pick a different top and bottoms:\n${seen}\n` : ''}${worn ? `Worn in the last week, so prefer other pieces:\n${worn}\n` : ''}
Their closet:
${closet.join('\n')}

Pick ${OUTFITS_PER_ASK} complete outfits, best first, each with a different top and different bottoms. Vary the jackets and shoes when you can.
Each outfit has exactly one top and one bottom (or one dress), one pair of shoes, ${layer}, and at most one bag or hat, only if it adds something.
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

/** Advice that can't be right: tucking in a top that's cut short. */
function badNote(item: WardrobeItem, note: string): boolean {
  return item.category === 'tops' && /\b(crop(ped)?|boxy)\b/i.test(`${item.name} ${item.subcategory}`) && /\btuck/i.test(note) && !/\b(don'?t|no|not|never|without)\b/i.test(note);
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
  const base = dresses.length
    ? dresses.length === 1 && !of('bottoms').length && tops.length === layers && layers <= 1
    : of('bottoms').length === 1 && (tops.length === 1 || (tops.length === 2 && layers >= 1));
  const shoes = of('shoes').length === 1 || (!of('shoes').length && !pool.some((i) => i.category === 'shoes'));
  return base && shoes && of('outerwear').length <= 1 && of('accessories').length <= 2;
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
    if (day && hasLayer && !warmEnough(pieces, day)) continue;
    const items = inOrder(pieces);
    const key = outfitKey(items);
    const pair = items.map((i) => i.id).slice(0, 2).join('|');
    if (skippedKeys.includes(key) || pairs.has(pair) || shown.includes(key) || out.some((p) => outfitKey(p.itemIds.map((id) => ({ id }))) === key)) continue;
    out.push({
      itemIds: items.map((i) => i.id),
      title: clean(o.title, 48) || buildTitle(items),
      why: clean(o.why, 170) || describeOutfit(items),
      notes: Object.fromEntries(found.filter((f) => f.note && !badNote(f.item, f.note)).map((f) => [f.item.id, f.note])),
      by: 'ai',
    });
  }
  return out;
}

/** The on-device outfit maker's picks, for when there's no AI key or it can't answer. */
export function appPicks(ctx: StylistContext, shown: readonly string[] = []): OutfitPick[] {
  const pool = todaysPool(ctx);
  for (const seedOffset of [shown.length, shown.length + 1, shown.length + 2]) {
    const options = { occasion: ctx.plan, seedOffset, profile: ctx.profile, tasteModel: ctx.tasteModel, likeness: ctx.likeness };
    const ideas: Array<{ items: WardrobeItem[]; title: string; note: string; weatherNote?: string }> = ctx.day
      ? generateWeatherOutfits(pool, ctx.day, options)
      : generateOutfitSuggestions(pool, options);
    const picks = ideas
      .filter((s) => !shown.includes(outfitKey(s.items)))
      .map((s) => ({
        itemIds: s.items.map((i) => i.id),
        title: s.title,
        why: [s.note, s.weatherNote].filter(Boolean).join(' · '),
        notes: Object.fromEntries(s.items.slice(1).filter(isOpenLayer).map((i) => [i.id, 'Wear it open as a layer'])),
        by: 'app' as const,
      }));
    if (picks.length) return picks;
  }
  // A small closet runs out of new ones: go round again.
  return shown.length ? appPicks(ctx) : [];
}

function withinWait<T>(answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The stylist took too long.')), STYLIST_WAIT_MS);
  });
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

/** Outfits for today, best first: the AI stylist's when it can answer, else the app's own. */
export async function pickToday(
  ctx: StylistContext,
  settings: AppSettings,
  shown: readonly string[] = []
): Promise<{ picks: OutfitPick[]; problem?: StylistProblem }> {
  if (!isAIConfigured(settings) || !dressable(ctx.items)) return { picks: appPicks(ctx, shown) };
  try {
    const pool = todaysPool(ctx);
    const answer = await withinWait(askAI(settings, stylistPrompt(ctx, pool, shown), 0.8));
    const picks = readPicks(answer, pool, ctx.profile.skippedKeys, shown, ctx.day);
    if (picks.length) return { picks };
    return { picks: appPicks(ctx, shown), problem: 'failed' };
  } catch (err) {
    return { picks: appPicks(ctx, shown), problem: err instanceof AILimitError ? 'limit' : 'failed' };
  }
}
