import type { WardrobeItem } from '../types';

interface OutfitCollageProps {
  pieces: WardrobeItem[];
  onSelectItem: (item: WardrobeItem) => void;
}

/** Up to four pieces of a look side by side; tap one to open it. */
export function OutfitCollage({ pieces, onSelectItem }: OutfitCollageProps) {
  const shown = pieces.slice(0, 4);
  const countClass = shown.length === 1 ? 'count-1' : shown.length === 3 ? 'count-3' : '';
  return (
    <div className={`outfit-collage ${countClass}`}>
      {shown.map((it) => (
        <img
          key={it.id}
          src={it.thumbnailDataUrl || it.imageDataUrl}
          alt={it.name}
          style={{ cursor: 'pointer' }}
          onClick={() => onSelectItem(it)}
        />
      ))}
    </div>
  );
}
