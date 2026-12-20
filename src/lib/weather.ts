/**
 * Weather from Open-Meteo: free, no key, no sign-up, and it allows calls straight from the browser.
 * Forecasts reach 16 days ahead. For trip days further out, we use the same dates last year
 * from Open-Meteo's history as "typical weather".
 * All temperatures are kept in °C and only turned into °F for display.
 */

import type { DayWeather } from '../types';

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';
const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';

/** Open-Meteo forecasts cover today plus 15 more days. */
export const FORECAST_DAYS = 16;
/** Longest trip we plan for, to keep the list sensible. */
export const MAX_TRIP_DAYS = 21;

export interface Place {
  /** Short name, e.g. "Paris". */
  name: string;
  /** Name with region and country, e.g. "Paris, Île-de-France, France". */
  label: string;
  latitude: number;
  longitude: number;
}

export type { DayWeather };

export type TempUnit = 'F' | 'C';

export interface WeatherPrefs {
  place?: Place;
  unit: TempUnit;
}

const PREFS_KEY = 'stylerbox_weather_v1';
const CACHE_KEY = 'stylerbox_weather_cache_v1';
const CACHE_MS = 60 * 60 * 1000;

function defaultUnit(): TempUnit {
  const lang = typeof navigator !== 'undefined' ? navigator.language || '' : '';
  return /^en-(US|LR)$|^my\b/i.test(lang) ? 'F' : 'C';
}

export function loadWeatherPrefs(): WeatherPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<WeatherPrefs>;
      return { unit: saved.unit === 'C' || saved.unit === 'F' ? saved.unit : defaultUnit(), place: isPlace(saved.place) ? saved.place : undefined };
    }
  } catch {
    // fall through to defaults
  }
  return { unit: defaultUnit() };
}

export function saveWeatherPrefs(prefs: WeatherPrefs): void {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}

export function isPlace(value: unknown): value is Place {
  const p = value as Place | undefined;
  return Boolean(
    p && typeof p.name === 'string' && Number.isFinite(p.latitude) && Number.isFinite(p.longitude)
  );
}

export function formatTemp(celsius: number, unit: TempUnit): string {
  const value = unit === 'F' ? celsius * 1.8 + 32 : celsius;
  return `${Math.round(value)}°`;
}

