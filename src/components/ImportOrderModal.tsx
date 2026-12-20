import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, FileText, Loader2, Upload, X } from 'lucide-react';
import type { Category, WardrobeItem } from '../types';
import { CATEGORIES, NAMED_COLORS, SUBCATEGORIES } from '../lib/constants';
import {
  blobToDataUrl,
  dataUrlToProcessedImages,
  getColorHexByName,
  inferColorsFromFingerprint,
  swatchImage,
} from '../lib/vision';
import { generateId } from '../lib/db';
import { guessSeasons } from '../lib/seasons';
import { fetchImageAsDataUrl, isUniqlo, uniqloImageUrl, uniqloProductUrl } from '../lib/linkImport';
import { readOrderScreenshot } from '../lib/orderOcr';
import { findDuplicates } from '../lib/orderMatch';
import { useModalBehavior } from '../hooks/useModalBehavior';

interface ImportOrderModalProps {
  existingItems: WardrobeItem[];
  onSave: (items: WardrobeItem[]) => Promise<void> | void;
  onClose: () => void;
}

interface Row {
  key: string;
  include: boolean;
  name: string;
  category: Category;
  subcategory: string;
  size: string;
  price: string;
  productCode: string;
  colorCode: string;
  colorName: string;
  colors: string[];
  sku: string;
  screenshotPhoto: string | null;
  storePhoto: string | null;
  useScreenshotPhoto: boolean;
  findingPhoto: boolean;
}

type Stage = 'pick' | 'reading' | 'review';

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Add several pieces at once from a screenshot of an online order. The text is read on the
 * device, each piece gets its own editable card, and nothing is saved until "Add".
 */
