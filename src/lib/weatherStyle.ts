import type { Occasion, Season, WardrobeItem } from '../types';
import { generateOutfitSuggestions, isOpenLayer, pieceLabel, type SuggestedOutfit } from './outfits';
import type { StyleProfile } from './styleProfile';
import type { TasteModel } from './tasteModel';
import { isSnowCode, type DayWeather } from './weather';

export type TempBand = 'freezing' | 'cold' | 'cool' | 'mild' | 'warm' | 'hot';

/** The seasons whose clothes suit each kind of day. */
const BAND_SEASONS: Record<TempBand, Season[]> = {
  freezing: ['winter'],
  cold: ['winter', 'fall'],
  cool: ['fall', 'spring', 'winter'],
  mild: ['spring', 'fall'],
  warm: ['summer', 'spring'],
  hot: ['summer'],
};

export const BAND_LABEL: Record<TempBand, string> = {
  freezing: 'Freezing',
  cold: 'Cold',
  cool: 'Cool',
  mild: 'Mild',
  warm: 'Warm',
  hot: 'Hot',
};

/** How warm the day feels while she's out: mostly the high, a bit of the low. */
function daytimeFeel(day: DayWeather): number {
  return day.feelsMax * 0.65 + day.feelsMin * 0.35;
}

export function tempBand(day: DayWeather): TempBand {
  const t = daytimeFeel(day);
  if (t <= 0) return 'freezing';
  if (t < 8) return 'cold';
  if (t < 14) return 'cool';
  if (t < 20) return 'mild';
  if (t < 27) return 'warm';
  return 'hot';
}

export function isRainy(day: DayWeather): boolean {
  return day.rainChance >= 50 || day.precipMm >= 2;
}

export function isSnowy(day: DayWeather): boolean {
  return isSnowCode(day.code) || (isRainy(day) && day.tempMax <= 1);
}

/** True when a jacket or coat belongs in the outfit. */
export function needsLayer(day: DayWeather): boolean {
  const band = tempBand(day);
  if (band === 'freezing' || band === 'cold' || band === 'cool') return true;
  if (band === 'mild') return isRainy(day) || day.windMax >= 30 || day.feelsMin < 10;
  if (band === 'warm') return isRainy(day) && day.feelsMin < 16;
  return false;
}

function itemText(item: WardrobeItem): string {
  return `${item.name} ${item.subcategory} ${item.notes ?? ''}`.toLowerCase();
}

const HEAT_ONLY = /\b(shorts?|tank|tanks|cami|camisole|sleeveless|sandals?|slides?|flip[- ]?flops?|espadrilles?|swim\w*|bikini|sundress|sun ?hat|straw|linen|mini skirt|romper)\b/;
const COLD_ONLY = /\b(puffer|parka|peacoat|pea coat|overcoat|shearling|sherpa|fleece|beanie|gloves?|mittens?|earmuffs?|thermal|heattech|turtleneck|wool|merino|cashmere|insulated|quilted|down jacket|down coat)\b|\b(?<!trench |rain )coat\b|\bboots?\b(?![- ]?cut)/;
/** Only for real cold: too much on a cool 10 to 14 °C day. */
const DEEP_COLD = /\b(puffer|parka|shearling|insulated|down jacket|down coat|beanie|gloves?|mittens?|earmuffs?|thermal|heattech)\b/;
const WARM_LAYER = /\b(sweater|jumper|pullover|cardigan|hoodie|sweatshirt|sweatpants|joggers|flannel|corduroy|knit)\b/;
const OPEN_OR_DELICATE = /\b(sandals?|slides?|flip[- ]?flops?|espadrilles?|suede|satin|silk|canvas)\b/;
const RAIN_READY = /\b(rain|waterproof|water[- ]resistant|trench|anorak|windbreaker|shell|gore[- ]?tex|boots?|wellies|duck)\b/;
const SNOW_READY = /\b(boots?|puffer|parka|down|insulated|thermal|heattech|beanie|gloves?|scarf|wool)\b/;
const OPEN_SHOES = /\b(heels?|flats?|loafers?|sandals?|slides?|mules?|ballet)\b/;

