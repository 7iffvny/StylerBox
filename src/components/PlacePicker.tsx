import { useState } from 'react';
import { Loader2, LocateFixed, MapPin, Search } from 'lucide-react';
import { currentPlace, searchPlaces, type Place } from '../lib/weather';

interface PlacePickerProps {
  /** Shows "Use my location"; off for trips, where the place is somewhere else. */
  allowLocation?: boolean;
  placeholder?: string;
  onPick: (place: Place) => void;
  onCancel?: () => void;
}

/** Type a city (or use the device's location) and pick the right match. */
export function PlacePicker({ allowLocation = false, placeholder = 'City, e.g. Chicago', onPick, onCancel }: PlacePickerProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Place[] | null>(null);
  const [busy, setBusy] = useState<'search' | 'locate' | null>(null);
  const [error, setError] = useState('');

  const runSearch = async () => {
    if (query.trim().length < 2) return;
    setBusy('search');
    setError('');
    try {
      const found = await searchPlaces(query);
      setResults(found);
      if (!found.length) setError(`No places called "${query.trim()}". Try the city name alone.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setBusy(null);
    }
  };

  const locate = async () => {
    setBusy('locate');
    setError('');
    try {
      onPick(await currentPlace());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Location failed.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="stack-sm">
      {/* Not a <form>: the picker sits inside the trip form, and forms can't nest. */}
      <div className="row">
        <input
          className="input"
          style={{ flex: 1, minWidth: 0 }}
          placeholder={placeholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="City"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void runSearch();
            }
          }}
        />
        <button type="button" onClick={() => void runSearch()} className="btn btn-primary btn-sm" style={{ height: 42 }} disabled={busy !== null || query.trim().length < 2}>
          {busy === 'search' ? <Loader2 size={15} className="spin" /> : <Search size={15} />} Find
        </button>
      </div>
      <div className="row-wrap">
        {allowLocation && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void locate()} disabled={busy !== null}>
            {busy === 'locate' ? <Loader2 size={14} className="spin" /> : <LocateFixed size={14} />} Use my location
          </button>
        )}
        {onCancel && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
      {error && <p className="text-xs" style={{ color: 'var(--yes)', margin: 0 }}>{error}</p>}
      {results && results.length > 0 && (
        <div className="place-results">
          {results.map((p) => (
            <button
              key={`${p.latitude},${p.longitude}`}
              type="button"
              className="place-result"
              onClick={() => {
                setResults(null);
                setQuery('');
                onPick(p);
              }}
            >
              <MapPin size={14} /> {p.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
