// Loads the free, open-source models the app runs on the device with onnxruntime-web (MIT).
// The app serves the runtime as a hashed build asset and each model from ./bg/ (put there by
// scripts/copy-bg-assets.mjs), so no photo ever leaves the device, and it works offline once the
// service worker has kept the files.
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';

export type OrtModule = typeof import('onnxruntime-web/wasm');
export type Session = Awaited<ReturnType<OrtModule['InferenceSession']['create']>>;
export interface LoadedModel {
  ort: OrtModule;
  session: Session;
}

const sessions = new Map<string, Promise<LoadedModel>>();

function absolute(url: string): string {
  return new URL(url, window.location.href).href;
}

let ortPromise: Promise<OrtModule> | null = null;
function loadRuntime(): Promise<OrtModule> {
  if (!ortPromise) {
    ortPromise = import('onnxruntime-web/wasm').then((ort) => {
      ort.env.wasm.wasmPaths = { wasm: absolute(ortWasmUrl) };
      // GitHub Pages can't turn on the headers threads need, so run on one thread.
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      return ort;
    });
    ortPromise.catch(() => {
      ortPromise = null;
    });
  }
  return ortPromise;
}

/** Reads a response's body, telling how far along it is (0 to 1) when the size is known. */
async function readWithProgress(res: Response, onProgress?: (share: number) => void): Promise<Uint8Array> {
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total || !onProgress) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const out = new Uint8Array(total);
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (got + value.length > total) {
      // The size was wrong (a compressed reply): fall back to collecting the pieces.
      const rest: Uint8Array[] = [out.slice(0, got), value];
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        rest.push(next.value);
      }
      const all = new Uint8Array(rest.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of rest) {
        all.set(p, at);
        at += p.length;
      }
      onProgress(1);
      return all;
    }
    out.set(value, got);
    got += value.length;
    onProgress(got / total);
  }
  return got === total ? out : out.slice(0, got);
}

/** Loads one model from ./bg/ once, on first use. A failed load is tried again next time. */
export function loadModel(file: string, onProgress?: (share: number) => void): Promise<LoadedModel> {
  let promise = sessions.get(file);
  if (!promise) {
    promise = (async () => {
      const ort = await loadRuntime();
      const res = await fetch(absolute(`${import.meta.env.BASE_URL}bg/${file}`));
      if (!res.ok) throw new Error(`Could not load ${file}.`);
      const model = await readWithProgress(res, onProgress);
      const session = await ort.InferenceSession.create(model, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });
      return { ort, session };
    })();
    promise.catch(() => sessions.delete(file));
    sessions.set(file, promise);
  }
  return promise;
}