/** Whether a piece makes sense to wear on this day at all. */
export function itemFitsWeather(item: WardrobeItem, day: DayWeather): boolean {
  const band = tempBand(day);
  const text = itemText(item);
  const chilly = band === 'freezing' || band === 'cold' || band === 'cool';
  const balmy = band === 'warm' || band === 'hot';

  if (chilly && HEAT_ONLY.test(text)) return false;
  if (balmy && COLD_ONLY.test(text)) return false;
  if ((band === 'cool' || band === 'mild') && DEEP_COLD.test(text)) return false;
  if (band === 'hot' && WARM_LAYER.test(text)) return false;
  if (isRainy(day) && OPEN_OR_DELICATE.test(text) && item.category === 'shoes') return false;
  if (isSnowy(day) && item.category === 'shoes' && OPEN_SHOES.test(text)) return false;

  // Pieces tagged for every season (or none) go anywhere; otherwise the seasons must overlap.
  if (item.seasons.length === 0 || item.seasons.length === 4) return true;
  const ok = BAND_SEASONS[band];
  return item.seasons.some((s) => ok.includes(s));
}

/** Whether a piece suits the day and the plan: on a chilly day a sports bra is only for a workout. */
export function suitsDay(item: WardrobeItem, day: DayWeather, plan?: Occasion | 'all'): boolean {
  if (!itemFitsWeather(item, day)) return false;
  // What its photo showed catches what its name doesn't say, like a linen pair called "Easy Pant".
  const band = tempBand(day);
  const clothes = item.category !== 'shoes' && item.category !== 'accessories';
  if (item.category === 'shoes' && isRainy(day) && /\b(suede|canvas|satin)\b/.test(item.details?.fabric ?? '')) return false;
  if (clothes && item.details?.warmth === 5 && (band === 'warm' || band === 'hot')) return false;
  if ((item.category === 'bottoms' || item.category === 'dresses') && item.details?.warmth === 1 && (band === 'cold' || band === 'freezing')) return false;
  const bra = item.subcategory === 'Sports Bra' || /\b(sports? bra|bralette)\b/i.test(item.name);
  return !bra || plan === 'athletic' || !['freezing', 'cold', 'cool'].includes(band);
}

/** A jacket kept for spring and fall. In real cold it only works over a hoodie or sweater. */
export function isLightJacket(item: WardrobeItem): boolean {
  return item.category === 'outerwear' && item.seasons.includes('fall') && !item.seasons.includes('winter') && item.details?.warmth !== 1;
}

/** A hoodie, sweater or anything else that keeps you warm under a light jacket. */
export function isWarmTop(item: WardrobeItem): boolean {
  return item.category === 'tops' && (WARM_LAYER.test(itemText(item)) || (item.details?.warmth ?? 0) >= 4);
}

/** Small nudges toward pieces that suit the day especially well. 0 is neutral. */
function weatherBonus(item: WardrobeItem, day: DayWeather): number {
  const text = itemText(item);
  const band = tempBand(day);
  let bonus = 0;
  if (isRainy(day) && RAIN_READY.test(text)) bonus += 3;
  if (isSnowy(day) && SNOW_READY.test(text)) bonus += 3;
  if ((band === 'freezing' || band === 'cold') && (COLD_ONLY.test(text) || WARM_LAYER.test(text))) bonus += 2;
  if (band === 'hot' && HEAT_ONLY.test(text)) bonus += 2;
  // Pieces tagged for exactly this kind of weather beat all-rounders a little.
  if (item.seasons.length > 0 && item.seasons.length < 4 && item.seasons.some((s) => BAND_SEASONS[band].includes(s))) {
    bonus += 1;
  }
  return bonus;
}

/** Whether an outfit has the layer the day calls for. On a cool or mild day a warm top is enough. */
export function warmEnough(pieces: WardrobeItem[], day: DayWeather): boolean {
  if (!needsLayer(day) || pieces.some((i) => i.category === 'outerwear' || isOpenLayer(i))) return true;
  const band = tempBand(day);
  return band !== 'freezing' && band !== 'cold' && !isRainy(day) && pieces.some((i) => i.category === 'tops' && WARM_LAYER.test(itemText(i)));
}

