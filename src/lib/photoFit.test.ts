import { describe, expect, it } from 'vitest';
import { choosePhotoFit, gapFill, frameFor, edgeColor, needsWholeView, growIntoBackdrop, padBandsToRepaint } from './photoFit';

describe('needsWholeView', () => {
  it('fills the frame with 3:4 store photos and shows other shapes whole', () => {
    expect(needsWholeView(1050, 1400)).toBe(false); // Uniqlo
    expect(needsWholeView(538, 720)).toBe(false); // a 3:4 thumbnail, give or take rounding
    expect(needsWholeView(796, 688)).toBe(true); // the '47 cap photos: wide
    expect(needsWholeView(720, 720)).toBe(true); // square
    expect(needsWholeView(500, 1000)).toBe(true); // tall
    expect(needsWholeView(0, 0)).toBe(false);
  });
});

/** RGBA pixels: `fill` everywhere, `subject` in the middle block. */
function picture(w: number, h: number, fill: number[], subject: number[], box = { x0: 2, y0: 2, x1: w - 3, y1: h - 3 }) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const inside = x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;
      data.set([...(inside ? subject : fill), 255], (y * w + x) * 4);
    }
  return data;
}

describe('edgeColor', () => {
  it("reads a cap photo's cream backdrop from the top and bottom rows", () => {
    const data = picture(40, 40, [242, 242, 234], [30, 30, 30]);
    expect(edgeColor(data, 40, 40, true)).toBe('rgb(242, 242, 234)');
  });

  it('fills each gap with its own edge colour when a studio backdrop shades from dark to light', () => {
    // The Air Jordan photo: grey that is darker at the top than at the bottom.
    const data = picture(40, 40, [200, 200, 200], [30, 30, 30], { x0: 5, y0: 10, x1: 34, y1: 30 });
    for (let x = 0; x < 40; x++) data.set([176, 176, 176, 255], x * 4);
    expect(edgeColor(data, 40, 40, true)).toBe('linear-gradient(to bottom, rgb(176, 176, 176) 50%, rgb(200, 200, 200) 50%)');
  });

  it('gives up when the subject runs off the edge the gap touches', () => {
    // A dark cap that reaches the top of the picture.
    const data = picture(40, 40, [242, 242, 234], [30, 30, 30], { x0: 5, y0: 0, x1: 34, y1: 30 });
    expect(edgeColor(data, 40, 40, true)).toBeNull();
    // The sides are still plain, which is what a tall photo would use.
    expect(edgeColor(data, 40, 40, false)).toBe('rgb(242, 242, 234)');
  });
});

describe('gapFill', () => {
  const colors = (css: string) => [...css.matchAll(/rgb\((\d+), (\d+), (\d+)\)/g)].map((m) => m.slice(1).map(Number));

  it('says so when the phone drew nothing yet, instead of reading black (black bars)', () => {
    expect(gapFill(new Uint8ClampedArray(48 * 64 * 4), 48, 64, false)).toBeNull();
  });

  it("stays on the backdrop's colour where the piece runs off the edge (white bars)", () => {
    // A black shoe cut off at both sides of a light grey photo.
    const shoe = picture(48, 64, [238, 238, 236], [20, 20, 20], { x0: 0, y0: 28, x1: 47, y1: 44 });
    expect(colors(gapFill(shoe, 48, 64, false)!).every((c) => c[0] > 230)).toBe(true);
    // A bra on a model: arms and leggings reach the bottom edge, one of them in the corner.
    const bra = picture(48, 64, [232, 232, 232], [30, 25, 20], { x0: 0, y0: 20, x1: 40, y1: 63 });
    expect(colors(gapFill(bra, 48, 64, true)!).every((c) => c[0] > 220)).toBe(true);
  });

  it('follows a backdrop that shades from dark to light down the side', () => {
    const data = new Uint8ClampedArray(48 * 64 * 4);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 48; x++) data.set([170 + y / 2, 170 + y / 2, 170 + y / 2, 255], (y * 48 + x) * 4);
    const left = colors(gapFill(data, 48, 64, false)!).slice(0, 16);
    expect(left[0][0]).toBeLessThan(173);
    expect(left[15][0]).toBeGreaterThan(198);
  });
});

describe('choosePhotoFit', () => {
  /** A w×h photo on a grey backdrop with a coloured block from x0..x1, y0..y1 (fractions). */
  const photo = (w: number, h: number, box: [number, number, number, number], color = [40, 90, 200]) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const inside = x >= box[0] * w && x < box[2] * w && y >= box[1] * h && y < box[3] * h;
        data.set([...(inside ? color : [214, 214, 214]), 255], (y * w + x) * 4);
      }
    return data;
  };

  it("fills the frame with a square model shot whose sides are only backdrop (Nike's tank, shorts running off the bottom)", () => {
    expect(choosePhotoFit(photo(64, 64, [0.3, 0.1, 0.7, 1]), 64, 64)).toEqual({ whole: false });
  });

  it('shows a wide cap whole, on its own backdrop colour', () => {
    expect(choosePhotoFit(photo(64, 40, [0.02, 0.3, 0.98, 0.8]), 64, 40)).toEqual({ whole: true, backdrop: 'rgb(214, 214, 214)' });
  });

  it("never leaves the frame's colour showing: busy edges still get the photo's own colours", () => {
    const fit = choosePhotoFit(photo(64, 64, [0, 0.5, 1, 1]), 64, 64);
    expect(fit.whole && fit.backdrop).toMatch(/linear-gradient.*rgb\(214, 214, 214\).*rgb\(40, 90, 200\)/);
  });

  it('leaves a 3:4 photo to fill the frame', () => {
    expect(choosePhotoFit(photo(48, 64, [0, 0, 1, 1]), 48, 64)).toEqual({ whole: false });
  });
});

