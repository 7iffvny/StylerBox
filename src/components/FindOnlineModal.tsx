import { useEffect, useMemo, useState } from 'react';
import {
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  Plus,
  Search,
  SlidersHorizontal,
  Store,
  X,
} from 'lucide-react';
import type { AppSettings, OnlineProductResult } from '../types';
import {
  buildSearchLinks,
  extractColorsFromText,
  guessCategoryAndSub,
  POPULAR_BRANDS,
  searchSerperShopping,
  searchWithGeminiGrounding,
  tryFetchImageAsDataUrl,
  tryFetchShopifyProduct,
} from '../lib/catalogSearch';
import { MIN_QUERY_LENGTH, SHOP_STORES } from '../lib/shopSearch';
import {
  buildShopFilterFacets,
  countActiveShopFilters,
  countShopFilterOptions,
  emptyShopFilters,
  filterProducts,
  isShopFiltersActive,
  PRICE_BANDS,
  pruneShopFilters,
  toggleInSet,
} from '../lib/shopFilters';
import type { ShopFilters } from '../lib/shopFilters';
import { CATEGORIES } from '../lib/constants';
import { useModalBehavior } from '../hooks/useModalBehavior';
import { useShopSearch } from '../hooks/useShopSearch';

interface FindOnlineModalProps {
  settings: AppSettings;
  onSelectProduct: (product: OnlineProductResult, imageDataUrl: string | null) => void;
  onClose: () => void;
}

const CATEGORY_ORDER = CATEGORIES.map((c) => c.id);
const CATEGORY_LABEL = new Map(CATEGORIES.map((c) => [c.id, c.label]));

