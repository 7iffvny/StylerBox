import type { OnlineProductResult, ProductVariant } from '../types';
import { extractColorsFromText, guessCategoryAndSub, parsePrice, POPULAR_BRANDS } from './catalogSearch';
import { NAMED_COLORS } from './constants';

/**
 * Keyless clothes search, modelled on how TV Box searches TMDB:
 * a debounced query goes to a catalog API and the results come back as cards.
 *
 * There is no free "TMDB for clothes", but every Shopify store exposes its
 * Storefront GraphQL API without a token and with `Access-Control-Allow-Origin: *`,
 * so the browser can search real, current products straight from brand stores.
 * Every store below was checked to answer that way, preflight included, from a real browser (Dec 2026). A store that
 * stops answering is skipped, never fatal.
 */

export interface ShopStore {
  /** Shown on chips and used as the brand when the store's own vendor field is junk. */
  name: string;
  /** Storefront host, no scheme. */
  domain: string;
}

export const SHOP_STORES: ShopStore[] = [
  { name: 'Alo Yoga', domain: 'www.aloyoga.com' },
  { name: 'Allbirds', domain: 'www.allbirds.com' },
  { name: 'Brandy Melville', domain: 'us.brandymelville.com' },
  { name: 'Carhartt WIP', domain: 'us.carhartt-wip.com' },
  { name: 'Edikted', domain: 'www.edikted.com' },
  { name: 'Fashion Nova', domain: 'www.fashionnova.com' },
  { name: 'Kith', domain: 'kith.com' },
  { name: 'Outdoor Voices', domain: 'www.outdoorvoices.com' },
  { name: 'Princess Polly', domain: 'us.princesspolly.com' },
  { name: 'Stüssy', domain: 'www.stussy.com' },
  { name: 'Taylor Stitch', domain: 'www.taylorstitch.com' },
  { name: 'tentree', domain: 'www.tentree.com' },
];

/** Stores used for the "Popular right now" shelf when nothing is typed yet. */
export const BROWSE_STORE_NAMES = ['Princess Polly', 'Alo Yoga', 'Kith', 'Edikted', 'Allbirds', 'Brandy Melville'];

export const STOREFRONT_API_VERSION = '2026-10';
/** Per-store cap so one slow store never holds up the rest. */
export const STORE_TIMEOUT_MS = 8000;
/** Same idea as TV Box's SEARCH_DEBOUNCE_MS: wait for a typing pause before searching. */
export const SHOP_SEARCH_DEBOUNCE_MS = 350;
export const MIN_QUERY_LENGTH = 2;

export type ShopSort = 'RELEVANCE' | 'BEST_SELLING';

export function findStore(name: string): ShopStore | undefined {
  const wanted = name.trim().toLowerCase();
  return SHOP_STORES.find((s) => s.name.toLowerCase() === wanted);
}

const PRODUCT_FIELDS = `
  id
  title
  vendor
  productType
  availableForSale
  onlineStoreUrl
  handle
  featuredImage { url altText }
  priceRange { minVariantPrice { amount currencyCode } }
  options { name optionValues { name } }
  variants(first: 50) { nodes { sku title } }
`;

export function buildProductsQuery(query: string, first: number, sort: ShopSort): {
  query: string;
  variables: Record<string, unknown>;
} {
  return {
    query: `query StylerBoxSearch($q: String, $first: Int!, $sort: ProductSortKeys!) {
  products(first: $first, query: $q, sortKey: $sort) { nodes { ${PRODUCT_FIELDS} } }
}`,
    variables: { q: query.trim() || null, first, sort },
  };
}

interface StorefrontProduct {
  id?: string;
  title?: string;
  vendor?: string;
  productType?: string;
  availableForSale?: boolean;
  onlineStoreUrl?: string | null;
  handle?: string;
  featuredImage?: { url?: string; altText?: string | null } | null;
  priceRange?: { minVariantPrice?: { amount?: string; currencyCode?: string } };
  options?: Array<{ name?: string; optionValues?: Array<{ name?: string }> }>;
  variants?: { nodes?: Array<{ sku?: string | null; title?: string | null }> };
}

/** Shopify's CDN resizes on the fly; a 600px image is plenty for a card and for the wardrobe photo. */
export function sizedImageUrl(url: string | undefined, width = 600): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    if (u.hostname === 'cdn.shopify.com') u.searchParams.set('width', String(width));
    return u.toString();
  } catch {
    return undefined;
  }
}

