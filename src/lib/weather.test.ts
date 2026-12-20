import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addDays,
  daysBetween,
  fetchToday,
  fetchTripWeather,
  formatTemp,
  lastYear,
  loadWeatherPrefs,
  parseDaily,
  saveWeatherPrefs,
  searchPlaces,
  weatherLabel,
  type Place,
} from './weather';

const paris: Place = { name: 'Paris', label: 'Paris, France', latitude: 48.85, longitude: 2.35 };

function dailyFor(dates: string[], extra: Record<string, unknown[]> = {}) {
  return {
    daily: {
      time: dates,
      weather_code: dates.map(() => 61),
      temperature_2m_max: dates.map(() => 12),
      temperature_2m_min: dates.map(() => 4),
      apparent_temperature_max: dates.map(() => 10),
      apparent_temperature_min: dates.map(() => 1),
      precipitation_sum: dates.map(() => 3),
      wind_speed_10m_max: dates.map(() => 20),
      ...extra,
    },
  };
}

function datesFrom(start: string, end: string): string[] {
  const out: string[] = [];
  for (let i = 0; i <= daysBetween(start, end); i++) out.push(addDays(start, i));
  return out;
}

/** A fake Open-Meteo that answers from the start_date and end_date in the URL. */
function mockOpenMeteo() {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      calls.push(input);
      const url = new URL(input);
      if (url.hostname.startsWith('geocoding')) {
        return new Response(
          JSON.stringify({
            results: [
              { name: 'Paris', latitude: 48.85, longitude: 2.35, admin1: 'Île-de-France', country: 'France' },
              { name: 'Paris', latitude: 33.66, longitude: -95.55, admin1: 'Texas', country: 'United States' },
            ],
          })
        );
      }
      const dates = datesFrom(url.searchParams.get('start_date')!, url.searchParams.get('end_date')!);
      const extra: Record<string, unknown[]> = url.hostname.startsWith('api.') ? { precipitation_probability_max: dates.map(() => 70) } : {};
      return new Response(JSON.stringify(dailyFor(dates, extra)));
    })
  );
  return calls;
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('dates', () => {
  it('adds days across months and years', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3);
  });

  it('maps leap days to Feb 28 last year', () => {
    expect(lastYear('2028-02-29')).toBe('2027-02-28');
    expect(lastYear('2027-07-04')).toBe('2026-07-04');
  });
});

describe('formatting', () => {
  it('shows °F or °C rounded', () => {
    expect(formatTemp(20, 'C')).toBe('20°');
    expect(formatTemp(20, 'F')).toBe('68°');
    expect(formatTemp(-1.6, 'C')).toBe('-2°');
  });

  it('names weather codes', () => {
    expect(weatherLabel(0)).toBe('Clear');
    expect(weatherLabel(63)).toBe('Rain');
    expect(weatherLabel(73)).toBe('Snow');
    expect(weatherLabel(95)).toBe('Thunderstorms');
  });
});

describe('parseDaily', () => {
  it('estimates the chance of rain from history, which has none', () => {
    const [day] = parseDaily(dailyFor(['2025-12-20']), true);
    expect(day).toMatchObject({ date: '2025-12-20', tempMax: 12, feelsMin: 1, rainChance: 60, typical: true });
  });

  it('skips days with missing temperatures', () => {
    const days = parseDaily(dailyFor(['2026-01-01', '2026-01-02'], { temperature_2m_max: [5, null] }));
    expect(days.map((d) => d.date)).toEqual(['2026-01-01']);
  });
});

describe('searchPlaces', () => {
  it('labels places with region and country', async () => {
    mockOpenMeteo();
    const places = await searchPlaces('Paris');
    expect(places.map((p) => p.label)).toEqual(['Paris, Île-de-France, France', 'Paris, Texas, United States']);
  });

  it("doesn't call the service for one letter", async () => {
    const calls = mockOpenMeteo();
    expect(await searchPlaces('p')).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('gives a friendly error when offline', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    await expect(searchPlaces('Paris')).rejects.toThrow("Couldn't reach the weather service");
  });
});

describe('fetchTripWeather', () => {
  it('uses only the forecast for a trip inside 16 days', async () => {
    const calls = mockOpenMeteo();
    const days = await fetchTripWeather(paris, '2026-12-22', '2026-12-25', '2026-12-20');
    expect(days.map((d) => d.date)).toEqual(['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25']);
    expect(days.every((d) => !d.typical && d.rainChance === 70)).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('api.open-meteo.com/v1/forecast');
    expect(calls[0]).not.toContain('apikey');
  });

  it("uses last year's weather after the forecast runs out", async () => {
    const calls = mockOpenMeteo();
    const days = await fetchTripWeather(paris, '2027-01-03', '2027-01-07', '2026-12-20');
    // Forecast covers Dec 20 to Jan 4; Jan 5 to 7 come from last year.
    expect(days.map((d) => [d.date, Boolean(d.typical)])).toEqual([
      ['2027-01-03', false],
      ['2027-01-04', false],
      ['2027-01-05', true],
      ['2027-01-06', true],
      ['2027-01-07', true],
    ]);
    const archive = calls.find((c) => c.includes('archive-api'))!;
    expect(archive).toContain('start_date=2026-01-05');
    expect(archive).toContain('end_date=2026-01-07');
  });
});

describe('fetchToday', () => {
  it('keeps today for an hour so it is not fetched again', async () => {
    const calls = mockOpenMeteo();
    const first = await fetchToday(paris, '2026-12-20');
    const second = await fetchToday(paris, '2026-12-20');
    expect(second).toEqual(first);
    expect(calls).toHaveLength(1);
  });
});

describe('prefs', () => {
  it('saves the place and unit', () => {
    saveWeatherPrefs({ unit: 'C', place: paris });
    expect(loadWeatherPrefs()).toEqual({ unit: 'C', place: paris });
  });

  it('ignores a broken saved place', () => {
    localStorage.setItem('stylerbox_weather_v1', JSON.stringify({ unit: 'F', place: { name: 'x' } }));
    expect(loadWeatherPrefs()).toEqual({ unit: 'F', place: undefined });
  });
});
