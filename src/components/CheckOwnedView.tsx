import { useEffect, useRef, useState } from 'react';
import { usePasteListener } from '../hooks/usePasteListener';
import {
  ArrowLeftRight,
  Camera,
  CheckCircle2,
  ClipboardPaste,
  HelpCircle,
  Loader2,
  Plus,
  SearchCheck,
  Sparkles,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AppSettings,
  Category,
  DuplicateCheckResult,
  WardrobeItem,
} from '../types';
import { CATEGORIES, CATEGORY_LABEL } from '../lib/constants';
import { MAYBE_GAP, checkOwned } from '../lib/ownedCheck';
import { photoScores } from '../lib/photoAlike';
import { fileToCompressedImages } from '../lib/vision';
import { checkDuplicateWithAI, isAIConfigured } from '../lib/ai';
import { isTouchDevice } from '../lib/touch';
import { CameraCapture } from './CameraCapture';

interface CheckOwnedViewProps {
  items: WardrobeItem[];
  settings: AppSettings;
  onSelectItem: (item: WardrobeItem) => void;
  onAddNewFromCheck: (imageDataUrl: string | null, name: string) => void;
}

const EXAMPLE_QUERIES = [
  'black boxy Uniqlo tee',
  'white Nike hoodie',
  'olive pleated trousers',
  'black leather moto jacket',
];

