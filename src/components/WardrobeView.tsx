import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  FileText,
  Heart,
  ImageUp,
  Plus,
  Link2,
  Loader2,
  Search,
  Shirt,
  Sparkles,
} from 'lucide-react';
import type { Category, Season, WardrobeItem } from '../types';
import { CATEGORIES, CATEGORY_LABEL, SEASONS } from '../lib/constants';
import { matchesSearch } from '../lib/searchWords';
import { getColorHexByName } from '../lib/vision';
import { formatMoney } from '../lib/money';
import { itemsNeedingSeasonGuess } from '../lib/seasons';
import {
  NO_BRAND,
  brandOptions,
  loadBrandFilter,
  matchesBrand,
  saveBrandFilter,
  unbrandedCount,
} from '../lib/brands';
import { ClosetStatsView } from './ClosetStatsView';
import type { StorePhotoResult } from '../lib/photoRepair';
import { ItemPhoto } from './ItemPhoto';
import { closetProblems } from '../lib/closetCheck';
import type { ClosetArrival } from '../lib/closetArrival';

interface WardrobeViewProps {
  items: WardrobeItem[];
  outfitCount: number;
  filters: WardrobeFilters;
  onFilters: (filters: WardrobeFilters) => void;
  onAddClick: () => void;
  onAddFromLinkClick: () => void;
  onImportOrderClick: () => void;
  onSelectItem: (item: WardrobeItem) => void;
  onToggleFavorite: (item: WardrobeItem) => void;
  onReguessSeasons: (items: WardrobeItem[]) => Promise<void>;
  /** Set while the closet is still downloading to this device, or couldn't. */
  arrival?: ClosetArrival | null;
  onRetrySync?: () => void;
  /** Pieces with small, blurry photos that the store's own photo can replace. */
  smallStorePhotos?: WardrobeItem[];
  onFetchStorePhotos?: (
    items: WardrobeItem[],
    onProgress?: (done: number, total: number) => void
  ) => Promise<StorePhotoResult>;
}

type SortKey = 'newest' | 'name' | 'mostWorn' | 'leastWorn';

/** What the Wardrobe screen is showing. App keeps it, so it's the same after visiting another tab. */
export interface WardrobeFilters {
  search: string;
  category: Category | 'all' | 'favorites' | 'check';
  season: Season | 'all';
  sort: SortKey;
  view: 'pieces' | 'stats';
}

export const NO_FILTERS: WardrobeFilters = { search: '', category: 'all', season: 'all', sort: 'newest', view: 'pieces' };

