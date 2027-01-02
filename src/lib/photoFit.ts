// How a piece's photo sits in the 3:4 frames of the closet grid and the detail view. Store
// photos are 3:4 and fill the frame. Photos of another shape, like the wide shots caps and
// bags come in, are shown whole, with their own backdrop colour filling the gap, so nothing
// is cut off.

/** The card and detail frames' shape (width / height). */
export const FRAME_RATIO = 3 / 4;

/** True when filling the frame would cut off a noticeable strip of the photo. */
export function needsWholeView(width: number, height: number, frame = FRAME_RATIO): boolean {
  if (!(width > 0 && height > 0)) return false;
  return Math.abs(width / height / frame - 1) > 0.08;
}

/**
 * The photo's backdrop as css (a colour, or two halves when its edges differ), read from the edges the gap will touch: the top and
 * bottom rows of a photo wider than the frame, or the side columns of a taller one. Null
 * when those edges aren't one plain colour (the subject runs to the edge), so the frame's
 * own colour shows instead. `data` is RGBA pixels, `w` by `h`.
 */
export function edgeColor(data: ArrayLike<number>, w: number, h: number, wide: boolean): string | null {
  // Each gap gets the colour of the edge it touches: a studio shot often runs darker at the top
  // and lighter at the bottom, and one colour for both left a band at each.
  const side = (first: boolean): number[] | null => {
    const px: number[][] = [];
    const at = (x: number, y: number) => {
      const i = (y * w + x) * 4;
      px.push([data[i], data[i + 1], data[i + 2]]);
    };
    if (wide) for (let x = 0; x < w; x++) at(x, first ? 0 : h - 1);
    else for (let y = 0; y < h; y++) at(first ? 0 : w - 1, y);
    if (px.length === 0) return null;
    const mean = [0, 1, 2].map((c) => px.reduce((s, p) => s + p[c], 0) / px.length);
    const spread = Math.sqrt(
      px.reduce((s, p) => s + p.reduce((t, v, c) => t + (v - mean[c]) ** 2, 0), 0) / (px.length * 3)
    );
    return spread > 14 ? null : mean.map(Math.round);
  };
  const a = side(true);
  const b = side(false);
  if (!a || !b) return null;
  const css = (c: number[]) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
  if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) <= 12) {
    return css([0, 1, 2].map((k) => Math.round((a[k] + b[k]) / 2)));
  }
  return `linear-gradient(to ${wide ? 'bottom' : 'right'}, ${css(a)} 50%, ${css(b)} 50%)`;
}

export type PhotoFit = { whole: false } | { whole: true; backdrop: string };

/** Sum of channel differences between two colours. */
const apart = (a: number[], b: number[]) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);

/**
 * Css for the gaps beside (or above and below, `wide`) a photo shown whole: each gap carries on
 * the shading of the edge it touches, so a studio backdrop that runs from dark to light has no
 * seam. Where the piece itself reaches the edge (an arm, a hem, a shoe's toe), the backdrop on
 * either side of it is blended across. Null when nothing was drawn: an iPhone can hand over a
 * picture it hasn't decoded yet, which reads as black.
 */
