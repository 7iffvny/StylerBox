import type { Trip } from '../types';
import { emitDataChange } from './dataEvents';

/**
 * Trips are small (ids and weather numbers, no photos), so they live in localStorage
 * next to the settings, and go into backups with everything else.
 */
const TRIPS_KEY = 'stylerbox_trips_v1';

export function isTrip(value: unknown): value is Trip {
  const t = value as Trip | undefined;
  return Boolean(
    t &&
      typeof t.id === 'string' &&
      typeof t.destination === 'string' &&
      typeof t.startDate === 'string' &&
      typeof t.endDate === 'string' &&
      Array.isArray(t.days) &&
      Array.isArray(t.itemIds)
  );
}

export function loadTrips(): Trip[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(TRIPS_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isTrip)
      .map((t) => ({ ...t, packedIds: Array.isArray(t.packedIds) ? t.packedIds : [], tips: Array.isArray(t.tips) ? t.tips : [] }))
      .sort((a, b) => a.startDate.localeCompare(b.startDate));
  } catch {
    return [];
  }
}

type TripsListener = () => void;
const tripListeners = new Set<TripsListener>();

/**
 * Tells the Trips screen the list changed, including when cloud sync pulls trips
 * down (sync mutes the closet-wide change signal, but not this one).
 */
export function onTripsChange(fn: TripsListener): () => void {
  tripListeners.add(fn);
  return () => {
    tripListeners.delete(fn);
  };
}

export function saveTrips(trips: Trip[]): void {
  localStorage.setItem(TRIPS_KEY, JSON.stringify(trips));
  emitDataChange();
  for (const fn of tripListeners) fn();
}

export function upsertTrip(trip: Trip): Trip[] {
  const next = [...loadTrips().filter((t) => t.id !== trip.id), trip].sort((a, b) =>
    a.startDate.localeCompare(b.startDate)
  );
  saveTrips(next);
  return next;
}

export function removeTrip(id: string): Trip[] {
  const next = loadTrips().filter((t) => t.id !== id);
  saveTrips(next);
  return next;
}

/** Adds trips from a backup. With replace, the backup's trips are the only ones kept. */
export function importTrips(incoming: unknown, replace = false): number {
  const valid = Array.isArray(incoming) ? incoming.filter(isTrip) : [];
  const byId = new Map((replace ? [] : loadTrips()).map((t) => [t.id, t]));
  for (const t of valid) byId.set(t.id, { ...t, packedIds: Array.isArray(t.packedIds) ? t.packedIds : [], tips: Array.isArray(t.tips) ? t.tips : [] });
  saveTrips([...byId.values()].sort((a, b) => a.startDate.localeCompare(b.startDate)));
  return valid.length;
}
