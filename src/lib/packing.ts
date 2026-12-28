import type { Category, DayWeather, Occasion, Trip, TripDay, WardrobeItem } from '../types';
import type { StyleProfile } from './styleProfile';
import { generateWeatherOutfits, isRainy, isSnowy, tempBand, type WeatherOutfit } from './weatherStyle';
import { formatTemp, type TempUnit } from './weather';

const CATEGORY_ORDER: Category[] = ['outerwear', 'tops', 'dresses', 'bottoms', 'shoes', 'accessories'];

/** Pieces worth wearing again and again on a trip, so they earn a big reuse bonus. */
const REUSABLE: ReadonlySet<Category> = new Set(['bottoms', 'shoes', 'outerwear', 'accessories']);

export interface PackingPlan {
  days: Array<{ date: string; weather: DayWeather; outfit: WeatherOutfit | null }>;
  /** Everything to pack, sorted by category. */
  items: WardrobeItem[];
  tips: string[];
}

export interface PackingOptions {
  occasion?: Occasion | 'all';
  profile?: StyleProfile;
  unit?: TempUnit;
}

/**
 * Picks one outfit per day from the pieces that suit that day's weather, leaning hard on
 * re-wearing bottoms, shoes and jackets so a few pieces mix into many outfits.
 */
export function planPacking(
  items: WardrobeItem[],
  days: DayWeather[],
  options: PackingOptions = {}
): PackingPlan {
  const packed = new Map<string, WardrobeItem>();
  const uses = new Map<string, number>();
  const usedKeys = new Set<string>();
  const plannedDays: PackingPlan['days'] = [];
  let yesterday = new Set<string>();

  days.forEach((day, index) => {
    // A few shuffles widen the choice, so there is room to reuse what's already packed.
    const seen = new Set<string>();
    const candidates: WeatherOutfit[] = [];
    for (let shift = 0; shift < 3; shift++) {
      for (const o of generateWeatherOutfits(items, day, {
        occasion: options.occasion,
        profile: options.profile,
        seedOffset: index + shift * 3,
        reuse: true,
      })) {
        if (!seen.has(o.key)) {
          seen.add(o.key);
          candidates.push(o);
        }
      }
    }

    const packedShoes = [...packed.values()].filter((i) => i.category === 'shoes').length;
    let best: WeatherOutfit | null = null;
    let bestScore = -Infinity;
    for (const c of candidates) {
      let score = c.score;
      for (const it of c.items) {
        const reusable = REUSABLE.has(it.category);
        const timesUsed = uses.get(it.id) ?? 0;
        if (packed.has(it.id)) {
          score += reusable ? 9 : 2;
          // Tops and dresses get worn twice at most on a short trip before they need a wash.
          if (!reusable) score -= timesUsed * 7;
          if (!reusable && yesterday.has(it.id)) score -= 12;
        } else {
          score -= reusable ? 7 : 2;
          if (it.category === 'shoes' && packedShoes >= 2) score -= 14;
        }
      }
      if (usedKeys.has(c.key)) score -= 25;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }

    if (best) {
      usedKeys.add(best.key);
      for (const it of best.items) {
        packed.set(it.id, it);
        uses.set(it.id, (uses.get(it.id) ?? 0) + 1);
      }
      yesterday = new Set(best.items.map((i) => i.id));
    } else {
      yesterday = new Set();
    }
    plannedDays.push({ date: day.date, weather: day, outfit: best });
  });

  const packedItems = [...packed.values()].sort(
    (a, b) =>
      CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) ||
      a.name.localeCompare(b.name)
  );

  return { days: plannedDays, items: packedItems, tips: packingTips(days, plannedDays, options.unit ?? 'F') };
}

/** Plain-language reminders for things a wardrobe app can't see, like an umbrella. */
export function packingTips(days: DayWeather[], planned: PackingPlan['days'], unit: TempUnit): string[] {
  if (!days.length) return [];
  const tips: string[] = [];
  const high = Math.max(...days.map((d) => d.tempMax));
  const low = Math.min(...days.map((d) => d.tempMin));
  const rainyDays = days.filter(isRainy).length;
  const snowyDays = days.filter(isSnowy).length;
  const bands = new Set(days.map(tempBand));

  if (snowyDays) tips.push(`Snow is likely on ${snowyDays} day${snowyDays === 1 ? '' : 's'}: warm socks, gloves and boots with grip.`);
  else if (rainyDays) tips.push(`Rain is likely on ${rainyDays} day${rainyDays === 1 ? '' : 's'}: pack an umbrella or a rain jacket.`);
  if (high - low >= 12) tips.push(`Temperatures swing from ${formatTemp(low, unit)} to ${formatTemp(high, unit)}, so pack layers you can take off.`);
  if (bands.has('freezing') || bands.has('cold')) tips.push(`Lows reach ${formatTemp(low, unit)}: wear your bulkiest coat and shoes on travel day to save space.`);
  if (bands.has('hot')) tips.push(`Highs reach ${formatTemp(high, unit)}: sunscreen, sunglasses and a hat.`);
  if (days.some((d) => d.typical)) tips.push("Some days are past the 16-day forecast, so they use last year's weather. Rebuild closer to the trip for the real forecast.");
  const empty = planned.filter((p) => !p.outfit).length;
  if (empty) tips.push(`Nothing in your wardrobe suits ${empty} day${empty === 1 ? '' : 's'} yet. Add a few pieces for that weather.`);
  if (days.length >= 5) tips.push('Plan one laundry stop, or pack a travel wash, for a lighter bag.');
  return tips;
}

/** Turns a plan into a trip that can be saved, keeping ticks for pieces still on the list. */
export function tripFromPlan(
  plan: PackingPlan,
  base: Omit<Trip, 'days' | 'itemIds' | 'packedIds' | 'tips' | 'updatedAt'>,
  previouslyPacked: string[] = []
): Trip {
  const itemIds = plan.items.map((i) => i.id);
  const days: TripDay[] = plan.days.map((d) => ({
    date: d.date,
    weather: d.weather,
    itemIds: d.outfit ? d.outfit.items.map((i) => i.id) : [],
    ...(d.outfit ? { title: d.outfit.title, note: d.outfit.weatherNote } : {}),
  }));
  return {
    ...base,
    days,
    itemIds,
    packedIds: previouslyPacked.filter((id) => itemIds.includes(id)),
    tips: plan.tips,
    updatedAt: new Date().toISOString(),
  };
}

/** How many different outfits the packed pieces make, counted from the plan. */
export function outfitCount(trip: Pick<Trip, 'days'>): number {
  return new Set(trip.days.filter((d) => d.itemIds.length).map((d) => [...d.itemIds].sort().join('|'))).size;
}
