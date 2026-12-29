import { useState, type SyntheticEvent } from 'react';
import type { Category, WardrobeItem } from '../types';
import { edgeColor } from '../lib/photoFit';

interface OutfitCollageProps {
  pieces: WardrobeItem[];
  onSelectItem: (item: WardrobeItem) => void;
}

const MOST = 6;
/** With five or more, the first two are big, so the main pieces go there. */
const ORDER: Partial<Record<Category, number>> = { tops: 0, dresses: 0, bottoms: 1 };
const place = (it: WardrobeItem) => ORDER[it.category] ?? 2;

/** The color of the photo's own backdrop, for the gap beside or above it. */
function gapColor(img: HTMLImageElement): string | undefined {
  try {
    const tile = img.getBoundingClientRect();
    const w = 48;
    const h = Math.max(8, Math.round((w * img.naturalHeight) / img.naturalWidth));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return undefined;
    ctx.drawImage(img, 0, 0, w, h);
    const gapAbove = tile.width / tile.height < w / h;
    return edgeColor(ctx.getImageData(0, 0, w, h).data, w, h, gapAbove) ?? undefined;
  } catch {
    return undefined;
  }
}

function Tile({ item, more, onOpen }: { item: WardrobeItem; more: number; onOpen: () => void }) {
  const [gap, setGap] = useState<string | undefined>();
  const onLoad = (e: SyntheticEvent<HTMLImageElement>) => setGap(gapColor(e.currentTarget));
  return (
    <button type="button" title={item.name} style={{ background: gap }} onClick={onOpen}>
      <img src={item.thumbnailDataUrl || item.imageDataUrl} alt={item.name} onLoad={onLoad} />
      {more > 0 && <span className="outfit-collage-more">+{more}</span>}
    </button>
  );
}

/** The pieces of a look side by side, each photo whole; tap one to open it. */
export function OutfitCollage({ pieces, onSelectItem }: OutfitCollageProps) {
  const ordered = pieces.length > 4 ? [...pieces].sort((a, b) => place(a) - place(b)) : pieces;
  const shown = ordered.slice(0, MOST);
  const more = ordered.length - shown.length;
  return (
    <div className={`outfit-collage count-${shown.length}`}>
      {shown.map((it, i) => (
        <Tile key={it.id} item={it} more={i === shown.length - 1 ? more : 0} onOpen={() => onSelectItem(it)} />
      ))}
    </div>
  );
}