/** A short line that says why the outfit suits the weather. */
function weatherNote(day: DayWeather): string {
  const band = tempBand(day);
  const parts: string[] = [];
  if (isSnowy(day)) parts.push('Snow-ready');
  else if (isRainy(day)) parts.push(`Rain-ready (${Math.round(day.rainChance)}% chance)`);
  if (needsLayer(day)) parts.push(band === 'freezing' || band === 'cold' ? 'Bundle up' : 'With a layer');
  else if (band === 'hot') parts.push('Light and breezy');
  else if (band === 'warm') parts.push('No jacket needed');
  if (day.tempMax - day.tempMin >= 11 && !needsLayer(day)) parts.push('Cool morning, bring a layer');
  return parts.join(' · ') || `${BAND_LABEL[band]} day`;
}

export interface WeatherOutfitOptions {
  occasion?: Occasion | 'all';
  anchorItemId?: string;
  seedOffset?: number;
  profile?: StyleProfile;
  /** Pieces the ideas on screen already use; a shuffle passes over them when it can. */
  avoidIds?: ReadonlySet<string>;
  tasteModel?: TasteModel | null;
  likeness?: ReadonlyMap<string, number>;
  /** For packing: the same coat and shoes on every day, instead of sharing them out. */
  reuse?: boolean;
}

export interface WeatherOutfit extends SuggestedOutfit {
  weatherNote: string;
}

/**
 * Outfit ideas for one day's weather. Only pieces that suit the day are used, layers go on when
 * it's cold or wet and stay off when it's hot, then the usual color and style scoring applies.
 */
export function generateWeatherOutfits(
  items: WardrobeItem[],
  day: DayWeather,
  options: WeatherOutfitOptions = {}
): WeatherOutfit[] {
  const pool = items.filter((i) => suitsDay(i, day, options.occasion));
  const anchor = options.anchorItemId ? items.find((i) => i.id === options.anchorItemId) : undefined;
  if (anchor && !pool.includes(anchor)) pool.unshift(anchor);
  const hasBase = pool.some((i) => i.category === 'dresses') ||
    (pool.some((i) => i.category === 'tops') && pool.some((i) => i.category === 'bottoms'));
  if (!hasBase) return [];

  const layer = needsLayer(day);
  const band = tempBand(day);
  const balmy = band === 'warm' || band === 'hot';
  const base = generateOutfitSuggestions(pool, {
    occasion: options.occasion,
    anchorItemId: options.anchorItemId,
    seedOffset: options.seedOffset,
    profile: options.profile,
    avoidIds: options.avoidIds,
    tasteModel: options.tasteModel,
    likeness: options.likeness,
    layers: layer ? 'every' : balmy ? 'none' : 'some',
    suits: (i) => weatherBonus(i, day),
    reuse: options.reuse,
  });

  const note = weatherNote(day);
  const coat = pool.find((i) => i.category === 'outerwear');
  const bitter = band === 'freezing' || band === 'cold';
  const out: WeatherOutfit[] = [];

  for (const s of base) {
    // generateOutfitSuggestions falls back to every piece when the filtered pool is tiny; keep it honest.
    if (!s.items.every((i) => i === anchor || itemFitsWeather(i, day))) continue;
    const bonus = s.items.reduce((sum, i) => sum + weatherBonus(i, day), 0);
    // A hoodie or sweater is enough on a cool day; real cold and rain need a jacket over it.
    const warm = s.items.some((i) => i.category === 'tops' && (isOpenLayer(i) || WARM_LAYER.test(itemText(i))));
    const covered = s.items.some((i) => i.category === 'outerwear') || (warm && !bitter && !isRainy(day));
    const missingLayer = layer && !covered;
    const advice = coat ? `wear your ${pieceLabel(coat).toLowerCase()} over it` : 'add a jacket if you have one';
    out.push({
      ...s,
      score: Math.max(1, Math.min(99, Math.round(s.score + Math.min(6, bonus) - (missingLayer ? 8 : 0)))),
      weatherNote: missingLayer ? `${note} · ${advice}` : note,
    });
  }
  return out.sort((a, b) => b.score - a.score);
}