/** Adds days to a YYYY-MM-DD date, without time zone surprises. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return next.toISOString().slice(0, 10);
}

export function daysBetween(start: string, end: string): number {
  const [y1, m1, d1] = start.split('-').map(Number);
  const [y2, m2, d2] = end.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

/** The same calendar day one year earlier; Feb 29 becomes Feb 28. */
export function lastYear(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const day = m === 2 && d === 29 ? 28 : d;
  return `${y - 1}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function weatherLabel(code: number): string {
  if (code === 0) return 'Clear';
  if (code === 1) return 'Mostly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Cloudy';
  if (code === 45 || code === 48) return 'Fog';
  if (code >= 51 && code <= 57) return 'Drizzle';
  if (code >= 61 && code <= 67) return 'Rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return 'Showers';
  if (code === 85 || code === 86) return 'Snow showers';
  if (code >= 95) return 'Thunderstorms';
  return 'Mixed';
}

export function isSnowCode(code: number): boolean {
  return (code >= 71 && code <= 77) || code === 85 || code === 86;
}

export function isWetCode(code: number): boolean {
  return (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { signal });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    throw new Error("Couldn't reach the weather service. Check your connection and try again.");
  }
  if (!res.ok) {
    let reason = '';
    try {
      reason = ((await res.json()) as { reason?: string }).reason || '';
    } catch {
      // ignore
    }
    throw new Error(`The weather service said no (${res.status})${reason ? `: ${reason}` : ''}.`);
  }
  return (await res.json()) as T;
}

interface GeocodeResponse {
  results?: Array<{
    name: string;
    latitude: number;
    longitude: number;
    country?: string;
    admin1?: string;
  }>;
}

/** Finds places by name, e.g. "Tokyo" or "Portland". */
export async function searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
  const name = query.trim();
  if (name.length < 2) return [];
  const url = `${GEOCODE_URL}?name=${encodeURIComponent(name)}&count=6&language=en&format=json`;
  const data = await getJson<GeocodeResponse>(url, signal);
  return (data.results ?? []).map((r) => ({
    name: r.name,
    label: [r.name, r.admin1, r.country].filter((x, i, arr) => x && arr.indexOf(x) === i).join(', '),
    latitude: r.latitude,
    longitude: r.longitude,
  }));
}

interface DailyResponse {
  daily?: {
    time: string[];
    weather_code?: Array<number | null>;
    temperature_2m_max?: Array<number | null>;
    temperature_2m_min?: Array<number | null>;
    apparent_temperature_max?: Array<number | null>;
    apparent_temperature_min?: Array<number | null>;
    precipitation_probability_max?: Array<number | null>;
    precipitation_sum?: Array<number | null>;
    wind_speed_10m_max?: Array<number | null>;
  };
}

const BASE_DAILY = [
  'weather_code',
  'temperature_2m_max',
  'temperature_2m_min',
  'apparent_temperature_max',
  'apparent_temperature_min',
  'precipitation_sum',
  'wind_speed_10m_max',
];

/** Turns an Open-Meteo daily block into days, skipping days with no temperatures. */
export function parseDaily(data: DailyResponse, typical = false): DayWeather[] {
  const d = data.daily;
  if (!d || !Array.isArray(d.time)) return [];
  const days: DayWeather[] = [];
  d.time.forEach((date, i) => {
    const tempMax = d.temperature_2m_max?.[i];
    const tempMin = d.temperature_2m_min?.[i];
    if (tempMax == null || tempMin == null) return;
    const precipMm = d.precipitation_sum?.[i] ?? 0;
    const code = d.weather_code?.[i] ?? 0;
    const prob = d.precipitation_probability_max?.[i];
    // History has no "chance of rain", so estimate it from what actually fell.
    const rainChance =
      prob != null ? prob : precipMm >= 5 ? 85 : precipMm >= 1 ? 60 : precipMm > 0.2 ? 30 : 5;
    days.push({
      date,
      tempMax,
      tempMin,
      feelsMax: d.apparent_temperature_max?.[i] ?? tempMax,
      feelsMin: d.apparent_temperature_min?.[i] ?? tempMin,
      rainChance,
      precipMm,
      windMax: d.wind_speed_10m_max?.[i] ?? 0,
      code,
      ...(typical ? { typical: true } : {}),
    });
  });
  return days;
}

function coords(place: Place): string {
  return `latitude=${place.latitude.toFixed(4)}&longitude=${place.longitude.toFixed(4)}`;
}

/** Forecast days between two dates, both within the next 16 days. */
export async function fetchForecast(
  place: Place,
  start: string,
  end: string,
  signal?: AbortSignal
): Promise<DayWeather[]> {
  const daily = [...BASE_DAILY, 'precipitation_probability_max'].join(',');
  const url = `${FORECAST_URL}?${coords(place)}&daily=${daily}&timezone=auto&start_date=${start}&end_date=${end}`;
  return parseDaily(await getJson<DailyResponse>(url, signal));
}

/** What the weather was on these dates last year, given back with this year's dates. */
export async function fetchTypical(
  place: Place,
  start: string,
  end: string,
  signal?: AbortSignal
): Promise<DayWeather[]> {
  const from = lastYear(start);
  const to = lastYear(end);
  const url = `${ARCHIVE_URL}?${coords(place)}&daily=${BASE_DAILY.join(',')}&timezone=auto&start_date=${from}&end_date=${to}`;
  const past = parseDaily(await getJson<DailyResponse>(url, signal), true);
  const byDate = new Map(past.map((d) => [d.date, d]));
  const days: DayWeather[] = [];
  for (let i = 0, n = daysBetween(start, end); i <= n; i++) {
    const date = addDays(start, i);
    const match = byDate.get(lastYear(date));
    if (match) days.push({ ...match, date });
  }
  return days;
}

/**
 * Weather for each day of a trip: the forecast where it reaches, and last year's weather after that.
 * `today` is the local date, passed in so tests can pin it.
 */
export async function fetchTripWeather(
  place: Place,
  start: string,
  end: string,
  today: string,
  signal?: AbortSignal
): Promise<DayWeather[]> {
  const lastForecastDay = addDays(today, FORECAST_DAYS - 1);
  const parts: Array<Promise<DayWeather[]>> = [];
  if (start <= lastForecastDay && end >= today) {
    const from = start < today ? today : start;
    const to = end > lastForecastDay ? lastForecastDay : end;
    parts.push(fetchForecast(place, from, to, signal));
  }
  if (start < today) {
    parts.push(fetchTypical(place, start, addDays(today, -1) < end ? addDays(today, -1) : end, signal));
  }
  if (end > lastForecastDay) {
    const from = start > lastForecastDay ? start : addDays(lastForecastDay, 1);
    parts.push(fetchTypical(place, from, end, signal));
  }
  const results = await Promise.all(parts);
  return results.flat().sort((a, b) => a.date.localeCompare(b.date));
}

interface CachedToday {
  key: string;
  savedAt: number;
  day: DayWeather;
}

/** Today's weather, kept for an hour so the Ideas tab doesn't call the service on every visit. */
export async function fetchToday(place: Place, today: string, signal?: AbortSignal): Promise<DayWeather> {
  const key = `${coords(place)}|${today}`;
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null') as CachedToday | null;
    if (cached && cached.key === key && Date.now() - cached.savedAt < CACHE_MS) return cached.day;
  } catch {
    // ignore a broken cache
  }
  const [day] = await fetchForecast(place, today, today, signal);
  if (!day) throw new Error('No weather came back for today.');
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ key, savedAt: Date.now(), day } satisfies CachedToday));
  } catch {
    // storage full; fine without a cache
  }
  return day;
}

/** Asks the browser for the current position. Only runs when she taps "Use my location". */
export function currentPlace(): Promise<Place> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error("This browser can't share your location. Type a city instead."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          name: 'Your location',
          label: 'Your location',
          // About 1 km is plenty for weather, and keeps less detail saved on the device.
          latitude: Math.round(pos.coords.latitude * 100) / 100,
          longitude: Math.round(pos.coords.longitude * 100) / 100,
        }),
      (err) =>
        reject(
          new Error(
            err.code === err.PERMISSION_DENIED
              ? 'Location is turned off for StylerBox. Type a city instead.'
              : "Couldn't find your location. Type a city instead."
          )
        ),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 30 * 60 * 1000 }
    );
  });
}
