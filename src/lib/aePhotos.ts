// American Eagle's (and Aerie's) product photos. Its image server is open to other sites,
// and each photo is named after the product page's id ("0123_5477_342": style and colour),
// which an order PDF links every piece to. So an import keeps that id on the piece, and the
// sharp photo comes straight from it instead of the small one printed in the order.
import type { Box } from './orderParse';

const AE_ID = /^\d{4}_\d{4}_\d{3}$/;

export function isAmericanEagle(brand: string | undefined): boolean {
  return /american\s*eagle|^ae$|^aerie$/i.test(brand?.trim() ?? '');
}

export function isAeImageId(id: string | undefined): id is string {
  return AE_ID.test(id?.trim() ?? '');
}

/** The id in a product page's address, like ae.com/us/en/p/0123_5477_342 (any slug before it). */
export function aeImageIdFromUrl(url: string): string | undefined {
  const match = url.match(/^https?:\/\/(?:www\.)?ae\.com\/[^?#]*\/p\/(?:[^/?#]+\/)*(\d{4}_\d{4}_\d{3})(?:[/?#]|$)/i);
  return match?.[1];
}

/** The front photo, 1400 x 1796 (a 0.78 shape). */
export function aePhotoUrl(id: string): string {
  return `https://s7d2.scene7.com/is/image/aeo/${id.trim()}_f?wid=1400&fmt=jpeg&qlt=88`;
}

export const AE_RATIO = 1400 / 1796;

export function aeProductUrl(id: string): string {
  return `https://www.ae.com/us/en/p/${id.trim()}`;
}

/** A link on an order page, in the page picture's pixels. */
export interface PageLink {
  url: string;
  top: number;
  bottom: number;
}

/**
 * The store photo id for a piece read off an order page: from the product link beside its
 * text (the order links each piece's photo and name). Links that cover more of the piece's
 * text win, so a neighbour's link just above or below never does.
 */
export function aeImageIdNear(box: Box, links: PageLink[]): string | undefined {
  let best: { id: string; overlap: number } | undefined;
  for (const link of links) {
    const id = aeImageIdFromUrl(link.url);
    if (!id) continue;
    const overlap = Math.min(box.y1, link.bottom) - Math.max(box.y0, link.top);
    if (overlap > 0 && (!best || overlap > best.overlap)) best = { id, overlap };
  }
  return best?.id;
}
