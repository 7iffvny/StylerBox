import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePasteListener } from '../hooks/usePasteListener';
import { ImagePlus, Link2, Loader2, Pencil, Plus, RotateCcw, ScanSearch, Shirt, Sparkles, Trash2, Undo2, X } from 'lucide-react';
import type { AppSettings, InspirationPhoto, WardrobeItem } from '../types';
import type { LookAlikeState } from '../hooks/useLookAlike';
import { colorsFromPieces, LOOK_ALIKE_MB, MATCH_WORDS, kindLabel } from '../lib/lookAlike';
import { canBe, matchPieces, recreateLook } from '../lib/lookMatch';
import type { TasteModel } from '../lib/tasteModel';
import { entryKey, entryLabel, styleCard, type StyleRow } from '../lib/styleEdits';
import { saveRemovedStyle } from '../lib/styleRules';
import { NAMED_COLORS } from '../lib/constants';
import { generateId, whySaveFailed } from '../lib/db';
import { dataUrlToProcessedImages, blobToDataUrl, getColorHexByName } from '../lib/vision';
import { analyzeStyleWithAI, AILimitError, isAIConfigured } from '../lib/ai';
import { fetchImageAsDataUrl, fetchLinkPreview } from '../lib/linkImport';
import {
  colorsAreAuto,
  colorsFromFingerprint,
  pairKey,
  type StyleProfile,
} from '../lib/styleProfile';

interface StyleBoardProps {
  photos: InspirationPhoto[];
  profile: StyleProfile;
  /** Her closet, for photo matches and for naming what the taste model learned. */
  items: WardrobeItem[];
  lookAlike: LookAlikeState;
  tasteModel: TasteModel | null;
  /** What she took off her style card. The profile and model here still have it. */
  removed: ReadonlySet<string>;
  /** Shows outfits from her closet that recreate this photo on the Ideas tab. */
  onRecreate: (photoId: string) => void;
  onSelectItem: (item: WardrobeItem) => void;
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
  items,
  lookAlike,
  tasteModel,
  removed,
  onRecreate,
  onSelectItem,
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
  const [editingStyle, setEditingStyle] = useState(false);
  const aiOn = isAIConfigured(settings);
  const { status: matchStatus, itemLooks, itemTones, photoPieces } = lookAlike;
  // For each photo: the pieces found in it and her closest pieces, once it has been read.
  const photoMatches = useMemo(() => {
    const out = new Map<string, ReturnType<typeof matchPieces>>();
    for (const photo of photos) {
      // Only kinds she owns: "Shoes: nothing close" says nothing when she has no shoes saved.
      const pieces = photoPieces.get(photo.id)?.filter((p) => items.some((i) => canBe(i, p)));
      if (pieces) out.set(photo.id, matchPieces(pieces, items, itemLooks, itemTones));
    }
    return out;
  }, [photos, photoPieces, items, itemLooks, itemTones]);
  const photosRef = useRef(photos);
  photosRef.current = photos;

