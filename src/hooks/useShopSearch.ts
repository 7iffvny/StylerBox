import { useEffect, useRef, useState } from 'react';
import type { OnlineProductResult } from '../types';
import {
  BROWSE_STORE_NAMES,
  MIN_QUERY_LENGTH,
  SHOP_SEARCH_DEBOUNCE_MS,
  SHOP_STORES,
  searchStores,
} from '../lib/shopSearch';
import type { ShopStore } from '../lib/shopSearch';

export interface ShopSearchState {
  products: OnlineProductResult[];
  loading: boolean;
  error: string | null;
  failedStores: string[];
  /** True once the current query has had an answer, so "No results" never flashes mid-typing. */
  hasSearched: boolean;
  /** 'search' when there's a query, 'browse' for the popular shelf. */
  mode: 'search' | 'browse';
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

/**
 * Search-as-you-type over brand stores, following TV Box's Search page:
 * debounce the query, number each request and ignore any answer that isn't the latest,
 * and abort in-flight requests the moment the query changes.
 * With no query it shows a "popular right now" shelf (TV Box shows "Trending this week").
 */
export function useShopSearch(query: string, storeName: string | null): ShopSearchState {
  const trimmedQuery = query.trim();
  const searching = trimmedQuery.length >= MIN_QUERY_LENGTH;
  /** Identifies what the visible results are for, so a new query or store never shows stale counts. */
  const effectiveQuery = searching ? trimmedQuery.toLowerCase() : '';
  const key = `${storeName ?? ''}|${effectiveQuery}`;
  const [state, setState] = useState<ShopSearchState & { key: string | null }>({
    key: null,
    products: [],
    loading: false,
    error: null,
    failedStores: [],
    hasSearched: false,
    mode: 'browse',
  });
  const requestId = useRef(0);

  useEffect(() => {
    const store = storeName ? SHOP_STORES.find((s) => s.name === storeName) : undefined;
    const stores: ShopStore[] = store
      ? [store]
      : searching
        ? SHOP_STORES
        : SHOP_STORES.filter((s) => BROWSE_STORE_NAMES.includes(s.name));
    const mode = searching ? 'search' : 'browse';

    const id = ++requestId.current;
    const controller = new AbortController();
    // Browsing loads straight away; typing waits for a pause.
    const delay = searching ? SHOP_SEARCH_DEBOUNCE_MS : 0;
    const timer = setTimeout(async () => {
      setState((prev) => ({ ...prev, loading: true, error: null }));
      try {
        const result = await searchStores(stores, effectiveQuery, {
          sort: searching ? 'RELEVANCE' : 'BEST_SELLING',
          perStore: store ? 24 : searching ? 6 : 4,
          signal: controller.signal,
        });
        if (id !== requestId.current) return;
        setState({
          key,
          products: result.products,
          failedStores: result.failedStores,
          loading: false,
          error: null,
          hasSearched: true,
          mode,
        });
      } catch (err) {
        if (id !== requestId.current || controller.signal.aborted) return;
        setState({
          key,
          products: [],
          failedStores: [],
          loading: false,
          error: errorMessage(err, 'Search failed.'),
          hasSearched: true,
          mode,
        });
      }
    }, delay);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, searching, effectiveQuery, storeName]);

  const fresh = state.key === key;
  return {
    products: state.products,
    failedStores: fresh ? state.failedStores : [],
    error: fresh ? state.error : null,
    loading: state.loading || !fresh,
    hasSearched: fresh && state.hasSearched,
    mode: searching ? 'search' : 'browse',
  };
}