export function gapFill(data: ArrayLike<number>, w: number, h: number, wide: boolean): string | null {
  const px = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return [data[i], data[i + 1], data[i + 2], data[i + 3]];
  };
  const border: number[][] = [];
  for (let x = 0; x < w; x++) border.push(px(x, 0), px(x, h - 1));
  for (let y = 0; y < h; y++) border.push(px(0, y), px(w - 1, y));
  if (border.every((c) => c[3] === 0)) return null;
  const common = commonest(border);
  const n = wide ? w : h;
  const STOPS = 16;
  const gradient = (first: boolean) => {
    const bins = Array.from({ length: STOPS }, (_, s) => {
      const from = Math.floor((s * n) / STOPS);
      const to = Math.max(from + 1, Math.floor(((s + 1) * n) / STOPS));
      const sum = [0, 0, 0];
      for (let k = from; k < to; k++) {
        const c = wide ? px(k, first ? 0 : h - 1) : px(first ? 0 : w - 1, k);
        for (let j = 0; j < 3; j++) sum[j] += c[j];
      }
      return sum.map((v) => v / (to - from));
    });
    // Walk in from each end while the colour changes only gently: that's backdrop.
    const backdrop = new Set<number>();
    for (const step of [1, -1]) {
      let k = step === 1 ? 0 : STOPS - 1;
      if (apart(bins[k], common) > 90) continue;
      for (let last = bins[k]; k >= 0 && k < STOPS && apart(bins[k], last) <= 24; k += step) {
        backdrop.add(k);
        last = bins[k];
      }
    }
    const known = [...backdrop].sort((a, b) => a - b);
    const color = (k: number) => {
      if (known.length === 0) return common;
      const before = known.filter((i) => i <= k).pop() ?? known[0];
      const after = known.find((i) => i >= k) ?? known[known.length - 1];
      const t = after === before ? 0 : (k - before) / (after - before);
      return [0, 1, 2].map((j) => bins[before][j] * (1 - t) + bins[after][j] * t);
    };
    const stops = bins.map((_, k) => `rgb(${color(k).slice(0, 3).map(Math.round).join(', ')}) ${(((k + 0.5) / STOPS) * 100).toFixed(1)}%`);
    return `linear-gradient(to ${wide ? 'right' : 'bottom'}, ${stops.join(', ')})`;
  };
  const size = wide ? '100% 51%' : '51% 100%';
  return `${gradient(true)} ${wide ? 'top' : 'left'} / ${size} no-repeat, ${gradient(false)} ${wide ? 'bottom' : 'right'} / ${size} no-repeat`;
}

/** The colour most others are close to: a plain backdrop, even with legs or a brim off one edge. */
function commonest(colors: number[][]): number[] {
  return colors.reduce(
    (best, c) => {
      const near = colors.filter((d) => apart(c, d) < 30).length;
      return near > best.near ? { c, near } : best;
    },
    { c: colors[0], near: -1 }
  ).c;
}

/**
 * How much of the photo's piece (anything not backdrop) filling the frame would cut off: the
 * share of the strips trimmed away (the sides of a wide photo, the top and bottom of a tall
 * one) that differ from the backdrop. The backdrop is the photo's most common border colour.
 */
function trimmedSubject(data: ArrayLike<number>, w: number, h: number, frame = FRAME_RATIO): number {
  const px = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };
  const border: number[][] = [];
  for (let x = 0; x < w; x++) border.push(px(x, 0), px(x, h - 1));
  for (let y = 0; y < h; y++) border.push(px(0, y), px(w - 1, y));
  const backdrop = commonest(border);
  const wide = w / h > frame;
  const cut = wide ? Math.floor((w - h * frame) / 2) : Math.floor((h - w / frame) / 2);
  if (cut <= 0) return 0;
  let subject = 0;
  let total = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const inStrip = wide ? x < cut || x >= w - cut : y < cut || y >= h - cut;
      if (!inStrip) continue;
      total++;
      if (apart(px(x, y), backdrop) > 60) subject++;
    }
  }
  return total ? subject / total : 0;
}

/**
 * How a photo sits in the 3:4 frame. A photo that isn't 3:4 fills the frame when that only
 * trims backdrop (a square shot of a model on grey), and is shown whole only when filling
 * would cut the piece itself (a wide cap). Shown whole, the gap is always the photo's own
 * edge colour, never the frame's: the frame colour left beige bands round Nike photos.
 */
export function choosePhotoFit(data: ArrayLike<number>, w: number, h: number, frame = FRAME_RATIO): PhotoFit {
  if (!needsWholeView(w, h, frame) || trimmedSubject(data, w, h, frame) <= 0.12) return { whole: false };
  const wide = w / h > frame;
  return { whole: true, backdrop: edgeColor(data, w, h, wide) ?? edgeMeans(data, w, h, wide) };
}

/** The two gap edges' average colours, as two halves: for edges that aren't one plain colour. */
function edgeMeans(data: ArrayLike<number>, w: number, h: number, wide: boolean): string {
  const mean = (first: boolean) => {
    const sum = [0, 0, 0];
    const n = wide ? w : h;
    for (let k = 0; k < n; k++) {
      const [x, y] = wide ? [k, first ? 0 : h - 1] : [first ? 0 : w - 1, k];
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) sum[c] += data[i + c];
    }
    return `rgb(${sum.map((s) => Math.round(s / n)).join(', ')})`;
  };
  return `linear-gradient(to ${wide ? 'bottom' : 'right'}, ${mean(true)} 50%, ${mean(false)} 50%)`;
}

