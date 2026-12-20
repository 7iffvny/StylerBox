import type { Occasion, Season, WardrobeItem } from '../types';
import { colorHarmonyScore, generateOutfitSuggestions, type SuggestedOutfit } from './outfits';
import { outfitSeasons } from './seasons';
import type { StyleProfile } from './styleProfile';
import type { TasteModel } from './tasteModel';
import { isSnowCode, type DayWeather } from './weather';

export type TempBand = 'freezing' | 'cold' | 'cool' | 'mild' | 'warm' | 'hot';

/** The seasons whose clothes suit each kind of day. */
export const BAND_SEASONS: Record<TempBand, Season[]> = {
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
export function daytimeFeel(day: DayWeather): number {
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

/** Small nudges toward pieces that suit the day especially well. 0 is neutral. */
export function weatherBonus(item: WardrobeItem, day: DayWeather): number {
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

function bestLayer(pool: WardrobeItem[], combo: WardrobeItem[], day: DayWeather): WardrobeItem | undefined {
  const layers = pool.filter((i) => i.category === 'outerwear');
  if (!layers.length) return undefined;
  const main = combo.find((i) => i.category === 'tops' || i.category === 'dresses') ?? combo[0];
  const rank = (i: WardrobeItem) => weatherBonus(i, day) * 0.1 + (main ? colorHarmonyScore(main, i) : 0);
  return [...layers].sort((a, b) => rank(b) - rank(a))[0];
}

/** A short line that says why the outfit suits the weather. */
export function weatherNote(day: DayWeather): string {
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
}

export interface WeatherOutfit extends SuggestedOutfit {
  weatherNote: string;
}

/**
 * Outfit ideas for one day's weather. Only pieces that suit the day are used, a layer is added
 * when it's cold or wet and dropped when it's hot, then the usual color and style scoring applies.
 */
export function generateWeatherOutfits(
  items: WardrobeItem[],
  day: DayWeather,
  options: WeatherOutfitOptions = {}
): WeatherOutfit[] {
  const pool = items.filter((i) => itemFitsWeather(i, day));
  const anchor = options.anchorItemId ? items.find((i) => i.id === options.anchorItemId) : undefined;
  if (anchor && !pool.includes(anchor)) pool.unshift(anchor);
  const hasBase = pool.some((i) => i.category === 'dresses') ||
    (pool.some((i) => i.category === 'tops') && pool.some((i) => i.category === 'bottoms'));
  if (!hasBase) return [];

  const base = generateOutfitSuggestions(pool, {
    occasion: options.occasion,
    anchorItemId: options.anchorItemId,
    seedOffset: options.seedOffset,
    profile: options.profile,
    avoidIds: options.avoidIds,
    tasteModel: options.tasteModel,
    likeness: options.likeness,
  });

  const layer = needsLayer(day);
  const band = tempBand(day);
  const note = weatherNote(day);
  const skipped = new Set(options.profile?.skippedKeys ?? []);
  const seen = new Set<string>();
  const out: WeatherOutfit[] = [];

  for (const s of base) {
    let combo = [...s.items];
    // generateOutfitSuggestions falls back to every piece when the filtered pool is tiny; keep it honest.
    combo = combo.filter((i) => i === anchor || itemFitsWeather(i, day));
    if (!combo.some((i) => i.category === 'dresses' || i.category === 'tops')) continue;
    const hasLayer = combo.some((i) => i.category === 'outerwear');
    if (layer && !hasLayer) {
      const extra = bestLayer(pool, combo, day);
      if (extra) combo.push(extra);
    } else if (!layer && hasLayer && (band === 'warm' || band === 'hot') && anchor?.category !== 'outerwear') {
      combo = combo.filter((i) => i.category !== 'outerwear');
    }
    const key = combo.map((i) => i.id).sort().join('|');
    if (seen.has(key) || skipped.has(key)) continue;
    seen.add(key);
    const bonus = combo.reduce((sum, i) => sum + weatherBonus(i, day), 0);
    const missingLayer = layer && !combo.some((i) => i.category === 'outerwear');
    out.push({
      ...s,
      key,
      items: combo,
      seasons: outfitSeasons(combo),
      score: Math.max(1, Math.min(99, Math.round(s.score + Math.min(6, bonus) - (missingLayer ? 8 : 0)))),
      weatherNote: missingLayer ? `${note} · add a jacket if you have one` : note,
    });
  }
  return out.sort((a, b) => b.score - a.score);
}
