import { beforeEach, describe, expect, it } from 'vitest';
import { importTrips, loadTrips, onTripsChange, removeTrip, upsertTrip } from './trips';
import { onDataChange, withDataChangesMuted } from './dataEvents';
import type { Trip } from '../types';
import { makeDay } from '../test/factories';

function makeTrip(overrides: Partial<Trip> = {}): Trip {
  return {
    id: 'trip_a',
    destination: 'Tokyo',
    latitude: 35.68,
    longitude: 139.69,
    startDate: '2027-04-01',
    endDate: '2027-04-02',
    occasion: 'all',
    days: [{ date: '2027-04-01', weather: makeDay({ date: '2027-04-01' }), itemIds: ['a', 'b'] }],
    itemIds: ['a', 'b'],
    packedIds: [],
    tips: [],
    createdAt: '2027-03-01T00:00:00.000Z',
    updatedAt: '2027-03-01T00:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => localStorage.clear());

describe('trips', () => {
  it('saves, updates and deletes trips, soonest first', () => {
    upsertTrip(makeTrip({ id: 'later', startDate: '2027-06-01' }));
    upsertTrip(makeTrip({ id: 'sooner', startDate: '2027-02-01' }));
    expect(loadTrips().map((t) => t.id)).toEqual(['sooner', 'later']);

    upsertTrip(makeTrip({ id: 'later', startDate: '2027-06-01', packedIds: ['a'] }));
    expect(loadTrips().find((t) => t.id === 'later')!.packedIds).toEqual(['a']);

    expect(removeTrip('sooner').map((t) => t.id)).toEqual(['later']);
  });

  it('ignores broken storage', () => {
    localStorage.setItem('stylerbox_trips_v1', '{oops');
    expect(loadTrips()).toEqual([]);
  });

  it('imports valid trips from a backup and skips junk', () => {
    upsertTrip(makeTrip({ id: 'mine' }));
    const count = importTrips([makeTrip({ id: 'backup' }), { id: 'bad' }]);
    expect(count).toBe(1);
    expect(loadTrips().map((t) => t.id).sort()).toEqual(['backup', 'mine']);

    importTrips([makeTrip({ id: 'only' })], true);
    expect(loadTrips().map((t) => t.id)).toEqual(['only']);
  });

  it('tells listeners and cloud sync when trips change, except sync hears nothing while muted', async () => {
    let screen = 0;
    let sync = 0;
    const stopScreen = onTripsChange(() => (screen += 1));
    const stopSync = onDataChange(() => (sync += 1));
    upsertTrip(makeTrip());
    removeTrip('trip_a');
    expect([screen, sync]).toEqual([2, 2]);
    // Sync writing what it pulled down still refreshes the screen, but doesn't sync again.
    await withDataChangesMuted(async () => {
      upsertTrip(makeTrip());
    });
    expect([screen, sync]).toEqual([3, 2]);
    stopScreen();
    stopSync();
  });
});