describe('frameFor: every saved photo comes out exactly 3:4, with no frame-colour bands', () => {
  /** A w×h photo: a backdrop shading top to bottom, a block of colour from x0..x1, y0..y1 (fractions). */
  const photo = (w: number, h: number, box: [number, number, number, number], color = [40, 90, 200]) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const inside = x >= box[0] * w && x < box[2] * w && y >= box[1] * h && y < box[3] * h;
        const shade = 200 + Math.round((y / h) * 20);
        data.set([...(inside ? color : [shade, shade, shade]), 255], (y * w + x) * 4);
      }
    return data;
  };
  /** The saved photo's width / height under a plan. */
  const savedRatio = (plan: ReturnType<typeof frameFor>, w: number, h: number) =>
    plan.kind === 'keep' ? w / h : plan.kind === 'crop' ? (plan.wide ? (w * plan.keep) / h : w / (h * plan.keep)) : 3 / 4;

  it.each([
    ['a square Nike model shot (shorts off the bottom)', 64, 64, [0.3, 0.1, 0.7, 1]],
    ['a near-square A&F tee', 64, 70, [0.25, 0.2, 0.75, 0.8]],
    ['a wide cap', 64, 40, [0.02, 0.3, 0.98, 0.8]],
    ['a hoodie whose sleeves reach the sides', 64, 66, [0, 0.1, 1, 0.9]],
    ['a tall shoe-box shot', 40, 80, [0.1, 0.2, 0.9, 0.95]],
    ['a store photo already 3:4', 48, 64, [0.2, 0.1, 0.8, 0.9]],
  ] as const)('%s', (_, w, h, box) => {
    const plan = frameFor(photo(w, h, [...box]), w, h);
    expect(savedRatio(plan, w, h)).toBeCloseTo(3 / 4, 2);
    // Space added round a photo is its own edge colour (here a grey of the backdrop, or the
    // piece where it reaches the edge), never anything else.
    if (plan.kind === 'pad') for (const c of plan.colors) expect(c).toMatch(/^rgb\((?:(2[0-2]\d), \1, \1|\d+, \d+, \d+)\)$/);
    if (plan.kind === 'pad' && plan.plain.every(Boolean)) for (const c of plan.colors) expect(c).toMatch(/^rgb\((2[0-2]\d), \1, \1\)$/);
  });

  it('trims plain backdrop off a square model shot instead of adding space', () => {
    expect(frameFor(photo(64, 64, [0.3, 0.1, 0.7, 1]), 64, 64)).toEqual({ kind: 'crop', wide: true, keep: 0.75 });
  });

  it("adds space in a wide cap's own edge colours, stretching the plain edges", () => {
    const plan = frameFor(photo(64, 40, [0.02, 0.3, 0.98, 0.8]), 64, 40);
    expect(plan).toMatchObject({ kind: 'pad', wide: true, plain: [true, true] });
  });
});

/** An RGBA picture w x h, painted by a function of (x, y). */
function paint(w: number, h: number, at: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = at(x, y);
      d.set([r, g, b, 255], (y * w + x) * 4);
    }
  return d;
}
const grey: [number, number, number] = [236, 237, 233];
const white: [number, number, number] = [250, 250, 252];

describe('growIntoBackdrop', () => {
  // A white shirt (x 40-79) on a grey studio backdrop, 120 x 100; trimmed to the shirt.
  const shirt = paint(120, 100, (x, y) => (x >= 40 && x < 80 && y >= 10 ? white : grey));
  it('widens a trimmed photo back into its own backdrop instead of padding it', () => {
    const grown = growIntoBackdrop(shirt, 120, 100, { x: 40, y: 10, w: 40, h: 90 });
    expect(grown.w).toBe(Math.round(90 * 0.75));
    expect(grown.x).toBeLessThan(40);
    expect(grown.x + grown.w).toBeGreaterThan(80);
  });
  it("doesn't grow into what isn't the backdrop (a page's text beside the photo)", () => {
    const page = paint(120, 100, (x, y) => (x < 30 && y % 4 === 0 ? [20, 20, 20] : x >= 40 && x < 80 && y >= 10 ? white : grey));
    const grown = growIntoBackdrop(page, 120, 100, { x: 40, y: 10, w: 40, h: 90 });
    expect(grown.x).toBeGreaterThanOrEqual(30);
  });
});

describe('padBandsToRepaint', () => {
  // A 3:4 photo (90 x 120): grey backdrop with a sleeve at each side, and flat bands
  // (15 px) of the old average colour down each side.
  const band: [number, number, number] = [210, 211, 215];
  const photo = paint(90, 120, (x, y) => (x < 15 || x >= 75 ? band : y > 30 && (x < 22 || x > 67) ? white : grey));
  it('finds the mismatched bands, and repaints them in the backdrop at their top corner', () => {
    const plan = padBandsToRepaint(photo, 90, 120);
    expect(plan?.axis).toBe('x');
    expect(plan?.depth).toEqual([15, 15]);
    expect(plan?.colors).toEqual(['rgb(236, 237, 233)', 'rgb(236, 237, 233)']);
  });
  it('leaves a photo alone with no bands, or bands that already match', () => {
    expect(padBandsToRepaint(paint(90, 120, (x, y) => (y > 30 && x > 20 && x < 70 ? white : grey)), 90, 120)).toBeNull();
    const matching = paint(90, 120, (x, y) => (x < 15 || x >= 75 ? grey : y > 30 && x > 20 && x < 70 ? white : grey));
    expect(padBandsToRepaint(matching, 90, 120)).toBeNull();
  });
});
