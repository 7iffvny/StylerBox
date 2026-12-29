import {
  AlertTriangle,
  CalendarCheck,
  ExternalLink,
  Heart,
  ImageUp,
  Layers,
  Loader2,
  Pencil,
  Trash2,
  Undo2,
  Wand2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { WardrobeItem } from '../types';
import {
  CATEGORY_LABEL,
  OCCASION_LABEL,
  PATTERN_LABEL,
  SEASON_LABEL,
} from '../lib/constants';
import { describeDetails } from '../lib/pieceDetails';
import { computeFingerprintFromImage, dataUrlToProcessedImages, getColorHexByName, loadImageElement } from '../lib/vision';
import { cleanPhoto } from '../lib/backgroundRemoval';
import { canFetchStorePhoto, fetchStorePhoto } from '../lib/photoRepair';
import { useModalBehavior } from '../hooks/useModalBehavior';
import { openableLink } from '../lib/linkImport';
import { formatProductCodes } from '../lib/productCodes';
import { costPerWear } from '../lib/closetStats';
import { formatMoney } from '../lib/money';
import { ItemPhoto } from './ItemPhoto';
import { closetProblems, problemKey } from '../lib/closetCheck';

interface ItemDetailModalProps {
  item: WardrobeItem;
  onClose: () => void;
  onEdit: (item: WardrobeItem) => void;
  onDelete: (id: string) => void;
  onToggleFavorite: (item: WardrobeItem) => void;
  onLogWear: (item: WardrobeItem) => void;
  /** Already in today's diary, so another tap won't count again. */
  wornToday?: boolean;
  onBuildOutfit: (item: WardrobeItem) => void;
  /** Saves the piece with a cleaned or restored photo, keeping the modal open. */
  onUpdateItem: (item: WardrobeItem, was: WardrobeItem) => Promise<void>;
}

function formatDate(iso?: string): string {
  if (!iso) return 'Not yet';
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return 'Not yet';
  }
}