export function ImportOrderModal({ existingItems, onSave, onClose }: ImportOrderModalProps) {
  useModalBehavior(onClose);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<Stage>('pick');
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<{ label: string; fraction: number }>({ label: '', fraction: 0 });
  const [error, setError] = useState<string | null>(null);
  const [readText, setReadText] = useState('');
  const [store, setStore] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [saving, setSaving] = useState(false);

  const updateRow = (key: string, patch: Partial<Row>) =>
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  /** For Uniqlo, the product ID and colour code point straight at the store's own photo. */
  const findStorePhotos = (list: Row[], storeName: string) => {
    if (!isUniqlo(storeName)) return;
    for (const row of list) {
      if (!/^\d{6}$/.test(row.productCode)) continue;
      updateRow(row.key, { findingPhoto: true });
      fetchImageAsDataUrl(uniqloImageUrl({ productCode: row.productCode, colorCode: row.colorCode || undefined }))
        .then((photo) => updateRow(row.key, { storePhoto: photo, findingPhoto: false }))
        .catch(() => updateRow(row.key, { findingPhoto: false }));
    }
  };

  const handleScreenshot = async (file: Blob) => {
    if (!file.type.startsWith('image/')) {
      setError('That file isn\'t an image. Drop a screenshot (PNG or JPG).');
      return;
    }
    setError(null);
    setStage('reading');
    try {
      const dataUrl = await blobToDataUrl(file);
      const result = await readOrderScreenshot(dataUrl, (label, fraction) => setProgress({ label, fraction }));
      setReadText(result.text);
      const storeName = result.store ?? '';
      // Pieces already in the wardrobe, or repeated in this screenshot, start unticked.
      const dupes = findDuplicates(existingItems, result.items);
      const list: Row[] = result.items.map((item, i) => ({
        key: `row_${i}_${Date.now()}`,
        include: !dupes[i].owned && dupes[i].repeatOf === undefined,
        name: item.name,
        category: item.category,
        subcategory: item.subcategory,
        size: item.size ?? '',
        price: item.price !== undefined ? item.price.toFixed(2) : '',
        productCode: item.productCode ?? '',
        colorCode: item.colorCode ?? '',
        colorName: item.colorName ?? '',
        colors: item.colors,
        sku: item.sku ?? '',
        screenshotPhoto: item.screenshotPhoto,
        storePhoto: null,
        useScreenshotPhoto: false,
        findingPhoto: false,
      }));
      setStore(storeName);
      setRows(list);
      setStage('review');
      findStorePhotos(list, storeName);
    } catch (err) {
      console.error(err);
      setError('Couldn\'t read that screenshot. Check you\'re online the first time you use this, then try again.');
      setStage('pick');
    }
  };

  // Paste a screenshot straight from the clipboard.
  useEffect(() => {
    if (stage !== 'pick') return;
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/'));
      if (file) {
        e.preventDefault();
        void handleScreenshot(file);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  const photoFor = (row: Row) => (row.useScreenshotPhoto ? row.screenshotPhoto : row.storePhoto ?? row.screenshotPhoto);

  const buildItem = async (row: Row): Promise<WardrobeItem> => {
    const now = new Date().toISOString();
    const photo = photoFor(row);
    const processed = photo ? await dataUrlToProcessedImages(photo).catch(() => null) : null;
    const fromPhoto = processed ? inferColorsFromFingerprint(processed.fingerprint) : null;
    const colors = row.colors.length ? row.colors : fromPhoto?.colors ?? ['Neutral'];
    const primaryHex = row.colors[0] ? getColorHexByName(row.colors[0]) : fromPhoto?.primaryHex ?? '#8F9299';
    const image = processed?.imageDataUrl ?? swatchImage(store || row.subcategory, primaryHex);
    const price = Number(row.price);
    const brand = store.trim();
    const colorNote = row.colorName && !row.colors.some((c) => c.toLowerCase() === row.colorName.toLowerCase());
    return {
      id: generateId('item'),
      name: row.name.trim(),
      category: row.category,
      subcategory: row.subcategory,
      brand: brand || undefined,
      size: row.size.trim() || undefined,
      colors,
      primaryHex,
      pattern: 'solid',
      seasons: guessSeasons({ category: row.category, subcategory: row.subcategory, name: row.name }),
      seasonsSource: 'auto',
      occasions: ['casual'],
      notes: colorNote ? `Color: ${[row.colorCode, row.colorName].filter(Boolean).join(' ')}` : undefined,
      price: row.price.trim() && Number.isFinite(price) ? price : undefined,
      purchaseUrl:
        isUniqlo(brand) && /^\d{6}$/.test(row.productCode)
          ? uniqloProductUrl(row.productCode, row.colorCode || undefined)
          : undefined,
      productCode: row.productCode.trim() || undefined,
      colorCode: row.colorCode.trim() || undefined,
      sku: row.sku.trim() || undefined,
      imageDataUrl: image,
      thumbnailDataUrl: processed?.thumbnailDataUrl ?? image,
      fingerprint: processed?.fingerprint ?? {
        dominantColors: [{ hex: primaryHex, weight: 1 }],
        colorHistogram: Array.from({ length: 48 }, () => 0),
        dHash: '0000000000000000',
        aspectRatio: 1,
        brightness: 0.5,
        saturation: 0.1,
        edgeDensity: 0.1,
      },
      favorite: false,
      wearCount: 0,
      createdAt: now,
      updatedAt: now,
    };
  };

  const duplicates = findDuplicates(existingItems, rows);
  const duplicateCount = duplicates.filter((d) => d.owned || d.repeatOf !== undefined).length;
  const chosen = rows.filter((r) => r.include);
  const missingName = chosen.some((r) => !r.name.trim());

  const handleAdd = async () => {
    if (!chosen.length || missingName) return;
    setSaving(true);
    try {
      const items: WardrobeItem[] = [];
      for (const row of chosen) items.push(await buildItem(row));
      await onSave(items);
    } catch (err) {
      console.error(err);
      setError('Something went wrong saving these pieces. Please try again.');
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel modal-panel-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">Import from an order</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body stack-md">
          {error && <div className="alert-banner error">{error}</div>}

          {stage === 'pick' && (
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
                if (file) void handleScreenshot(file);
              }}
            >
              <div className="empty-icon" style={{ margin: 0, background: 'var(--surface)' }}>
                <FileText size={24} />
              </div>
              <div>
                <div className="fw-600">Drop a screenshot of your order</div>
                <div className="text-xs muted" style={{ marginTop: 3 }}>
                  From an order email or the store's order page. Upload it, drop it here, or press Ctrl/Cmd+V to paste.
                  Each piece is filled in for you to check before adding.
                </div>
              </div>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => fileInputRef.current?.click()}>
                <Upload size={14} /> Upload screenshot
              </button>
              <div className="text-xs muted">Read on your device. The screenshot isn't sent anywhere.</div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleScreenshot(file);
                  e.target.value = '';
                }}
              />
            </div>
          )}

          {stage === 'reading' && (
            <div className="empty-state" role="status">
              <Loader2 size={28} className="spin" style={{ margin: '0 auto 12px' }} />
              <div className="fw-600">{progress.label || 'Reading your order…'}</div>
              <div className="order-progress" aria-hidden="true">
                <div style={{ width: `${Math.round(progress.fraction * 100)}%` }} />
              </div>
              <div className="text-xs muted">The first time takes a little longer while the reader downloads.</div>
            </div>
          )}

          {stage === 'review' && rows.length === 0 && (
            <div className="stack-sm">
              <div className="alert-banner warn">
                <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  Couldn't find any pieces in that screenshot. It works best when each piece shows its name with
                  details like Color, Size or a price under it. Try a closer, sharper screenshot.
                </div>
              </div>
              {readText && (
                <details>
                  <summary className="text-xs muted">Text that was read</summary>
                  <pre className="order-read-text">{readText}</pre>
                </details>
              )}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setStage('pick')}>
                Try another screenshot
              </button>
            </div>
          )}

          {stage === 'review' && rows.length > 0 && (
            <>
              <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                <div className="text-sm">
                  Found <strong>{rows.length}</strong> {rows.length === 1 ? 'piece' : 'pieces'}. Check the details, then add.
                </div>
                <label className="field order-store">
                  <span className="field-label">Store</span>
                  <input
                    className="input"
                    placeholder="Uniqlo, Zara…"
                    value={store}
                    onChange={(e) => setStore(e.target.value)}
                    onBlur={() => findStorePhotos(rows.filter((r) => !r.storePhoto), store)}
                  />
                </label>
              </div>

              {duplicateCount > 0 && (
                <div className="alert-banner warn" role="status">
                  <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    {duplicateCount === rows.length ? (
                      <strong>
                        {rows.length === 1 ? 'This piece is' : `All ${rows.length} pieces are`} already in your wardrobe.
                      </strong>
                    ) : (
                      <strong>
                        {duplicateCount} of {rows.length} pieces {duplicateCount === 1 ? 'is' : 'are'} already in your
                        wardrobe or repeated.
                      </strong>
                    )}{' '}
                    {duplicateCount === 1 ? "It's" : "They're"} unticked so {duplicateCount === 1 ? "it isn't" : "they aren't"} added
                    twice. Tick one if you really own another.
                  </div>
                </div>
              )}

              {rows.map((row, index) => {
                const photo = photoFor(row);
                const { owned, repeatOf } = duplicates[index];
                return (
                  <div
                    key={row.key}
                    className={`card card-pad order-row ${row.include ? '' : 'order-row-off'} ${owned || repeatOf !== undefined ? 'order-row-dupe' : ''}`}
                  >
                    <div className="order-photo">
                      {photo ? (
                        <img src={photo} alt={row.name} />
                      ) : (
                        <div className="order-photo-empty">{row.findingPhoto ? <Loader2 size={18} className="spin" /> : 'No photo'}</div>
                      )}
                      {row.storePhoto && row.screenshotPhoto && (
                        <button
                          type="button"
                          className="text-xs muted"
                          style={{ textDecoration: 'underline' }}
                          onClick={() => updateRow(row.key, { useScreenshotPhoto: !row.useScreenshotPhoto })}
                        >
                          {row.useScreenshotPhoto ? 'Use store photo' : 'Use screenshot photo'}
                        </button>
                      )}
                    </div>
                    <div className="stack-sm" style={{ flex: 1, minWidth: 0 }}>
                      <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                        <label className="row-wrap text-sm fw-600">
                          <input
                            type="checkbox"
                            checked={row.include}
                            onChange={(e) => updateRow(row.key, { include: e.target.checked })}
                          />
                          Add this piece
                        </label>
                        {owned ? (
                          <span className="order-owned">
                            <AlertTriangle size={14} /> Already in your wardrobe{owned.name !== row.name ? `: ${owned.name}` : ''}
                          </span>
                        ) : repeatOf !== undefined ? (
                          <span className="order-owned">
                            <AlertTriangle size={14} /> Same as piece {repeatOf + 1} above
                          </span>
                        ) : null}
                      </div>
                      <label className="field">
                        <span className="field-label">Item name</span>
                        <input className="input" value={row.name} onChange={(e) => updateRow(row.key, { name: e.target.value })} />
                      </label>
                      <div className="form-grid form-grid-2">
                        <label className="field">
                          <span className="field-label">Category</span>
                          <select
                            className="input"
                            value={row.category}
                            onChange={(e) => {
                              const category = e.target.value as Category;
                              updateRow(row.key, { category, subcategory: SUBCATEGORIES[category][0] });
                            }}
                          >
                            {CATEGORIES.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="field">
                          <span className="field-label">Type</span>
                          <select
                            className="input"
                            value={row.subcategory}
                            onChange={(e) => updateRow(row.key, { subcategory: e.target.value })}
                          >
                            {SUBCATEGORIES[row.category].map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div className="form-grid form-grid-3">
                        <label className="field">
                          <span className="field-label">Product ID</span>
                          <input className="input" value={row.productCode} onChange={(e) => updateRow(row.key, { productCode: e.target.value })} />
                        </label>
                        <label className="field">
                          <span className="field-label">Color Code</span>
                          <input className="input" value={row.colorCode} onChange={(e) => updateRow(row.key, { colorCode: e.target.value })} />
                        </label>
                        <label className="field">
                          <span className="field-label">Color</span>
                          <select
                            className="input"
                            value={row.colors[0] ?? ''}
                            onChange={(e) => updateRow(row.key, { colors: e.target.value ? [e.target.value] : [] })}
                          >
                            <option value="">{row.colorName ? `${titleCase(row.colorName)} (pick)` : 'From photo'}</option>
                            {NAMED_COLORS.map((c) => (
                              <option key={c.name} value={c.name}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="field">
                          <span className="field-label">Size</span>
                          <input className="input" value={row.size} onChange={(e) => updateRow(row.key, { size: e.target.value })} />
                        </label>
                        <label className="field">
                          <span className="field-label">Price ($)</span>
                          <input
                            className="input"
                            inputMode="decimal"
                            value={row.price}
                            onChange={(e) => updateRow(row.key, { price: e.target.value })}
                          />
                        </label>
                        <label className="field">
                          <span className="field-label">SKU</span>
                          <input
                            className="input"
                            placeholder="Optional"
                            value={row.sku}
                            onChange={(e) => updateRow(row.key, { sku: e.target.value })}
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>

        {stage === 'review' && rows.length > 0 && (
          <div className="modal-footer">
            {missingName && <span className="text-xs muted">Every piece needs a name.</span>}
            <button type="button" className="btn btn-ghost" onClick={() => setStage('pick')} disabled={saving}>
              Use another screenshot
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleAdd}
              disabled={saving || !chosen.length || missingName}
            >
              {saving ? <Loader2 size={16} className="spin" /> : <Check size={16} />}
              Add {chosen.length} {chosen.length === 1 ? 'piece' : 'pieces'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
