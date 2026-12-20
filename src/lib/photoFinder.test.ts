import { describe, expect, it } from 'vitest';
import type { Box } from './orderParse';
import { pairPhotos, photoBlocks } from './photoFinder';

/** A white page to draw on. */
function page(w: number, h: number) {
  const rgba = new Uint8ClampedArray(w * h * 4).fill(255);
  const set = (x: number, y: number, v: number) => {
    const i = (y * w + x) * 4;
    rgba[i] = rgba[i + 1] = rgba[i + 2] = v;
  };
  return {
    rgba,
    /** Something with light and shade, like a product photo. */
    photo(b: Box) {
      for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) set(x, y, 60 + ((x * 7 + y * 13) % 150));
    },
    /** One flat colour, like a button or a bar. */
    flat(b: Box, v = 20) {
      for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) set(x, y, v);
    },
  };
}

describe('photoBlocks', () => {
  it('finds a photo, and not a flat button, a divider line or the text', () => {
    const p = page(200, 200);
    p.photo({ x0: 10, y0: 20, x1: 70, y1: 80 });
    p.flat({ x0: 100, y0: 150, x1: 180, y1: 175 }); // a button
    p.flat({ x0: 0, y0: 100, x1: 199, y1: 100 }); // a divider
    p.flat({ x0: 90, y0: 30, x1: 180, y1: 40 }, 0); // a line of text
    const text = [{ x0: 90, y0: 30, x1: 180, y1: 40 }];
    expect(photoBlocks(p.rgba, 200, 200, text)).toEqual([{ x0: 10, y0: 20, x1: 70, y1: 80 }]);
  });

  it('keeps a photo whole when a line of text\'s box runs over it', () => {
    const p = page(200, 200);
    p.photo({ x0: 120, y0: 20, x1: 180, y1: 80 });
    const text = [{ x0: 20, y0: 40, x1: 170, y1: 48 }];
    expect(photoBlocks(p.rgba, 200, 200, text)).toEqual([{ x0: 120, y0: 20, x1: 180, y1: 80 }]);
  });

  it('finds a photo on a grey panel the same as on white', () => {
    const p = page(200, 200);
    p.flat({ x0: 10, y0: 10, x1: 80, y1: 90 }, 190);
    p.photo({ x0: 25, y0: 30, x1: 65, y1: 70 });
    expect(photoBlocks(p.rgba, 200, 200, [])).toEqual([{ x0: 10, y0: 10, x1: 80, y1: 90 }]);
  });

  it('finds a white tee on a pale panel, which has little light and shade', () => {
    const p = page(200, 200);
    p.flat({ x0: 10, y0: 10, x1: 80, y1: 90 }, 236);
    p.flat({ x0: 25, y0: 30, x1: 65, y1: 70 }, 252);
    expect(photoBlocks(p.rgba, 200, 200, [])).toEqual([{ x0: 10, y0: 10, x1: 80, y1: 90 }]);
  });

  it('leaves out an icon too small to be a product photo', () => {
    const p = page(400, 200);
    p.photo({ x0: 10, y0: 10, x1: 25, y1: 25 });
    expect(photoBlocks(p.rgba, 400, 200, [])).toEqual([]);
  });
});

describe('pairPhotos', () => {
  const box = (x0: number, y0: number, x1: number, y1: number): Box => ({ x0, y0, x1, y1 });

  it('pairs photos left of the text (a list)', () => {
    const photos = [box(0, 0, 100, 100), box(0, 150, 100, 250)];
    const text = [box(120, 10, 400, 60), box(120, 160, 400, 210)];
    expect(pairPhotos(text, photos, 500)).toEqual(photos);
  });

  it('pairs photos above the text (a grid)', () => {
    const photos = [box(0, 0, 150, 150), box(200, 0, 350, 150)];
    const text = [box(0, 160, 150, 190), box(200, 160, 350, 190)];
    expect(pairPhotos(text, photos, 400)).toEqual(photos);
  });

  it('pairs two pieces side by side even when the first one\'s text box runs over the second photo', () => {
    // As on an Abercrombie order: blue shirt, its text, black shirt, its text, in one row.
    const photos = [box(0, 0, 100, 120), box(270, 0, 370, 120)];
    const text = [box(120, 10, 360, 100), box(330, 10, 600, 100)];
    expect(pairPhotos(text, photos, 700)).toEqual(photos);
  });

  it('gives each photo to one piece, and none to a piece whose photo is missing', () => {
    const photos = [box(0, 0, 100, 100)];
    const text = [box(120, 10, 400, 60), box(120, 400, 400, 450), null];
    expect(pairPhotos(text, photos, 500)).toEqual([photos[0], null, null]);
  });
});