/** Colour names from a product's Color/Colour option, falling back to words in the title. */
export function productColors(product: StorefrontProduct): string[] {
  const colorOption = product.options?.find((o) => /^colou?r$/i.test(o.name?.trim() ?? ''));
  const fromOption = (colorOption?.optionValues ?? [])
    .map((v) => v.name ?? '')
    .flatMap((value) => {
      const match = NAMED_COLORS.find((c) => c.name.toLowerCase() === value.trim().toLowerCase());
      return match ? [match.name] : extractColorsFromText(value);
    });
  const unique = Array.from(new Set(fromOption)).slice(0, 2);
  return unique.length > 0 ? unique : extractColorsFromText(product.title ?? '');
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

export function toOnlineProduct(product: StorefrontProduct, store: ShopStore): OnlineProductResult | null {
  const title = product.title?.trim();
  if (!title) return null;
  const guessed = guessCategoryAndSub(`${title} ${product.productType ?? ''}`);
  const variants = toVariants(product.variants?.nodes);
  const productUrl =
    product.onlineStoreUrl || (product.handle ? `https://${store.domain}/products/${product.handle}` : undefined);
  return {
    id: `shop_${store.domain}_${product.id ?? product.handle ?? title}`,
    title,
    brand: store.name,
    price: parsePrice(product.priceRange?.minVariantPrice?.amount),
    imageUrl: sizedImageUrl(product.featuredImage?.url),
    productUrl,
    category: guessed.category,
    subcategory: guessed.subcategory,
    colors: productColors(product),
    source: store.name,
    productCode: productCodeFrom(variants, product.id),
    variants,
  };
}

export function parseStorefrontResponse(json: unknown, store: ShopStore): OnlineProductResult[] {
  const nodes = (json as { data?: { products?: { nodes?: unknown } } })?.data?.products?.nodes;
  if (!Array.isArray(nodes)) return [];
  return nodes
    .filter((n: StorefrontProduct) => n && n.availableForSale !== false)
    .map((n: StorefrontProduct) => toOnlineProduct(n, store))
    .filter((p): p is OnlineProductResult => p !== null && Boolean(p.imageUrl));
}

/** Aborts when either the caller's signal fires or the store takes too long. */
function withTimeout(signal: AbortSignal | undefined, ms: number): { signal: AbortSignal; done: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort);
  if (signal?.aborted) controller.abort();
  return {
    signal: controller.signal,
    done: () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    },
  };
}

