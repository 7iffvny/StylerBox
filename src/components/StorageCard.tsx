import { useEffect, useState } from 'react';
import { Cloud, Database, Loader2 } from 'lucide-react';
import type { CloudSync } from '../hooks/useCloudSync';
import { formatBytes } from '../lib/dataSafety';
import { getClient } from '../lib/supabaseSync';
import {
  FREE_DATABASE_BYTES,
  FREE_FILE_STORAGE_BYTES,
  measureCloud,
  measureDevice,
  type CloudUsage,
  type DeviceUsage,
} from '../lib/storageReport';

const KIND_LABEL: Record<string, string> = {
  items: 'Pieces',
  inspiration: 'Style board photos',
  outfits: 'Saved outfits',
  diary: 'Diary days',
  styleFeedback: 'Style likes and skips',
};

function Meter({ used, total, label }: { used: number; total: number; label: string }) {
  const pct = total > 0 ? Math.min(100, (used / total) * 100) : 0;
  return (
    <div className="stack-xs">
      <div className="row-between text-sm">
        <span>{label}</span>
        <span className="secondary">
          {formatBytes(used)} of {formatBytes(total)} · {pct < 1 && used > 0 ? '<1' : Math.round(pct)}%
        </span>
      </div>
      <div
        className="storage-meter"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={used}
      >
        <span style={{ width: `${Math.max(pct, used > 0 ? 1 : 0)}%` }} />
      </div>
    </div>
  );
}

/** Settings card: how much space the closet takes on this device and in cloud sync. */
export function StorageCard({ cloud, itemCount }: { cloud: CloudSync; itemCount: number }) {
  const [device, setDevice] = useState<DeviceUsage | null>(null);
  const [cloudUse, setCloudUse] = useState<CloudUsage | null>(null);
  const [checking, setChecking] = useState<{ done: number; total: number } | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);

  useEffect(() => {
    void measureDevice().then(setDevice);
  }, [itemCount]);

  const checkCloud = async () => {
    if (!cloud.config || !cloud.user) return;
    setCloudError(null);
    setChecking({ done: 0, total: 0 });
    try {
      const supabase = await getClient(cloud.config);
      setCloudUse(await measureCloud(supabase, cloud.user.id, (done, total) => setChecking({ done, total })));
    } catch {
      setCloudError("Couldn't reach cloud storage. Try again when you're online.");
    } finally {
      setChecking(null);
    }
  };

  return (
    <section className="card card-pad stack-md">
      <div className="row">
        <Database size={19} style={{ color: 'var(--accent)' }} />
        <h2 className="section-title">Storage</h2>
      </div>

      {!device ? (
        <p className="text-sm muted">Measuring…</p>
      ) : (
        <div className="stack-sm">
          <div className="text-sm">
            {device.kinds.every((k) => k.count === 0) ? (
              'Nothing saved on this device yet.'
            ) : (
              <>
                On this device: <strong>{formatBytes(device.photoBytes + device.dataBytes)}</strong>
                <span className="secondary">
                  {' '}
                  ({formatBytes(device.photoBytes)} photos, {formatBytes(device.dataBytes)} everything else)
                </span>
              </>
            )}
          </div>
          {device.kinds.some((k) => k.count > 0) && (
          <table className="stats-table">
            <thead>
              <tr>
                <th scope="col">What</th>
                <th scope="col">Count</th>
                <th scope="col">Photos</th>
                <th scope="col">Other</th>
              </tr>
            </thead>
            <tbody>
              {device.kinds
                .filter((k) => k.count > 0)
                .map((k) => (
                  <tr key={k.kind}>
                    <td>{KIND_LABEL[k.kind] ?? k.kind}</td>
                    <td>{k.count}</td>
                    <td>{k.photoCount ? formatBytes(k.photoBytes) : '—'}</td>
                    <td>{formatBytes(k.dataBytes)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          )}
          {device.browserUsedBytes !== undefined && device.browserQuotaBytes ? (
            <Meter
              used={device.browserUsedBytes}
              total={device.browserQuotaBytes}
              label="Browser space for StylerBox (app files included)"
            />
          ) : null}
        </div>
      )}

      <div className="stack-sm">
        <div className="row" style={{ gap: 8 }}>
          <Cloud size={16} />
          <span className="text-sm fw-600">{cloud.builtIn ? 'Cloud (space shared by everyone)' : 'Cloud sync (free Supabase plan)'}</span>
        </div>
        {!cloud.user ? (
          <p className="text-sm muted" style={{ margin: 0 }}>
            Sign in to cloud sync above to see what it stores.
          </p>
        ) : (
          <>
            {cloudUse && (
              <Meter
                used={cloudUse.fileBytes}
                total={FREE_FILE_STORAGE_BYTES}
                label={`${cloud.builtIn ? 'Your photos' : 'Photos'} (${cloudUse.fileCount} files)`}
              />
            )}
            {device && (
              <Meter
                used={device.dataBytes}
                total={FREE_DATABASE_BYTES}
                label="Database (everything but photos, estimated)"
              />
            )}
            {cloudError && (
              <div className="text-xs" role="alert" style={{ color: 'var(--yes)' }}>
                {cloudError}
              </div>
            )}
            <div>
              <button className="btn btn-secondary btn-sm" onClick={checkCloud} disabled={!!checking}>
                {checking && <Loader2 size={14} className="spin" />}
                {checking
                  ? checking.total
                    ? `Checking… ${checking.done} of ${checking.total}`
                    : 'Checking…'
                  : cloudUse
                    ? 'Check again'
                    : 'Check cloud photo storage'}
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
