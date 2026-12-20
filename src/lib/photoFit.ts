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
 * The photo's backdrop colour as css, read from the edges the gap will touch: the top and
 * bottom rows of a photo wider than the frame, or the side columns of a taller one. Null
 * when those edges aren't one plain colour (the subject runs to the edge), so the frame's
 * own colour shows instead. `data` is RGBA pixels, `w` by `h`.
 */
export function edgeColor(data: ArrayLike<number>, w: number, h: number, wide: boolean): string | null {
  const px: number[][] = [];
  const at = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    px.push([data[i], data[i + 1], data[i + 2]]);
  };
  if (wide) {
    for (let x = 0; x < w; x++) {
      at(x, 0);
      at(x, h - 1);
    }
  } else {
    for (let y = 0; y < h; y++) {
      at(0, y);
      at(w - 1, y);
    }
  }
  if (px.length === 0) return null;
  const mean = [0, 1, 2].map((c) => px.reduce((s, p) => s + p[c], 0) / px.length);
  const spread = Math.sqrt(
    px.reduce((s, p) => s + p.reduce((t, v, c) => t + (v - mean[c]) ** 2, 0), 0) / (px.length * 3)
  );
  if (spread > 14) return null;
  const [r, g, b] = mean.map(Math.round);
  return `rgb(${r}, ${g}, ${b})`;
}