export async function searchStore(
  store: ShopStore,
  query: string,
  { first = 12, sort = 'RELEVANCE', signal }: { first?: number; sort?: ShopSort; signal?: AbortSignal } = {}
): Promise<OnlineProductResult[]> {
  const timeout = withTimeout(signal, STORE_TIMEOUT_MS);
  try {
    const res = await fetch(`https://${store.domain}/api/${STOREFRONT_API_VERSION}/graphql.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildProductsQuery(query, first, sort)),
      signal: timeout.signal,
    });
    if (!res.ok) throw new Error(`${store.name} search failed (${res.status})`);
    return parseStorefrontResponse(await res.json(), store);
  } finally {
    timeout.done();
  }
}

/** Takes one from each store in turn so the first row isn't all one brand. */
export function interleave<T>(lists: T[][]): T[] {
  const out: T[] = [];
  const longest = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < longest; i++) {
    for (const list of lists) {
      if (i < list.length) out.push(list[i]);
    }
  }
  return out;
}

/** Drops repeats of the same product (same link, or same title from the same store). */
export function uniqueProducts(products: OnlineProductResult[]): OnlineProductResult[] {
  const seen = new Set<string>();
  return products.filter((p) => {
    const key = (p.productUrl || `${p.source}|${p.title}`).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function queryTokens(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2)
    .map((t) => (t.length > 3 && t.endsWith('s') ? t.slice(0, -1) : t));
}

/**
 * Store search matches any word anywhere (descriptions too), so "white tee" can return a navy
 * jacket. Puts products whose title has the most query words first; ties keep their order.
 */
export function rankByQuery(
  products: OnlineProductResult[],
  query: string,
  { dropMisses = false }: { dropMisses?: boolean } = {}
): OnlineProductResult[] {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return products;
  // Whole words only (plural allowed), so "tee" matches "Tees" but not "Teela".
  const patterns = tokens.map((t) => new RegExp(`\\b${t.replace(/[^a-z0-9]/g, '')}s?\\b`));
  const score = (p: OnlineProductResult) => {
    const text = `${p.title} ${p.subcategory ?? ''}`.toLowerCase();
    return patterns.reduce((n, re) => n + (re.test(text) ? 1 : 0), 0);
  };
  return products
    .map((p, i) => ({ p, i, s: score(p) }))
    .filter((x) => !dropMisses || x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.p);
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9&]+/g, ' ')
    .trim();
}

/** Finds a brand name typed as whole words inside the query, longest name first. */
function findBrandInQuery(query: string, names: string[]): { name: string; rest: string } | null {
  const q = ` ${normalize(query)} `;
  const sorted = [...names].sort((a, b) => b.length - a.length);
  for (const name of sorted) {
    const n = normalize(name);
    if (n && q.includes(` ${n} `)) {
      return { name, rest: q.replace(` ${n} `, ' ').replace(/\s+/g, ' ').trim() };
    }
  }
  return null;
}

export interface SearchPlan {
  /** What to send to the stores. */
  query: string;
  /** Set when the query names one of our stores, e.g. "kith hoodie" searches Kith for "hoodie". */
  store?: ShopStore;
  /**
   * Set when the query names a brand we can't search in-app (e.g. Uniqlo isn't on Shopify).
   * The brand is dropped from the query so similar pieces from other stores still show.
   */
  otherBrand?: string;
}

/** Works out where a typed query should go: a named store, or all stores minus an unsearchable brand. */
export function planSearch(query: string): SearchPlan {
  const trimmed = query.trim();
  const store = findBrandInQuery(trimmed, SHOP_STORES.map((s) => s.name));
  if (store && store.rest) {
    return { query: store.rest, store: SHOP_STORES.find((s) => s.name === store.name) };
  }
  const storeNames = new Set(SHOP_STORES.map((s) => normalize(s.name)));
  const other = findBrandInQuery(
    trimmed,
    POPULAR_BRANDS.map((b) => b.name).filter((n) => !storeNames.has(normalize(n)))
  );
  if (other) return { query: other.rest, otherBrand: other.name };
  return { query: trimmed };
}

/**
 * A looser query for when the exact words find nothing: any of the words may match
 * (Shopify search syntax), and rankByQuery then puts the closest pieces first.
 * "airism tee" finds no AIRism (a Uniqlo line) elsewhere, but does find tees.
 */
export function relaxedQuery(query: string): string | null {
  const words = normalize(query)
    .split(' ')
    .filter((w) => w.length >= 2 && w !== 'and' && w !== 'or' && w !== 'the');
  return words.length > 1 ? words.join(' OR ') : null;
}

export interface MultiStoreResult {
  products: OnlineProductResult[];
  /** Stores that errored or timed out, so the UI can say "3 stores didn't answer". */
  failedStores: string[];
}

export async function searchStores(
  stores: ShopStore[],
  query: string,
  options: {
    perStore?: number;
    sort?: ShopSort;
    signal?: AbortSignal;
    /** Rank by these words instead of the query sent (used with a relaxed OR query). */
    rankQuery?: string;
    /** Leave out results whose title matches none of the words. */
    dropMisses?: boolean;
  } = {}
): Promise<MultiStoreResult> {
  const perStore = options.perStore ?? (stores.length === 1 ? 24 : 6);
  const settled = await Promise.allSettled(
    stores.map((store) => searchStore(store, query, { first: perStore, sort: options.sort, signal: options.signal }))
  );
  if (options.signal?.aborted) throw new DOMException('Search cancelled', 'AbortError');
  const lists: OnlineProductResult[][] = [];
  const failedStores: string[] = [];
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') lists.push(r.value);
    else failedStores.push(stores[i].name);
  });
  if (failedStores.length === stores.length && stores.length > 0) {
    throw new Error('Could not reach any stores. Check your connection and try again.');
  }
  return { products: rankByQuery(uniqueProducts(interleave(lists)), options.rankQuery ?? query, {
      dropMisses: options.dropMisses,
    }), failedStores };
}
