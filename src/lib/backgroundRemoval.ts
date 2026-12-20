// Removes the background from a clothing photo on the device, so the closet looks like a
// store page. Uses a free, open-source cut-out model (U²-Net, Apache-2.0) run by
// onnxruntime-web (MIT). The app serves both itself: the runtime as a hashed build asset and
// the model from ./bg/ (put there by scripts/copy-bg-assets.mjs), so no photo ever leaves the
// device, and it works offline once the service worker has kept the files.
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';

import type { VisualFingerprint } from '../types';
import { PHOTO_MAX, dataUrlToProcessedImages, loadImageElement } from './vision';

/** The model's square input size. */
const MODEL_SIZE = 320;
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

/** Longest side of the cleaned photo, matching the rest of the app. */
const IMAGE_MAX = PHOTO_MAX;

type OrtModule = typeof import('onnxruntime-web/wasm');
type Session = Awaited<ReturnType<OrtModule['InferenceSession']['create']>>;

let sessionPromise: Promise<{ ort: OrtModule; session: Session }> | null = null;

/** Named by model so a new model never mixes with an old cached one. */
const MODEL_FILE = 'u2netp.onnx';

function absolute(url: string): string {
  return new URL(url, window.location.href).href;
}

/** Loads the runtime and model once, on first use. */
function loadSession(): Promise<{ ort: OrtModule; session: Session }> {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const ort = await import('onnxruntime-web/wasm');
      ort.env.wasm.wasmPaths = { wasm: absolute(ortWasmUrl) };
      // GitHub Pages can't turn on the headers threads need, so run on one thread.
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      const res = await fetch(absolute(`${import.meta.env.BASE_URL}bg/${MODEL_FILE}`));
      if (!res.ok) throw new Error('Could not load the background remover.');
      const model = new Uint8Array(await res.arrayBuffer());
      const session = await ort.InferenceSession.create(model, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });
      return { ort, session };
    })().catch((err) => {
      sessionPromise = null;
      throw err;
    });
  }
  return sessionPromise;
}

/** Turns RGBA pixels at the model's size into the normalised CHW tensor data it expects. */
export function toModelInput(rgba: Uint8ClampedArray, size = MODEL_SIZE): Float32Array {
  const area = size * size;
  const out = new Float32Array(3 * area);
  let max = 1;
  for (let i = 0; i < area; i++) {
    max = Math.max(max, rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
  }
  for (let i = 0; i < area; i++) {
    for (let c = 0; c < 3; c++) {
      out[c * area + i] = (rgba[i * 4 + c] / max - MEAN[c]) / STD[c];
    }
  }
  return out;
}

/** Stretches the model's raw mask to 0..255 alpha, firming up the soft edges a little. */
export function maskToAlpha(mask: ArrayLike<number>): Uint8ClampedArray {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < mask.length; i++) {
    lo = Math.min(lo, mask[i]);
    hi = Math.max(hi, mask[i]);
  }
  const range = hi - lo || 1;
  const out = new Uint8ClampedArray(mask.length);
  for (let i = 0; i < mask.length; i++) {
    const v = (mask[i] - lo) / range;
    // Below 0.1 is background, above 0.9 is solid; blend in between.
    const firm = Math.min(1, Math.max(0, (v - 0.1) / 0.8));
    out[i] = Math.round(firm * 255);
  }
  return out;
}

/** The box around the parts of the alpha mask that are kept, or null when nothing is. */
export function alphaBounds(
  alpha: ArrayLike<number>,
  width: number,
  height: number,
  threshold = 128
): { x: number; y: number; w: number; h: number } | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (alpha[y * width + x] >= threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser cannot edit photos.');
  return ctx;
}

/** True once the model has been loaded in this visit, so the next cut-out is quick. */
export function isBackgroundRemoverReady(): boolean {
  return sessionPromise !== null;
}

/**
 * Cuts the piece out of the photo and puts it, centred, on a clean white square
 * background. Returns a JPEG data URL like the app's other photos.
 */