export function WardrobeView({
  items,
  outfitCount,
  filters,
  onFilters,
  onAddClick,
  onAddFromLinkClick,
  onImportOrderClick,
  onSelectItem,
  onToggleFavorite,
  onReguessSeasons,
  arrival,
  onRetrySync,
  smallStorePhotos = [],
  onFetchStorePhotos,
}: WardrobeViewProps) {
  const [photoProgress, setPhotoProgress] = useState<{ done: number; total: number } | null>(null);
  const [photoResult, setPhotoResult] = useState<StorePhotoResult | null>(null);
  const { search, category, season, sort, view } = filters;
  const show = (change: Partial<WardrobeFilters>) => onFilters({ ...filters, ...change });
  const [reguessing, setReguessing] = useState(false);
  const needSeasons = useMemo(() => itemsNeedingSeasonGuess(items), [items]);
  const [brandChoice, setBrandChoice] = useState<string>(loadBrandFilter);
  const brands = useMemo(() => brandOptions(items), [items]);
  const noBrandCount = useMemo(() => unbrandedCount(items), [items]);
  // If the remembered brand is no longer in the closet, show everything.
  const brand =
    brandChoice === 'all' ||
    (brandChoice === NO_BRAND ? noBrandCount > 0 : brands.some((b) => b.key === brandChoice))
      ? brandChoice
      : 'all';
  const setBrand = (value: string) => {
    setBrandChoice(value);
    saveBrandFilter(value);
  };

  const totalValue = useMemo(
    () => items.reduce((sum, i) => sum + (i.price || 0), 0),
    [items]
  );

  /** Pieces the closet check marks: "Needs a look". */
  const needsLook = useMemo(() => new Set(items.filter((i) => closetProblems(i).length > 0).map((i) => i.id)), [items]);

  const favCount = useMemo(
    () => items.filter((i) => i.favorite).length,
    [items]
  );

  const totalWears = useMemo(
    () => items.reduce((sum, i) => sum + i.wearCount, 0),
    [items]
  );

  // While a synced closet is still arriving, the buttons stay where they'll be.
  const isEmpty = items.length === 0 && !arrival && view === 'pieces';
  const filtered = useMemo(() => {
    return items
      .filter((item) => {
        if (category === 'favorites' && !item.favorite) return false;
        if (category === 'check' && !needsLook.has(item.id)) return false;
        if (category !== 'all' && category !== 'favorites' && category !== 'check' && item.category !== category) {
          return false;
        }
        if (season !== 'all' && !item.seasons.includes(season)) return false;
        if (!matchesBrand(item, brand)) return false;
        return matchesSearch(item, search);
      })
      .sort((a, b) => {
        if (sort === 'name') return a.name.localeCompare(b.name);
        if (sort === 'mostWorn') return b.wearCount - a.wearCount;
        if (sort === 'leastWorn') return a.wearCount - b.wearCount;
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [items, search, category, season, brand, sort, needsLook]);

  return (
    <div>
      <div className="page-header wardrobe-header">
        <div>
          <h1 className="page-title">Your Wardrobe</h1>
          <p className="page-subtitle not-on-phone">
            Every piece you own, searchable by color, category, and season.
          </p>
        </div>
        <div className="segmented">
          <button aria-pressed={view === 'pieces'} className={view === 'pieces' ? 'active' : ''} onClick={() => show({ view: 'pieces' })}>
            Pieces
          </button>
          <button aria-pressed={view === 'stats'} className={view === 'stats' ? 'active' : ''} onClick={() => show({ view: 'stats' })}>
            Stats
          </button>
        </div>
        {/* An empty closet has these in the middle of the screen instead. */}
        {!isEmpty && (
          <div className="row wardrobe-add">
            <button className="btn btn-secondary" onClick={onAddFromLinkClick}>
              <Link2 size={16} /> Add from Link
            </button>
            <button className="btn btn-secondary" onClick={onImportOrderClick}>
              <FileText size={16} /> Import Order
            </button>
          </div>
        )}
      </div>

      {/* Up here so it's on screen on a phone, above the counts */}
      {arrival &&
        (items.length > 0 ? (
          <div className="alert-banner info" role="status" style={{ marginBottom: 16 }}>
            <Loader2 size={18} className="spin" style={{ flexShrink: 0 }} />
            <span>
              <strong>{arrival.title}</strong> {arrival.text}
            </span>
          </div>
        ) : (
          <div className="card empty-state" role="status" style={{ marginBottom: 16 }}>
            <div className="empty-icon">
              {arrival.state === 'getting' ? <Loader2 size={26} className="spin" /> : <AlertTriangle size={26} />}
            </div>
            <h3 className="section-title" style={{ marginBottom: 6 }}>
              {arrival.title}
            </h3>
            <p className="muted text-sm" style={{ margin: '0 auto 18px', maxWidth: 360 }}>
              {arrival.text}
            </p>
            {arrival.state === 'stuck' && onRetrySync && (
              <button className="btn btn-primary" onClick={onRetrySync}>
                Try again
              </button>
            )}
          </div>
        ))}

      {view === 'stats' ? (
        <ClosetStatsView items={items} onSelectItem={onSelectItem} />
      ) : (
      <>
      {/* Stats */}
      {!isEmpty && (
      <div className="stats-strip wardrobe-counts">
        <div className="stat-card">
          <div className="stat-label">Pieces</div>
          <div className="stat-value">{items.length}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Outfits</div>
          <div className="stat-value">{outfitCount}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Wears</div>
          <div className="stat-value">{totalWears}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Value</div>
          <div className="stat-value">{formatMoney(totalValue)}</div>
        </div>
      </div>
      )}

      {(photoProgress || photoResult || (smallStorePhotos.length > 0 && onFetchStorePhotos)) && (
        <div className="card card-pad row-between" style={{ marginBottom: 16, gap: 12, flexWrap: 'wrap' }} role="status">
          <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
            <ImageUp size={18} style={{ color: 'var(--accent)', flexShrink: 0, marginTop: 1 }} />
            <span className="text-sm">
              {photoProgress ? (
                <>
                  Getting store photos… {photoProgress.done} of {photoProgress.total} done
                </>
              ) : photoResult ? (
                <>
                  {photoResult.updated.length > 0 && (
                    <strong>
                      Updated {photoResult.updated.length}{' '}
                      {photoResult.updated.length === 1 ? 'photo' : 'photos'}.{' '}
                    </strong>
                  )}
                  {photoResult.missing.length > 0 && (
                    <>
                      No store photo found for {photoResult.missing.length}:{' '}
                      {photoResult.missing.map((i) => i.name).join(', ')}. A Uniqlo Product ID may be
                      old or mistyped; fixing it in Edit Details lets you try again.{' '}
                    </>
                  )}
                  {photoResult.later.length > 0 && (
                    <>
                      The free lookup is used up for today, so {photoResult.later.length}{' '}
                      {photoResult.later.length === 1 ? 'piece is' : 'pieces are'} left for tomorrow.
                    </>
                  )}
                  {photoResult.missing.length === 0 && photoResult.later.length === 0 && 'All done.'}
                </>
              ) : (
                <>
                  {smallStorePhotos.length === 1 ? '1 piece has' : `${smallStorePhotos.length} pieces have`} a
                  small, blurry photo. Swap in the store's own sharp photo. It replaces
                  the old photo to save space.
                </>
              )}
            </span>
          </div>
          {photoProgress ? (
            <div className="storage-meter" style={{ width: 160 }} aria-hidden="true">
              <span style={{ width: `${photoProgress.total ? (photoProgress.done / photoProgress.total) * 100 : 0}%` }} />
            </div>
          ) : photoResult ? (
            <button className="btn btn-ghost btn-sm" onClick={() => setPhotoResult(null)}>
              Dismiss
            </button>
          ) : (
            <button
              className="btn btn-secondary"
              onClick={async () => {
                if (!onFetchStorePhotos) return;
                setPhotoResult(null);
                setPhotoProgress({ done: 0, total: smallStorePhotos.length });
                try {
                  const result = await onFetchStorePhotos(smallStorePhotos, (done, total) =>
                    setPhotoProgress({ done, total })
                  );
                  setPhotoResult(result);
                } catch {
                  // The reason is already on screen, and the offer stays so it can be tried again.
                  setPhotoResult(null);
                } finally {
                  setPhotoProgress(null);
                }
              }}
            >
              Get sharp photos
            </button>
          )}
        </div>
      )}

      {needSeasons.length > 0 && (
        <div className="card card-pad row-between" style={{ marginBottom: 16, gap: 12, flexWrap: 'wrap' }}>
          <div className="row" style={{ gap: 10 }}>
            <Sparkles size={18} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <span className="text-sm">
              {needSeasons.length === 1 ? '1 piece still has' : `${needSeasons.length} pieces still have`} the old
              Spring + Fall default. Seasons you picked yourself won't change.
            </span>
          </div>
          <button
            className="btn btn-secondary"
            disabled={reguessing}
            onClick={async () => {
              setReguessing(true);
              try {
                await onReguessSeasons(needSeasons);
              } finally {
                setReguessing(false);
              }
            }}
          >
            {reguessing ? 'Updating…' : 'Re-guess seasons'}
          </button>
        </div>
      )}

      {/* Search & Filters: nothing to find in an empty closet */}
      {!isEmpty && (
      <>
      <div className="controls-row wardrobe-controls">
        <div className="search-box">
          <Search size={16} />
          <input
            className="search-input"
            aria-label="Search your wardrobe"
            placeholder="Search by item, color, brand, product ID…"
            value={search}
            onChange={(e) => show({ search: e.target.value })}
          />
        </div>

        <select
          className="select-pill"
          value={season}
          onChange={(e) => show({ season: e.target.value as Season | 'all' })}
          aria-label="Filter by season"
        >
          <option value="all">All seasons</option>
          {SEASONS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>

        {(brands.length > 0 || brand !== 'all') && (
          <select
            className="select-pill"
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
            aria-label="Filter by brand"
          >
            <option value="all">All brands</option>
            {brands.map((b) => (
              <option key={b.key} value={b.key}>
                {b.label} ({b.count})
              </option>
            ))}
            {noBrandCount > 0 && <option value={NO_BRAND}>No brand ({noBrandCount})</option>}
          </select>
        )}

        <select
          className="select-pill"
          value={sort}
          onChange={(e) => show({ sort: e.target.value as SortKey })}
          aria-label="Sort items"
        >
          <option value="newest">Newest</option>
          <option value="mostWorn">Most worn</option>
          <option value="leastWorn">Least worn</option>
          <option value="name">Name A–Z</option>
        </select>
      </div>

      {/* Category pills */}
      <div className="pills-scroll">
        <button
          className={`pill ${category === 'all' ? 'active' : ''}`}
              aria-pressed={category === 'all'}
          onClick={() => show({ category: 'all' })}
        >
          All ({items.length})
        </button>
        <button
          className={`pill ${category === 'favorites' ? 'active' : ''}`}
              aria-pressed={category === 'favorites'}
          onClick={() => show({ category: 'favorites' })}
        >
          <Heart size={13} /> Favorites ({favCount})
        </button>
        {(needsLook.size > 0 || category === 'check') && (
          <button
            className={`pill pill-warn ${category === 'check' ? 'active' : ''}`}
              aria-pressed={category === 'check'}
            onClick={() => show({ category: 'check' })}
            title="Pieces whose name, category or color looks off"
          >
            <AlertTriangle size={13} /> Needs a look ({needsLook.size})
          </button>
        )}
        {CATEGORIES.map((cat) => {
          const count = items.filter((i) => i.category === cat.id).length;
          return (
            <button
              key={cat.id}
              className={`pill ${category === cat.id ? 'active' : ''}`}
              aria-pressed={category === cat.id}
              onClick={() => show({ category: cat.id })}
            >
              {cat.label} ({count})
            </button>
          );
        })}
      </div>

      </>
      )}

      {/* Grid or empty */}
      {arrival && items.length === 0 ? null : filtered.length === 0 ? (
        <div className="card empty-state">
          <div className="empty-icon">
            <Shirt size={26} />
          </div>
          <h2 className="section-title" style={{ marginBottom: 6 }}>
            {items.length === 0 ? 'Your closet is empty' : 'No matching pieces'}
          </h2>
          <p className="muted text-sm" style={{ margin: '0 auto 18px', maxWidth: 360 }}>
            {items.length === 0
              ? 'Snap a photo of something in your closet to start building your digital wardrobe.'
              : 'Try clearing a filter or searching for another color or brand.'}
          </p>
          {items.length === 0 ? (
            <div className="row-wrap" style={{ justifyContent: 'center' }}>
              <button className="btn btn-primary" onClick={onAddClick}>
                <Plus size={16} /> Snap / Upload Photo
              </button>
              <button className="btn btn-secondary" onClick={onAddFromLinkClick}>
                <Link2 size={16} /> Add from Link
              </button>
              <button className="btn btn-secondary" onClick={onImportOrderClick}>
                <FileText size={16} /> Import Order
              </button>
            </div>
          ) : (
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => {
                show({ search: '', category: 'all', season: 'all' });
                setBrand('all');
              }}
            >
              Clear Filters
            </button>
          )}
        </div>
      ) : (
        <div className="wardrobe-grid">
          {filtered.map((item) => (
            <article
              key={item.id}
              className="item-card"
              onClick={() => onSelectItem(item)}
            >
              <div className="item-image-wrap">
                <ItemPhoto
                  src={item.imageDataUrl || item.thumbnailDataUrl}
                  alt={item.name}
                  loading="lazy"
                  decoding="async"
                />
                <button
                  className={`item-fav-btn ${item.favorite ? 'active' : ''}`}
                  aria-label={`Favorite ${item.name}`}
                  aria-pressed={item.favorite}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleFavorite(item);
                  }}
                >
                  <Heart size={15} fill={item.favorite ? 'currentColor' : 'none'} />
                </button>
                <span className="item-cat-tag">{CATEGORY_LABEL[item.category]}</span>
              </div>

              <div className="item-body">
                <h2 className="item-title">
                  {/* A real button for keyboards and screen readers; its click reaches the card. */}
                  <button type="button">{item.name}</button>
                </h2>
                <div className="item-meta">
                  <div className="item-colors">
                    {item.colors.slice(0, 2).map((c) => (
                      <span
                        key={c}
                        className="color-dot"
                        style={{ background: getColorHexByName(c) }}
                        title={c}
                      />
                    ))}
                    <span>{item.brand || item.subcategory}</span>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      </>
      )}
    </div>
  );
}
