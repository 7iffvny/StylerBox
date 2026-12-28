// Takes a busy outfit photo apart before its pieces are matched, with plain code and no models:
//  - findPanels cuts a collage (or a screenshot's black bars) along its straight seams, so four
//    photos in one are read as four photos and not as one jumbled shirt,
//  - joinedParts tells two shirts in one picture apart (the one worn and the one laid out beside it),
//  - splitLayers finds the tee or tank under a shirt that's worn open.

export interface Panel {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A seam is a line where the picture changes along at least this share of its length. */
const SEAM_SHARE = 0.7;
/** How much a pixel has to change to count (0 to 255, the channel that changed most). */
const SEAM_STEP = 18;
/** A strip thinner than this share of the picture holds no outfit: status bars, borders. */
const MIN_PANEL = 0.18;
const MAX_PANELS = 6;

/**
 * The separate photos in a picture, biggest first: it's cut along the straight seam that runs
 * furthest across it, then each half again. An ordinary photo has no such line and comes back
 * whole, less any plain bars around it.
 */
export function findPanels(rgba: ArrayLike<number>, w: number, h: number): Panel[] {
  const change = (x: number, y: number, x2: number, y2: number) => {
    const a = (y * w + x) * 4;
    const b = (y2 * w + x2) * 4;
    return Math.max(Math.abs(rgba[a] - rgba[b]), Math.abs(rgba[a + 1] - rgba[b + 1]), Math.abs(rgba[a + 2] - rgba[b + 2]));
  };
  const minW = w * MIN_PANEL;
  const minH = h * MIN_PANEL;
  const done: Panel[] = [];
  const cut = (p: Panel, depth: number) => {
    if (p.w < minW || p.h < minH) return;
    let best = SEAM_SHARE;
    let split: [Panel, Panel] | null = null;
    // Compared two pixels apart: a saved photo blurs a seam over a pixel or two.
    for (let y = 2; y < p.h - 2; y++) {
      let n = 0;
      for (let x = 0; x < p.w; x += 2) if (change(p.x + x, p.y + y - 1, p.x + x, p.y + y + 1) > SEAM_STEP) n++;
      const share = (n * 2) / p.w;
      if (share > best) {
        best = share;
        split = [
          { ...p, h: y },
          { ...p, y: p.y + y + 1, h: p.h - y - 1 },
        ];
      }
    }
    for (let x = 2; x < p.w - 2; x++) {
      let n = 0;
      for (let y = 0; y < p.h; y += 2) if (change(p.x + x - 1, p.y + y, p.x + x + 1, p.y + y) > SEAM_STEP) n++;
      const share = (n * 2) / p.h;
      if (share > best) {
        best = share;
        split = [
          { ...p, w: x },
          { ...p, x: p.x + x + 1, w: p.w - x - 1 },
        ];
      }
    }
    if (split && depth < 12) split.forEach((half) => cut(half, depth + 1));
    else if (!isPlain(rgba, w, p)) done.push(p);
  };
  cut({ x: 0, y: 0, w, h }, 0);
  if (!done.length) return [{ x: 0, y: 0, w, h }];
  return done.sort((a, b) => b.w * b.h - a.w * a.h).slice(0, MAX_PANELS);
}

/** Whether nearly all of a panel is one colour: a black bar, not a photo. */
function isPlain(rgba: ArrayLike<number>, w: number, p: Panel): boolean {
  const counts = new Map<number, number>();
  let n = 0;
  for (let y = p.y; y < p.y + p.h; y += 4) {
    for (let x = p.x; x < p.x + p.w; x += 4) {
      const i = (y * w + x) * 4;
      const key = ((rgba[i] >> 5) << 6) | ((rgba[i + 1] >> 5) << 3) | (rgba[i + 2] >> 5);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      n++;
    }
  }
  return Math.max(0, ...counts.values()) / Math.max(1, n) > 0.9;
}

export interface Part {
  cells: number[];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * The separate shapes made by some cells of a grid, biggest first. Cells up to `reach` apart
 * count as joined, so a bag strap across a shirt doesn't cut it in two.
 */
export function joinedParts(inside: ArrayLike<unknown>, w: number, h: number, reach = 1): Part[] {
  const seen = new Uint8Array(w * h);
  const parts: Part[] = [];
  for (let start = 0; start < w * h; start++) {
    if (!inside[start] || seen[start]) continue;
    seen[start] = 1;
    const cells = [start];
    const part: Part = { cells, x0: w, y0: h, x1: 0, y1: 0 };
    for (let at = 0; at < cells.length; at++) {
      const cx = cells[at] % w;
      const cy = Math.floor(cells[at] / w);
      part.x0 = Math.min(part.x0, cx);
      part.x1 = Math.max(part.x1, cx);
      part.y0 = Math.min(part.y0, cy);
      part.y1 = Math.max(part.y1, cy);
      for (let y = Math.max(0, cy - reach); y <= Math.min(h - 1, cy + reach); y++) {
        for (let x = Math.max(0, cx - reach); x <= Math.min(w - 1, cx + reach); x++) {
          const i = y * w + x;
          if (inside[i] && !seen[i]) {
            seen[i] = 1;
            cells.push(i);
          }
        }
      }
    }
    parts.push(part);
  }
  return parts.sort((a, b) => b.cells.length - a.cells.length);
}

type RGB = [number, number, number];

/** How different two colours look, roughly: lightness and tint, 0 to about 440. */
const apart = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** An open shirt and the tee under it differ at least this much; light and shade on one shirt mostly less. */
const LAYER_CONTRAST = 95;

/**
 * The shirt worn open and the piece under it, as two sets of cells, when a top is really both.
 * The one under is a single shape in another colour, with the shirt on both sides of it, that
 * runs most of the way down: a print on a tee is too short, and light and shade are too alike.
 * Null when it's one top.
 */
export function splitLayers(top: Part, colorAt: (cell: number) => RGB, w: number, h: number): { over: number[]; under: number[] } | null {
  const shades = top.cells.map(colorAt);
  // Two groups, starting from the darkest and lightest cells.
  const light = (c: RGB) => c[0] + c[1] + c[2];
  const sorted = [...shades].sort((a, b) => light(a) - light(b));
  let centres: [RGB, RGB] = [sorted[Math.floor(sorted.length * 0.05)], sorted[Math.floor(sorted.length * 0.95)]];
  let side = new Uint8Array(shades.length);
  for (let round = 0; round < 8; round++) {
    side = Uint8Array.from(shades, (s) => (apart(s, centres[0]) <= apart(s, centres[1]) ? 0 : 1));
    const mean = (k: number): RGB => {
      const own = shades.filter((_, i) => side[i] === k);
      if (!own.length) return centres[k];
      return [0, 1, 2].map((c) => own.reduce((a, s) => a + s[c], 0) / own.length) as RGB;
    };
    centres = [mean(0), mean(1)];
  }
  if (apart(centres[0], centres[1]) < LAYER_CONTRAST) return null;

  for (const k of [1, 0]) {
    const grid = new Uint8Array(w * h);
    top.cells.forEach((cell, i) => {
      grid[cell] = side[i] === k ? 1 : 2;
    });
    const mine = joinedParts(
      Array.from(grid, (v) => v === 1),
      w,
      h
    );
    const under = mine[0];
    if (!under) continue;
    const all = mine.reduce((n, p) => n + p.cells.length, 0);
    if (under.cells.length < top.cells.length * 0.08 || under.cells.length < all * 0.7) continue;
    if (under.y1 - under.y0 < (top.y1 - top.y0) * 0.55) continue;
    // The shirt shows on both sides in most of its rows.
    let rows = 0;
    let framed = 0;
    for (let y = under.y0; y <= under.y1; y++) {
      const xs = under.cells.filter((c) => Math.floor(c / w) === y).map((c) => c % w);
      if (!xs.length) continue;
      rows++;
      const [a, b] = [Math.min(...xs), Math.max(...xs)];
      let left = false;
      let right = false;
      for (let x = top.x0; x < a; x++) left ||= grid[y * w + x] === 2;
      for (let x = b + 1; x <= top.x1; x++) right ||= grid[y * w + x] === 2;
      if (left && right) framed++;
    }
    if (framed < rows * 0.6) continue;
    const mineSet = new Set(under.cells);
    return { over: top.cells.filter((c) => !mineSet.has(c) && grid[c] === 2), under: under.cells };
  }
  return null;
}
