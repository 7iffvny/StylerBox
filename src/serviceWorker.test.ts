import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

// Runs public/sw.js against stand-ins for the service worker's world.
function loadWorker(fetchImpl: (input: unknown, init?: RequestInit) => Promise<Response>) {
  const listeners: Record<string, (event: unknown) => void> = {};
  const store = new Map<string, Response>();
  const cache = {
    put: vi.fn(async (req: { url?: string } | string, res: Response) => {
      store.set(typeof req === 'string' ? req : (req.url ?? ''), res);
    }),
    match: vi.fn(async (req: { url?: string } | string) => store.get(typeof req === 'string' ? req : (req.url ?? ''))),
    addAll: vi.fn(async () => {}),
    keys: async () => [...store.keys()].map((url) => ({ url })),
    delete: async (req: { url: string }) => store.delete(req.url),
  };
  const self = {
    location: { origin: 'https://7iffvny.github.io' },
    addEventListener: (type: string, fn: (event: unknown) => void) => (listeners[type] = fn),
    skipWaiting: () => {},
    clients: { claim: () => {} },
  };
  const caches = { open: async () => cache, keys: async () => [], delete: async () => true };
  const fetchMock = vi.fn(fetchImpl);
  new Function('self', 'caches', 'fetch', readFileSync('public/sw.js', 'utf8'))(self, caches, fetchMock);
  return { listeners, fetchMock, store };
}

describe('service worker', () => {
  it('checks with the server for the page, so a page kept from before a deploy never loads', async () => {
    const { listeners, fetchMock } = loadWorker(async () => new Response('<html>fresh</html>'));
    let responded: Promise<Response> | undefined;
    listeners.fetch({
      request: { method: 'GET', mode: 'navigate', url: 'https://7iffvny.github.io/StylerBox/' },
      respondWith: (p: Promise<Response>) => (responded = p),
    });
    expect(await (await responded!).text()).toBe('<html>fresh</html>');
    expect(fetchMock).toHaveBeenCalledWith('https://7iffvny.github.io/StylerBox/', {
      cache: 'no-cache',
      credentials: 'same-origin',
    });
  });

  it("doesn't keep the app's page as a script when a missing file is answered with it", async () => {
    // Some hosts send the page with a 200 for a file that isn't there (yet).
    let serverHasFile = false;
    const { listeners, fetchMock } = loadWorker(async () =>
      serverHasFile
        ? new Response('export const pdf = 1;', { headers: { 'content-type': 'text/javascript' } })
        : new Response('<html>app</html>', { headers: { 'content-type': 'text/html' } })
    );
    const get = async () => {
      let responded: Promise<Response> | undefined;
      listeners.fetch({
        request: { method: 'GET', mode: 'cors', url: 'https://7iffvny.github.io/StylerBox/assets/pdf-abc.js' },
        respondWith: (p: Promise<Response>) => (responded = p),
      });
      return (await responded!).text();
    };
    expect(await get()).toBe('<html>app</html>');
    serverHasFile = true;
    // The file is back: it's fetched again, not served from a kept copy of the page.
    expect(await get()).toBe('export const pdf = 1;');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // And now the real file is kept.
    expect(await get()).toBe('export const pdf = 1;');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('drops the last build\'s files once the new ones arrive, and keeps everything else', async () => {
    const { listeners, store } = loadWorker(async (req) => new Response(String((req as { url: string }).url)));
    const at = (path: string) => `https://7iffvny.github.io/StylerBox/${path}`;
    const get = async (path: string) => {
      let responded: Promise<Response> | undefined;
      listeners.fetch({ request: { method: 'GET', mode: 'cors', url: at(path) }, respondWith: (p: Promise<Response>) => (responded = p) });
      await responded;
      await new Promise((r) => setTimeout(r, 5));
    };
    const first = ['assets/index-AAAAAAAA.js', 'assets/index-AAAAAAAA.css', 'assets/pdf.worker.min-AAAA-AA_.mjs', 'bg/u2netp.onnx'];
    for (const path of first) await get(path);
    expect([...store.keys()]).toEqual(first.map(at));
    await get('assets/index-BBBBBBBB.js');
    expect([...store.keys()]).toEqual([...first.slice(1), 'assets/index-BBBBBBBB.js'].map(at));
  });

  it('clears what earlier updates already left behind when it takes over', async () => {
    const { listeners, store } = loadWorker(async () => new Response(''));
    const at = (path: string) => `https://7iffvny.github.io/StylerBox/${path}`;
    for (const path of ['assets/index-AAAAAAAA.js', 'bg/u2netp.onnx', 'assets/index-BBBBBBBB.js', 'assets/index-CCCCCCCC.js']) {
      store.set(at(path), new Response(''));
    }
    let done: Promise<unknown> | undefined;
    listeners.activate({ waitUntil: (p: Promise<unknown>) => (done = p) });
    await done;
    expect([...store.keys()]).toEqual(['bg/u2netp.onnx', 'assets/index-CCCCCCCC.js'].map(at));
  });
});
