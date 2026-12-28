// Puts the free, open-source models the app runs on the device into public/bg, so the app
// serves them itself:
//  - the background remover (U²-Net small, Apache-2.0, from the rembg project's GitHub release),
//  - Marqo FashionCLIP's image half (Apache-2.0), which tells how alike two clothing photos look,
//  - SegFormer B2 "clothes" (from mattmdjaga/segformer_b2_clothes, converted by Xenova), which
//    finds the top, bottoms, shoes and accessories in an outfit photo. NVIDIA's SegFormer licence:
//    not for commercial use.
// Each is downloaded once from a pinned release or revision, checked against its checksum, and
// kept in node_modules/.cache so later builds skip the download. (The runtime, onnxruntime-web,
// is bundled by Vite from node_modules.) Runs before `npm run dev` and `npm run build`.
// No photo ever leaves the device.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'bg');
mkdirSync(out, { recursive: true });

// File names change whenever a model does: /bg/ is cache-first in the service worker.
const MODELS = [
  {
    name: 'u2netp.onnx',
    label: 'background remover',
    url: 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx',
    sha256: '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8',
  },
  {
    name: 'fashion-clip-vision-int8.onnx',
    label: 'look-alike model',
    url: 'https://huggingface.co/Marqo/marqo-fashionCLIP/resolve/44f4c655124ed71e90cbf528d82f508d69d8a81b/onnx/vision_model_int8.onnx',
    sha256: 'e7e5df63d6b9d10a5339a083e044cd18318b98793a21bb210488ff970cd8dc28',
  },
  {
    name: 'segformer-b2-clothes-q8.onnx',
    label: 'outfit piece finder',
    url: 'https://huggingface.co/Xenova/segformer_b2_clothes/resolve/cb6ac44e641faa309f29561c1afe08d87ef52631/onnx/model_quantized.onnx',
    sha256: '2b18fbdd196a7ee12702c2fceaa6f812fe70d1154573a43bd62667b9157ee48d',
  },
];

const cacheDir = join(root, 'node_modules', '.cache', 'stylerbox-bg');
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

for (const model of MODELS) {
  const cached = join(cacheDir, model.name);
  if (!existsSync(cached) || sha(cached) !== model.sha256) {
    mkdirSync(cacheDir, { recursive: true });
    console.log(`Downloading the ${model.label} (${model.name})…`);
    let lastError;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await fetch(model.url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        writeFileSync(cached, Buffer.from(await res.arrayBuffer()));
        lastError = undefined;
        break;
      } catch (err) {
        lastError = err;
      }
    }
    if (lastError) throw new Error(`Could not download ${model.url}: ${lastError}`);
    if (sha(cached) !== model.sha256) throw new Error(`${model.name} did not match its checksum.`);
  }
  copyFileSync(cached, join(out, model.name));
  console.log(`Copied the ${model.label} into ${out} (${(statSync(cached).size / 1e6).toFixed(1)} MB)`);
}
