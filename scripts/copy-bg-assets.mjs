// Puts the free, open-source background remover's model (U²-Net small, Apache-2.0) into
// public/bg so the app serves it itself. It is downloaded once from the rembg project's GitHub
// release, checked against its checksum, and kept in node_modules/.cache so later builds skip
// the download. (The runtime, onnxruntime-web, is bundled by Vite from node_modules.)
// Runs before `npm run dev` and `npm run build`. No photo ever leaves the device.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'bg');
mkdirSync(out, { recursive: true });

const MODEL = {
  name: 'u2netp.onnx',
  url: 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx',
  sha256: '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8',
};

const cacheDir = join(root, 'node_modules', '.cache', 'stylerbox-bg');
const cached = join(cacheDir, MODEL.name);
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

if (!existsSync(cached) || sha(cached) !== MODEL.sha256) {
  mkdirSync(cacheDir, { recursive: true });
  console.log(`Downloading the background remover model (${MODEL.name})…`);
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(MODEL.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      writeFileSync(cached, Buffer.from(await res.arrayBuffer()));
      lastError = undefined;
      break;
    } catch (err) {
      lastError = err;
    }
  }
  if (lastError) throw new Error(`Could not download ${MODEL.url}: ${lastError}`);
  if (sha(cached) !== MODEL.sha256) throw new Error(`${MODEL.name} did not match its checksum.`);
}
copyFileSync(cached, join(out, MODEL.name));
console.log(`Copied the background remover into ${out} (${(statSync(cached).size / 1e6).toFixed(1)} MB model)`);
