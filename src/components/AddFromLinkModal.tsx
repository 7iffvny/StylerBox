import { useState } from 'react';
import { Link2, Loader2, X } from 'lucide-react';
import type { OnlineProductResult } from '../types';
import { importProductLink, photoMissMessage } from '../lib/linkImport';
import { useModalBehavior } from '../hooks/useModalBehavior';

interface AddFromLinkModalProps {
  onSelectProduct: (product: OnlineProductResult, imageDataUrl: string | null) => void;
  onClose: () => void;
}

/** Paste a product link from any store; the name, photo and product codes are filled in for you. */
export function AddFromLinkModal({ onSelectProduct, onClose }: AddFromLinkModalProps) {
  const panel = useModalBehavior(onClose);
  const [productUrl, setProductUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A link that came back without a photo: why, and the piece to add anyway. */
  const [noPhoto, setNoPhoto] = useState<{ product: OnlineProductResult; message: string } | null>(null);

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = productUrl.trim();
    if (!raw) return;
    setError(null);
    setNoPhoto(null);
    setLoading(true);
    try {
      const { product, imageDataUrl, photoMiss } = await importProductLink(raw);
      if (imageDataUrl) onSelectProduct(product, imageDataUrl);
      else setNoPhoto({ product, message: photoMissMessage(photoMiss, product.brand) });
    } catch {
      setError('Please paste a valid product link starting with https://');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div ref={panel} className="modal-panel" role="dialog" aria-modal="true" aria-label="Add from link" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">Add from Link</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleImport} className="modal-body stack-sm">
          <div className="row">
            <Link2 size={16} style={{ color: 'var(--accent)' }} />
            <span className="fw-600 text-sm">Paste a product link from any store</span>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <input
              className="input"
              type="url"
              placeholder="https://www.uniqlo.com/us/en/products/..."
              aria-label="Product link"
              value={productUrl}
              onChange={(e) => setProductUrl(e.target.value)}
              style={{ flex: 1 }}
              autoFocus
            />
            <button
              type="submit"
              className="btn btn-accent btn-sm"
              style={{ height: 42, paddingInline: 16 }}
              disabled={loading || !productUrl.trim()}
            >
              {loading ? <Loader2 size={14} className="spin" /> : 'Import'}
            </button>
          </div>
          {error && <div className="alert-banner error text-xs">{error}</div>}
          {noPhoto && (
            <div className="stack-sm">
              <div className="alert-banner text-xs" role="status">
                {noPhoto.message}
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ alignSelf: 'flex-start' }}
                onClick={() => onSelectProduct(noPhoto.product, null)}
              >
                Add it without a photo
              </button>
            </div>
          )}
          <span className="text-xs muted">
            Brings in the name, photo and product codes from most store links, including Uniqlo. Shopify stores also
            give the price and SKUs.
          </span>
        </form>
      </div>
    </div>
  );
}
