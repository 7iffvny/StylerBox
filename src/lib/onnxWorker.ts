// Runs the on-device models away from the screen. One photo takes an iPhone a second or two, and
// on the page itself that froze every tap until it was done. Talked to only by onnxModels.ts.
import * as ort from 'onnxruntime-web/wasm';

/** What onnxModels.ts sends: `load` fetches a model, `run` puts numbers through it. */
export type ModelRequest =
  | { id: number; type: 'load'; model: string; wasm: string }
  | { id: number; type: 'run'; model: string; input: Float32Array; dims: number[] };

/** One `done` or `failed` for each request, after any number of `progress` while a model downloads. */
export type ModelReply =
  | { id: number; type: 'progress'; share: number }
  | { id: number; type: 'done'; output?: ModelOutput }
  | { id: number; type: 'failed'; message: string };

export interface ModelOutput {
  data: Float32Array;
  dims: readonly number[];
}

const sessions = new Map<string, Promise<ort.InferenceSession>>();

/** Reads a response's body, telling how far along it is (0 to 1) when the size is known. */
async function readWithProgress(res: Response, onProgress: (share: number) => void): Promise<Uint8Array> {
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total) return new Uint8Array(await res.arrayBuffer());
  const parts: Uint8Array[] = [];
  let got = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    // A compressed reply can hold more than the size it gave.
    onProgress(Math.min(1, got / total));
  }
  const all = new Uint8Array(got);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}

async function load(model: string, wasm: string, onProgress: (share: number) => void): Promise<ort.InferenceSession> {
  ort.env.wasm.wasmPaths = { wasm };
  // GitHub Pages can't turn on the headers threads need, so run on one thread.
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  const res = await fetch(model);
  if (!res.ok) throw new Error(`Could not load ${model.split('/').pop()}.`);
  return ort.InferenceSession.create(await readWithProgress(res, onProgress), {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
}

const reply = (message: ModelReply, transfer: Transferable[] = []) => self.postMessage(message, { transfer });

self.onmessage = async (e: MessageEvent<ModelRequest>) => {
  const ask = e.data;
  try {
    if (ask.type === 'load') {
      const session = load(ask.model, ask.wasm, (share) => reply({ id: ask.id, type: 'progress', share }));
      sessions.set(ask.model, session);
      await session;
      reply({ id: ask.id, type: 'done' });
      return;
    }
    const session = await sessions.get(ask.model);
    if (!session) throw new Error('That model is not loaded.');
    const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', ask.input, ask.dims) });
    const { data, dims } = out[session.outputNames[0]];
    const copy = (data as Float32Array).slice();
    reply({ id: ask.id, type: 'done', output: { data: copy, dims } }, [copy.buffer]);
  } catch (err) {
    reply({ id: ask.id, type: 'failed', message: err instanceof Error ? err.message : String(err) });
  }
};