function ProductCard({
  product,
  picking,
  onPick,
}: {
  product: OnlineProductResult;
  picking: boolean;
  onPick: () => void;
}) {
  return (
    <div className="item-card shop-card">
      <div className="item-image-wrap">
        {product.imageUrl ? (
          <img
            src={product.imageUrl}
            alt={product.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="shop-card-img"
          />
        ) : (
          <div className="shop-card-placeholder">
            <Store size={28} />
          </div>
        )}
      </div>
      <div className="item-body">
        <div className="item-title shop-card-title">{product.title}</div>
        <div className="item-meta">
          <span className="shop-card-source">{product.brand || product.source}</span>
          {typeof product.price === 'number' && <span className="fw-600 shop-card-price">${product.price}</span>}
        </div>
        <div className="shop-card-actions">
          <button type="button" className="btn btn-primary btn-sm" disabled={picking} onClick={onPick}>
            {picking ? <Loader2 size={13} className="spin" /> : <Plus size={13} />}
            Add
          </button>
          {product.productUrl && (
            <a
              href={product.productUrl}
              target="_blank"
              rel="noreferrer"
              className="icon-btn shop-card-link"
              aria-label={`Open ${product.title} in store`}
              title="Open in store"
            >
              <ExternalLink size={14} />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

function SkeletonGrid({ count = 8 }: { count?: number }) {
  return (
    <div className="shop-grid" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="shop-skeleton" />
      ))}
    </div>
  );
}

export function FindOnlineModal({ settings, onSelectProduct, onClose }: FindOnlineModalProps) {
  useModalBehavior(onClose);
  const [query, setQuery] = useState('');
  const [storeName, setStoreName] = useState<string | null>(null);
  const [filters, setFilters] = useState<ShopFilters>(emptyShopFilters());
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [productUrl, setProductUrl] = useState('');
  const [urlLoading, setUrlLoading] = useState(false);
  const [pickingId, setPickingId] = useState<string | null>(null);
  const [webResults, setWebResults] = useState<OnlineProductResult[]>([]);
  const [webLoading, setWebLoading] = useState(false);
  const [webSearchedFor, setWebSearchedFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const search = useShopSearch(query, storeName);
  const trimmed = query.trim();
  const searching = trimmed.length >= MIN_QUERY_LENGTH;

  const hasSerper = settings.serperApiKey.trim().length > 8;
  const hasGemini = settings.aiProvider === 'gemini' && settings.geminiApiKey.trim().length > 8;
  const hasWebSearch = hasSerper || hasGemini;

  const facets = useMemo(() => buildShopFilterFacets(search.products, CATEGORY_ORDER), [search.products]);
  const shown = useMemo(() => filterProducts(search.products, filters), [search.products, filters]);
  const counts = useMemo(
    () => countShopFilterOptions(search.products, filters, facets),
    [search.products, filters, facets]
  );
  const filtersAvailable = facets.categories.length > 1 || facets.prices.length > 1;
  const activeFilterCount = countActiveShopFilters(filters);

  // Same as TV Box: once fresh results land, drop filter picks that no longer apply.
  useEffect(() => {
    if (!search.hasSearched) return;
    setFilters((prev) => pruneShopFilters(prev, facets));
  }, [facets, search.hasSearched]);

  // A new query makes old "whole web" results stale.
  useEffect(() => {
    if (webSearchedFor !== null && webSearchedFor !== trimmed) {
      setWebResults([]);
      setWebSearchedFor(null);
    }
  }, [trimmed, webSearchedFor]);

  const linkBrand = search.otherBrand ?? storeName ?? search.plannedStore ?? '';
  const linkQuery = search.otherBrand || search.plannedStore ? search.searchedFor : trimmed;
  const searchLinks = useMemo(
    () => (trimmed ? buildSearchLinks(linkBrand, linkQuery || trimmed) : []),
    [linkBrand, linkQuery, trimmed]
  );
  const brandSiteLink = search.otherBrand ? searchLinks.find((l) => l.label.endsWith(' Site')) : undefined;

  const handlePickProduct = async (product: OnlineProductResult) => {
    setPickingId(product.id);
    const dataUrl = product.imageUrl ? await tryFetchImageAsDataUrl(product.imageUrl) : null;
    setPickingId(null);
    onSelectProduct(product, dataUrl);
  };

  const handleWebSearch = async () => {
    if (!trimmed) return;
    setError(null);
    setWebLoading(true);
    try {
      const found = hasSerper
        ? await searchSerperShopping(storeName ?? '', trimmed, settings.serperApiKey)
        : await searchWithGeminiGrounding(storeName ?? '', trimmed, settings);
      setWebResults(found);
      setWebSearchedFor(trimmed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Web search failed.');
    } finally {
      setWebLoading(false);
    }
  };

  const handleImportUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = productUrl.trim();
    if (!raw) return;
    setError(null);
    setUrlLoading(true);

    try {
      const shopify = await tryFetchShopifyProduct(raw);
      if (shopify) {
        const dataUrl = shopify.imageUrl ? await tryFetchImageAsDataUrl(shopify.imageUrl) : null;
        onSelectProduct(shopify, dataUrl);
        return;
      }

      // Fallback: derive brand & item name from the URL slug
      const parsed = new URL(raw);
      const hostParts = parsed.hostname.replace(/^www\./, '').split('.');
      const siteBrand = hostParts.length > 1 ? hostParts[hostParts.length - 2].replace(/[-_]/g, ' ') : hostParts[0];
      const knownBrand =
        POPULAR_BRANDS.find((b) => parsed.hostname.includes(b.domain.replace(/^www\./, '')))?.name ||
        SHOP_STORES.find((s) => parsed.hostname.endsWith(s.domain.replace(/^www\./, '')))?.name;
      const prettyBrand = knownBrand || siteBrand.replace(/\b\w/g, (c) => c.toUpperCase());

      const segs = parsed.pathname
        .split('/')
        .filter((s) => s && !['products', 'product', 'p', 'en', 'us', 'shop', 'items', 'dp'].includes(s.toLowerCase()));
      const slug = (segs[segs.length - 1] || '')
        .replace(/\.html?$/i, '')
        .replace(/[-_]+/g, ' ')
        .replace(/\b[0-9a-f]{6,}\b/gi, '')
        .trim();
      const title = slug ? slug.replace(/\b\w/g, (c) => c.toUpperCase()) : trimmed || `${prettyBrand} Item`;
      const guessed = guessCategoryAndSub(title);

      onSelectProduct(
        {
          id: `url_${Date.now()}`,
          title,
          brand: prettyBrand,
          productUrl: raw,
          category: guessed.category,
          subcategory: guessed.subcategory,
          colors: extractColorsFromText(title),
          source: parsed.hostname.replace(/^www\./, ''),
        },
        null
      );
    } catch {
      setError('Please paste a valid product link starting with https://');
    } finally {
      setUrlLoading(false);
    }
  };

  const handleQuickAddDraft = () => {
    const title = trimmed || 'New Piece';
    const guessed = guessCategoryAndSub(title);
    onSelectProduct(
      {
        id: `draft_${Date.now()}`,
        title,
        brand: storeName ?? undefined,
        category: guessed.category,
        subcategory: guessed.subcategory,
        colors: extractColorsFromText(title),
        source: 'Manual',
      },
      null
    );
  };

  const resultStore = storeName ?? search.plannedStore;
  const heading = searching
    ? `${search.relaxed ? 'Close matches' : 'Results'}${resultStore ? ` at ${resultStore}` : ''}`
    : storeName
      ? `Popular at ${storeName}`
      : 'Popular right now';

  const showSkeleton = search.loading && search.products.length === 0;
  const noMatches = search.hasSearched && !search.loading && !search.error && shown.length === 0;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel modal-panel-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 className="modal-title">Find Clothes</h2>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body stack-lg">
          <div className="stack-sm">
            <form
              className="search-box"
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                (document.activeElement as HTMLElement | null)?.blur?.();
              }}
            >
              <Search size={16} />
              <input
                className="search-input"
                type="search"
                placeholder="Search clothes, e.g. white tee, baggy jeans, puffer…"
                aria-label="Search clothes"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
                enterKeyHint="search"
              />
              {search.loading && <Loader2 size={16} className="spin shop-search-spinner" />}
            </form>

            <div className="chip-group chip-scroll" role="group" aria-label="Choose a store">
              <button
                type="button"
                className={`chip ${storeName === null ? 'selected' : ''}`}
                aria-pressed={storeName === null}
                onClick={() => setStoreName(null)}
              >
                All stores
              </button>
              {SHOP_STORES.map((s) => (
                <button
                  key={s.domain}
                  type="button"
                  className={`chip ${storeName === s.name ? 'selected' : ''}`}
                  aria-pressed={storeName === s.name}
                  onClick={() => setStoreName(storeName === s.name ? null : s.name)}
                >
                  {s.name}
                </button>
              ))}
            </div>
          </div>

          {error && <div className="alert-banner error text-xs">{error}</div>}
          {search.error && <div className="alert-banner error text-xs">{search.error}</div>}

          <div className="stack-sm">
            <div className="row-between">
              <h3 className="section-title shop-heading">
                {heading}
                {searching && search.hasSearched && ` (${shown.length})`}
              </h3>
              {filtersAvailable && (
                <button
                  type="button"
                  className={`chip ${filtersOpen || activeFilterCount > 0 ? 'selected' : ''}`}
                  aria-pressed={filtersOpen}
                  aria-expanded={filtersOpen}
                  onClick={() => setFiltersOpen((v) => !v)}
                >
                  <SlidersHorizontal size={13} />
                  Filters{activeFilterCount > 0 ? ` · ${activeFilterCount}` : ''}
                </button>
              )}
            </div>

            {filtersOpen && filtersAvailable && (
              <div className="shop-filters stack-sm">
                {facets.categories.length > 1 && (
                  <div className="stack-xs">
                    <span className="field-label">Category</span>
                    <div className="chip-group">
                      {facets.categories.map((c) => {
                        const n = counts.categories.get(c) ?? 0;
                        const on = filters.categories.has(c);
                        return (
                          <button
                            key={c}
                            type="button"
                            className={`chip ${on ? 'selected' : ''} ${!on && n === 0 ? 'dim' : ''}`}
                            aria-pressed={on}
                            onClick={() => setFilters((f) => ({ ...f, categories: toggleInSet(f.categories, c) }))}
                          >
                            {CATEGORY_LABEL.get(c)} <span className="chip-count">{n}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                {facets.prices.length > 1 && (
                  <div className="stack-xs">
                    <span className="field-label">Price</span>
                    <div className="chip-group">
                      {PRICE_BANDS.filter((b) => facets.prices.includes(b.id)).map((b) => {
                        const n = counts.prices.get(b.id) ?? 0;
                        const on = filters.prices.has(b.id);
                        return (
                          <button
                            key={b.id}
                            type="button"
                            className={`chip ${on ? 'selected' : ''} ${!on && n === 0 ? 'dim' : ''}`}
                            aria-pressed={on}
                            onClick={() => setFilters((f) => ({ ...f, prices: toggleInSet(f.prices, b.id) }))}
                          >
                            {b.label} <span className="chip-count">{n}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                {isShopFiltersActive(filters) && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFilters(emptyShopFilters())}>
                    Clear filters
                  </button>
                )}
              </div>
            )}

            {search.failedStores.length > 0 && !search.loading && (
              <span className="text-xs muted">
                {search.failedStores.join(', ')} didn&apos;t answer, so {search.failedStores.length === 1 ? "it isn't" : "they aren't"} in
                these results.
              </span>
            )}

            {search.hasSearched && search.otherBrand && (
              <div className="alert-banner info text-xs">
                <Store size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                <div>
                  <strong>{search.otherBrand}</strong> isn&apos;t one of the stores StylerBox can search inside the app
                  yet
                  {search.products.length > 0 ? ', so these are similar pieces from other stores' : ''}. To add the exact{' '}
                  {search.otherBrand} piece, open it on their site, copy the link and paste it at the bottom.
                  {brandSiteLink && (
                    <>
                      {' '}
                      <a
                        href={brandSiteLink.url}
                        target="_blank"
                        rel="noreferrer"
                        className="fw-600"
                        style={{ color: 'var(--accent)' }}
                      >
                        Search {search.otherBrand} <ExternalLink size={11} />
                      </a>
                    </>
                  )}
                </div>
              </div>
            )}
            {search.hasSearched && search.relaxed && !search.otherBrand && (
              <span className="text-xs muted">
                No exact matches for &ldquo;{search.searchedFor}&rdquo;, so these are the closest pieces.
              </span>
            )}

            {showSkeleton ? (
              <SkeletonGrid />
            ) : noMatches ? (
              <div className="shop-empty">
                <Search size={22} />
                <p className="text-sm muted">
                  {search.products.length > 0 ? (
                    'No pieces match the selected filters.'
                  ) : searching && search.otherBrand ? (
                    'Use the link above to find it on their site.'
                  ) : searching ? (
                    <>
                      No pieces found for &ldquo;{trimmed}&rdquo;
                      {storeName ? ` at ${storeName}` : ''}. Try a shorter search
                      {storeName ? ' or All stores' : ''}.
                    </>
                  ) : (
                    'Nothing to show right now.'
                  )}
                </p>
              </div>
            ) : (
              <div className={`shop-grid ${search.loading ? 'is-refreshing' : ''}`}>
                {shown.map((p) => (
                  <ProductCard
                    key={p.id}
                    product={p}
                    picking={pickingId === p.id}
                    onPick={() => handlePickProduct(p)}
                  />
                ))}
              </div>
            )}

            {searching && (
              <div className="row-wrap">
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleQuickAddDraft}>
                  <Plus size={14} /> Add &ldquo;{trimmed}&rdquo; without a photo
                </button>
              </div>
            )}
          </div>

          {/* Beyond the built-in stores: any shop on the web */}
          {trimmed && (
            <div className="stack-sm shop-section">
              <div className="row">
                <Globe size={16} style={{ color: 'var(--accent)' }} />
                <span className="fw-600 text-sm">Not seeing it? Look everywhere</span>
              </div>
              <div className="row-wrap">
                {hasWebSearch && (
                  <button
                    type="button"
                    className="btn btn-accent btn-sm"
                    onClick={handleWebSearch}
                    disabled={webLoading}
                  >
                    {webLoading ? <Loader2 size={13} className="spin" /> : <Search size={13} />}
                    Search all shops
                  </button>
                )}
                {searchLinks.map((lnk) => (
                  <a
                    key={lnk.label}
                    href={lnk.url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary btn-sm"
                    style={{ textDecoration: 'none' }}
                  >
                    <ExternalLink size={13} /> {lnk.label}
                  </a>
                ))}
              </div>
              {!hasWebSearch && (
                <span className="text-xs muted">
                  Add a Serper or Gemini key in Settings to search every shop right here. Or open a store, copy the
                  product link and paste it below.
                </span>
              )}
              {webSearchedFor && webResults.length === 0 && !webLoading && (
                <span className="text-xs muted">No extra results from the web search.</span>
              )}
              {webResults.length > 0 && (
                <div className="shop-grid">
                  {webResults.map((p) => (
                    <ProductCard
                      key={p.id}
                      product={p}
                      picking={pickingId === p.id}
                      onPick={() => handlePickProduct(p)}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Paste Product URL */}
          <form onSubmit={handleImportUrl} className="stack-sm shop-section">
            <div className="row">
              <Link2 size={16} style={{ color: 'var(--accent)' }} />
              <span className="fw-600 text-sm">Or paste a product link</span>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <input
                className="input"
                type="url"
                placeholder="https://www.aritzia.com/us/en/product/..."
                value={productUrl}
                onChange={(e) => setProductUrl(e.target.value)}
                style={{ flex: 1 }}
              />
              <button
                type="submit"
                className="btn btn-accent btn-sm"
                style={{ height: 42, paddingInline: 16 }}
                disabled={urlLoading || !productUrl.trim()}
              >
                {urlLoading ? <Loader2 size={14} className="spin" /> : 'Import'}
              </button>
            </div>
            <span className="text-xs muted">
              Pulls the name, price and photo from Shopify stores, and fills in what it can from any other store link.
            </span>
          </form>
        </div>
      </div>
    </div>
  );
}
