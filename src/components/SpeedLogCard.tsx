import { useEffect, useState } from 'react';
import { Check, Gauge, Loader2 } from 'lucide-react';
import { canReportBugs, sendBugReport } from '../lib/bugReport';
import { reportsItself, setReportsItself } from '../lib/selfReport';
import { SLOW_MS, speedLog, speedLogText, startSpeedLog, stopSpeedLog } from '../lib/speedLog';

type Mode = 'auto' | 'on' | 'off';

/** Settings card: turns the speed log on, shows exactly what's in it, and sends it. */
export function SpeedLogCard({ itemCount, onNotify }: { itemCount: number; onNotify: (msg: string) => void }) {
  const [mode, setMode] = useState<Mode>(() => (reportsItself() ? 'auto' : speedLog() ? 'on' : 'off'));
  const on = mode !== 'off';
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // What's shown is what gets sent, so it's read once on opening and again only when asked.
  const read = () => {
    const log = speedLog();
    setText(log ? speedLogText(log, itemCount) : '');
  };
  useEffect(read, [on, itemCount]);

  const log = on ? speedLog() : null;
  const kinds = Object.values(log?.kinds ?? {});
  const count = kinds.reduce((n, k) => n + k.n, 0);
  const slow = kinds.reduce((n, k) => n + k.slow, 0);

  const turn = (next: Mode) => {
    if (next === mode) return;
    setReportsItself(next === 'auto');
    if (next === 'off') stopSpeedLog();
    else if (!speedLog()) startSpeedLog();
    setSent(null);
    setError(null);
    setMode(next);
  };

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      const { url } = await sendBugReport({ title: 'Speed log', description: text, screen: 'Settings' });
      setSent(url);
      startSpeedLog();
      read();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The log couldn't be sent. Try again later.");
    } finally {
      setSending(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify('Speed log copied');
    } catch {
      onNotify("Couldn't copy it. Open the log below and copy it by hand.");
    }
  };

  return (
    <section className="card card-pad stack-md">
      <div className="row">
        <Gauge size={19} style={{ color: 'var(--accent)' }} />
        <h2 className="section-title">Speed Log</h2>
      </div>
      <p className="text-sm secondary" style={{ margin: 0 }}>
        Times how long each tap and letter takes on this device, to find what&apos;s slow.{' '}
        {mode === 'auto'
          ? "Freezes and crashes are sent on their own, so there's nothing for you to do."
          : 'It stays here until you send it.'}
      </p>
      <div className="chip-group" role="group" aria-label="Speed log">
        {([...(canReportBugs() ? [['auto', 'Automatic']] : []), ['on', 'On'], ['off', 'Off']] as Array<[Mode, string]>).map(([value, label]) => (
          <button key={label} type="button" className={`chip ${mode === value ? 'selected' : ''}`} aria-pressed={mode === value} onClick={() => turn(value)}>
            {label}
          </button>
        ))}
      </div>
      {canReportBugs() && (
        <p className="text-xs muted" style={{ margin: 0 }}>
          Automatic sends by itself: it posts freezes and crashes publicly on StylerBox&apos;s GitHub page, a few a day at most. They have
          timings, error types and device details, never what you type, your photos or the names of your pieces.
        </p>
      )}

      {sent && (
        <div className="row-wrap text-sm" role="status">
          <Check size={16} style={{ color: 'var(--accent)' }} />
          <span>Sent. Timing starts over now.</span>
          <a href={sent} target="_blank" rel="noreferrer">
            See it on GitHub
          </a>
        </div>
      )}

      {mode === 'on' && count === 0 && !sent && (
        <p className="text-sm muted" style={{ margin: 0 }}>
          It&apos;s on. Go use the part that feels slow, then come back here.
        </p>
      )}

      {on && count > 0 && (
        <>
          <div className="text-sm">
            Timed <strong>{count}</strong> so far. {slow === 0 ? 'None' : <strong>{slow}</strong>} took {SLOW_MS / 1000} seconds or longer.
          </div>
          <details className="more-details">
            <summary>See what&apos;s in it</summary>
            <pre className="speed-log-text">{text}</pre>
          </details>
          {error && (
            <div className="alert-banner error text-xs" role="alert">
              {error}
            </div>
          )}
          <div className="row-wrap">
            {canReportBugs() && (
              <button className="btn btn-primary btn-sm" onClick={send} disabled={sending}>
                {sending && <Loader2 size={14} className="spin" />}
                {sending ? 'Sending…' : 'Send speed log'}
              </button>
            )}
            <button className="btn btn-secondary btn-sm" onClick={copy}>
              Copy
            </button>
          </div>
          <p className="text-xs muted" style={{ margin: 0 }}>
            {canReportBugs() && <>Sending posts it publicly on StylerBox&apos;s GitHub page. </>}
            It has timings, how many pieces you own, app version, window size and browser. What you type, your photos and
            the names of your pieces are never in it.
          </p>
        </>
      )}
    </section>
  );
}
