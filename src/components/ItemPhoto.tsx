import { useState, type ImgHTMLAttributes, type SyntheticEvent } from 'react';
import { choosePhotoFit, needsWholeView } from '../lib/photoFit';

interface Fit {
  src: string | undefined;
  backdrop?: string;
}

/**
 * A piece's photo in a 3:4 frame. A photo of another shape fills the frame when that only
 * trims backdrop, and is shown whole (a wide cap shot) only when filling would cut the piece,
 * on its own edge colour so the gap blends in. See choosePhotoFit.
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
    try {
      // A small copy in the photo's own shape is enough to tell backdrop from piece.
      const w = 64;
      const h = Math.max(8, Math.round((w * img.naturalHeight) / img.naturalWidth));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('No canvas');
      ctx.drawImage(img, 0, 0, w, h);
      const chosen = choosePhotoFit(ctx.getImageData(0, 0, w, h).data, w, h);
      setFit(chosen.whole ? { src, backdrop: chosen.backdrop } : null);
    } catch {
      // A photo the canvas can't read fills the frame: a trimmed edge beats a band.
      setFit(null);
    }
  };

  return (
    <img
      {...rest}
      src={src}
      onLoad={handleLoad}
      className={[className, whole ? 'photo-whole' : ''].filter(Boolean).join(' ') || undefined}
      style={whole && fit?.backdrop ? { ...style, background: fit.backdrop } : style}
    />
  );
}
