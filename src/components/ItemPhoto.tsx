import { useState, type ImgHTMLAttributes, type SyntheticEvent } from 'react';
import { edgeColor, needsWholeView } from '../lib/photoFit';

interface Fit {
  src: string | undefined;
  backdrop?: string;
}

/**
 * A piece's photo in a 3:4 frame. A photo of another shape (a wide cap shot) is shown whole
 * instead of cropped, on its own backdrop colour so the gap above and below blends in.
 */
export function ItemPhoto({ src, className, style, onLoad, ...rest }: ImgHTMLAttributes<HTMLImageElement>) {
  const [fit, setFit] = useState<Fit | null>(null);
  const whole = fit !== null && fit.src === src;

  const handleLoad = (e: SyntheticEvent<HTMLImageElement>) => {
    onLoad?.(e);
    const img = e.currentTarget;
    if (!needsWholeView(img.naturalWidth, img.naturalHeight)) {
      setFit(null);
      return;
    }
    let backdrop: string | undefined;
    try {
      const size = 40;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(img, 0, 0, size, size);
        const wide = img.naturalWidth / img.naturalHeight > 3 / 4;
        backdrop = edgeColor(ctx.getImageData(0, 0, size, size).data, size, size, wide) ?? undefined;
      }
    } catch {
      // No canvas (or a photo it can't read): the frame's own colour shows.
    }
    setFit({ src, backdrop });
  };

  return (
    <img
      {...rest}
      src={src}
      onLoad={handleLoad}
      className={[className, whole ? 'photo-whole' : ''].filter(Boolean).join(' ') || undefined}
      style={whole && fit?.backdrop ? { ...style, backgroundColor: fit.backdrop } : style}
    />
  );
}
