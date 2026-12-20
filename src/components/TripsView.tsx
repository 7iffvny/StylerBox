import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  CalendarRange,
  Check,
  Lightbulb,
  Loader2,
  Luggage,
  MapPin,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { Occasion, Outfit, Trip, WardrobeItem } from '../types';
import { CATEGORY_LABEL, OCCASION_LABEL, OCCASIONS } from '../lib/constants';
import { generateId, toLocalDateKey } from '../lib/db';
import { outfitSeasons } from '../lib/seasons';
import type { StyleProfile } from '../lib/styleProfile';
import { outfitCount, planPacking, tripFromPlan } from '../lib/packing';
import { loadTrips, onTripsChange, removeTrip, upsertTrip } from '../lib/trips';
import {
  MAX_TRIP_DAYS,
  addDays,
  daysBetween,
  fetchTripWeather,
  formatTemp,
  loadWeatherPrefs,
  weatherLabel,
  type Place,
} from '../lib/weather';
import { PlacePicker } from './PlacePicker';
import { WeatherIcon } from './WeatherIcon';

interface TripsViewProps {
  items: WardrobeItem[];
  profile: StyleProfile;
  onSaveOutfit: (outfit: Outfit) => void;
  onSelectItem: (item: WardrobeItem) => void;
  onNotify: (msg: string) => void;
}

function shortDate(date: string, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, opts);
}

function dateRange(trip: Pick<Trip, 'startDate' | 'endDate'>): string {
  return trip.startDate === trip.endDate
    ? shortDate(trip.startDate)
    : `${shortDate(trip.startDate)} – ${shortDate(trip.endDate)}`;
}

