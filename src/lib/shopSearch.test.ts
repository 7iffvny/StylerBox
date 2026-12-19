import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildProductsQuery,
  interleave,
  parseStorefrontResponse,
  planSearch,
  productCodeFrom,
  productColors,
  relaxedQuery,
  rankByQuery,
  searchStores,
  sizedImageUrl,
  toOnlineProduct,
  toVariants,
  uniqueProducts,
} from './shopSearch';
import type { ShopStore } from './shopSearch';
import type { OnlineProductResult } from '../types';

const kith: ShopStore = { name: 'Kith', domain: 'kith.com' };
const alo: ShopStore = { name: 'Alo Yoga', domain: 'www.aloyoga.com' };

const hoodie = {
  id: 'gid://shopify/Product/1',
  title: 'Knit Zip Up Hoodie - Pink',
  vendor: 'S12391_WHITE',
  productType: 'Hoodies',
  availableForSale: true,
  onlineStoreUrl: 'https://kith.com/products/knit-hoodie',
  featuredImage: { url: 'https://cdn.shopify.com/s/files/1/hoodie.jpg?v=1' },
  priceRange: { minVariantPrice: { amount: '145.0', currencyCode: 'USD' } },
  options: [{ name: 'Size', optionValues: [{ name: 'S' }] }],
};

function product(overrides: Partial<OnlineProductResult> = {}): OnlineProductResult {
  return { id: 'p', title: 'Tee', source: 'Kith', ...overrides };
}

describe('buildProductsQuery', () => {
  it('passes the trimmed query and sort as variables', () => {
    const q = buildProductsQuery('  white tee ', 6, 'RELEVANCE');
    expect(q.variables).toEqual({ q: 'white tee', first: 6, sort: 'RELEVANCE' });
    expect(q.query).toContain('products(first: $first, query: $q, sortKey: $sort)');
  });

  it('sends null for an empty query so browsing lists best sellers', () => {
    expect(buildProductsQuery('   ', 4, 'BEST_SELLING').variables.q).toBeNull();
  });
});

describe('sizedImageUrl', () => {
  it('asks the Shopify CDN for a smaller image', () => {
    expect(sizedImageUrl('https://cdn.shopify.com/a.jpg?v=1', 400)).toBe('https://cdn.shopify.com/a.jpg?v=1&width=400');
  });

  it('leaves other hosts alone and rejects junk', () => {
    expect(sizedImageUrl('https://example.com/a.jpg')).toBe('https://example.com/a.jpg');
    expect(sizedImageUrl('not a url')).toBeUndefined();
    expect(sizedImageUrl(undefined)).toBeUndefined();
  });
});

describe('productColors', () => {
  it('reads the Color option first', () => {
    expect(productColors({ title: 'Tee', options: [{ name: 'Color', optionValues: [{ name: 'Black' }, { name: 'White' }] }] })).toEqual([
      'Black',
      'White',
    ]);
  });

  it('falls back to colour words in the title', () => {
    expect(productColors({ title: 'Muse Hoodie - Black' })).toEqual(['Black']);
  });
});

describe('toOnlineProduct', () => {
  it('maps a Storefront product to a wardrobe-ready result', () => {
    const p = toOnlineProduct(hoodie, kith);
    expect(p).toMatchObject({
      title: 'Knit Zip Up Hoodie - Pink',
      brand: 'Kith',
      source: 'Kith',
      price: 145,
      productUrl: 'https://kith.com/products/knit-hoodie',
      imageUrl: 'https://cdn.shopify.com/s/files/1/hoodie.jpg?v=1&width=600',
      category: 'tops',
      subcategory: 'Hoodie',
    });
  });

  it('builds a product link from the handle when the store hides onlineStoreUrl', () => {
    const p = toOnlineProduct({ ...hoodie, onlineStoreUrl: null, handle: 'knit-hoodie' }, kith);
    expect(p?.productUrl).toBe('https://kith.com/products/knit-hoodie');
  });

  it('skips products with no title', () => {
    expect(toOnlineProduct({ ...hoodie, title: '  ' }, kith)).toBeNull();
  });
});

describe('parseStorefrontResponse', () => {
  it('keeps in-stock products that have a photo', () => {
    const json = {
      data: {
        products: {
          nodes: [
            hoodie,
            { ...hoodie, id: '2', availableForSale: false },
            { ...hoodie, id: '3', featuredImage: null },
          ],
        },
      },
    };
    expect(parseStorefrontResponse(json, kith).map((p) => p.id)).toEqual(['shop_kith.com_gid://shopify/Product/1']);
  });

  it('returns nothing for errors or odd shapes', () => {
    expect(parseStorefrontResponse({ errors: [{ message: 'nope' }] }, kith)).toEqual([]);
    expect(parseStorefrontResponse(null, kith)).toEqual([]);
  });
});

