// Loads and runs the free, open-source models the app runs on the device with onnxruntime-web
// (MIT). The work happens in onnxWorker.ts, so the screen keeps answering while a photo is read.
// The app serves the runtime as a hashed build asset and each model from ./bg/ (put there by
// scripts/copy-bg-assets.mjs), so no photo ever leaves the device, and it works offline once the
// service worker has kept the files.
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import type { ModelOutput, ModelReply, ModelRequest } from './onnxWorker';

interface Waiting {
  resolve: (output?: ModelOutput) => void;
  reject: (err: Error) => void;
  onProgress?: (share: number) => void;
}

type Ask = ModelRequest extends infer R ? (R extends ModelRequest ? Omit<R, 'id'> : never) : never;

let worker: Worker | null = null;
let nextId = 0;
const waiting = new Map<number, Waiting>();
const models = new Map<string, Promise<void>>();

const absolute = (url: string) => new URL(url, window.location.href).href;
const modelUrl = (file: string) => absolute(`${import.meta.env.BASE_URL}bg/${file}`);

/** Gives up on everything asked so far; the next ask starts a new worker. */
function workerFailed(): void {
  worker?.terminate();
  worker = null;
  models.clear();
  const left = [...waiting.values()];
  waiting.clear();
  for (const w of left) w.reject(new Error('Reading photos on this device stopped. Try again.'));
}

function startWorker(): Worker {
  const w = new Worker(new URL('./onnxWorker.ts', import.meta.url), { type: 'module' });
  w.onmessage = ({ data }: MessageEvent<ModelReply>) => {
    const asked = waiting.get(data.id);
    if (!asked) return;
    if (data.type === 'progress') {
      asked.onProgress?.(data.share);
      return;
    }
    waiting.delete(data.id);
    if (data.type === 'done') asked.resolve(data.output);
    else asked.reject(new Error(data.message));
  };
  w.onerror = workerFailed;
  return w;
}

function ask(request: Ask, transfer: Transferable[] = [], onProgress?: Waiting['onProgress']): Promise<ModelOutput | undefined> {
  return new Promise((resolve, reject) => {
    worker ??= startWorker();
    const id = ++nextId;
    waiting.set(id, { resolve, reject, onProgress });
    worker.postMessage({ ...request, id }, transfer);
  });
}

/** Loads one model from ./bg/ once, on first use. A failed load is tried again next time. */
export function loadModel(file: string, onProgress?: (share: number) => void): Promise<void> {
  let promise = models.get(file);
  if (!promise) {
    promise = ask({ type: 'load', model: modelUrl(file), wasm: absolute(ortWasmUrl) }, [], onProgress).then(() => undefined);
    models.set(file, promise);
    promise.catch(() => models.delete(file));
  }
  return promise;
}

/** Puts one picture's numbers through a model, loading it first when needed. `input` is handed over, so don't use it after. */
export async function runModel(file: string, input: Float32Array, dims: number[]): Promise<ModelOutput> {
  await loadModel(file);
  const output = await ask({ type: 'run', model: modelUrl(file), input, dims }, [input.buffer]);
  if (!output) throw new Error(`${file} gave no answer.`);
  return output;
}