export function TripsView({ items, profile, onSaveOutfit, onSelectItem, onNotify }: TripsViewProps) {
  const today = toLocalDateKey();
  const unit = loadWeatherPrefs().unit;
  const [trips, setTrips] = useState<Trip[]>(() => loadTrips());
  // Trips pulled down by cloud sync show up without leaving the screen.
  useEffect(() => onTripsChange(() => setTrips(loadTrips())), []);
  const [openId, setOpenId] = useState<string | null>(null);
  const [planning, setPlanning] = useState(false);
  const [place, setPlace] = useState<Place | null>(null);
  const [start, setStart] = useState(addDays(today, 7));
  const [end, setEnd] = useState(addDays(today, 10));
  const [occasion, setOccasion] = useState<Occasion | 'all'>('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const openTrip = trips.find((t) => t.id === openId) ?? null;

  const tripLength = daysBetween(start, end) + 1;
  const formError =
    !place
      ? ''
      : end < start
        ? 'The trip has to end on or after the day it starts.'
        : tripLength > MAX_TRIP_DAYS
          ? `Trips can be up to ${MAX_TRIP_DAYS} days.`
          : start < today
            ? 'Pick a start date from today on.'
            : '';

  const build = async (base: {
    id: string;
    destination: string;
    latitude: number;
    longitude: number;
    startDate: string;
    endDate: string;
    occasion: Occasion | 'all';
    createdAt: string;
    packedIds?: string[];
  }) => {
    setBusy(true);
    setError('');
    try {
      const weather = await fetchTripWeather(
        { name: base.destination, label: base.destination, latitude: base.latitude, longitude: base.longitude },
        base.startDate,
        base.endDate,
        today
      );
      if (!weather.length) throw new Error('No weather came back for those dates. Try other dates.');
      const plan = planPacking(items, weather, { occasion: base.occasion, profile, unit });
      const { packedIds = [], ...rest } = base;
      const trip = tripFromPlan(plan, rest, packedIds);
      setTrips(upsertTrip(trip));
      setOpenId(trip.id);
      setPlanning(false);
      setPlace(null);
      return trip;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not plan the trip.');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!place || formError) return;
    const trip = await build({
      id: generateId('trip'),
      destination: place.name,
      latitude: place.latitude,
      longitude: place.longitude,
      startDate: start,
      endDate: end,
      occasion,
      createdAt: new Date().toISOString(),
    });
    if (trip) onNotify(`Packing list ready for ${trip.destination}`);
  };

  const handleRebuild = async (trip: Trip) => {
    const next = await build({ ...trip });
    if (next) onNotify('Rebuilt with the latest weather');
  };

  const togglePacked = (trip: Trip, id: string) => {
    const packedIds = trip.packedIds.includes(id)
      ? trip.packedIds.filter((x) => x !== id)
      : [...trip.packedIds, id];
    setTrips(upsertTrip({ ...trip, packedIds, updatedAt: new Date().toISOString() }));
  };

  const handleDelete = (trip: Trip) => {
    if (!window.confirm(`Delete the ${trip.destination} trip?`)) return;
    setTrips(removeTrip(trip.id));
    setOpenId(null);
  };

  const saveDayOutfit = (trip: Trip, dayIndex: number) => {
    const day = trip.days[dayIndex];
    const pieces = day.itemIds.map((id) => itemById.get(id)).filter((i): i is WardrobeItem => Boolean(i));
    onSaveOutfit({
      id: generateId('outfit'),
      name: `${trip.destination} · ${shortDate(day.date, { weekday: 'short' })}`,
      occasion: trip.occasion === 'all' ? 'casual' : trip.occasion,
      seasons: outfitSeasons(pieces),
      itemIds: pieces.map((i) => i.id),
      notes: day.note,
      wearCount: 0,
      createdAt: new Date().toISOString(),
    });
  };

  const renderCollage = (pieces: WardrobeItem[]) => {
    const shown = pieces.slice(0, 4);
    const countClass = shown.length === 1 ? 'count-1' : shown.length === 3 ? 'count-3' : '';
    return (
      <div className={`outfit-collage ${countClass}`}>
        {shown.map((it) => (
          <img key={it.id} src={it.thumbnailDataUrl || it.imageDataUrl} alt={it.name} style={{ cursor: 'pointer' }} onClick={() => onSelectItem(it)} />
        ))}
      </div>
    );
  };

  // ---- One trip ----
  if (openTrip) {
    const pieces = openTrip.itemIds.map((id) => itemById.get(id)).filter((i): i is WardrobeItem => Boolean(i));
    const missing = openTrip.itemIds.length - pieces.length;
    const packedCount = pieces.filter((p) => openTrip.packedIds.includes(p.id)).length;
    const groups = new Map<string, WardrobeItem[]>();
    for (const p of pieces) groups.set(p.category, [...(groups.get(p.category) ?? []), p]);
    const looks = outfitCount(openTrip);

    return (
      <div className="stack-md">
        <div className="row-between" style={{ flexWrap: 'wrap' }}>
          <button className="btn btn-ghost btn-sm" onClick={() => setOpenId(null)}>
            <ArrowLeft size={14} /> All trips
          </button>
          <div className="row">
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void handleRebuild(openTrip)} title="Check the forecast again and rebuild the list">
              {busy ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} Rebuild
            </button>
            <button className="icon-btn" aria-label="Delete trip" onClick={() => handleDelete(openTrip)}>
              <Trash2 size={16} />
            </button>
          </div>
        </div>

        <div className="card card-pad stack-sm">
          <h2 className="section-title" style={{ fontSize: 26, margin: 0 }}>
            <MapPin size={18} /> {openTrip.destination}
          </h2>
          <p className="text-sm secondary" style={{ margin: 0 }}>
            {dateRange(openTrip)} · {openTrip.days.length} day{openTrip.days.length === 1 ? '' : 's'} ·{' '}
            {pieces.length} piece{pieces.length === 1 ? '' : 's'} make {looks} outfit{looks === 1 ? '' : 's'}
            {openTrip.occasion !== 'all' && ` · ${OCCASION_LABEL[openTrip.occasion]}`}
          </p>
          {error && <p className="text-xs" style={{ color: 'var(--yes)', margin: 0 }}>{error}</p>}
          <div className="trip-weather-strip">
            {openTrip.days.map((d) => (
              <div key={d.date} className={`trip-day-chip ${d.weather.typical ? 'typical' : ''}`} title={`${weatherLabel(d.weather.code)}${d.weather.typical ? " (last year's weather)" : ''}`}>
                <span className="text-xs fw-600">{shortDate(d.date, { weekday: 'short' })}</span>
                <WeatherIcon code={d.weather.code} size={18} />
                <span className="text-xs">
                  {formatTemp(d.weather.tempMax, unit)}/{formatTemp(d.weather.tempMin, unit)}
                </span>
                <span className="text-xs muted">{Math.round(d.weather.rainChance)}%</span>
              </div>
            ))}
          </div>
          {openTrip.days.some((d) => d.weather.typical) && (
            <p className="text-xs muted" style={{ margin: 0 }}>
              Faded days are past the 16-day forecast and show last year&apos;s weather.
            </p>
          )}
        </div>

        <div className="checker-layout">
          <div className="card card-pad stack-sm">
            <div className="row-between">
              <h3 className="section-title" style={{ margin: 0 }}>
                <Luggage size={17} /> Packing list
              </h3>
              <span className="text-xs muted">
                {packedCount} of {pieces.length} packed
              </span>
            </div>
            <div className="pack-progress" aria-hidden="true">
              <div style={{ width: `${pieces.length ? (packedCount / pieces.length) * 100 : 0}%` }} />
            </div>
            {pieces.length === 0 && (
              <p className="text-sm muted">Nothing in your wardrobe suits this weather yet. Add some pieces, then Rebuild.</p>
            )}
            {[...groups.entries()].map(([cat, list]) => (
              <div key={cat} className="stack-sm">
                <span className="field-label">{CATEGORY_LABEL[cat as WardrobeItem['category']]}</span>
                {list.map((p) => {
                  const done = openTrip.packedIds.includes(p.id);
                  const wornOn = openTrip.days.filter((d) => d.itemIds.includes(p.id)).length;
                  return (
                    <label key={p.id} className={`pack-row ${done ? 'done' : ''}`}>
                      <input type="checkbox" checked={done} onChange={() => togglePacked(openTrip, p.id)} />
                      <img src={p.thumbnailDataUrl || p.imageDataUrl} alt="" />
                      <span className="pack-name text-sm">{p.name}</span>
                      <span className="text-xs muted">
                        {wornOn}×
                      </span>
                    </label>
                  );
                })}
              </div>
            ))}
            {missing > 0 && (
              <p className="text-xs muted" style={{ margin: 0 }}>
                {missing} piece{missing === 1 ? ' was' : 's were'} removed from your wardrobe. Rebuild to fill the gap.
              </p>
            )}
            {openTrip.tips.length > 0 && (
              <ul className="style-tips text-xs secondary">
                {openTrip.tips.map((t) => (
                  <li key={t}>
                    <Lightbulb size={11} /> {t}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="stack-sm">
            <h3 className="section-title" style={{ margin: 0 }}>
              <CalendarRange size={17} /> Day by day
            </h3>
            <div className="outfits-grid">
              {openTrip.days.map((d, i) => {
                const dayPieces = d.itemIds.map((id) => itemById.get(id)).filter((x): x is WardrobeItem => Boolean(x));
                return (
                  <article key={d.date} className="outfit-card">
                    {dayPieces.length > 0 && renderCollage(dayPieces)}
                    <div className="outfit-card-body">
                      <div className="row-between">
                        <h4 className="section-title" style={{ fontSize: 19, margin: 0 }}>
                          {shortDate(d.date, { weekday: 'long', month: 'short', day: 'numeric' })}
                        </h4>
                        <span className="row text-xs muted" style={{ gap: 4 }}>
                          <WeatherIcon code={d.weather.code} size={14} />
                          {formatTemp(d.weather.tempMax, unit)}/{formatTemp(d.weather.tempMin, unit)}
                        </span>
                      </div>
                      {dayPieces.length ? (
                        <>
                          <span className="text-xs secondary">{dayPieces.map((p) => p.name).join(' · ')}</span>
                          {d.note && <span className="text-xs weather-note">{d.note}</span>}
                          <button className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start', marginTop: 'auto' }} onClick={() => saveDayOutfit(openTrip, i)}>
                            <Bookmark size={13} /> Save outfit
                          </button>
                        </>
                      ) : (
                        <span className="text-xs muted">No outfit suits this day&apos;s weather yet.</span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---- Trip list and planner ----
  return (
    <div className="stack-md">
      {planning ? (
        <form className="card card-pad stack-md" onSubmit={(e) => void handleCreate(e)}>
          <h3 className="section-title" style={{ margin: 0 }}>
            <Luggage size={18} /> Plan a trip
          </h3>
          <div className="field">
            <span className="field-label">Where to?</span>
            {place ? (
              <div className="row-between">
                <span className="text-sm">
                  <MapPin size={14} /> {place.label}
                </span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPlace(null)}>
                  Change
                </button>
              </div>
            ) : (
              <PlacePicker placeholder="City, e.g. Lisbon" onPick={setPlace} />
            )}
          </div>
          <div className="form-grid form-grid-2">
            <label className="field">
              <span className="field-label">Leaving</span>
              <input
                type="date"
                className="input"
                min={today}
                value={start}
                onChange={(e) => {
                  const v = e.target.value;
                  setStart(v);
                  if (v && end < v) setEnd(v);
                }}
                required
              />
            </label>
            <label className="field">
              <span className="field-label">Coming home</span>
              <input type="date" className="input" min={start} value={end} onChange={(e) => setEnd(e.target.value)} required />
            </label>
          </div>
          <label className="field">
            <span className="field-label">What kind of trip?</span>
            <select className="select" value={occasion} onChange={(e) => setOccasion(e.target.value as Occasion | 'all')}>
              <option value="all">A bit of everything</option>
              {OCCASIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          {(formError || error) && <p className="text-xs" style={{ color: 'var(--yes)', margin: 0 }}>{formError || error}</p>}
          <p className="text-xs muted" style={{ margin: 0 }}>
            Uses the free Open-Meteo forecast for the next 16 days, and last year&apos;s weather for dates after that.
          </p>
          <div className="row">
            <button type="submit" className="btn btn-primary" disabled={!place || Boolean(formError) || busy}>
              {busy ? <Loader2 size={15} className="spin" /> : <Luggage size={15} />} Build packing list
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => { setPlanning(false); setError(''); }}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="row-between" style={{ flexWrap: 'wrap' }}>
          <p className="text-sm secondary" style={{ margin: 0, maxWidth: 520 }}>
            Pick a place and dates. StylerBox checks the weather and packs a short list from your
            wardrobe that mixes into a different outfit each day.
          </p>
          <button className="btn btn-primary btn-sm" onClick={() => setPlanning(true)}>
            <Plus size={15} /> Plan a trip
          </button>
        </div>
      )}

      {trips.length === 0 && !planning ? (
        <div className="card empty-state">
          <div className="empty-icon">
            <Luggage size={24} />
          </div>
          <h3 className="section-title" style={{ marginBottom: 6 }}>
            No trips yet
          </h3>
          <p className="muted text-sm" style={{ maxWidth: 380, margin: '0 auto' }}>
            {items.length < 3
              ? 'Add a few tops, bottoms and shoes first, then plan a trip.'
              : 'Plan a trip to get a weather-ready packing list.'}
          </p>
        </div>
      ) : (
        <div className="outfits-grid">
          {trips.map((t) => {
            const total = t.itemIds.filter((id) => itemById.has(id)).length;
            const packed = t.packedIds.filter((id) => itemById.has(id)).length;
            const past = t.endDate < today;
            return (
              <button key={t.id} className={`card card-pad trip-card ${past ? 'past' : ''}`} onClick={() => setOpenId(t.id)}>
                <div className="row-between">
                  <strong className="section-title" style={{ fontSize: 21 }}>
                    {t.destination}
                  </strong>
                  {packed === total && total > 0 ? (
                    <span className="pill pill-soft"><Check size={12} /> Packed</span>
                  ) : (
                    <span className="text-xs muted">{packed}/{total} packed</span>
                  )}
                </div>
                <span className="text-xs secondary">
                  {dateRange(t)} · {total} pieces · {outfitCount(t)} outfits{past ? ' · past' : ''}
                </span>
                <div className="row" style={{ gap: 4 }}>
                  {t.days.slice(0, 8).map((d) => (
                    <WeatherIcon key={d.date} code={d.weather.code} size={14} />
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
