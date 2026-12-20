import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SAFETY,
  backupReminder,
  formatBytes,
  loadSafety,
  markBackedUp,
  snoozeReminder,
  type DataSafetyState,
} from './dataSafety';

const NOW = new Date('2026-12-20T12:00:00.000Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const state = (overrides: Partial<DataSafetyState> = {}): DataSafetyState => ({
  ...DEFAULT_SAFETY,
  firstSeenAt: daysAgo(1),
  ...overrides,
});

beforeEach(() => localStorage.clear());

describe('backupReminder', () => {
  it('stays quiet for an empty closet', () => {
    expect(backupReminder(state({ firstSeenAt: daysAgo(100) }), 0, NOW)).toBeNull();
  });

  it('stays quiet for a new closet with a few pieces', () => {
    expect(backupReminder(state(), 3, NOW)).toBeNull();
  });

  it('reminds after enough new pieces without a backup', () => {
    expect(backupReminder(state(), 10, NOW)?.reason).toBe('You have 10 pieces and no backup yet.');
  });

  it('counts pieces added since the last backup', () => {
    const s = state({ lastBackupAt: daysAgo(1), itemsAtLastBackup: 20 });
    expect(backupReminder(s, 29, NOW)).toBeNull();
    expect(backupReminder(s, 30, NOW)?.reason).toBe("You've added 10 pieces since your last backup.");
  });

  it('reminds when the last backup is old', () => {
    const s = state({ lastBackupAt: daysAgo(21), itemsAtLastBackup: 5 });
    expect(backupReminder(s, 5, NOW)?.reason).toBe('Your last backup was 21 days ago.');
  });

  it('counts days from first use when there was never a backup', () => {
    expect(backupReminder(state({ firstSeenAt: daysAgo(15) }), 2, NOW)?.reason).toMatch(/15 days without a backup/);
  });

  it('respects a snooze', () => {
    const s = state({ firstSeenAt: daysAgo(30), snoozedUntil: daysAgo(-1) });
    expect(backupReminder(s, 5, NOW)).toBeNull();
    expect(backupReminder({ ...s, snoozedUntil: daysAgo(1) }, 5, NOW)).not.toBeNull();
  });

  it('can be turned off', () => {
    const s = state({ firstSeenAt: daysAgo(90), reminderDays: 0, reminderNewItems: 0 });
    expect(backupReminder(s, 500, NOW)).toBeNull();
  });

  it('treats a recent cloud sync as a backup', () => {
    const s = state({ firstSeenAt: daysAgo(90) });
    expect(backupReminder(s, 50, NOW, daysAgo(1))).toBeNull();
    expect(backupReminder(s, 50, NOW, daysAgo(5))).not.toBeNull();
  });
});

describe('saved state', () => {
  it('records first use and keeps defaults', () => {
    const s = loadSafety();
    expect(s.reminderDays).toBe(14);
    expect(s.reminderNewItems).toBe(10);
    expect(s.firstSeenAt).toBeTruthy();
    expect(loadSafety().firstSeenAt).toBe(s.firstSeenAt);
  });

  it('marking a backup resets the reminder and clears a snooze', () => {
    snoozeReminder(NOW);
    const s = markBackedUp(12, NOW);
    expect(s).toMatchObject({ lastBackupAt: NOW.toISOString(), itemsAtLastBackup: 12 });
    expect(loadSafety().snoozedUntil).toBeUndefined();
  });

  it('survives a broken saved value', () => {
    localStorage.setItem('stylerbox_data_safety_v1', '{nope');
    expect(loadSafety().reminderDays).toBe(14);
  });
});

it('formats storage sizes', () => {
  expect(formatBytes(500)).toBe('1 KB');
  expect(formatBytes(5 * 1024 * 1024)).toBe('5 MB');
  expect(formatBytes(500 * 1024 * 1024)).toBe('500 MB');
  expect(formatBytes(3.2 * 1024 * 1024)).toBe('3.2 MB');
  expect(formatBytes(2.5 * 1024 ** 3)).toBe('2.5 GB');
});
