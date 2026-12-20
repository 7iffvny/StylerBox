import { describe, expect, it } from 'vitest';
import { edgeColor, needsWholeView } from './photoFit';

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
