import { useEffect, useState } from 'react';
import { Download, ShieldAlert } from 'lucide-react';
import {
  backupReminder,
  downloadBackup,
  loadSafety,
  snoozeReminder,
  SNOOZE_DAYS,
} from '../lib/dataSafety';

interface BackupReminderBannerProps {
  itemCount: number;
  /** A recent cloud sync counts as a backup. */
  lastCloudSyncAt?: string;
  onNotify: (msg: string) => void;
}

/** A gentle nudge to download a backup after a while, or after adding lots of pieces. */
export function BackupReminderBanner({ itemCount, lastCloudSyncAt, onNotify }: BackupReminderBannerProps) {
  const [safety, setSafety] = useState(() => loadSafety());
  const [busy, setBusy] = useState(false);

  // Settings can change the reminder rules; re-read them when the closet changes.
  useEffect(() => {
    setSafety(loadSafety());
  }, [itemCount, lastCloudSyncAt]);

  const reminder = backupReminder(safety, itemCount, new Date(), lastCloudSyncAt);
  if (!reminder) return null;

  return (
    <div className="alert-banner warn backup-reminder" role="status" style={{ marginBottom: 16 }}>
      <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 1 }} />
      <div style={{ flex: 1 }}>
        <strong>Back up your closet.</strong> {reminder.reason} Everything lives only in this
        browser, so a backup file keeps it safe if the browser is cleared or you switch phones.
        <div className="row-wrap" style={{ marginTop: 10 }}>
          <button
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await downloadBackup();
                setSafety(loadSafety());
                onNotify('Backup downloaded');
              } catch {
                onNotify("Couldn't make the backup file");
              } finally {
                setBusy(false);
              }
            }}
          >
            <Download size={14} /> {busy ? 'Saving…' : 'Download backup'}
          </button>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setSafety(snoozeReminder());
              onNotify(`I'll remind you again in ${SNOOZE_DAYS} days`);
            }}
          >
            Remind me later
          </button>
        </div>
      </div>
    </div>
  );
}
