// Zero-dependency anti-aliased PNG icon generator for StylerBox.
// Generates crisp raster apple-touch-icon and PWA icons required by iOS Safari & Android Chrome.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(__dirname, '..', 'public');
mkdirSync(OUT_DIR, { recursive: true });

// Colors matching StylerBox's editorial palette
const BG = [0x1c, 0x19, 0x17]; // #1C1917 charcoal ink
const FG = [0xfa, 0xf9, 0xf7]; // #FAF9F7 warm ivory
const ACCENT = [0xc4, 0x74, 0x57]; // #C47457 terracotta

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function mix(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy || 1;
  const t = clamp01((wx * vx + wy * vy) / lenSq);
  const cx = ax + t * vx;
  const cy = ay + t * vy;
  return Math.hypot(px - cx, py - cy);
}

// Signed distance to a circle outline (ring) or arc
function distToArc(px, py, cx, cy, r, a0, a1) {
  let ang = Math.atan2(py - cy, px - cx);
  // Normalize relative to a0..a1 assuming a0 < a1 (in radians)
  const twoPi = Math.PI * 2;
  let rel = ang - a0;
  while (rel < 0) rel += twoPi;
  const span = a1 - a0;
  if (rel <= span) {
    return Math.abs(Math.hypot(px - cx, py - cy) - r);
  }
  const d0 = Math.hypot(px - (cx + r * Math.cos(a0)), py - (cy + r * Math.sin(a0)));
  const d1 = Math.hypot(px - (cx + r * Math.cos(a1)), py - (cy + r * Math.sin(a1)));
  return Math.min(d0, d1);
}

// Evaluate icon SDF in normalized 0..1 coordinates
function sampleIcon(u, v) {
  // Stroke thickness matching our SVG (24/512 ~= 0.047 -> half = 0.024)
  const halfStroke = 0.0245;

  // Hanger hook: arc centered at (0.5, 0.305) radius 0.068 from top-left around to bottom
  const hookD = distToArc(u, v, 0.5, 0.305, 0.068, Math.PI * 0.9, Math.PI * 2.45);
  // Short stem from bottom of hook to apex
  const stemD = distToSegment(u, v, 0.5, 0.373, 0.5, 0.435);

  // Hanger triangle shoulders + rounded bottom corners
  const leftSlope = distToSegment(u, v, 0.5, 0.435, 0.215, 0.625);
  const rightSlope = distToSegment(u, v, 0.5, 0.435, 0.785, 0.625);
  const leftCorner = distToArc(u, v, 0.238, 0.655, 0.036, Math.PI * 0.5, Math.PI * 1.24);
  const rightCorner = distToArc(u, v, 0.762, 0.655, 0.036, -Math.PI * 0.24, Math.PI * 0.5);
  const bottomBar = distToSegment(u, v, 0.238, 0.691, 0.762, 0.691);

  const hangerD = Math.min(hookD, stemD, leftSlope, rightSlope, leftCorner, rightCorner, bottomBar);
  const dotD = Math.hypot(u - 0.5, v - 0.79) - 0.042;

  return { hangerD: hangerD - halfStroke, dotD };
}

// CRC32 for PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const body = Buffer.concat([t, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function renderPng(size) {
  const stride = 1 + size * 3;
  const raw = Buffer.alloc(stride * size);
  const aa = 1.15 / size; // smooth anti-aliasing edge

  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0; // filter: None
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const { hangerD, dotD } = sampleIcon(u, v);

      let col = BG;
      const hangerAlpha = clamp01(0.5 - hangerD / aa);
      if (hangerAlpha > 0) col = mix(col, FG, hangerAlpha);

      const dotAlpha = clamp01(0.5 - dotD / aa);
      if (dotAlpha > 0) col = mix(col, ACCENT, dotAlpha);

      const idx = y * stride + 1 + x * 3;
      raw[idx] = Math.round(col[0]);
      raw[idx + 1] = Math.round(col[1]);
      raw[idx + 2] = Math.round(col[2]);
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB (opaque — best for iOS apple-touch-icon, no black transparency halo)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

const TARGETS = [
  ['apple-touch-icon.png', 180],
  ['apple-touch-icon-167x167.png', 167],
  ['apple-touch-icon-152x152.png', 152],
  ['apple-touch-icon-120x120.png', 120],
  ['icon-192.png', 192],
  ['icon-512.png', 512],
];

for (const [filename, size] of TARGETS) {
  const png = renderPng(size);
  writeFileSync(join(OUT_DIR, filename), png);
  console.log(`Generated ${filename} (${size}x${size}, ${png.length} bytes)`);
}
