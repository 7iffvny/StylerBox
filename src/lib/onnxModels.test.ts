import { beforeEach, expect, it, vi } from 'vitest';
import type { ModelReply, ModelRequest } from './onnxWorker';

/** Stands in for the worker, answering the way each test says. */
class FakeWorker {
  static started: FakeWorker[] = [];
  static answer: (ask: ModelRequest) => ModelReply[] = () => [];
  onmessage?: (e: { data: ModelReply }) => void;
  onerror?: () => void;
  asked: ModelRequest[] = [];
  constructor() {
    FakeWorker.started.push(this);
  }
  postMessage(ask: ModelRequest) {
    this.asked.push(ask);
    for (const data of FakeWorker.answer(ask)) queueMicrotask(() => this.onmessage?.({ data }));
  }
  terminate() {}
}

let models: typeof import('./onnxModels');
beforeEach(async () => {
  FakeWorker.started = [];
  vi.stubGlobal('Worker', FakeWorker);
  vi.resetModules();
  models = await import('./onnxModels');
});

it('runs models in a worker, loading each once and telling how far along it is', async () => {
  FakeWorker.answer = (ask) =>
    ask.type === 'load'
      ? [{ id: ask.id, type: 'progress', share: 0.5 }, { id: ask.id, type: 'done' }]
      : [{ id: ask.id, type: 'done', output: { data: ask.input, dims: ask.dims } }];
  const progress = vi.fn();
  await models.loadModel('a.onnx', progress);
  const [one, two] = await Promise.all([
    models.runModel('a.onnx', new Float32Array([1]), [1]),
    models.runModel('a.onnx', new Float32Array([2]), [1]),
  ]);
  expect([one.data[0], two.data[0]]).toEqual([1, 2]);
  expect(progress).toHaveBeenCalledWith(0.5);
  expect(FakeWorker.started).toHaveLength(1);
  expect(FakeWorker.started[0].asked.map((a) => a.type)).toEqual(['load', 'run', 'run']);
});

it('tries again after a model fails to load or the worker stops', async () => {
  FakeWorker.answer = (ask) => [{ id: ask.id, type: 'failed', message: 'Could not load a.onnx.' }];
  await expect(models.loadModel('a.onnx')).rejects.toThrow('Could not load a.onnx.');
  FakeWorker.answer = () => [];
  const stuck = models.loadModel('a.onnx');
  FakeWorker.started[0].onerror?.();
  await expect(stuck).rejects.toThrow(/Try again/);
  FakeWorker.answer = (ask) => [{ id: ask.id, type: 'done' }];
  await expect(models.loadModel('a.onnx')).resolves.toBeUndefined();
  expect(FakeWorker.started).toHaveLength(2);
});