export function CheckOwnedView({
  items,
  settings,
  onSelectItem,
  onAddNewFromCheck,
}: CheckOwnedViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [showCamera, setShowCamera] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [queryImage, setQueryImage] = useState<string | null>(null);
  const [queryText, setQueryText] = useState('');
  const [categoryHint, setCategoryHint] = useState<Category | 'all'>('all');
  const [result, setResult] = useState<DuplicateCheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // On a phone the answer lands below the form, so bring it into view after each check.
  const verdictRef = useRef<HTMLDivElement>(null);
  const showAnswer = useRef(false);
  useEffect(() => {
    const card = verdictRef.current;
    if (!result || !card || !showAnswer.current) return;
    showAnswer.current = false;
    if (window.matchMedia?.('(min-width: 860px)').matches) return;
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    card.scrollIntoView?.({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
  }, [result]);

  const aiReady = isAIConfigured(settings);

  // Paste a photo anywhere on the Check tab, even with a text box focused.
  usePasteListener((e) => {
    for (const item of e.clipboardData?.items ?? []) {
      if (!item.type.startsWith('image/')) continue;
      const blob = item.getAsFile();
      if (blob) {
        e.preventDefault();
        handleImage(blob);
        break;
      }
    }
  });

  const asked = useRef(0);
  const runCheck = async (
    imgUrl: string | null,
    text: string,
    catHint: Category | 'all',
    forceAI = false
  ) => {
    // Only the newest question gets to show its answer.
    const mine = ++asked.current;
    setError(null);
    if (!imgUrl && !text.trim()) {
      setResult(null);
      return;
    }

    const photo = imgUrl ? await photoScores(imgUrl, items).catch(() => null) : null;
    if (mine !== asked.current) return;
    if (imgUrl && !photo) {
      setError('Could not read that photo. Try another one.');
      if (!text.trim()) return;
    }
    const visual = checkOwned(items, {
      photo,
      text,
      category: catHint,
      threshold: settings.duplicateThreshold,
    });
    showAnswer.current = true;
    setResult(visual);

    if ((forceAI || (aiReady && imgUrl)) && items.length > 0 && aiReady) {
      setChecking(true);
      try {
        const aiResult = await checkDuplicateWithAI(
          imgUrl,
          text,
          visual.matches,
          items,
          settings
        );
        if (mine === asked.current) setResult(aiResult);
      } catch (err) {
        if (mine !== asked.current) return;
        setError(
          err instanceof Error
            ? `AI check unavailable (${err.message}). Showing on-device visual match instead.`
            : 'AI check failed. Showing on-device visual match instead.'
        );
      } finally {
        if (mine === asked.current) setChecking(false);
      }
    }
  };

  const handleImage = async (file: File | Blob) => {
    setShowCamera(false);
    setError(null);
    setChecking(true);
    try {
      const processed = await fileToCompressedImages(file);
      setQueryImage(processed.imageDataUrl);
      await runCheck(
        processed.imageDataUrl,
        queryText,
        categoryHint
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read image.');
    } finally {
      setChecking(false);
    }
  };

  const handlePasteButton = async () => {
    setError(null);
    try {
      if (!navigator.clipboard || !navigator.clipboard.read) {
        setError(
          isTouchDevice()
            ? "This browser can't paste photos. Use Upload instead."
            : 'Press Ctrl+V / Cmd+V anywhere on this page to paste a screenshot.'
        );
        return;
      }
      const clip = await navigator.clipboard.read();
      for (const entry of clip) {
        const imgType = entry.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await entry.getType(imgType);
          await handleImage(blob);
          return;
        }
      }
      const textType = clip.find((c) => c.types.includes('text/plain'));
      if (textType) {
        const blob = await textType.getType('text/plain');
        const txt = await blob.text();
        if (txt.trim()) {
          setQueryText(txt.trim());
          runCheck(queryImage, txt.trim(), categoryHint);
          return;
        }
      }
      setError('No image found in clipboard. Copy a product image or screenshot first.');
    } catch {
      setError(
        isTouchDevice()
          ? "Couldn't paste. Copy a photo first, or use Upload."
          : 'Tip: right-click a product image → Copy Image, then press Cmd+V / Ctrl+V here.'
      );
    }
  };

  const clearCheck = () => {
    asked.current++;
    setChecking(false);
    setQueryImage(null);
    setQueryText('');
    setResult(null);
    setError(null);
    setShowCamera(false);
  };

  const handleTextSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runCheck(queryImage, queryText, categoryHint, aiReady);
  };

  const topMatch = result?.matches[0];

  const verdictMeta = result
    ? {
        yes: { label: 'Yes — Already Owned', Icon: XCircle },
        maybe: { label: 'Maybe — Similar Item', Icon: HelpCircle },
        no: { label: 'No — Safe to Add', Icon: CheckCircle2 },
      }[result.verdict]
    : null;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Do I Already Own This?</h1>
          <p className="page-subtitle">
            Browsing a shirt online or spotted one in-store? Paste a screenshot, snap
            a photo, or describe it for an instant Yes or No.
          </p>
        </div>
        {aiReady && (
          <span className="badge-ai">
            <Sparkles size={13} /> AI Vision Active
          </span>
        )}
      </div>

      <div className="checker-layout">
        {/* Left: Input Panel */}
        <div className="card card-pad stack-md">
          {showCamera ? (
            <CameraCapture
              onCapture={(blob) => handleImage(blob)}
              onCancel={() => setShowCamera(false)}
            />
          ) : queryImage ? (
            <div className="stack-sm">
              <div className="preview-box" style={{ maxHeight: 340, aspectRatio: '4 / 3' }}>
                <img src={queryImage} alt="Item to check" style={{ objectFit: 'contain', background: 'var(--surface-muted)' }} />
              </div>
              <div className="row-wrap">
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => setShowCamera(true)}
                >
                  <Camera size={14} /> Retake
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={14} /> Another Image
                </button>
                <button className="btn btn-ghost btn-sm" onClick={clearCheck}>
                  <X size={14} /> Clear
                </button>
              </div>
            </div>
          ) : (
            <div
              className={`dropzone ${dragging ? 'dragging' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) handleImage(file);
              }}
            >
              <div className="empty-icon" style={{ margin: 0, background: 'var(--surface)' }}>
                <SearchCheck size={26} />
              </div>
              <div>
                <div className="fw-600">Add a photo of the item</div>
                <div className="text-xs muted" style={{ marginTop: 4 }}>
                  <span className="touch-only">Take one, upload a screenshot, or paste a copied photo</span>
                  <span className="mouse-only">
                    Drop one here, or copy any product photo and press <strong>Cmd/Ctrl+V</strong>
                  </span>
                </div>
              </div>
              <div className="row-wrap" style={{ justifyContent: 'center' }}>
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => setShowCamera(true)}
                >
                  <Camera size={14} /> Camera
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={14} /> Upload
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={handlePasteButton}
                >
                  <ClipboardPaste size={14} /> Paste
                </button>
              </div>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleImage(file);
              e.target.value = '';
            }}
          />

          <form onSubmit={handleTextSubmit} className="stack-sm">
            <label className="field">
              <span className="field-label">Brand, color and type (optional with photo)</span>
              <input
                className="input"
                placeholder='e.g. "black boxy Uniqlo tee"'
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
              />
            </label>

            <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
              <select
                className="select-pill"
                style={{ height: 38 }}
                value={categoryHint}
                onChange={(e) => {
                  const nextCat = e.target.value as Category | 'all';
                  setCategoryHint(nextCat);
                  if (queryImage || queryText.trim()) {
                    runCheck(queryImage, queryText, nextCat);
                  }
                }}
              >
                <option value="all">All categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>

              <button
                type="submit"
                className="btn btn-accent"
                disabled={checking || (!queryImage && !queryText.trim())}
              >
                {checking ? (
                  <Loader2 size={16} className="spin" />
                ) : (
                  <SearchCheck size={16} />
                )}
                {checking ? 'Checking…' : 'Check Wardrobe'}
              </button>
            </div>
          </form>

          {!result && (
            <div className="stack-xs">
              <span className="text-xs muted fw-600">Try a quick check:</span>
              <div className="chip-group">
                {EXAMPLE_QUERIES.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    className="chip"
                    onClick={() => {
                      setQueryText(ex);
                      runCheck(queryImage, ex, categoryHint);
                    }}
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && <div className="alert-banner warn text-xs">{error}</div>}
        </div>

        {/* Right: Verdict Panel */}
        <div className="stack-md">
          {!result ? (
            <div className="card empty-state">
              <div className="empty-icon">
                <ArrowLeftRight size={24} />
              </div>
              <h3 className="section-title" style={{ marginBottom: 6 }}>
                Instant Yes / No Check
              </h3>
              <p className="muted text-sm" style={{ margin: '0 auto', maxWidth: 380 }}>
                We compare your photo or your words with all{' '}
                <strong>{items.length} pieces</strong> in your wardrobe, right on this device.
              </p>
              {!aiReady && (
                <p className="text-xs muted" style={{ marginTop: 14 }}>
                  Want even smarter photo matching across different lighting &amp; angles?
                  Add a free Gemini key in <strong>Settings</strong>.
                </p>
              )}
            </div>
          ) : (
            <>
              <div ref={verdictRef} role="status" className={`verdict-card ${result.verdict}`}>
                <div className="row-between">
                  <span className="verdict-badge">
                    {verdictMeta && <verdictMeta.Icon size={14} />}
                    {verdictMeta?.label}
                  </span>
                  <span className="text-xs fw-600" style={{ opacity: 0.78 }}>
                    {result.source === 'ai'
                      ? 'AI Vision'
                      : result.source === 'visual'
                      ? 'Visual Match'
                      : 'Tag Match'}{' '}
                    · {result.confidence}% confidence
                  </span>
                </div>

                <h2 className="verdict-headline">{result.headline}</h2>
                <p className="text-sm" style={{ margin: 0, opacity: 0.9 }}>
                  {result.explanation}
                </p>

                {queryImage && topMatch && (
                  <div className="compare-strip">
                    <div className="compare-thumb">
                      <img src={queryImage} alt="Browsed item" />
                      <div className="compare-thumb-label">Considering</div>
                    </div>
                    <div
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: '50%',
                        background: 'var(--surface)',
                        display: 'grid',
                        placeItems: 'center',
                        border: '1px solid rgba(28,25,23,0.12)',
                      }}
                    >
                      <ArrowLeftRight size={15} />
                    </div>
                    <button
                      type="button"
                      className="compare-thumb"
                      onClick={() => onSelectItem(topMatch.item)}
                    >
                      <img
                        src={topMatch.item.thumbnailDataUrl || topMatch.item.imageDataUrl}
                        alt={topMatch.item.name}
                      />
                      <div className="compare-thumb-label">
                        Owned ({topMatch.score}%)
                      </div>
                    </button>
                  </div>
                )}

                <div className="row-wrap" style={{ marginTop: 16 }}>
                  {result.verdict !== 'yes' && (
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => onAddNewFromCheck(queryImage, queryText)}
                    >
                      <Plus size={14} /> Add to Wardrobe
                    </button>
                  )}
                  {aiReady && result.source !== 'ai' && (
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        runCheck(queryImage, queryText, categoryHint, true)
                      }
                      disabled={checking}
                    >
                      {checking ? (
                        <Loader2 size={14} className="spin" />
                      ) : (
                        <Sparkles size={14} />
                      )}
                      Double-check with AI
                    </button>
                  )}
                </div>
              </div>

              {result.matches.length > 0 && (
                <div className="card card-pad stack-sm">
                  <div className="row-between">
                    <h3 className="section-title" style={{ fontSize: 20 }}>
                      Closest Pieces You Own
                    </h3>
                    <span className="text-xs muted">Tap to inspect</span>
                  </div>

                  {result.matches.map((m) => (
                    <button
                      key={m.item.id}
                      type="button"
                      className="match-row"
                      onClick={() => onSelectItem(m.item)}
                    >
                      <img
                        className="match-row-img"
                        src={m.item.thumbnailDataUrl || m.item.imageDataUrl}
                        alt={m.item.name}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="row-between">
                          <div className="fw-600 text-sm" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {m.item.name}
                          </div>
                          <span className="text-xs fw-600" style={{ flexShrink: 0 }}>
                            {m.score}%
                          </span>
                        </div>
                        <div className="text-xs muted">
                          {m.item.brand ? `${m.item.brand} · ` : ''}
                          {m.item.subcategory || CATEGORY_LABEL[m.item.category]}
                          {m.reasons.length ? ` · ${m.reasons[0]}` : ''}
                        </div>
                        <div className="score-bar" style={{ marginTop: 6 }}>
                          <div
                            className="score-fill"
                            style={{
                              width: `${m.score}%`,
                              background:
                                m.score >= settings.duplicateThreshold
                                  ? 'var(--yes)'
                                  : m.score >= settings.duplicateThreshold - MAYBE_GAP
                                  ? 'var(--maybe)'
                                  : 'var(--no)',
                            }}
                          />
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
