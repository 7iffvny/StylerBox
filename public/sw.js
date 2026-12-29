// Offline service worker for StylerBox (inspired by TV Box's caching split):
//  - App shell navigations: network-first so fresh deploys always appear while online,
//    falling back to the cached shell when offline.
//  - Hashed Vite build assets (./assets/*): cache-first (content never changes per hash).
//  - Same-origin static icons/manifest: stale-while-revalidate.
//  - Cross-origin calls (Gemini, OpenAI, Supabase, Open-Meteo, store links): never intercepted.

const CACHE_VERSION = 'v3';
const SHELL_CACHE = `stylerbox-shell-${CACHE_VERSION}`;
const ASSET_CACHE = `stylerbox-assets-${CACHE_VERSION}`;
const CURRENT_CACHES = [SHELL_CACHE, ASSET_CACHE];

const SHELL_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS))
      .then(() => self.skipWaiting())
      .catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !CURRENT_CACHES.includes(key))
            .map((key) => caches.delete(key))
        )
      )
      .then(dropOldBuildFiles)
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Network-first for HTML navigations so fresh deploys show up right away
  if (request.mode === 'navigate') {
    event.respondWith(networkFirstWithShellFallback(request));
    return;
  }

  // Cache-first for Vite's content-hashed JS/CSS bundles
  if (url.pathname.includes('/assets/')) {
    event.respondWith(cacheFirst(request, ASSET_CACHE));
    return;
  }

  // Cache-first for the background remover's model: it is big, and its file name changes
  // whenever the model does, so a kept copy is never out of date.
  if (url.pathname.includes('/bg/')) {
    event.respondWith(cacheFirst(request, ASSET_CACHE));
    return;
  }

  // Stale-while-revalidate for icons and manifest
  event.respondWith(staleWhileRevalidate(request, SHELL_CACHE));
});

// The page tells what it loaded before this worker was running (see src/lib/offlineFiles.ts).
self.addEventListener('message', (event) => {
  const { type, urls } = event.data || {};
  if (type !== 'keep-files' || !Array.isArray(urls)) return;
  event.waitUntil(Promise.all(urls.map((url) => cacheFirst(new Request(url), ASSET_CACHE).catch(() => {}))));
});

/** How long to wait for a fresh page before opening the kept one: a weak signal can hang for minutes. */
const PAGE_WAIT_MS = 4000;

async function networkFirstWithShellFallback(request) {
  const cache = await caches.open(SHELL_CACHE);
  const kept = (await cache.match(request)) || (await cache.match('./index.html'));
  try {
    // Ask the server every time. GitHub Pages lets the browser keep the page for 10 minutes,
    // and a kept page from before a deploy points at scripts the deploy removed, so the app
    // opened blank. (A navigation request can't be re-sent with options, so fetch its URL.)
    const fresh = fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' });
    fresh.catch(() => {});
    const response = await (kept
      ? Promise.race([fresh, new Promise((resolve) => setTimeout(resolve, PAGE_WAIT_MS))])
      : fresh);
    // Too slow: the kept page opens, and stays the kept one, since its scripts are kept with it.
    if (!response) return kept;
    if (response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    return kept || Response.error();
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached && !isPageInstead(cached)) return cached;
  const response = await fetch(request);
  if (response.ok && !isPageInstead(response)) {
    const copy = response.clone();
    cache.put(request, copy).then(() => (nameWithoutHash(request.url) ? dropOldBuildFiles() : undefined));
  }
  return response;
}

/** "assets/index-Ab12Cd34.js" -> "index.js". Undefined for anything else, like the models in /bg/. */
function nameWithoutHash(url) {
  const match = /\/assets\/(.+)-[\w-]{8}(\.\w+)$/.exec(new URL(url, self.location.origin).pathname);
  return match ? match[1] + match[2] : undefined;
}

/**
 * Every deploy renames the files it changed, so their old copies are never asked for again and
 * would pile up on the device for good. Keeps the newest of each (a cache lists the oldest first).
 */
async function dropOldBuildFiles() {
  const cache = await caches.open(ASSET_CACHE);
  const newest = new Map();
  for (const request of await cache.keys()) {
    const name = nameWithoutHash(request.url);
    if (!name) continue;
    if (newest.has(name)) await cache.delete(newest.get(name));
    newest.set(name, request);
  }
}

/**
 * A host that answers a missing file with the app's page and a 200 (instead of a 404) would
 * have that page kept as the script for good, and the feature that loads it would stay broken
 * even after the file came back. Scripts, styles and models are never HTML.
 */
function isPageInstead(response) {
  return (response.headers.get('content-type') || '').includes('text/html');
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const networkFetch = fetch(request)
    .then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);
  if (cached) return cached;
  return (await networkFetch) || fetch(request);
}
