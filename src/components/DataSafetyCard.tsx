import { useEffect, useState } from 'react';
import { HardDrive, ShieldCheck } from 'lucide-react';
import {
  formatBytes,
  loadSafety,
  persistStatus,
  requestPersistentStorage,
  storageUse,
  updateSafety,
  type PersistStatus,
  type StorageUse,
} from '../lib/dataSafety';

const DAY_OPTIONS = [7, 14, 30, 0];
const ITEM_OPTIONS = [5, 10, 25, 0];

function sinceLabel(iso?: string): string {
  if (!iso) return 'Never';
  const days = Math.floor((Date.now() - Date.parse(iso)) / (24 * 60 * 60 * 1000));
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return `${days} days ago`;
}

/** Settings card: does the browser promise to keep the closet, and backup reminder rules. */
export function DataSafetyCard({ itemCount, backupVersion = 0 }: { itemCount: number; backupVersion?: number }) {
  const [persist, setPersist] = useState<PersistStatus | null>(null);
  const [use, setUse] = useState<StorageUse | null>(null);
  const [safety, setSafety] = useState(() => loadSafety());

  useEffect(() => {
    void persistStatus().then(setPersist);
    void storageUse().then(setUse);
    setSafety(loadSafety());
  }, [itemCount, backupVersion]);

  const newSince = Math.max(0, itemCount - (safety.itemsAtLastBackup ?? 0));

  return (
    <section className="card card-pad stack-md">
      <div className="row">
        <ShieldCheck size={19} style={{ color: 'var(--accent)' }} />
        <h2 className="section-title">Keep Your Closet Safe</h2>
      </div>

      <div className="row-between" style={{ gap: 12, flexWrap: 'wrap' }}>
        <div className="row" style={{ gap: 10 }}>
          <HardDrive size={16} style={{ flexShrink: 0 }} />
          <span className="text-sm">
            {persist === 'kept' && 'This browser has promised to keep your closet, even when space runs low.'}
            {persist === 'may-clear' &&
              'This browser may clear your closet if the device runs low on space. Installing StylerBox to your home screen helps.'}
            {persist === 'unsupported' && "This browser doesn't say whether it will keep your closet."}
            {persist === null && 'Checking storage…'}
            {use && use.usedBytes > 0 && (
              <span className="muted"> Using {formatBytes(use.usedBytes)}.</span>
            )}
          </span>
        </div>
        {persist === 'may-clear' && (
          <button
            className="btn btn-secondary btn-sm"
            onClick={async () => setPersist(await requestPersistentStorage())}
          >
            Ask to keep it
          </button>
        )}
      </div>

      <div className="text-sm secondary">
        Last backup: <strong>{sinceLabel(safety.lastBackupAt)}</strong>
        {safety.lastBackupAt && newSince > 0 && ` · ${newSince} new ${newSince === 1 ? 'piece' : 'pieces'} since`}
      </div>

      <div className="form-grid form-grid-2">
        <label className="field">
          <span className="field-label">Remind me to back up every</span>
          <select
            className="select"
            value={safety.reminderDays}
            onChange={(e) => setSafety(updateSafety({ reminderDays: Number(e.target.value) }))}
          >
            {DAY_OPTIONS.map((d) => (
              <option key={d} value={d}>
                {d === 0 ? "Don't remind by days" : `${d} days`}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Or after adding</span>
          <select
            className="select"
            value={safety.reminderNewItems}
            onChange={(e) => setSafety(updateSafety({ reminderNewItems: Number(e.target.value) }))}
          >
            {ITEM_OPTIONS.map((n) => (
              <option key={n} value={n}>
                {n === 0 ? "Don't remind by pieces" : `${n} new pieces`}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="text-xs muted" style={{ margin: 0 }}>
        While cloud sync is on and working, it counts as a backup, so the reminder stays quiet.
      </p>
    </section>
  );
}
