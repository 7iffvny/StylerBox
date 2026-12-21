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
 * How much of the photo's piece (anything not backdrop) filling the frame would cut off: the
 * share of the strips trimmed away (the sides of a wide photo, the top and bottom of a tall
 * one) that differ from the backdrop. The backdrop is the photo's most common border colour.
 */
export function trimmedSubject(data: ArrayLike<number>, w: number, h: number, frame = FRAME_RATIO): number {
  const px = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };
  const border: number[][] = [];
  for (let x = 0; x < w; x++) border.push(px(x, 0), px(x, h - 1));
  for (let y = 0; y < h; y++) border.push(px(0, y), px(w - 1, y));
  // The border colour most others are close to: a plain backdrop, even with a model's legs
  // or a cap's brim running off one edge.
  const backdrop = border.reduce(
    (best, c) => {
      const near = border.filter((d) => apart(c, d) < 30).length;
      return near > best.near ? { c, near } : best;
    },
    { c: border[0], near: -1 }
  ).c;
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
    const mean = [0, 1, 2].map((c) => px.reduce((t, p) => t + p[c], 0) / px.length);
    const spread = Math.sqrt(px.reduce((t, p) => t + p.reduce((u, v, c) => u + (v - mean[c]) ** 2, 0), 0) / (px.length * 3));
    return { plain: spread <= 14, color: `rgb(${mean.map(Math.round).join(', ')})` };
  };
  const a = edge(true);
  const b = edge(false);
  return { kind: 'pad', wide, plain: [a.plain, b.plain], colors: [a.color, b.color] };
}
