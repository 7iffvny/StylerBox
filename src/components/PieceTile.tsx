import { useCallback, useEffect, useSyncExternalStore, type CSSProperties } from 'react';
import type { WardrobeItem } from '../types';
import { onTile, prepareTiles, tileFor } from '../lib/tiles';

interface PieceTileProps {
  item: WardrobeItem;
  alt?: string;
  className?: string;
  style?: CSSProperties;
}

/** A piece's photo as a small square, for screens that show many. An empty square until it's ready. */
export function PieceTile({ item, alt = '', className, style }: PieceTileProps) {
  const src = useSyncExternalStore(
    useCallback((fn: () => void) => onTile(item.id, fn), [item.id]),
    () => tileFor(item)
  );
  useEffect(() => {
    if (!src) prepareTiles([item]);
  }, [src, item]);
  return <img src={src} alt={alt} className={className} style={style} decoding="async" />;
}
