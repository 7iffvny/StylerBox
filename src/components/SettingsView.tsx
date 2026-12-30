import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AIProvider, AppSettings } from '../types';
import { importBackup, type BackupPayload } from '../lib/db';
import { downloadBackup } from '../lib/dataSafety';
import type { CloudSync } from '../hooks/useCloudSync';
import { DataSafetyCard } from './DataSafetyCard';
import { CloudSyncCard } from './CloudSyncCard';
import { MembersCard } from './MembersCard';
import { SpeedLogCard } from './SpeedLogCard';
import { StorageCard } from './StorageCard';
import { GEMINI_FREE_MODELS } from '../lib/constants';

interface SettingsViewProps {
  settings: AppSettings;
  itemCount: number;
  outfitCount: number;
  onUpdateSettings: (next: AppSettings) => void;
  onClearAll: () => Promise<void>;
  onImported: () => Promise<void>;
  onNotify: (msg: string) => void;
  cloud: CloudSync;
}

export function SettingsView({
  settings,
  itemCount,
  outfitCount,
  onUpdateSettings,
  onClearAll,
  onImported,
  onNotify,
  cloud,
}: SettingsViewProps) {
  const importRef = useRef<HTMLInputElement>(null);
  const [savedFlag, setSavedFlag] = useState(false);
  const [backupVersion, setBackupVersion] = useState(0);

  const patch = (partial: Partial<AppSettings>) => {
    onUpdateSettings({ ...settings, ...partial });
    setSavedFlag(true);
    setTimeout(() => setSavedFlag(false), 1200);
  };

  const handleExport = async () => {
    try {
      await downloadBackup();
      setBackupVersion((v) => v + 1);
      onNotify('Backup downloaded');
    } catch {
      onNotify("Couldn't make the backup file");
    }
  };

  const handleImport = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupPayload;
      const res = await importBackup(parsed);
      await onImported();
      onNotify(
        `Imported ${res.itemsCount} items, ${res.outfitsCount} outfits, ${res.diaryCount} diary logs` +
          (res.inspirationCount ? ` & ${res.inspirationCount} style photos` : '')
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to import backup.');
    }
  };

  return (
    <div className="stack-lg" style={{ maxWidth: 780 }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-subtitle">
            {cloud.builtIn
              ? 'Your closet works offline on this device and is backed up to your account.'
              : 'Your closet lives on this device, with optional free cloud sync.'}{' '}
            A free Gemini key adds smart tagging and closer photo checks.
          </p>
        </div>
        {savedFlag && (
          <span className="pill pill-soft" style={{ color: 'var(--no)' }}>
            <Check size={14} /> Saved
          </span>
        )}
      </div>

      {/* AI Vision */}
      <section className="card card-pad stack-md">
        <div className="row-between">
          <div className="row">
            <Sparkles size={19} style={{ color: 'var(--accent)' }} />
            <h2 className="section-title">AI Helper</h2>
          </div>
          <span className="text-xs muted">Optional</span>
        </div>

        <p className="text-sm secondary" style={{ margin: 0 }}>
          StylerBox already matches colors, patterns and shapes on this device, with nothing to
          set up. An AI helper can also name and tag new pieces for you, and tell if two photos
          show the same piece. It needs a key, which is a password you get from Google or OpenAI.
        </p>

        <div className="field">
          <span className="field-label">Helper</span>
          <div className="chip-group">
            {(
              [
                ['none', 'None'],
                ['gemini', 'Google Gemini (free)'],
                ['openai', 'OpenAI (paid)'],
              ] as Array<[AIProvider, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`chip ${settings.aiProvider === id ? 'selected' : ''}`}
                aria-pressed={settings.aiProvider === id}
                onClick={() => patch({ aiProvider: id })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {settings.aiProvider === 'gemini' && (
          <div className="form-grid form-grid-2">
            <label className="field">
              <span className="field-label">Gemini key</span>
              <input
                className="input"
                type="password"
                placeholder="AIza…"
                value={settings.geminiApiKey}
                onChange={(e) => patch({ geminiApiKey: e.target.value })}
              />
            </label>
            <label className="field">
              <span className="field-label">Model</span>
              <select
                className="select"
                value={settings.geminiModel}
                onChange={(e) => patch({ geminiModel: e.target.value })}
              >
                {GEMINI_FREE_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {settings.aiProvider === 'gemini' && (
          <div className="alert-banner info text-xs">
            <Sparkles size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <div>
              Get a free key at{' '}
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
                Google AI Studio
              </a>{' '}
              (no card needed). Every model here is free, with daily limits that reset
              at midnight Pacific time. If one runs out, StylerBox tries the next.{' '}
              <strong>Privacy:</strong> on the free tier, Google may use the photos you
              send to improve its products, and people may review them.
            </div>
          </div>
        )}

        {settings.aiProvider === 'gemini' && (
          <div className="field">
            <span className="field-label">Let the stylist look at my clothing photos</span>
            <div className="chip-group">
              {([[true, 'Yes'], [false, 'No']] as Array<[boolean, string]>).map(([allowed, label]) => (
                <button
                  key={label}
                  type="button"
                  className={`chip ${(settings.stylistPhotos ?? false) === allowed ? 'selected' : ''}`}
                  aria-pressed={(settings.stylistPhotos ?? false) === allowed}
                  onClick={() => patch({ stylistPhotos: allowed })}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="text-xs muted">
              Gemini looks at each piece once and notes its fit, length, fabric, warmth and how dressy it is. No stops new photos
              from being sent; notes already saved stay on your pieces.
            </span>
          </div>
        )}

        {settings.aiProvider === 'openai' && (
          <div className="form-grid form-grid-2">
            <label className="field">
              <span className="field-label">OpenAI key</span>
              <input
                className="input"
                type="password"
                placeholder="sk-…"
                value={settings.openaiApiKey}
                onChange={(e) => patch({ openaiApiKey: e.target.value })}
              />
            </label>
            <label className="field">
              <span className="field-label">Model</span>
              <input
                className="input"
                value={settings.openaiModel}
                onChange={(e) => patch({ openaiModel: e.target.value })}
              />
            </label>
          </div>
        )}

        {settings.aiProvider === 'openai' && (
          <div className="alert-banner warn text-xs">
            <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <div>OpenAI charges your account each time it&apos;s used. Gemini does the same job for free.</div>
          </div>
        )}

        {settings.aiProvider !== 'none' && (
          <div className="alert-banner info text-xs">
            <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <div>
              Your key is kept only in this browser. It&apos;s sent straight to{' '}
              {settings.aiProvider === 'openai' ? 'OpenAI' : 'Google'} and nowhere else.
            </div>
          </div>
        )}
      </section>

      {/* Duplicate Sensitivity */}
      <section className="card card-pad stack-sm">
        <h2 className="section-title">Duplicate Match Sensitivity</h2>
        <p className="text-sm secondary" style={{ margin: 0 }}>
          Controls how strict the <strong>“Yes — already owned”</strong> verdict is on
          the Check tab. Currently:{' '}
          <strong>{settings.duplicateThreshold}% similarity</strong>.
        </p>
        <input
          type="range"
          min={50}
          max={88}
          step={2}
          aria-label="How strict the match is"
          value={settings.duplicateThreshold}
          onChange={(e) => patch({ duplicateThreshold: Number(e.target.value) })}
          style={{ width: '100%', accentColor: 'var(--accent)', marginTop: 6 }}
        />
        <div className="row-between text-xs muted">
          <span>Looser (catches more lookalikes)</span>
          <span>Stricter (near-exact only)</span>
        </div>
      </section>

      {/* Mobile / Browsing Tip */}
      <section className="card card-pad stack-sm">
        <div className="row">
          <Smartphone size={19} style={{ color: 'var(--accent)' }} />
          <h2 className="section-title">Quick Check While Browsing</h2>
        </div>
        <ul
          className="text-sm secondary stack-xs"
          style={{ margin: 0, paddingLeft: 18 }}
        >
          <li>
            <strong>On desktop:</strong> Right-click any product photo →{' '}
            <em>Copy Image</em>, open the <strong>Check</strong> tab, and press{' '}
            <code>Cmd+V</code> / <code>Ctrl+V</code>.
          </li>
          <li>
            <strong>On phone:</strong> Open your browser menu and tap{' '}
            <em>Add to Home Screen</em> to install StylerBox as a full-screen app with
            instant camera access.
          </li>
        </ul>
      </section>

      {/* Data & Backup */}
      <section className="card card-pad stack-md">
        <div className="row-between">
          <h2 className="section-title">Your Data &amp; Backups</h2>
          <span className="text-xs muted">
            {itemCount} items · {outfitCount} outfits
          </span>
        </div>
        <p className="text-sm secondary" style={{ margin: 0 }}>
          {cloud.builtIn
            ? 'Your closet syncs to your account on its own. A backup file is an extra copy you keep yourself.'
            : "All your photos and outfits are saved in this browser. Export a backup file anytime to move your closet to another device, or turn on cloud sync below."}
        </p>

        <div className="row-wrap">
          <button className="btn btn-primary btn-sm" onClick={handleExport}>
            <Download size={14} /> Export Backup
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => importRef.current?.click()}
          >
            <Upload size={14} /> Import Backup
          </button>
          <button
            className="btn btn-danger btn-sm"
            onClick={async () => {
              if (
                window.confirm(
                  `Delete everything? This clears ${itemCount === 1 ? 'your 1 piece' : `all ${itemCount} pieces`}, your saved outfits, diary, style photos, trips, your rules and what the app learned about your style${
                    cloud.user ? ', here, in the cloud and on your other devices' : ' from this device'
                  }. It can't be undone, so export a backup first if you might want any of it. Your settings stay.`
                )
              ) {
                await onClearAll();
              }
            }}
          >
            <Trash2 size={14} /> Clear All Data
          </button>
        </div>

        <input
          ref={importRef}
          type="file"
          accept="application/json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleImport(file);
            e.target.value = '';
          }}
        />
      </section>

      <DataSafetyCard itemCount={itemCount} backupVersion={backupVersion} />

      <CloudSyncCard cloud={cloud} onNotify={onNotify} />
      <MembersCard cloud={cloud} />
      <StorageCard cloud={cloud} itemCount={itemCount} />
      <SpeedLogCard itemCount={itemCount} onNotify={onNotify} />

      <p className="muted" style={{ textAlign: 'center', fontSize: 12 }}>
        StylerBox v{__APP_VERSION__}
      </p>
    </div>
  );
}
