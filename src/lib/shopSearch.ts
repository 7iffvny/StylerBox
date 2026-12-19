import type { OnlineProductResult } from '../types';
import { extractColorsFromText, guessCategoryAndSub, parsePrice } from './catalogSearch';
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

export function toOnlineProduct(product: StorefrontProduct, store: ShopStore): OnlineProductResult | null {
  const title = product.title?.trim();
  if (!title) return null;
  const guessed = guessCategoryAndSub(`${title} ${product.productType ?? ''}`);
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
export function rankByQuery(products: OnlineProductResult[], query: string): OnlineProductResult[] {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return products;
  const score = (p: OnlineProductResult) => {
    const text = `${p.title} ${p.subcategory ?? ''}`.toLowerCase();
    return tokens.reduce((n, t) => n + (text.includes(t) ? 1 : 0), 0);
  };
  return products
    .map((p, i) => ({ p, i, s: score(p) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.p);
}

export interface MultiStoreResult {
  products: OnlineProductResult[];
  /** Stores that errored or timed out, so the UI can say "3 stores didn't answer". */
  failedStores: string[];
}

export async function searchStores(
  stores: ShopStore[],
  query: string,
  options: { perStore?: number; sort?: ShopSort; signal?: AbortSignal } = {}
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
  return { products: rankByQuery(uniqueProducts(interleave(lists)), query), failedStores };
}
