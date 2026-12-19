import { useMemo, useState } from 'react';
import {
  ExternalLink,
  Link2,
  Loader2,
  Plus,
  Search,
  Sparkles,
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
import { useModalBehavior } from '../hooks/useModalBehavior';

interface FindOnlineModalProps {
  settings: AppSettings;
  onSelectProduct: (product: OnlineProductResult, imageDataUrl: string | null) => void;
  onClose: () => void;
}

export function FindOnlineModal({
  settings,
  onSelectProduct,
  onClose,
}: FindOnlineModalProps) {
  useModalBehavior(onClose);
  const [brand, setBrand] = useState('');
  const [query, setQuery] = useState('');
  const [productUrl, setProductUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [urlLoading, setUrlLoading] = useState(false);
  const [pickingId, setPickingId] = useState<string | null>(null);
  const [results, setResults] = useState<OnlineProductResult[]>([]);
  const [searched, setSearched] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hasSerper = settings.serperApiKey.trim().length > 8;
  const hasGemini =
    settings.aiProvider === 'gemini' && settings.geminiApiKey.trim().length > 8;
  const hasLiveSearch = hasSerper || hasGemini;

  const filteredBrands = useMemo(() => {
    const q = brand.trim().toLowerCase();
    if (!q) return POPULAR_BRANDS.slice(0, 14);
    return POPULAR_BRANDS.filter((b) =>
      b.name.toLowerCase().includes(q)
    ).slice(0, 12);
  }, [brand]);

  const searchLinks = useMemo(
    () => (brand.trim() || query.trim() ? buildSearchLinks(brand, query) : []),
    [brand, query]
  );

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!brand.trim() && !query.trim()) return;
    setError(null);
    setStatusMsg(null);
    setResults([]);
    setSearched(true);

    if (!hasLiveSearch) {
      // No API key configured — offer one-click quick draft or web search links
      return;
    }

    setLoading(true);
    try {
      let found: OnlineProductResult[] = [];
      if (hasSerper) {
        found = await searchSerperShopping(brand, query, settings.serperApiKey);
      } else if (hasGemini) {
        found = await searchWithGeminiGrounding(brand, query, settings);
      }
      setResults(found);
      if (found.length === 0) {
        setStatusMsg('No direct matches returned — try a shorter item name or use the quick search links below.');
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Live search failed. You can still use the Google Shopping / site links below.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handlePickProduct = async (product: OnlineProductResult) => {
    setPickingId(product.id);
    let dataUrl: string | null = null;
    if (product.imageUrl) {
      dataUrl = await tryFetchImageAsDataUrl(product.imageUrl);
    }
    setPickingId(null);
    onSelectProduct(product, dataUrl);
  };

  const handleImportUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = productUrl.trim();
    if (!raw) return;
    setError(null);
    setStatusMsg(null);
    setUrlLoading(true);

    try {
      const shopify = await tryFetchShopifyProduct(raw);
      if (shopify) {
        const dataUrl = shopify.imageUrl
          ? await tryFetchImageAsDataUrl(shopify.imageUrl)
          : null;
        setUrlLoading(false);
        onSelectProduct(shopify, dataUrl);
        return;
      }

      // Fallback: derive brand & item name cleanly from the URL slug
      const parsed = new URL(raw);
      const hostParts = parsed.hostname.replace(/^www\./, '').split('.');
      const siteBrand =
        hostParts.length > 1
          ? hostParts[hostParts.length - 2].replace(/[-_]/g, ' ')
          : hostParts[0];
      const prettyBrand =
        POPULAR_BRANDS.find((b) => parsed.hostname.includes(b.domain.replace(/^www\./, '')))
          ?.name || siteBrand.replace(/\b\w/g, (c) => c.toUpperCase());

      const segs = parsed.pathname
        .split('/')
        .filter((s) => s && !['products', 'product', 'p', 'en', 'us', 'shop', 'items', 'dp'].includes(s.toLowerCase()));
      const slug = (segs[segs.length - 1] || '')
        .replace(/\.html?$/i, '')
        .replace(/[-_]+/g, ' ')
        .replace(/\b[0-9a-f]{6,}\b/gi, '')
        .trim();
      const title = slug
        ? slug.replace(/\b\w/g, (c) => c.toUpperCase())
        : query.trim() || `${prettyBrand} Item`;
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
    const title = [brand.trim(), query.trim()].filter(Boolean).join(' ') || 'New Piece';
    const guessed = guessCategoryAndSub(title);
    onSelectProduct(
      {
        id: `draft_${Date.now()}`,
        title,
        brand: brand.trim() || undefined,
        category: guessed.category,
        subcategory: guessed.subcategory,
        colors: extractColorsFromText(title),
        source: 'Manual',
      },
      null
    );
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 className="modal-title">Find &amp; Add by Brand</h2>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body stack-lg">
          {/* Brand + Item Search */}
          <form onSubmit={handleSearch} className="stack-md">
            <div className="form-grid form-grid-2">
              <label className="field">
                <span className="field-label">Clothing Brand</span>
                <div style={{ position: 'relative' }}>
                  <input
                    className="input"
                    placeholder="e.g. Aritzia, Uniqlo, Zara, Levi's…"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    list="stylerbox-brands"
                  />
                  <datalist id="stylerbox-brands">
                    {POPULAR_BRANDS.map((b) => (
                      <option key={b.name} value={b.name} />
                    ))}
                  </datalist>
                </div>
              </label>

              <label className="field">
                <span className="field-label">Clothing Item</span>
                <input
                  className="input"
                  placeholder="e.g. white cotton tee, effortless pant…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
            </div>

            <div className="chip-group">
              {filteredBrands.map((b) => (
                <button
                  key={b.name}
                  type="button"
                  className={`chip ${
                    brand.trim().toLowerCase() === b.name.toLowerCase() ? 'selected' : ''
                  }`}
                  onClick={() => setBrand(b.name)}
                >
                  {b.name}
                </button>
              ))}
            </div>

            <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={loading || (!brand.trim() && !query.trim())}
              >
                {loading ? (
                  <Loader2 size={16} className="spin" />
                ) : (
                  <Search size={16} />
                )}
                {hasLiveSearch ? 'Search Products' : 'Find Item'}
              </button>

              {(brand.trim() || query.trim()) && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleQuickAddDraft}
                >
                  <Plus size={14} /> Add &ldquo;{[brand.trim(), query.trim()].filter(Boolean).join(' ')}&rdquo;
                </button>
              )}
            </div>
          </form>

          {!hasLiveSearch && (
            <div className="alert-banner info text-xs">
              <Sparkles size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <div>
                <strong>Want live product photos right inside this app?</strong> Add a
                free <strong>Serper.dev</strong> API key (or a{' '}
                <strong>Gemini</strong> API key) in <strong>Settings</strong> — until
                then, use the instant search buttons or paste any product link below!
              </div>
            </div>
          )}

          {error && <div className="alert-banner error text-xs">{error}</div>}
          {statusMsg && <div className="alert-banner warn text-xs">{statusMsg}</div>}

          {/* Live Results Grid */}
          {results.length > 0 && (
            <div className="stack-sm">
              <div className="row-between">
                <h3 className="section-title" style={{ fontSize: 20 }}>
                  Search Results ({results.length})
                </h3>
                <span className="text-xs muted">Tap any item to add</span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
                  gap: 12,
                }}
              >
                {results.map((prod) => (
                  <div key={prod.id} className="item-card" style={{ cursor: 'default' }}>
                    <div className="item-image-wrap">
                      {prod.imageUrl ? (
                        <img
                          src={prod.imageUrl}
                          alt={prod.title}
                          referrerPolicy="no-referrer"
                          style={{ objectFit: 'contain', background: '#fff' }}
                        />
                      ) : (
                        <div
                          style={{
                            width: '100%',
                            height: '100%',
                            display: 'grid',
                            placeItems: 'center',
                            color: 'var(--ink-muted)',
                          }}
                        >
                          <Store size={28} />
                        </div>
                      )}
                    </div>
                    <div className="item-body">
                      <div
                        className="item-title"
                        style={{ WebkitLineClamp: 2, minHeight: '2.6em' }}
                      >
                        {prod.title}
                      </div>
                      <div className="item-meta">
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {prod.brand || prod.source}
                        </span>
                        {typeof prod.price === 'number' && (
                          <span className="fw-600" style={{ color: 'var(--ink)' }}>
                            ${prod.price}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        style={{ marginTop: 6, width: '100%' }}
                        disabled={pickingId === prod.id}
                        onClick={() => handlePickProduct(prod)}
                      >
                        {pickingId === prod.id ? (
                          <Loader2 size={13} className="spin" />
                        ) : (
                          <Plus size={13} />
                        )}
                        Add
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* One-click Web Search links */}
          {(searched || searchLinks.length > 0) && searchLinks.length > 0 && (
            <div className="stack-xs">
              <span className="field-label">Open directly in store / shopping</span>
              <div className="row-wrap">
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
              <span className="text-xs muted">
                Tip: Copy the product link or image from the store page and paste it below
                to add it to your wardrobe.
              </span>
            </div>
          )}

          {/* Paste Product URL */}
          <form
            onSubmit={handleImportUrl}
            className="stack-sm"
            style={{
              borderTop: '1px solid var(--border)',
              paddingTop: 18,
            }}
          >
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
              Automatically pulls name, brand, price &amp; photo on Shopify stores
              (SKIMS, Alo Yoga, Gymshark, Princess Polly, Stüssy, etc.) and auto-fills
              details from any other store link.
            </span>
          </form>
        </div>
      </div>
    </div>
  );
}
