import { useCallback, useState, type FormEvent } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { BUG_TEXT_MAX, BUG_TITLE_MAX, sendBugReport } from '../lib/bugReport';
import { useModalBehavior } from '../hooks/useModalBehavior';

interface ReportBugModalProps {
  /** Where in the app they were, e.g. "Wardrobe". */
  screen: string;
  /** The message on the crash screen, when it was opened from there. */
  error?: string;
  onClose: () => void;
}

/** A short form that becomes a public GitHub issue, so it says what will be public. */
export function ReportBugModal({ screen, error: shownError, onClose }: ReportBugModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [name, setName] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ url: string } | null>(null);
  const ready = Boolean(title.trim() && description.trim());

  // A stray tap outside or Escape shouldn't throw away something half written.
  const started = !sent && Boolean(title.trim() || description.trim());
  const closeIfEmpty = useCallback(() => {
    if (!started) onClose();
  }, [started, onClose]);
  const panel = useModalBehavior(closeIfEmpty);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (sending || !ready) return;
    setSending(true);
    setError(null);
    try {
      setSent(
        await sendBugReport({
          title: title.trim(),
          description: description.trim(),
          name: name.trim() || undefined,
          screen,
          error: shownError,
        })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "The report couldn't be sent. Try again later.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={closeIfEmpty}>
      <div ref={panel} className="modal-panel report-panel" role="dialog" aria-modal="true" aria-label="Report a bug" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">Report a bug</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>
        {sent ? (
          <div className="modal-body stack-md" role="status">
            <div className="row">
              <Check size={18} style={{ color: 'var(--accent)' }} />
              <strong>Thanks! Your report was sent.</strong>
            </div>
            <div className="row-wrap">
              <button className="btn btn-primary" onClick={onClose}>
                Done
              </button>
              <a className="btn btn-ghost" href={sent.url} target="_blank" rel="noreferrer">
                See it on GitHub
              </a>
            </div>
          </div>
        ) : (
          <form className="modal-body stack-md" onSubmit={submit}>
            <label className="field">
              <span className="field-label">What went wrong</span>
              <input
                className="input"
                value={title}
                maxLength={BUG_TITLE_MAX}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="In a few words"
              />
            </label>
            <label className="field">
              <span className="field-label">What happened</span>
              <textarea
                className="textarea"
                rows={5}
                value={description}
                maxLength={BUG_TEXT_MAX}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What were you doing, and what did you expect instead?"
              />
            </label>
            <label className="field">
              <span className="field-label">Your name (optional)</span>
              <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoComplete="off" />
            </label>
            <p className="text-xs muted" style={{ margin: 0 }}>
              Reports are public on StylerBox&apos;s GitHub page, so leave out anything private.{' '}
              {shownError ? 'The error message, app version' : "The screen you're on, app version"}, window size and
              browser are added. Your email and closet aren&apos;t.
            </p>
            {error && (
              <div className="alert-banner error text-xs" role="alert">
                {error}
              </div>
            )}
            <div className="row-wrap">
              <button type="submit" className="btn btn-primary" disabled={sending || !ready}>
                {sending && <Loader2 size={15} className="spin" />}
                {sending ? 'Sending…' : 'Send report'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
