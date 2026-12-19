import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Link2, Loader2, Plus, RotateCcw, Sparkles, Trash2, X } from 'lucide-react';
import type { AppSettings, InspirationPhoto } from '../types';
import { NAMED_COLORS, PATTERN_LABEL } from '../lib/constants';
import { generateId } from '../lib/db';
import { dataUrlToProcessedImages, blobToDataUrl, getColorHexByName } from '../lib/vision';
import { analyzeStyleWithAI, AILimitError, isAIConfigured } from '../lib/ai';
import { fetchImageAsDataUrl, fetchLinkPreview } from '../lib/linkImport';
import {
  colorsFromFingerprint,
  describeTone,
  topColors,
  topPairs,
  type StyleProfile,
} from '../lib/styleProfile';

interface StyleBoardProps {
  photos: InspirationPhoto[];
  profile: StyleProfile;
  feedbackCount: number;
  settings: AppSettings;
  onSave: (photo: InspirationPhoto) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onResetLearning: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

function isImageLink(text: string): boolean {
  return /^https?:\/\/\S+$/i.test(text.trim());
}

export function StyleBoard({
  photos,
  profile,
  feedbackCount,
  settings,
  onSave,
  onDelete,
  onResetLearning,
  onNotify,
}: StyleBoardProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [adding, setAdding] = useState(0);
  const [reading, setReading] = useState<string[]>([]);
  const [link, setLink] = useState('');
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const aiOn = isAIConfigured(settings);
  const photosRef = useRef(photos);
  photosRef.current = photos;

  const readWithAI = async (photo: InspirationPhoto) => {
    setReading((prev) => [...prev, photo.id]);
    try {
      const cues = await analyzeStyleWithAI(photo.imageDataUrl, settings);
      // Keep any color fixes made while the AI was reading.
      const latest = photosRef.current.find((p) => p.id === photo.id) ?? photo;
      await onSave({ ...latest, cues });
      setAiNote(null);
    } catch (err) {
      if (err instanceof AILimitError) setAiNote(err.message);
      else onNotify(err instanceof Error ? err.message : 'AI could not read that photo.');
    } finally {
      setReading((prev) => prev.filter((id) => id !== photo.id));
    }
  };

  const addFromDataUrl = async (dataUrl: string) => {
    const { imageDataUrl, thumbnailDataUrl, fingerprint } = await dataUrlToProcessedImages(dataUrl);
    const photo: InspirationPhoto = {
      id: generateId('inspo'),
      imageDataUrl,
      thumbnailDataUrl,
      fingerprint,
      colors: colorsFromFingerprint(fingerprint),
      createdAt: new Date().toISOString(),
    };
    await onSave(photo);
    if (aiOn) void readWithAI(photo);
  };

  const addFiles = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith('image/'));
    if (!images.length) return;
    setAdding((n) => n + images.length);
    let added = 0;
    for (const file of images) {
      try {
        await addFromDataUrl(await blobToDataUrl(file));
        added++;
      } catch {
        onNotify('Could not read one of those photos.');
      } finally {
        setAdding((n) => n - 1);
      }
    }
    if (added) onNotify(added === 1 ? 'Added to your style board' : `Added ${added} photos`);
  };

  const addFromLink = async (raw: string) => {
    const url = raw.trim();
    if (!isImageLink(url)) {
      onNotify('Paste a link that starts with http.');
      return;
    }
    setAdding((n) => n + 1);
    try {
      // A direct photo link, or a page (Pinterest, a shop, a blog) whose preview photo we use.
      let dataUrl = /\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(url)
        ? await fetchImageAsDataUrl(url)
        : null;
      if (!dataUrl) {
        const preview = await fetchLinkPreview(url);
        if (preview?.imageUrl) dataUrl = await fetchImageAsDataUrl(preview.imageUrl);
      }
      if (!dataUrl) dataUrl = await fetchImageAsDataUrl(url);
      if (!dataUrl) throw new Error('no photo');
      await addFromDataUrl(dataUrl);
      setLink('');
      onNotify('Added to your style board');
    } catch {
      onNotify("Couldn't get a photo from that link. Try saving the photo and uploading it.");
    } finally {
      setAdding((n) => n - 1);
    }
  };

  // Paste a photo (or a photo link) anywhere on this tab.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));
      if (files.length) {
        e.preventDefault();
        void addFiles(files);
        return;
      }
      const text = e.clipboardData?.getData('text') ?? '';
      if (isImageLink(text)) {
        e.preventDefault();
        void addFromLink(text);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  const removeColor = (photo: InspirationPhoto, color: string) =>
    onSave({ ...photo, colors: photo.colors.filter((c) => c !== color) });

  const addColor = (photo: InspirationPhoto, color: string) => {
    if (!color || photo.colors.includes(color)) return;
    void onSave({ ...photo, colors: [...photo.colors, color] });
  };

  const likedColors = topColors(profile);
  const likedPairs = topPairs(profile);
  const tone = describeTone(profile);
  const likedPatterns = Object.entries(profile.patternWeights)
    .filter(([, w]) => (w ?? 0) > 0.3)
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
    .map(([p]) => PATTERN_LABEL[p as keyof typeof PATTERN_LABEL]);
  const learned = profile.signals > 0;

  return (
    <div className="stack-md">
      {/* What it has learned */}
      <section className="card card-pad stack-sm">
        <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div className="row">
            <Sparkles size={18} style={{ color: 'var(--accent)' }} />
            <h3 className="section-title">Your Style So Far</h3>
          </div>
          <span className="text-xs muted">
            {photos.length} photo{photos.length === 1 ? '' : 's'} · {feedbackCount} saved or skipped
          </span>
        </div>

        {!learned ? (
          <p className="text-sm secondary" style={{ margin: 0 }}>
            Paste or upload photos of outfits you love. StylerBox reads their colors on your
            device, learns your favorite combos, and leans Ideas toward looks from your own
            closet that match. Saving or skipping ideas teaches it too.
          </p>
        ) : (
          <div className="stack-sm text-sm">
            {likedColors.length > 0 && (
              <div className="row-wrap">
                <span className="muted text-xs" style={{ minWidth: 92 }}>Colors you love</span>
                {likedColors.map((c) => (
                  <span key={c} className="pill pill-soft row" style={{ gap: 6 }}>
                    <span className="color-dot" style={{ background: getColorHexByName(c) }} />
                    {titleCase(c)}
                  </span>
                ))}
              </div>
            )}
            {likedPairs.length > 0 && (
              <div className="row-wrap">
                <span className="muted text-xs" style={{ minWidth: 92 }}>Favorite combos</span>
                {likedPairs.map(([a, b]) => (
                  <span key={`${a}|${b}`} className="pill pill-soft row" style={{ gap: 4 }}>
                    <span className="color-dot" style={{ background: getColorHexByName(a) }} />
                    <span className="color-dot" style={{ background: getColorHexByName(b) }} />
                    {titleCase(a)} + {titleCase(b)}
                  </span>
                ))}
              </div>
            )}
            {(tone.length > 0 || likedPatterns.length > 0) && (
              <div className="row-wrap">
                <span className="muted text-xs" style={{ minWidth: 92 }}>Overall feel</span>
                {[...tone, ...likedPatterns].map((w) => (
                  <span key={w} className="pill pill-soft">{w}</span>
                ))}
              </div>
            )}
            {(profile.vibes.length > 0 || profile.silhouettes.length > 0) && (
              <div className="row-wrap">
                <span className="muted text-xs" style={{ minWidth: 92 }}>Vibe & shapes</span>
                {[...profile.vibes, ...profile.silhouettes].map((w) => (
                  <span key={w} className="pill pill-soft">{titleCase(w)}</span>
                ))}
              </div>
            )}
            {profile.keyPieces.length > 0 && (
              <div className="row-wrap">
                <span className="muted text-xs" style={{ minWidth: 92 }}>Key pieces</span>
                {profile.keyPieces.map((w) => (
                  <span key={w} className="pill pill-soft">{titleCase(w)}</span>
                ))}
              </div>
            )}
          </div>
        )}

        {feedbackCount > 0 && (
          <div>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => {
                if (window.confirm('Forget every outfit idea you saved or skipped? Your photos stay.')) {
                  void onResetLearning();
                }
              }}
            >
              <RotateCcw size={14} /> Forget saves & skips
            </button>
          </div>
        )}
      </section>

      {/* Add photos */}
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
          void addFiles(Array.from(e.dataTransfer.files));
        }}
      >
        <ImagePlus size={26} style={{ color: 'var(--accent)' }} />
        <div className="text-sm secondary" style={{ maxWidth: 420 }}>
          Drop outfit photos here, press Ctrl/Cmd+V to paste one, or upload screenshots from
          Pinterest, Instagram or anywhere.
        </div>
        <div className="row-wrap" style={{ justifyContent: 'center' }}>
          <button className="btn btn-primary btn-sm" onClick={() => fileRef.current?.click()}>
            <Plus size={14} /> Upload Photos
          </button>
          <form
            className="row"
            style={{ gap: 6 }}
            onSubmit={(e) => {
              e.preventDefault();
              void addFromLink(link);
            }}
          >
            <input
              className="input"
              style={{ height: 36, minWidth: 200 }}
              placeholder="or paste a photo or Pinterest link"
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
            <button className="btn btn-secondary btn-sm" type="submit" disabled={!link.trim()}>
              <Link2 size={14} /> Add
            </button>
          </form>
        </div>
        {adding > 0 && (
          <div className="row text-xs muted">
            <Loader2 size={14} className="spin" /> Reading {adding} photo{adding === 1 ? '' : 's'}…
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            void addFiles(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
      </div>

      {aiNote && (
        <div className="alert-banner warn text-xs">
          <Sparkles size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <div>{aiNote}</div>
        </div>
      )}
      {!aiOn && photos.length > 0 && (
        <p className="text-xs muted" style={{ margin: 0 }}>
          Colors are read on your device. Add a free Gemini key in Settings and StylerBox will
          also pick up shapes, vibe and key pieces from each photo.
        </p>
      )}

      {/* The board */}
      {photos.length > 0 && (
        <div className="style-board-grid">
          {photos.map((photo) => {
            const busy = reading.includes(photo.id);
            const editing = editingId === photo.id;
            return (
              <article key={photo.id} className="style-photo card">
                <img src={photo.thumbnailDataUrl || photo.imageDataUrl} alt="Outfit inspiration" />
                <button
                  className="icon-btn style-photo-delete"
                  aria-label="Remove photo"
                  onClick={() => void onDelete(photo.id)}
                >
                  <Trash2 size={14} />
                </button>
                <div className="style-photo-body stack-sm">
                  <div className="row-wrap" style={{ gap: 4 }}>
                    {photo.colors.map((c) => (
                      <span key={c} className="pill pill-soft row" style={{ gap: 5, padding: '3px 8px' }}>
                        <span className="color-dot" style={{ background: getColorHexByName(c) }} />
                        {c}
                        {editing && (
                          <button
                            type="button"
                            aria-label={`Remove ${c}`}
                            onClick={() => void removeColor(photo, c)}
                            style={{ display: 'inline-flex', color: 'inherit' }}
                          >
                            <X size={11} />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                  {editing ? (
                    <div className="row" style={{ gap: 6 }}>
                      <select
                        className="select"
                        style={{ height: 32, fontSize: 12 }}
                        value=""
                        onChange={(e) => addColor(photo, e.target.value)}
                      >
                        <option value="">Add a color…</option>
                        {NAMED_COLORS.filter((c) => !photo.colors.includes(c.name)).map((c) => (
                          <option key={c.name} value={c.name}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      <button className="btn btn-secondary btn-sm" onClick={() => setEditingId(null)}>
                        Done
                      </button>
                    </div>
                  ) : (
                    <button
                      className="text-xs muted"
                      style={{ textAlign: 'left', textDecoration: 'underline' }}
                      onClick={() => setEditingId(photo.id)}
                    >
                      Colors look off? Fix them
                    </button>
                  )}
                  {photo.cues && (
                    <div className="text-xs secondary">
                      {[...photo.cues.vibes, ...photo.cues.silhouettes, ...photo.cues.keyPieces]
                        .slice(0, 6)
                        .map(titleCase)
                        .join(' · ')}
                    </div>
                  )}
                  {busy ? (
                    <div className="row text-xs muted">
                      <Loader2 size={12} className="spin" /> Reading style with AI…
                    </div>
                  ) : (
                    aiOn &&
                    !photo.cues && (
                      <button className="btn btn-ghost btn-sm" onClick={() => void readWithAI(photo)}>
                        <Sparkles size={13} /> Read style with AI
                      </button>
                    )
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
