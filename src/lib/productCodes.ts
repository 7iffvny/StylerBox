import type { ProductVariant } from '../types';

function norm(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * The SKU for a size, from a product's variants. Matches the whole label ("M") or its last part
 * ("Black / M"), and ignores Uniqlo-style prefixes in the typed size ("MEN M" → "M").
 */
export function skuForSize(variants: ProductVariant[], size: string): string | undefined {
  const wanted = norm(size);
  if (!wanted || variants.length === 0) return undefined;
  const bare = wanted.replace(/^(men|women|kids|unisex|baby)\s+/, '');
  const hit = variants.find((v) => {
    const label = norm(v.label);
    const last = label.split(' / ').pop() ?? label;
    return label === wanted || last === wanted || label === bare || last === bare;
  });
  return hit?.sku;
}

/** One line for the item page, e.g. "Product ID 482942 · Color 57 · SKU 139696-1277719". */
export function formatProductCodes(item: { productCode?: string; colorCode?: string; sku?: string }): string | null {
  const parts = [
    item.productCode && `Product ID ${item.productCode}`,
    item.colorCode && `Color ${item.colorCode}`,
    item.sku && `SKU ${item.sku}`,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

/** Variants that carry a SKU, labelled by their size/colour title ("Default Title" becomes ""). */
export function toVariants(list: Array<{ sku?: string | null; title?: string | null }> | undefined): ProductVariant[] {
  return (list ?? [])
    .filter((v) => v.sku && v.sku.trim())
    .map((v) => ({
      label: v.title && v.title !== 'Default Title' ? v.title.trim() : '',
      sku: String(v.sku).trim(),
    }));
}

/**
 * A product's style number. Many stores build SKUs as "<style>-<size>", e.g. "139696-1277719",
 * so a shared prefix ending at a dash is the style. Otherwise falls back to the store's product id.
 */
export function productCodeFrom(variants: ProductVariant[], fallbackId?: string | number | null): string | undefined {
  const skus = variants.map((v) => v.sku);
  if (skus.length > 0) {
    const first = skus[0];
    const shared = skus.every((s) => s.includes('-')) ? first.slice(0, first.lastIndexOf('-')) : '';
    if (shared.length >= 4 && skus.every((s) => s.startsWith(`${shared}-`))) return shared;
    if (skus.length === 1) return first;
  }
  const id = fallbackId == null ? '' : String(fallbackId).replace(/^gid:\/\/shopify\/Product\//, '');
  return id || undefined;
}