export function ItemDetailModal({
  item,
  onClose,
  onEdit,
  onDelete,
  onToggleFavorite,
  onLogWear,
  wornToday,
  onBuildOutfit,
  onUpdateItem,
}: ItemDetailModalProps) {
  const problems = closetProblems(item);
  const panel = useModalBehavior(onClose);
  const productLink = openableLink(item.purchaseUrl);
  const [cleaning, setCleaning] = useState(false);
  // The palette read from the photo as it is now, so pieces saved before the palette learned to
  // skip shaded studio backdrops show the piece's colours, not the backdrop's.
  const [palette, setPalette] = useState<{ src: string; hexes: string[] } | null>(null);
  useEffect(() => {
    const src = item.thumbnailDataUrl || item.imageDataUrl;
    if (!src) return;
    let live = true;
    loadImageElement(src)
      .then((img) => {
        if (live) setPalette({ src, hexes: computeFingerprintFromImage(img).dominantColors.map((c) => c.hex) });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [item.thumbnailDataUrl, item.imageDataUrl]);
  const paletteHexes =
    palette && palette.src === (item.thumbnailDataUrl || item.imageDataUrl)
      ? palette.hexes
      : (item.fingerprint?.dominantColors ?? []).map((c) => c.hex);
  const [cleanError, setCleanError] = useState<string | null>(null);

  const toggleCleanPhoto = async () => {
    if (cleaning) return;
    setCleanError(null);
    setCleaning(true);
    try {
      const original = item.originalImageDataUrl;
      const next = original
        ? await dataUrlToProcessedImages(original)
        : await cleanPhoto(item.imageDataUrl);
      await onUpdateItem({
        ...item,
        imageDataUrl: next.imageDataUrl,
        thumbnailDataUrl: next.thumbnailDataUrl,
        fingerprint: next.fingerprint,
        originalImageDataUrl: original ? undefined : item.imageDataUrl,
        updatedAt: new Date().toISOString(),
      }, item);
    } catch (err) {
      setCleanError(err instanceof Error ? err.message : 'Could not remove the background.');
    } finally {
      setCleaning(false);
    }
  };
  const isSwatch = item.imageDataUrl.startsWith('data:image/svg');
  const [fetchingStore, setFetchingStore] = useState(false);
  const getStorePhoto = async () => {
    if (fetchingStore) return;
    setCleanError(null);
    setFetchingStore(true);
    let found = false;
    try {
      const next = await fetchStorePhoto(item);
      found = Boolean(next);
      if (next) await onUpdateItem(next, item);
      else setCleanError("Couldn't find the store photo. Check the Product ID and Color Code.");
    } catch (err) {
      setCleanError(
        found && err instanceof Error ? err.message : "Couldn't get the store photo. Try again when you're online."
      );
    } finally {
      setFetchingStore(false);
    }
  };
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div ref={panel} className="modal-panel" role="dialog" aria-modal="true" aria-label={item.name} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="row">
            <span className="pill pill-soft">{CATEGORY_LABEL[item.category]}</span>
            <span className="pill pill-soft">{item.subcategory}</span>
          </div>
          <div className="row">
            <button
              className="icon-btn"
              onClick={() => onToggleFavorite(item)}
              aria-label="Toggle favorite"
              style={{ color: item.favorite ? 'var(--accent)' : undefined }}
            >
              <Heart size={19} fill={item.favorite ? 'currentColor' : 'none'} />
            </button>
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          <div className="split-grid">
            <div className="stack-sm">
              <div className="preview-box">
                <ItemPhoto src={item.imageDataUrl} alt={item.name} />
                {cleaning && (
                  <div className="preview-busy">
                    <Loader2 size={18} className="spin" />
                    {item.originalImageDataUrl ? 'Restoring…' : 'Removing background…'}
                  </div>
                )}
              </div>

              {!isSwatch && (
                <div className="row-wrap">
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={toggleCleanPhoto}
                    disabled={cleaning}
                    title={
                      item.originalImageDataUrl
                        ? 'Put the photo back as it was taken'
                        : 'Cut the piece out onto a clean white background, on this device'
                    }
                  >
                    {item.originalImageDataUrl ? <Undo2 size={14} /> : <Wand2 size={14} />}
                    {item.originalImageDataUrl ? 'Original photo' : 'Clean background'}
                  </button>
                  {canFetchStorePhoto(item) && (
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={getStorePhoto}
                      disabled={fetchingStore || cleaning}
                      title="Swap in the store's own sharp photo"
                    >
                      {fetchingStore ? <Loader2 size={14} className="spin" /> : <ImageUp size={14} />}
                      Store photo
                    </button>
                  )}
                </div>
              )}
              {cleanError && (
                <div className="text-xs" role="alert" style={{ color: 'var(--yes)' }}>
                  {cleanError}
                </div>
              )}

              {paletteHexes.length > 0 && (
                <div className="row-wrap text-xs muted">
                  <span>Palette:</span>
                  {paletteHexes.slice(0, 5).map((hex, i) => (
                    <span key={i} className="color-dot" style={{ background: hex, width: 16, height: 16 }} title={hex} />
                  ))}
                </div>
              )}
            </div>

            <div className="stack-md">
              <div>
                <h2 className="page-title" style={{ fontSize: 32 }}>
                  {item.name}
                </h2>
                <div className="muted text-sm" style={{ marginTop: 6 }}>
                  {[
                    item.brand,
                    item.size && `Size ${item.size}`,
                    typeof item.price === 'number' && formatMoney(item.price, true),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
                {problems.length > 0 && (
                  <div className="order-checks" role="status" style={{ marginTop: 10 }}>
                    <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong>Needs a look:</strong>{' '}
                      {problems.map((p) => `${p.field === 'name' ? 'Name' : p.field === 'color' ? 'Color' : 'Category'}: ${p.message.charAt(0).toLowerCase()}${p.message.slice(1)}`).join('. ')}.
                      {' '}Fix it with Edit Details.
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() =>
                        onUpdateItem({
                          ...item,
                          lookedRight: [...(item.lookedRight ?? []), ...problems.map(problemKey)],
                          updatedAt: new Date().toISOString(),
                        }, item).catch((err: Error) => setCleanError(err.message))
                      }
                    >
                      Looks right
                    </button>
                  </div>
                )}
              </div>

              <div className="row-wrap">
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => onLogWear(item)}
                >
                  <CalendarCheck size={15} /> {wornToday ? 'Worn Today' : 'Wore Today'}
                </button>
                <button
                  className="btn btn-accent btn-sm"
                  onClick={() => onBuildOutfit(item)}
                >
                  <Layers size={15} /> Style This Piece
                </button>
              </div>

              <div
                className="stats-strip"
                style={{ gridTemplateColumns: 'repeat(3, 1fr)', marginBottom: 0 }}
              >
                <div className="stat-card" style={{ padding: '10px 12px' }}>
                  <div className="stat-label">Wears</div>
                  <div className="stat-value" style={{ fontSize: 22 }}>
                    {item.wearCount}
                  </div>
                </div>
                <div className="stat-card" style={{ padding: '10px 12px' }}>
                  <div className="stat-label">Cost / Wear</div>
                  <div className="stat-value" style={{ fontSize: 22 }}>
                    {(() => {
                      const cpw = costPerWear(item);
                      return cpw === undefined ? '—' : formatMoney(cpw, cpw < 10);
                    })()}
                  </div>
                </div>
                <div className="stat-card" style={{ padding: '10px 12px' }}>
                  <div className="stat-label">Last Worn</div>
                  <div className="text-xs fw-600" style={{ marginTop: 8 }}>
                    {formatDate(item.lastWornAt)}
                  </div>
                </div>
              </div>

              <div className="stack-sm text-sm">
                <div className="row-wrap">
                  <span className="muted" style={{ width: 84 }}>Colors</span>
                  {item.colors.map((c) => (
                    <span key={c} className="pill pill-soft">
                      <span
                        className="color-dot"
                        style={{ background: getColorHexByName(c) }}
                      />
                      {c}
                    </span>
                  ))}
                </div>

                <div className="row-wrap">
                  <span className="muted" style={{ width: 84 }}>Pattern</span>
                  <span className="pill pill-soft">{PATTERN_LABEL[item.pattern]}</span>
                </div>

                <div className="row-wrap">
                  <span className="muted" style={{ width: 84 }}>Seasons</span>
                  {item.seasons.map((s) => (
                    <span key={s} className="pill pill-soft">
                      {SEASON_LABEL[s]}
                    </span>
                  ))}
                </div>

                <div className="row-wrap">
                  <span className="muted" style={{ width: 84 }}>Occasions</span>
                  {item.occasions.map((o) => (
                    <span key={o} className="pill pill-soft">
                      {OCCASION_LABEL[o]}
                    </span>
                  ))}
                </div>
              </div>

              {item.details && (
                <div className="text-sm secondary">
                  <span className="muted">What your stylist sees:</span> {describeDetails(item.details)}
                </div>
              )}

              {item.notes && (
                <div
                  style={{
                    background: 'var(--surface-muted)',
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-md)',
                    fontSize: 13.5,
                    color: 'var(--ink-secondary)',
                  }}
                >
                  {item.notes}
                </div>
              )}

              {formatProductCodes(item) && (
                <div className="text-sm secondary" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {formatProductCodes(item)}
                </div>
              )}

              {item.purchasedAt && (
                <div className="text-sm secondary">
                  Bought{' '}
                  {new Date(`${item.purchasedAt}T12:00:00`).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}
                </div>
              )}

              {productLink && (
                <a
                  href={productLink}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-secondary btn-sm"
                  style={{ alignSelf: 'flex-start', textDecoration: 'none' }}
                >
                  <ExternalLink size={14} /> View Product Page
                </a>
              )}
            </div>
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <button
            className="btn btn-danger btn-sm"
            onClick={() => {
              if (window.confirm(`Remove "${item.name}" from your wardrobe?`)) {
                onDelete(item.id);
              }
            }}
          >
            <Trash2 size={14} /> Delete
          </button>
          <button className="btn btn-secondary btn-sm" onClick={() => onEdit(item)}>
            <Pencil size={14} /> Edit Details
          </button>
        </div>
      </div>
    </div>
  );
}
