// How alike two photos are as pictures, worked out on the device with no model: each photo is
// shrunk to a small grid of colours and the grids are laid over each other. It knows a product
// photo again after a screenshot, a crop, another size or a brighter screen. It can't know a
// piece again from another angle, so the Check tab never says that it can.
import { loadImageElement } from './vision';

const N = 16;
const OVER = 4;

/** A photo as N × N average colours, row by row, three numbers each. */
export type PhotoGrid = Float32Array;

export async function photoGrid(dataUrl: string): Promise<PhotoGrid> {
  const img = await loadImageElement(dataUrl);
  const size = N * OVER;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas is not available.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);
  const grid = new Float32Array(N * N * 3);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cell = (Math.floor(y / OVER) * N + Math.floor(x / OVER)) * 3;
      for (let k = 0; k < 3; k++) grid[cell + k] += data[(y * size + x) * 4 + k] / (OVER * OVER);
    }
  }
  return grid;
}

/** A grid seen a little closer or further away, and moved a little: one photo cropped two ways. */
function zoomed(grid: PhotoGrid, scale: number, dy: number): PhotoGrid {
  const out = new Float32Array(grid.length);
  const mid = (N - 1) / 2;
  const at = (v: number) => Math.min(N - 1, Math.max(0, v));
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const fx = at((x - mid) * scale + mid);
      const fy = at((y - mid) * scale + mid + dy);
      const [x0, y0] = [Math.floor(fx), Math.floor(fy)];
      const [x1, y1] = [Math.min(N - 1, x0 + 1), Math.min(N - 1, y0 + 1)];
      const [ax, ay] = [fx - x0, fy - y0];
      for (let k = 0; k < 3; k++) {
        const v = (cy: number, cx: number) => grid[(cy * N + cx) * 3 + k];
        out[(y * N + x) * 3 + k] =
          (v(y0, x0) * (1 - ax) + v(y0, x1) * ax) * (1 - ay) + (v(y1, x0) * (1 - ax) + v(y1, x1) * ax) * ay;
      }
    }
  }
  return out;
}

/** The most a whole photo can be brighter or darker than another and still be the same one. */
const MAX_LIGHT = 25;

function difference(a: PhotoGrid, b: PhotoGrid): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] - b[i];
  const light = Math.max(-MAX_LIGHT, Math.min(MAX_LIGHT, sum / a.length));
  let squares = 0;
  for (let i = 0; i < a.length; i++) squares += (a[i] - b[i] - light) ** 2;
  return Math.sqrt(squares / a.length);
}

/** How much a photo's colours vary: a white tee on white barely does, black pants on white do. */
function contrast(grid: PhotoGrid): number {
  const cells = grid.length / 3;
  const mean = [0, 0, 0];
  for (let i = 0; i < grid.length; i++) mean[i % 3] += grid[i] / cells;
  let squares = 0;
  for (let i = 0; i < grid.length; i++) squares += (grid[i] - mean[i % 3]) ** 2;
  return Math.sqrt(squares / grid.length);
}

const SCALES = [1, 0.95, 1.05, 0.9, 1.11, 0.85, 1.18];
const SHIFTS = [0, -0.7, 0.7];

/** Every crop of a photo that others are held against. */
export function gridViews(grid: PhotoGrid): PhotoGrid[] {
  return SCALES.flatMap((s) => SHIFTS.map((dy) => (s === 1 && dy === 0 ? grid : zoomed(grid, s, dy))));
}

/**
 * How alike two photos are, 0 to 100. Set on a real closet of 134 pieces: the same photo
 * cropped, shrunk, padded or brightened scores over 50 (mostly over 68), and different pieces
 * mostly under 50.
 */
export function gridScore(views: PhotoGrid[], other: PhotoGrid): number {
  const least = Math.min(...views.map((v) => difference(v, other)));
  // A small difference says more between two pale photos than between two strong ones.
  const weight = Math.sqrt(45 / Math.max(5, contrast(other)));
  return Math.round(Math.max(0, 100 - least * weight * 3.2));
}

const kept = new Map<string, { photo: string; grid: PhotoGrid }>();

/** How alike a photo is to each piece's photo, by piece id. Pieces whose photo can't be read are left out. */
export async function photoScores(
  dataUrl: string,
  items: Array<{ id: string; thumbnailDataUrl: string; imageDataUrl: string }>
): Promise<Map<string, number>> {
  const views = gridViews(await photoGrid(dataUrl));
  const scores = new Map<string, number>();
  await Promise.all(
    items.map(async (item) => {
      const photo = item.thumbnailDataUrl || item.imageDataUrl;
      if (!photo) return;
      let entry = kept.get(item.id);
      if (entry?.photo !== photo) {
        try {
          entry = { photo, grid: await photoGrid(photo) };
        } catch {
          return;
        }
        kept.set(item.id, entry);
      }
      scores.set(item.id, gridScore(views, entry.grid));
    })
  );
  return scores;
}
