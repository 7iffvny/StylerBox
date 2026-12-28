import { useEffect, useState } from 'react';
import { CloudSun, Loader2, MapPin, RefreshCw } from 'lucide-react';
import type { DayWeather } from '../types';
import { toLocalDateKey } from '../lib/db';
import {
  fetchToday,
  formatTemp,
  loadWeatherPrefs,
  saveWeatherPrefs,
  weatherLabel,
  type Place,
  type WeatherPrefs,
} from '../lib/weather';
import { BAND_LABEL, tempBand } from '../lib/weatherStyle';
import { PlacePicker } from './PlacePicker';
import { WeatherIcon } from './WeatherIcon';

interface TodayWeatherProps {
  /** Whether Ideas follow the weather right now. */
  enabled: boolean;
  onToggle: (on: boolean) => void;
  /** Today's weather, or null while there's none. */
  /** Called once the forecast is in, or can't be had. */
  onWeather: (day: DayWeather | null) => void;
  /** For Today, which always follows the weather: just the forecast, or one line while there's no city yet. */
  compact?: boolean;
}

/** The weather strip on top of Ideas: where she is, today's forecast, and the on/off switch. */
export function TodayWeather({ enabled, onToggle, onWeather, compact = false }: TodayWeatherProps) {
  const [prefs, setPrefs] = useState<WeatherPrefs>(() => loadWeatherPrefs());
  const [day, setDay] = useState<DayWeather | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [picking, setPicking] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const updatePrefs = (next: WeatherPrefs) => {
    setPrefs(next);
    saveWeatherPrefs(next);
  };

  const place = prefs.place;
  useEffect(() => {
    if (!place) {
      setDay(null);
      onWeather(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError('');
    fetchToday(place, toLocalDateKey(), controller.signal)
      .then((d) => {
        setDay(d);
        onWeather(d);
      })
      .catch((err: unknown) => {
        if ((err as Error)?.name === 'AbortError') return;
        setDay(null);
        onWeather(null);
        setError(err instanceof Error ? err.message : 'Weather is unavailable right now.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
    // reloadKey forces a fresh try after an error.
  }, [place, onWeather, reloadKey]);

  const pick = (p: Place) => {
    updatePrefs({ ...prefs, place: p });
    setPicking(false);
    onToggle(true);
  };

  if (compact && !place && !picking) {
    return (
      <button type="button" className="weather-add text-sm" onClick={() => setPicking(true)}>
        <CloudSun size={18} /> Add your city so outfits match the weather
      </button>
    );
  }

  if (!place || picking) {
    return (
      <div className="card card-pad weather-card stack-sm">
        <div className="row" style={{ gap: 10 }}>
          <CloudSun size={20} style={{ color: 'var(--accent)' }} />
          <div>
            <h3 className="section-title" style={{ fontSize: 19, margin: 0 }}>
              Outfits that suit today's weather
            </h3>
            <p className="text-xs muted" style={{ margin: 0 }}>
              Ideas that match today&apos;s temperature and rain. Free forecast from Open-Meteo; your
              location only goes to the weather service and is never stored exactly.
            </p>
          </div>
        </div>
        <PlacePicker allowLocation onPick={pick} onCancel={place || compact ? () => setPicking(false) : undefined} />
      </div>
    );
  }

  return (
    <div className="card card-pad weather-card">
      <div className="weather-row">
        <div className="weather-now">
          {day ? <WeatherIcon code={day.code} size={26} /> : <CloudSun size={26} />}
          <div style={{ minWidth: 0 }}>
            <div className="row-wrap" style={{ gap: 6 }}>
              <strong>Today</strong>
              <button type="button" className="weather-place" onClick={() => setPicking(true)} title="Change place">
                <MapPin size={12} /> {place.name}
              </button>
            </div>
            {loading ? (
              <span className="text-xs muted">
                <Loader2 size={12} className="spin" /> Checking the forecast…
              </span>
            ) : day ? (
              <span className="text-xs secondary">
                {formatTemp(day.tempMax, prefs.unit)} / {formatTemp(day.tempMin, prefs.unit)} ·{' '}
                {weatherLabel(day.code)} · {Math.round(day.rainChance)}% rain ·{' '}
                {BAND_LABEL[tempBand(day)]}
                {Math.round(day.feelsMax) !== Math.round(day.tempMax) &&
                  ` (feels ${formatTemp(day.feelsMax, prefs.unit)})`}
              </span>
            ) : (
              <span className="text-xs" style={{ color: 'var(--yes)' }}>
                {error || 'No forecast yet.'}{' '}
                <button type="button" className="text-xs" style={{ textDecoration: 'underline' }} onClick={() => setReloadKey((n) => n + 1)}>
                  <RefreshCw size={11} /> Try again
                </button>
              </span>
            )}
          </div>
        </div>
        {!compact && (
          <div className="row" style={{ gap: 6 }}>
            <div className="segmented segmented-sm" role="group" aria-label="Temperature unit">
              {(['F', 'C'] as const).map((u) => (
                <button key={u} type="button" className={prefs.unit === u ? 'active' : ''} onClick={() => updatePrefs({ ...prefs, unit: u })}>
                  °{u}
                </button>
              ))}
            </div>
            <label className="weather-toggle text-xs">
              <input type="checkbox" checked={enabled} onChange={(e) => onToggle(e.target.checked)} disabled={!day} />
              Match weather
            </label>
          </div>
        )}
      </div>
    </div>
  );
}
