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