/** How to make a photo exactly 3:4, for saving. */
export type FrameFor =
  /** Already 3:4: keep it all. */
  | { kind: 'keep' }
  /** Trim plain backdrop: keep the centred part, `keep` (0..1) of the width (wide) or height (tall). */
  | { kind: 'crop'; wide: boolean; keep: number }
  /**
   * Add space round it (above and below a wide photo, either side of a tall one). Each side
   * is filled with its edge stretched outward when that edge is one plain colour, else with
   * the edge's average colour.
   */
  | { kind: 'pad'; wide: boolean; plain: [boolean, boolean]; colors: [string, string] };

/** True when a 3:4 frame would sit a photo this shape exactly (within a pixel or two). */
export function isFrameShaped(w: number, h: number, frame = FRAME_RATIO): boolean {
  return w > 0 && h > 0 && Math.abs(w / h / frame - 1) <= 0.01;
}

/**
 * How to make a photo 3:4 when it's saved, so every screen shows it the same way and none has
 * to guess: trim it when only plain backdrop goes, else add space in its own edge colours.
 * `data` is RGBA, a small copy of the photo in its own shape.
 */
export function frameFor(data: ArrayLike<number>, w: number, h: number, frame = FRAME_RATIO): FrameFor {
  if (isFrameShaped(w, h, frame)) return { kind: 'keep' };
  const wide = w / h > frame;
  if (trimmedSubject(data, w, h, frame) <= 0.12) {
    return { kind: 'crop', wide, keep: wide ? (h * frame) / w : w / frame / h };
  }
  const edge = (first: boolean) => {
    const px: number[][] = [];
    const n = wide ? w : h;
    for (let k = 0; k < n; k++) {
      const [x, y] = wide ? [k, first ? 0 : h - 1] : [first ? 0 : w - 1, k];
      const i = (y * w + x) * 4;
      px.push([data[i], data[i + 1], data[i + 2]]);
    }
    const meanOf = (ps: number[][]) => [0, 1, 2].map((c) => ps.reduce((t, p) => t + p[c], 0) / ps.length);
    const mean = meanOf(px);
    const spread = Math.sqrt(px.reduce((t, p) => t + p.reduce((u, v, c) => u + (v - mean[c]) ** 2, 0), 0) / (px.length * 3));
    // Where the piece reaches the edge (sleeves), the edge's average mixes the garment into
    // the backdrop, and the band filled with it doesn't match. The backdrop is what the edge
    // shows at its start (the photo's top or left corner, clear of the piece in a studio
    // shot): fill with the edge pixels that match that.
    const corner = meanOf(px.slice(0, Math.max(2, Math.round(px.length * 0.04))));
    const backdrop = px.filter((p) => Math.hypot(p[0] - corner[0], p[1] - corner[1], p[2] - corner[2]) <= 16);
    const fill = backdrop.length >= 2 ? meanOf(backdrop) : mean;
    return { plain: spread <= 14, color: `rgb(${fill.map(Math.round).join(', ')})` };
  };
  const a = edge(true);
  const b = edge(false);
  return { kind: 'pad', wide, plain: [a.plain, b.plain], colors: [a.color, b.color] };
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Widens (or heightens) a trimmed photo back toward 3:4 into what the trim cut off, as long as
 * that is the photo's own backdrop: each strip added must be plain and match the first one.
 * A Nike shirt on its grey studio backdrop was trimmed to the shirt and then padded out with
 * flat bands that didn't match. `data` is RGBA, w x h; the box is in the same pixels.
 */
export function growIntoBackdrop(data: ArrayLike<number>, w: number, h: number, box: Box, frame = FRAME_RATIO): Box {
  const narrow = box.w / box.h < frame;
  const want = narrow ? Math.min(w, Math.round(box.h * frame)) : Math.min(h, Math.round(box.w / frame));
  let lo = narrow ? box.x : box.y;
  let hi = (narrow ? box.x + box.w : box.y + box.h) - 1;
  const limit = narrow ? w : h;
  // The strip at one place (a column if narrow, else a row) across the box: its mean colour and spread.
  const strip = (k: number) => {
    const n = narrow ? box.h : box.w;
    const sum = [0, 0, 0];
    const px: number[][] = [];
    for (let t = 0; t < n; t++) {
      const [x, y] = narrow ? [k, box.y + t] : [box.x + t, k];
      const i = (y * w + x) * 4;
      px.push([data[i], data[i + 1], data[i + 2]]);
      for (let c = 0; c < 3; c++) sum[c] += data[i + c];
    }
    const mean = sum.map((v) => v / n);
    const spread = Math.sqrt(px.reduce((t, p) => t + p.reduce((u, v, c) => u + (v - mean[c]) ** 2, 0), 0) / (n * 3));
    return { mean, spread };
  };
  const near = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= 18;
  // The backdrop on each side: the first strip outside the box, which every strip added must match.
  const loEdge = lo > 0 ? strip(lo - 1).mean : [0, 0, 0];
  const hiEdge = hi < limit - 1 ? strip(hi + 1).mean : [0, 0, 0];
  let loOk = true;
  let hiOk = true;
  while (hi - lo + 1 < want && (loOk || hiOk)) {
    // Grow the side with less added so far, to keep the piece centred.
    const growLo = loOk && (!hiOk || (narrow ? box.x - lo : box.y - lo) <= hi - (narrow ? box.x + box.w - 1 : box.y + box.h - 1));
    if (growLo) {
      const s = lo > 0 ? strip(lo - 1) : null;
      if (s && s.spread <= 16 && near(s.mean, loEdge)) lo--;
      else loOk = false;
    } else {
      const s = hi < limit - 1 ? strip(hi + 1) : null;
      if (s && s.spread <= 16 && near(s.mean, hiEdge)) hi++;
      else hiOk = false;
    }
  }
  return narrow ? { ...box, x: lo, w: hi - lo + 1 } : { ...box, y: lo, h: hi - lo + 1 };
}

export interface BandRepaint {
  /** 'x': bands on the left and right; 'y': on the top and bottom. */
  axis: 'x' | 'y';
  /** How many pixels deep each band is, from the start and from the end. */
  depth: [number, number];
  /** The backdrop colour to repaint each band, or null to leave it. */
  colors: [string | null, string | null];
}

/**
 * The flat bands an older 3:4 framing padded a photo out with, when their colour doesn't
 * match the photo's own backdrop next to them (an average of a white sleeve and a grey
 * backdrop: a lighter band down each side of a Nike shirt). Null when there are none.
 */
export function padBandsToRepaint(data: ArrayLike<number>, w: number, h: number): BandRepaint | null {
  const at = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };
  const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  for (const axis of ['x', 'y'] as const) {
    const across = axis === 'x' ? h : w;
    const along = axis === 'x' ? w : h;
    const px = (k: number, t: number) => (axis === 'x' ? at(k, t) : at(t, k));
    // A strip (column or row) of one flat colour.
    const flat = (k: number, color: number[]) => {
      for (let t = 0; t < across; t += Math.max(1, Math.floor(across / 60))) if (dist(px(k, t), color) > 6) return false;
      return true;
    };
    const depthFrom = (start: boolean) => {
      const k0 = start ? 0 : along - 1;
      const color = px(k0, Math.floor(across / 2));
      let d = 0;
      while (d < along / 3 && flat(start ? d : along - 1 - d, color)) d++;
      return { d, color };
    };
    const a = depthFrom(true);
    const b = depthFrom(false);
    const min = Math.max(3, Math.round(along * 0.02));
    if (a.d < min || b.d < min) continue;
    // The photo's own backdrop just inside each band, at its top (or left) corner.
    const inside = (start: boolean, d: number) => {
      // A few pixels in: the first ones blend into the band in a JPEG.
      const k = start ? Math.min(along - 1, d + 3) : Math.max(0, along - 4 - d);
      const ps: number[][] = [];
      for (let t = 0; t < Math.max(3, Math.round(across * 0.04)); t++) ps.push(px(k, t));
      const mean = [0, 1, 2].map((c) => ps.reduce((s, p) => s + p[c], 0) / ps.length);
      return ps.every((p) => dist(p, mean) <= 10) ? mean : null;
    };
    const colorFor = (start: boolean, band: { d: number; color: number[] }) => {
      const bg = inside(start, band.d);
      return bg && dist(bg, band.color) > 5 ? `rgb(${bg.map(Math.round).join(', ')})` : null;
    };
    const colors: [string | null, string | null] = [colorFor(true, a), colorFor(false, b)];
    if (!colors[0] && !colors[1]) return null;
    return { axis, depth: [a.d, b.d], colors };
  }
  return null;
}