export async function removeBackground(
  img: HTMLImageElement,
  options: { background?: string } = {}
): Promise<string> {
  const { ort, session } = await loadSession();
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) throw new Error('That photo is empty.');

  // Work at the app's photo size so big camera photos stay quick.
  const scale = Math.min(1, IMAGE_MAX / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  const work = canvas(w, h);
  const workCtx = ctx2d(work);
  workCtx.drawImage(img, 0, 0, w, h);

  // Run the model on a square copy.
  const small = canvas(MODEL_SIZE, MODEL_SIZE);
  const smallCtx = ctx2d(small);
  smallCtx.drawImage(work, 0, 0, MODEL_SIZE, MODEL_SIZE);
  const input = toModelInput(smallCtx.getImageData(0, 0, MODEL_SIZE, MODEL_SIZE).data);
  const tensor = new ort.Tensor('float32', input, [1, 3, MODEL_SIZE, MODEL_SIZE]);
  const results = await session.run({ [session.inputNames[0]]: tensor });
  const output = results[session.outputNames[0]];
  const alpha = maskToAlpha(output.data as Float32Array);

  // Scale the mask up to the photo and use it as the photo's transparency.
  const maskSmall = canvas(MODEL_SIZE, MODEL_SIZE);
  const maskSmallCtx = ctx2d(maskSmall);
  const maskPixels = maskSmallCtx.createImageData(MODEL_SIZE, MODEL_SIZE);
  for (let i = 0; i < alpha.length; i++) {
    maskPixels.data[i * 4 + 3] = alpha[i];
  }
  maskSmallCtx.putImageData(maskPixels, 0, 0);
  const mask = canvas(w, h);
  const maskCtx = ctx2d(mask);
  maskCtx.imageSmoothingQuality = 'high';
  maskCtx.drawImage(maskSmall, 0, 0, w, h);
  const bigAlpha = maskCtx.getImageData(0, 0, w, h).data;

  const photo = workCtx.getImageData(0, 0, w, h);
  const keep = new Uint8ClampedArray(w * h);
  for (let i = 0; i < w * h; i++) {
    keep[i] = bigAlpha[i * 4 + 3];
    photo.data[i * 4 + 3] = keep[i];
  }
  workCtx.putImageData(photo, 0, 0);

  const box = alphaBounds(keep, w, h);
  if (!box || box.w * box.h < w * h * 0.01) {
    throw new Error("Couldn't find the piece in this photo. Try one with the item filling more of the frame.");
  }

  // Centre the piece on a white square with some breathing room, so square previews and
  // closet tiles show all of it.
  const side = Math.round(Math.max(box.w, box.h) * 1.16);
  const fit = Math.min(1, IMAGE_MAX / side);
  const outSide = Math.max(1, Math.round(side * fit));
  const out = canvas(outSide, outSide);
  const outCtx = ctx2d(out);
  outCtx.fillStyle = options.background ?? '#FFFFFF';
  outCtx.fillRect(0, 0, outSide, outSide);
  outCtx.imageSmoothingQuality = 'high';
  const dw = box.w * fit;
  const dh = box.h * fit;
  outCtx.drawImage(work, box.x, box.y, box.w, box.h, (outSide - dw) / 2, (outSide - dh) / 2, dw, dh);
  return out.toDataURL('image/jpeg', 0.86);
}


/**
 * Cleans a stored photo and makes the app's usual photo, thumbnail and fingerprint from it.
 * The fingerprint then reads the piece's own colours, not the floor or bed behind it.
 */
export async function cleanPhoto(dataUrl: string): Promise<{
  imageDataUrl: string;
  thumbnailDataUrl: string;
  fingerprint: VisualFingerprint;
}> {
  const img = await loadImageElement(dataUrl);
  const cleaned = await removeBackground(img);
  return dataUrlToProcessedImages(cleaned);
}

const AUTO_CLEAN_KEY = 'stylerbox_auto_clean_photos';

/** Whether new photos get their background removed as they're added. Off unless turned on. */
export function loadAutoClean(): boolean {
  try {
    return localStorage.getItem(AUTO_CLEAN_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveAutoClean(on: boolean): void {
  try {
    localStorage.setItem(AUTO_CLEAN_KEY, on ? '1' : '0');
  } catch {
    // Private mode: the choice just isn't remembered.
  }
}
