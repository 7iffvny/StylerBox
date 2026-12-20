// Abercrombie & Fitch's product photos. Its image server is open, but each photo is named
// after a "KIC" id whose middle number can't be worked out from the order's Store Item
// number (125-294-00426-900 is KIC_125-6294-00426-900), and the product pages that list it
// are behind a bot check. So the id is saved on the piece, and the photo fetched from it.

/** "KIC_" + department, class, style and colour, like KIC_118-5127-00264-336. */
const KIC = /^KIC_\d{3}-\d{4,5}-\d{4,5}-\d{3}$/;

export function isAbercrombie(brand: string | undefined): boolean {
  return /abercrombie|^a\s*&\s*f$/i.test(brand?.trim() ?? '');
}

export function isAnfImageId(id: string | undefined): id is string {
  return KIC.test(id?.trim() ?? '');
}

/** The photo of the piece flat on its grey backdrop, 1600 x 2000. */
export function anfPhotoUrl(id: string): string {
  return `https://img.abercrombie.com/is/image/anf/${id.trim()}_prod1?policy=product-extra-large`;
}