describe('interleave and uniqueProducts', () => {
  it('alternates stores so one brand does not fill the first row', () => {
    expect(interleave([[1, 2, 3], [10], [20, 21]])).toEqual([1, 10, 20, 2, 21, 3]);
    expect(interleave([])).toEqual([]);
  });

  it('drops repeats by link, then by store and title', () => {
    const list = [
      product({ id: 'a', productUrl: 'https://kith.com/products/x' }),
      product({ id: 'b', productUrl: 'https://KITH.com/products/x' }),
      product({ id: 'c', title: 'Cap' }),
      product({ id: 'd', title: 'Cap' }),
      product({ id: 'e', title: 'Cap', source: 'Alo Yoga' }),
    ];
    expect(uniqueProducts(list).map((p) => p.id)).toEqual(['a', 'c', 'e']);
  });
});

describe('searchStores', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('merges stores and reports the ones that failed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('aloyoga')) return new Response('down', { status: 503 });
        return new Response(JSON.stringify({ data: { products: { nodes: [hoodie] } } }), { status: 200 });
      })
    );
    const result = await searchStores([kith, alo], 'hoodie');
    expect(result.products).toHaveLength(1);
    expect(result.failedStores).toEqual(['Alo Yoga']);
  });

  it('posts to the store Storefront API', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: { products: { nodes: [] } } })));
    vi.stubGlobal('fetch', fetchMock);
    await searchStores([kith], 'tee');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/^https:\/\/kith\.com\/api\/\d{4}-\d{2}\/graphql\.json$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body)).variables).toMatchObject({ q: 'tee', first: 24 });
  });

  it('throws a friendly error when no store answers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    await expect(searchStores([kith, alo], 'tee')).rejects.toThrow('Could not reach any stores');
  });
});

describe('rankByQuery', () => {
  it('puts titles with more query words first and keeps ties in order', () => {
    const list = [
      product({ id: 'jacket', title: 'Clubhouse Jacket - Navy' }),
      product({ id: 'tee1', title: 'Soft Tee - Natural White' }),
      product({ id: 'white', title: 'White Cap' }),
      product({ id: 'tee2', title: 'Boxy Tee', subcategory: 'T-Shirt' }),
    ];
    expect(rankByQuery(list, 'white tees').map((p) => p.id)).toEqual(['tee1', 'white', 'tee2', 'jacket']);
  });

  it('matches whole words, plurals included', () => {
    const list = [
      product({ id: 'teela', title: 'Teela Baggy Carpenter Jean' }),
      product({ id: 'tees', title: 'Boxy Tees 3 Pack' }),
    ];
    expect(rankByQuery(list, 'tee').map((p) => p.id)).toEqual(['tees', 'teela']);
    expect(rankByQuery(list, 'tee', { dropMisses: true }).map((p) => p.id)).toEqual(['tees']);
  });

  it('leaves the order alone for an empty query', () => {
    const list = [product({ id: 'a' }), product({ id: 'b' })];
    expect(rankByQuery(list, ' ')).toBe(list);
  });
});

describe('planSearch', () => {
  it('sends a query that names one of our stores to that store only', () => {
    const plan = planSearch('Kith hoodie');
    expect(plan.store?.name).toBe('Kith');
    expect(plan.query).toBe('hoodie');
  });

  it('matches store names with accents and punctuation', () => {
    expect(planSearch('stussy tee').store?.name).toBe('Stüssy');
  });

  it('drops a brand we cannot search and remembers it', () => {
    expect(planSearch('uniqlo airism tee')).toEqual({ query: 'airism tee', otherBrand: 'Uniqlo' });
    expect(planSearch("levi's 501 jeans")).toEqual({ query: '501 jeans', otherBrand: "Levi's" });
  });

  it('only matches whole words', () => {
    expect(planSearch('gapless knit')).toEqual({ query: 'gapless knit' });
  });

  it('leaves ordinary queries alone', () => {
    expect(planSearch('  white tee ')).toEqual({ query: 'white tee' });
  });
});

describe('relaxedQuery', () => {
  it('lets any word match', () => {
    expect(relaxedQuery('AIRism tee')).toBe('airism OR tee');
  });

  it('has nothing looser to offer for one word', () => {
    expect(relaxedQuery('tee')).toBeNull();
  });
});

describe('product codes from Shopify', () => {
  it('keeps variants that have a SKU', () => {
    expect(
      toVariants([
        { sku: '139696-1', title: 'S' },
        { sku: '', title: 'M' },
        { sku: 'ONE', title: 'Default Title' },
      ])
    ).toEqual([
      { label: 'S', sku: '139696-1' },
      { label: '', sku: 'ONE' },
    ]);
  });

  it('uses a shared SKU prefix as the style number', () => {
    expect(productCodeFrom([{ label: 'S', sku: '139696-1277719' }, { label: 'M', sku: '139696-1277720' }])).toBe('139696');
  });

  it('falls back to the store product id', () => {
    expect(productCodeFrom([{ label: 'S', sku: '52114915' }, { label: 'M', sku: '52114913' }], 'gid://shopify/Product/374624945')).toBe('374624945');
    expect(productCodeFrom([], null)).toBeUndefined();
  });

  it('carries codes onto search results', () => {
    const p = toOnlineProduct({ ...hoodie, variants: { nodes: [{ sku: 'KH-1-S', title: 'S' }, { sku: 'KH-1-M', title: 'M' }] } }, kith);
    expect(p?.productCode).toBe('KH-1');
    expect(p?.variants).toHaveLength(2);
  });
});