  // Once photo matching has found the pieces in a photo, its colours come from those pieces
  // alone, so the wall, the floor or an app's buttons in a screenshot don't count. Colours she
  // fixed herself are kept.
  useEffect(() => {
    for (const photo of photos) {
      const pieces = photoPieces.get(photo.id);
      if (!pieces?.length || !colorsAreAuto(photo)) continue;
      const colors = colorsFromPieces(pieces);
      if (!colors.length) continue;
      if (photo.colorsSource === 'pieces' && colors.join('|') === photo.colors.join('|')) continue;
      void onSave({ ...photo, colors, colorsSource: 'pieces' }).catch(() => undefined);
    }
  }, [photos, photoPieces, onSave]);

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
    const { imageDataUrl, thumbnailDataUrl, fingerprint } = await dataUrlToProcessedImages(dataUrl, { frame: false });
    const photo: InspirationPhoto = {
      id: generateId('inspo'),
      imageDataUrl,
      thumbnailDataUrl,
      fingerprint,
      colors: colorsFromFingerprint(fingerprint),
      colorsSource: 'photo',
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
      } catch (err) {
        onNotify(whySaveFailed(err, 'Could not read one of those photos.'));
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
    } catch (err) {
      onNotify(whySaveFailed(err, "Couldn't get a photo from that link. Try saving the photo and uploading it."));
    } finally {
      setAdding((n) => n - 1);
    }
  };

  // Paste a photo (or a photo link) anywhere on this tab, outside text boxes.
  usePasteListener((e) => {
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
  });

  const saveColors = (photo: InspirationPhoto) =>
    void onSave(photo).catch((err) => onNotify(whySaveFailed(err, 'Saving failed. Please try again.')));

  const removeColor = (photo: InspirationPhoto, color: string) =>
    saveColors({ ...photo, colors: photo.colors.filter((c) => c !== color), colorsSource: 'user' });

  const addColor = (photo: InspirationPhoto, color: string) => {
    if (!color || photo.colors.includes(color)) return;
    saveColors({ ...photo, colors: [...photo.colors, color], colorsSource: 'user' });
  };

  const card = styleCard(profile, tasteModel, items, removed);
  const removeButton = (row: StyleRow, value: string, label: string) =>
    editingStyle && (
      <button
        type="button"
        className="chip-remove"
        aria-label={`Remove ${label}`}
        onClick={() => saveRemovedStyle([...removed, entryKey(row, value)])}
      >
        <X size={13} />
      </button>
    );
  const chip = (row: StyleRow, value: string, label = value) => (
    <span key={`${row}:${value}`} className="pill pill-soft">
      {label}
      {removeButton(row, value, label)}
    </span>
  );
  const learned = profile.signals > 0 || Boolean(tasteModel);
  const counts = tasteModel?.counts;
  const learnedFrom = counts
    ? (
        [
          // Liked in the Trainer, saved from Ideas or saved by hand: all count as liked.
          [counts.saved, 'liked outfit', 'liked outfits'],
          [counts.skipped, 'skipped idea', 'skipped ideas'],
          [counts.worn, 'day worn', 'days worn'],
          [counts.hearted, 'hearted piece', 'hearted pieces'],
          [counts.photos, 'photo', 'photos'],
        ] as Array<[number, string, string]>
      )
        .filter(([n]) => n > 0)
        .map(([n, one, many]) => `${n} ${n === 1 ? one : many}`)
    : [];

  return (
    <div className="stack-md">
      {/* What it has learned */}
      <section className="card card-pad stack-sm">
        <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div className="row">
            <Sparkles size={18} style={{ color: 'var(--accent)' }} />
            <h3 className="section-title">Your Style So Far</h3>
          </div>
          <span className="row text-xs muted" style={{ gap: 10 }}>
            <span>
              {photos.length} photo{photos.length === 1 ? '' : 's'} · {feedbackCount} saved or skipped ·{' '}
              {profile.favoriteIds.length} hearted
            </span>
            {learned && (
              <button className="btn btn-secondary btn-sm" onClick={() => setEditingStyle((on) => !on)}>
                {editingStyle ? 'Done' : <><Pencil size={13} /> Edit</>}
              </button>
            )}
          </span>
        </div>

        {!learned ? (
          <p className="text-sm secondary" style={{ margin: 0 }}>
            Paste or upload photos of outfits you love. StylerBox reads their colors on your
            device, learns your favorite combos, and leans Ideas toward looks from your own
            closet that match. Saving or skipping ideas, and hearting pieces, teaches it too.
          </p>
        ) : (
          <div className="stack-sm text-sm">
            <StyleRowOf label="Colors you love">
              {card.colors.map((c) => (
                <span key={c} className="pill pill-soft row" style={{ gap: 6 }}>
                  <span className="color-dot" style={{ background: getColorHexByName(c) }} />
                  {titleCase(c)}
                  {removeButton('color', c, titleCase(c))}
                </span>
              ))}
            </StyleRowOf>
            <StyleRowOf label="Favorite combos">
              {card.pairs.map(([a, b]) => (
                <span key={`${a}|${b}`} className="pill pill-soft row" style={{ gap: 4 }}>
                  <span className="color-dot" style={{ background: getColorHexByName(a) }} />
                  <span className="color-dot" style={{ background: getColorHexByName(b) }} />
                  {titleCase(a)} + {titleCase(b)}
                  {removeButton('combo', pairKey(a, b), `${titleCase(a)} + ${titleCase(b)}`)}
                </span>
              ))}
            </StyleRowOf>
            <StyleRowOf label="Overall feel">{card.feel.map((w) => chip('feel', w))}</StyleRowOf>
            <StyleRowOf label="Vibe & shapes">
              {[...card.vibes.map((w) => chip('vibe', w, titleCase(w))), ...card.shapes.map((w) => chip('shape', w, titleCase(w)))]}
            </StyleRowOf>
            <StyleRowOf label="You go for">{card.likes.map((w) => chip('go', w))}</StyleRowOf>
            <StyleRowOf label="You pass on">{card.dislikes.map((w) => chip('pass', w))}</StyleRowOf>
            <StyleRowOf label="Your kind of look">
              {card.looks.map((item) => (
                <span key={item.id} className="row" style={{ gap: 2 }}>
                  <button
                    type="button"
                    title={item.name}
                    onClick={() => onSelectItem(item)}
                    style={{ width: 40, height: 50, padding: 0, borderRadius: 8, overflow: 'hidden', border: '1px solid var(--border)', background: '#f4f2ee' }}
                  >
                    <img
                      src={item.thumbnailDataUrl || item.imageDataUrl}
                      alt={item.name}
                      style={{ width: '100%', height: '100%', objectFit: 'cover', position: 'static' }}
                    />
                  </button>
                  {removeButton('look', item.id, item.name)}
                </span>
              ))}
            </StyleRowOf>
            {learnedFrom.length > 0 && (
              <p className="text-xs muted" style={{ margin: 0 }}>
                Your taste model learned from {learnedFrom.join(', ')}. It runs on this device.
              </p>
            )}
            <StyleRowOf label="Key pieces">{card.keyPieces.map((w) => chip('key', w, titleCase(w)))}</StyleRowOf>
            {editingStyle && (
              <StyleRowOf label="Removed">
                {[...removed].flatMap((key) => {
                  const label = entryLabel(key, items);
                  return label
                    ? [
                        <button
                          key={key}
                          type="button"
                          className="pill pill-soft muted"
                          aria-label={`Put back ${label}`}
                          onClick={() => saveRemovedStyle([...removed].filter((k) => k !== key))}
                        >
                          <Undo2 size={12} /> {label}
                        </button>,
                      ]
                    : [];
                })}
              </StyleRowOf>
            )}
            {editingStyle && (
              <p className="text-xs muted" style={{ margin: 0 }}>
                What you remove stays off and stops shaping your outfits. Tap a removed one to put it back.
              </p>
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

      {/* Photo matching */}
      <section className="card card-pad stack-sm">
        <div className="row">
          <ScanSearch size={18} style={{ color: 'var(--accent)' }} />
          <h3 className="section-title">
            {matchStatus === 'off' ? 'Turn on photo matching' : 'Photo matching'}
          </h3>
        </div>
        {matchStatus === 'off' && (
          <>
            <p className="text-sm secondary" style={{ margin: 0 }}>
              StylerBox finds the top, bottoms, shoes and accessories in each outfit photo, shows
              the pieces in your closet that look most like them, and can recreate the look from
              what you own. It all runs on this device, so no photo leaves it.
            </p>
            <p className="text-xs muted" style={{ margin: 0 }}>
              It needs a one-time download of {LOOK_ALIKE_MB} MB, so use Wi-Fi. After that it
              works offline.
            </p>
            <div>
              <button className="btn btn-primary btn-sm" onClick={lookAlike.turnOn}>
                <ScanSearch size={14} /> Turn on photo matching ({LOOK_ALIKE_MB} MB)
              </button>
            </div>
          </>
        )}
        {matchStatus === 'loading' && (
          <div className="stack-sm">
            <div className="row text-xs muted">
              <Loader2 size={14} className="spin" /> Downloading photo matching…{' '}
              {Math.round(lookAlike.downloadShare * 100)}%
            </div>
            <div className="order-progress" style={{ margin: 0, maxWidth: 320 }}>
              <div style={{ width: `${Math.round(lookAlike.downloadShare * 100)}%` }} />
            </div>
          </div>
        )}
        {matchStatus === 'reading' && (
          <div className="stack-sm">
            <div className="row text-xs muted">
              <Loader2 size={14} className="spin" /> Reading your photos and closet…
              {lookAlike.progress && ` ${lookAlike.progress.done} of ${lookAlike.progress.total}`}
            </div>
            {lookAlike.progress && (
              <div className="order-progress" style={{ margin: 0, maxWidth: 320 }}>
                <div style={{ width: `${Math.round((lookAlike.progress.done / Math.max(1, lookAlike.progress.total)) * 100)}%` }} />
              </div>
            )}
          </div>
        )}
        {matchStatus === 'ready' && (
          <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
            <span className="text-xs muted">
              On. Each photo shows the pieces in your closet that look like it.
            </span>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => {
                if (window.confirm('Turn off photo matching? What it read is cleared; your photos and closet stay.')) {
                  void lookAlike.turnOff();
                }
              }}
            >
              Turn off
            </button>
          </div>
        )}
        {matchStatus === 'error' && (
          <div className="stack-sm">
            <span className="text-xs" style={{ color: 'var(--yes)' }}>
              {lookAlike.error ?? 'Photo matching could not start.'}
            </span>
            <div>
              <button className="btn btn-secondary btn-sm" onClick={lookAlike.turnOn}>
                Try again
              </button>
            </div>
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
          Upload outfit photos or screenshots from Pinterest, Instagram or anywhere.
          <span className="mouse-only"> You can also drop them here, or press Ctrl/Cmd+V to paste one.</span>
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
              style={{ height: 36, minWidth: 250 }}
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
                  <PhotoMatches
                    matched={photoMatches.get(photo.id)}
                    reading={matchStatus === 'reading' || matchStatus === 'loading'}
                    on={matchStatus !== 'off'}
                    onSelectItem={onSelectItem}
                    onRecreate={() => onRecreate(photo.id)}
                  />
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

/** One labelled line of the style card; nothing when it has no entries. */
function StyleRowOf({ label, children }: { label: string; children: ReactNode[] }) {
  if (!children.length) return null;
  return (
    <div className="row-wrap">
      <span className="muted text-xs" style={{ minWidth: 92 }}>{label}</span>
      {children}
    </div>
  );
}

/** "In your closet": the pieces she owns that look like the ones in an outfit photo. */
function PhotoMatches({
  matched,
  reading,
  on,
  onSelectItem,
  onRecreate,
}: {
  matched: ReturnType<typeof matchPieces> | undefined;
  reading: boolean;
  on: boolean;
  onSelectItem: (item: WardrobeItem) => void;
  onRecreate: () => void;
}) {
  if (!on) return null;
  if (!matched) {
    return reading ? (
      <div className="row text-xs muted">
        <Loader2 size={12} className="spin" /> Finding the pieces…
      </div>
    ) : null;
  }
  if (!matched.length) {
    return <div className="text-xs muted">No clothes found in this photo.</div>;
  }
  const canRecreate = recreateLook(matched).length > 0;
  return (
    <div className="stack-sm" style={{ gap: 6 }}>
      <div className="text-xs" style={{ fontWeight: 600 }}>
        <Shirt size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
        In your closet
      </div>
      {matched.map(({ piece, matches }, i) => (
        <div key={`${piece.kind}-${i}`} className="row" style={{ gap: 6, alignItems: 'center', minWidth: 0 }}>
          <span className="row text-xs muted" style={{ gap: 4, width: 62, flexShrink: 0 }}>
            <span className="color-dot" style={{ background: piece.hex }} />
            {kindLabel(piece)}
          </span>
          {matches.length ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, minWidth: 0 }}>
            {matches.map((m) => (
              <button
                key={m.item.id}
                type="button"
                onClick={() => onSelectItem(m.item)}
                title={`${m.item.name} · ${MATCH_WORDS[m.label]}`}
                style={{
                  width: 34,
                  height: 42,
                  padding: 0,
                  borderRadius: 8,
                  overflow: 'hidden',
                  border: m.label === 'close' ? '2px solid var(--accent)' : '1px solid var(--border, #e5e1da)',
                  background: '#f4f2ee',
                  flexShrink: 0,
                }}
              >
                <img
                  src={m.item.thumbnailDataUrl || m.item.imageDataUrl}
                  alt={m.item.name}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', position: 'static' }}
                />
              </button>
            ))}
            </div>
          ) : (
            <span className="text-xs muted">Nothing close</span>
          )}
        </div>
      ))}
      {canRecreate && (
        <button className="btn btn-secondary btn-sm" onClick={onRecreate}>
          <Sparkles size={13} /> Recreate this look
        </button>
      )}
    </div>
  );
}

