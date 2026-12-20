// Keeping the closet safe on this device: asking the browser not to clear it, and
// reminding Tiffany to download a backup now and then.
import { exportBackup } from './db';

const SAFETY_KEY = 'stylerbox_data_safety_v1';
const DAY_MS = 24 * 60 * 60 * 1000;

export interface DataSafetyState {
  /** When a backup file was last downloaded (ISO time). */
  lastBackupAt?: string;
  /** How many pieces were in the closet at that backup. */
  itemsAtLastBackup?: number;
  /** Remind after this many days without a backup. 0 turns the day reminder off. */
  reminderDays: number;
  /** Remind after this many new pieces since the last backup. 0 turns it off. */
  reminderNewItems: number;
  /** "Remind me later" hides the reminder until this time (ISO). */
  snoozedUntil?: string;
  /** When StylerBox was first opened with this feature, so a new closet isn't nagged on day one. */
  firstSeenAt?: string;
}

export const DEFAULT_SAFETY: DataSafetyState = {
  reminderDays: 14,
  reminderNewItems: 10,
};

export const SNOOZE_DAYS = 3;
/** A cloud sync this recent counts as a backup, so the reminder stays quiet. */
export const SYNC_COUNTS_AS_BACKUP_DAYS = 3;

export function loadSafety(): DataSafetyState {
  try {
    const raw = localStorage.getItem(SAFETY_KEY);
    const saved = raw ? (JSON.parse(raw) as Partial<DataSafetyState>) : {};
    const state = { ...DEFAULT_SAFETY, ...saved };
    if (!state.firstSeenAt) {
      state.firstSeenAt = new Date().toISOString();
      saveSafety(state);
    }
    return state;
  } catch {
    return { ...DEFAULT_SAFETY, firstSeenAt: new Date().toISOString() };
  }
}

export function saveSafety(state: DataSafetyState): void {
  localStorage.setItem(SAFETY_KEY, JSON.stringify(state));
}

export function updateSafety(partial: Partial<DataSafetyState>): DataSafetyState {
  const next = { ...loadSafety(), ...partial };
  saveSafety(next);
  return next;
}

export interface BackupReminder {
  /** Why it's time, in plain words, e.g. "Your last backup was 21 days ago." */
  reason: string;
}

/**
 * Decides whether to show the backup reminder. Returns null when there's nothing to say:
 * an empty closet, a recent backup or cloud sync, a snooze, or reminders turned off.
 */
export function backupReminder(
  state: DataSafetyState,
  itemCount: number,
  now: Date = new Date(),
  lastCloudSyncAt?: string
): BackupReminder | null {
  if (itemCount === 0) return null;
  const nowMs = now.getTime();
  if (state.snoozedUntil && Date.parse(state.snoozedUntil) > nowMs) return null;
  if (
    lastCloudSyncAt &&
    nowMs - Date.parse(lastCloudSyncAt) < SYNC_COUNTS_AS_BACKUP_DAYS * DAY_MS
  ) {
    return null;
  }

  const newItems = itemCount - (state.itemsAtLastBackup ?? 0);
  if (state.reminderNewItems > 0 && newItems >= state.reminderNewItems) {
    return {
      reason: state.lastBackupAt
        ? `You've added ${newItems} pieces since your last backup.`
        : `You have ${itemCount} pieces and no backup yet.`,
    };
  }

  if (state.reminderDays > 0) {
    const since = state.lastBackupAt ?? state.firstSeenAt;
    if (since) {
      const days = Math.floor((nowMs - Date.parse(since)) / DAY_MS);
      if (days >= state.reminderDays) {
        return {
          reason: state.lastBackupAt
            ? `Your last backup was ${days} days ago.`
            : `You've been using StylerBox for ${days} days without a backup.`,
        };
      }
    }
  }
  return null;
}

export function markBackedUp(itemCount: number, now: Date = new Date()): DataSafetyState {
  return updateSafety({
    lastBackupAt: now.toISOString(),
    itemsAtLastBackup: itemCount,
    snoozedUntil: undefined,
  });
}

export function snoozeReminder(now: Date = new Date()): DataSafetyState {
  return updateSafety({ snoozedUntil: new Date(now.getTime() + SNOOZE_DAYS * DAY_MS).toISOString() });
}

/** Builds the backup file, downloads it, and records it so the reminder resets. */
export async function downloadBackup(): Promise<void> {
  const payload = await exportBackup();
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `stylerbox-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  markBackedUp(payload.items.length);
}

export type PersistStatus = 'kept' | 'may-clear' | 'unsupported';

/** Whether the browser has promised not to clear StylerBox's storage when space runs low. */
export async function persistStatus(): Promise<PersistStatus> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persisted) return 'unsupported';
  try {
    return (await navigator.storage.persisted()) ? 'kept' : 'may-clear';
  } catch {
    return 'unsupported';
  }
}

/**
 * Asks the browser to keep StylerBox's data. Chrome and Safari decide on their own
 * (installed apps are usually allowed); Firefox may show a prompt.
 */
export async function requestPersistentStorage(): Promise<PersistStatus> {
  const status = await persistStatus();
  if (status !== 'may-clear') return status;
  try {
    return (await navigator.storage.persist()) ? 'kept' : 'may-clear';
  } catch {
    return 'may-clear';
  }
}

export interface StorageUse {
  usedBytes: number;
  quotaBytes: number;
}

export async function storageUse(): Promise<StorageUse | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
  try {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    return { usedBytes: usage, quotaBytes: quota };
  } catch {
    return null;
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  // One decimal, minus a trailing ".0": "500 MB", not "500.0 MB".
  const short = (n: number) => n.toFixed(1).replace(/\.0$/, '');
  if (bytes < 1024 * 1024 * 1024) return `${short(bytes / (1024 * 1024))} MB`;
  return `${short(bytes / (1024 * 1024 * 1024))} GB`;
}
