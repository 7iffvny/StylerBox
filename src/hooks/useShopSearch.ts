import { useEffect, useRef, useState } from 'react';
import type { OnlineProductResult } from '../types';
import {
  BROWSE_STORE_NAMES,
  MIN_QUERY_LENGTH,
  planSearch,
  relaxedQuery,
  SHOP_SEARCH_DEBOUNCE_MS,
  SHOP_STORES,
  searchStores,
} from '../lib/shopSearch';
import type { MultiStoreResult, ShopStore } from '../lib/shopSearch';

export interface ShopSearchState {
  products: OnlineProductResult[];
  loading: boolean;
  error: string | null;
  failedStores: string[];
  /** True once the current query has had an answer, so "No results" never flashes mid-typing. */
  hasSearched: boolean;
  /** 'search' when there's a query, 'browse' for the popular shelf. */
  mode: 'search' | 'browse';
  /** The exact words found nothing, so these are close matches (any of the words). */
  relaxed: boolean;
  /** A brand named in the query that can't be searched in-app, e.g. "Uniqlo". */
  otherBrand: string | null;
  /** The words searched once a brand name was taken out, e.g. "airism tee". */
  searchedFor: string;
  /** A store named in the query, e.g. "kith hoodie" searches Kith. */
  plannedStore: string | null;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

const EMPTY: MultiStoreResult = { products: [], failedStores: [] };

/**
 * Search-as-you-type over brand stores, following TV Box's Search page:
 * debounce the query, number each request and ignore any answer that isn't the latest,
 * and abort in-flight requests the moment the query changes.
 * With no query it shows a "popular right now" shelf (TV Box shows "Trending this week").
 */
export function useShopSearch(query: string, storeName: string | null): ShopSearchState {
  const trimmedQuery = query.trim();
  const searching = trimmedQuery.length >= MIN_QUERY_LENGTH;
  const effectiveQuery = searching ? trimmedQuery.toLowerCase() : '';
  /** Identifies what the visible results are for, so a new query or store never shows stale counts. */
  const key = `${storeName ?? ''}|${effectiveQuery}`;
  const [state, setState] = useState<ShopSearchState & { key: string | null }>({
    key: null,
    products: [],
    loading: false,
    error: null,
    failedStores: [],
    hasSearched: false,
    mode: 'browse',
    relaxed: false,
    otherBrand: null,
    searchedFor: '',
    plannedStore: null,
  });
  const requestId = useRef(0);

  useEffect(() => {
    const chosen = storeName ? SHOP_STORES.find((s) => s.name === storeName) : undefined;
    const plan = searching ? planSearch(effectiveQuery) : { query: '' };
    const target = chosen ?? plan.store;
    const stores: ShopStore[] = target
      ? [target]
      : searching
        ? SHOP_STORES
        : SHOP_STORES.filter((s) => BROWSE_STORE_NAMES.includes(s.name));
    const mode = searching ? 'search' : 'browse';
    const perStore = target ? 24 : searching ? 6 : 4;

    const id = ++requestId.current;
    const controller = new AbortController();
    // Browsing loads straight away; typing waits for a pause.
    const delay = searching ? SHOP_SEARCH_DEBOUNCE_MS : 0;
    const timer = setTimeout(async () => {
      setState((prev) => ({ ...prev, loading: true, error: null }));
      const base = {
        key,
        mode,
        otherBrand: plan.otherBrand ?? null,
        searchedFor: plan.query,
        plannedStore: !chosen && plan.store ? plan.store.name : null,
      } as const;
      try {
        // "uniqlo" on its own leaves nothing to look for elsewhere.
        const nothingLeft = searching && !plan.query;
        let result = nothingLeft
          ? EMPTY
          : await searchStores(stores, plan.query, {
              sort: searching ? 'RELEVANCE' : 'BEST_SELLING',
              perStore,
              signal: controller.signal,
            });
        let relaxed = false;
        const looser = searching ? relaxedQuery(plan.query) : null;
        if (result.products.length === 0 && looser) {
          result = await searchStores(stores, looser, {
            perStore,
            signal: controller.signal,
            rankQuery: plan.query,
            dropMisses: true,
          });
          relaxed = result.products.length > 0;
        }
        if (id !== requestId.current) return;
        setState({
          ...base,
          products: result.products,
          failedStores: result.failedStores,
          loading: false,
          error: null,
          hasSearched: true,
          relaxed,
        });
      } catch (err) {
        if (id !== requestId.current || controller.signal.aborted) return;
        setState({
          ...base,
          products: [],
          failedStores: [],
          loading: false,
          error: errorMessage(err, 'Search failed.'),
          hasSearched: true,
          relaxed: false,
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
    relaxed: fresh && state.relaxed,
    otherBrand: fresh ? state.otherBrand : null,
    searchedFor: fresh ? state.searchedFor : '',
    plannedStore: fresh ? state.plannedStore : null,
  };
}
