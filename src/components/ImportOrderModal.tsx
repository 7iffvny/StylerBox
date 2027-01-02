import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, FileText, Loader2, Upload, X } from 'lucide-react';
import type { AppSettings, Category, WardrobeItem } from '../types';
import { CATEGORIES, NAMED_COLORS, SUBCATEGORIES } from '../lib/constants';
import {
  blobToDataUrl,
  computeFingerprintFromImage,
  dataUrlToProcessedImages,
  getColorHexByName,
  inferColorsFromFingerprint,
  loadImageElement,
  swatchImage,
} from '../lib/vision';
import { generateId, toLocalDateKey } from '../lib/db';
import { guessSeasons } from '../lib/seasons';
import {
  canFindStorePhoto,
  findStorePhoto,
  productLinkNear,
  storeCodes,
  storeFor,
  storeForLink,
  storeProductPage,
  type PieceRef,
} from '../lib/stores';
import { readOrderScreenshot, type ReadOrderResult } from '../lib/orderOcr';
import { isOrderFile, isPdfFile, MAX_PDF_PAGES, PdfLockedError, pdfToPageImages, type PageLink } from '../lib/orderPdf';
import type { SpottedOrder } from '../lib/orderSpot';
import { brandFor, normalizeSize, piecesFromAI, type Box, type OcrLine } from '../lib/orderParse';
import { extractOrderPiecesWithAI, isAIConfigured, recheckOrderPieceWithAI } from '../lib/ai';
import { checkPiece, takeFixes, type CheckField, type Problem } from '../lib/orderCheck';
import { pieceText } from '../lib/orderRead';
import { applyImportFixes, fixesFrom, loadImportFixes, upsertImportFix, type FixablePiece, type FixField } from '../lib/importFixes';
import { fillMissingDetails, findDuplicates, mergeScreenshotPieces, missingDetails } from '../lib/orderMatch';
import { useModalBehavior } from '../hooks/useModalBehavior';
import { usePasteListener } from '../hooks/usePasteListener';

interface ImportOrderModalProps {
  existingItems: WardrobeItem[];
  settings: AppSettings;
  /** New pieces to add, and owned pieces with their missing details filled in. */
  onSave: (items: WardrobeItem[], updated: WardrobeItem[]) => Promise<void> | void;
  onClose: () => void;
  /** An order found in a picture uploaded on Add to wardrobe, already read. */
  start?: SpottedOrder | null;
  /** That picture wasn't an order after all: use it as the piece's photo. */
  onUseAsPhoto?: (dataUrl: string) => void;
}

interface Row {
  key: string;
  include: boolean;
  name: string;
  category: Category;
  subcategory: string;
  size: string;
  price: string;
  productCode: string;
  colorCode: string;
  colorName: string;
  colors: string[];
  sku: string;
  /** The day it was bought, YYYY-MM-DD, or '' when the screenshot didn't show it. */
  purchasedAt: string;
  screenshotPhoto: string | null;
  storePhoto: string | null;
  /** The piece's product page, from the link beside it in an order PDF. */
  purchaseUrl: string;
  useScreenshotPhoto: boolean;
  findingPhoto: boolean;
  /** For a piece already owned: fill in what the owned one is missing. */
  update: boolean;
  /** The order says it was returned, refunded, exchanged or cancelled. */
  returned: boolean;
  /** The piece's own lines from the order, which the import's check reads it against. */
  pieceText: string;
  /** The main colours of its photo, read on the device, most first; null until read. */
  photoColors: Array<{ hex: string; weight: number }> | null;
  /** Fields she said look right, so the check stops marking them. */
  confirmed: CheckField[];
  /** Fields AI read again and fixed, after the first reading failed the check. */
  aiFixed: CheckField[];
  /** AI is reading this piece again. */
  rechecking: boolean;
  /** What the import first read, before any fix: her changes from it are remembered. */
  read: FixablePiece;
  /** Parts changed by a fix she made on an earlier import from this store. */
  remembered: FixField[];
}

const FIELD_LABELS: Record<CheckField, string> = {
  name: 'Name',
  category: 'Category',
  color: 'Color',
  size: 'Size',
  price: 'Price',
};

/** What looks wrong with a row, apart from what she said looks right. */
function rowProblems(row: Row): Problem[] {
  return checkPiece(row, { text: row.pieceText, photoColors: row.photoColors ?? undefined }).filter(
    (p) => !row.confirmed.includes(p.field)
  );
}

/** The main colours of a photo, most first. */
async function photoColorsOf(src: string): Promise<Array<{ hex: string; weight: number }>> {
  return computeFingerprintFromImage(await loadImageElement(src)).dominantColors;
}

/** At most this many pieces are read again by AI per import, to stay well inside free limits. */
const MAX_AI_RECHECKS = 8;

type Stage = 'pick' | 'reading' | 'review';

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

/** What the store list needs to know about a row to find its photo. */
function pieceRef(row: Row, brand: string): PieceRef {
  return {
    brand: brand.trim() || undefined,
    productCode: row.productCode.trim() || undefined,
    colorCode: row.colorCode.trim() || undefined,
    purchaseUrl: row.purchaseUrl || undefined,
  };
}

/**
 * The product link and codes to save on the piece: the order's own link, or the store's page
 * worked out from its codes, plus any codes the link gives that the order text didn't.
 */
function storeDetails(row: Row, brand: string) {
  const piece = pieceRef(row, brand);
  const store = storeFor(piece.brand) ?? storeForLink(piece.purchaseUrl);
  const codes = store ? storeCodes(store, piece) : {};
  return {
    purchaseUrl: row.purchaseUrl || storeProductPage(piece),
    storeImageId: codes.storeImageId,
    productCode: row.productCode.trim() || codes.productCode,
    colorCode: row.colorCode.trim() || codes.colorCode,
  };
}

/**
 * Add several pieces at once from a screenshot of an online order. The text is read on the
 * device, each piece gets its own editable card, and nothing is saved until "Add".
 */
export function ImportOrderModal({ existingItems, settings, onSave, onClose, start, onUseAsPhoto }: ImportOrderModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<Stage>(start ? 'reading' : 'pick');
  // A stray tap outside or Escape shouldn't throw away an order being read or reviewed.
  const closeIfEmpty = () => {
    if (stage === 'pick') onClose();
  };
  const panel = useModalBehavior(closeIfEmpty);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<{ label: string; fraction: number }>({ label: '', fraction: 0 });
  const [error, setError] = useState<string | null>(null);
  const [readText, setReadText] = useState('');
  const [store, setStore] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const [saving, setSaving] = useState(false);

  const updateRow = (key: string, patch: Partial<Row>) =>
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  /**
   * The store's own sharp photo, in place of the small one cut from the order, for any store
   * in the store list that can name it from the piece's codes or product link.
   */
  const findStorePhotos = (list: Row[], storeName: string) => {
    for (const row of list) {
      const piece = pieceRef(row, storeName);
      if (!canFindStorePhoto(piece)) continue;
      updateRow(row.key, { findingPhoto: true });
      findStorePhoto(piece, { thorough: false })
        .then((found) => updateRow(row.key, { storePhoto: found, findingPhoto: false }))
        .catch(() => updateRow(row.key, { findingPhoto: false }));
    }
  };

  const [overlapCount, setOverlapCount] = useState(0);
  const [screenshotCount, setScreenshotCount] = useState(0);
  const [aiReadCount, setAiReadCount] = useState(0);
  const aiReady = isAIConfigured(settings);

  const toRow = (
    item: ReadOrderResult['items'][number],
    include: boolean,
    n: number,
    purchasedAt = '',
    purchaseUrl = '',
    text = ''
  ): Row => ({
    key: `row_${n}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    // A piece the order says went back starts unticked.
    include: include && !item.returned,
    returned: Boolean(item.returned),
    name: item.name,
    category: item.category,
    subcategory: item.subcategory,
    size: item.size ?? '',
    price: item.price !== undefined ? item.price.toFixed(2) : '',
    productCode: item.productCode ?? '',
    colorCode: item.colorCode ?? '',
    colorName: item.colorName ?? '',
    colors: item.colors,
    sku: item.sku ?? '',
    purchasedAt,
    screenshotPhoto: item.screenshotPhoto,
    storePhoto: null,
    purchaseUrl,
    useScreenshotPhoto: false,
    findingPhoto: false,
    update: true,
    pieceText: text,
    photoColors: null,
    confirmed: [],
    aiFixed: [],
    rechecking: false,
    read: { name: item.name, colorName: item.colorName ?? '', colors: item.colors, category: item.category, subcategory: item.subcategory },
    remembered: [],
  });

  /**
   * The import's own check: reads each new piece's photo colours, then has AI read again,
   * from that piece's own lines only, any piece that fails, taking only fixes that pass.
   * Whatever still fails is marked on the review screen.
   */
  const checkRows = async (list: Row[]) => {
    // The rows as last shown: she may edit them while this runs.
    const latest = async (key: string) => {
      await new Promise((r) => setTimeout(r, 0));
      return rowsRef.current.find((r) => r.key === key);
    };
    for (const row of list) {
      if (!row.screenshotPhoto) continue;
      const colors = await photoColorsOf(row.screenshotPhoto).catch(() => null);
      if (colors?.length) updateRow(row.key, { photoColors: colors });
    }
    if (!aiReady) return;
    let asked = 0;
    for (const { key } of list) {
      const row = await latest(key);
      if (!row || !row.pieceText || asked >= MAX_AI_RECHECKS) continue;
      const problems = rowProblems(row);
      if (!problems.length) continue;
      asked++;
      updateRow(key, { rechecking: true });
      try {
        const raw = await recheckOrderPieceWithAI(
          row.pieceText,
          { name: row.name, colorName: row.colorName, size: row.size, price: row.price, category: row.category, subcategory: row.subcategory },
          problems.map((p) => `${FIELD_LABELS[p.field]}: ${p.message}`),
          settings
        );
        const [reread] = piecesFromAI([raw], row.pieceText);
        // She may have changed it while AI was reading: only fields still failing are fixed.
        const now = (await latest(key)) ?? row;
        const ctx = { text: now.pieceText, photoColors: now.photoColors ?? undefined };
        const { piece, fixed } = takeFixes(now, reread, ctx);
        const changes = fixed.filter((f) => !now.confirmed.includes(f));
        updateRow(key, {
          ...(changes.includes('name') ? { name: piece.name } : {}),
          ...(changes.includes('category') ? { category: piece.category, subcategory: piece.subcategory } : {}),
          ...(changes.includes('color') ? { colorName: piece.colorName ?? '', colors: piece.colors } : {}),
          ...(changes.includes('size') ? { size: String(piece.size ?? '') } : {}),
          ...(changes.includes('price') ? { price: Number(piece.price).toFixed(2) } : {}),
          aiFixed: changes,
          rechecking: false,
        });
      } catch (err) {
        console.warn('AI re-check failed', err);
        updateRow(key, { rechecking: false });
      }
    }
  };

  /**
   * Reads one or more screenshots or PDFs of an order, one after another, and merges them
   * into one list. Each PDF page is read like a screenshot. With `append`, adds to the pieces
   * already on the review screen.
   */
  const handleScreenshots = async (picked: Blob[], append = false, alreadyRead?: ReadOrderResult) => {
    const files = picked.filter(isOrderFile);
    if (!files.length) {
      setError("That file isn't a screenshot or PDF. Use a PNG, JPG or PDF of your order.");
      return;
    }
    setError(null);
    const keptRows = append ? rows : [];
    let storeName = append ? store : '';
    let texts = append ? readText : '';
    let overlaps = append ? overlapCount : 0;
    let failed = 0;
    let aiReads = 0;
    const newRows: Row[] = [];
    // A long order's later screenshots often don't show the date, so they take the first one found.
    let batchDate = append ? keptRows.find((r) => r.purchasedAt)?.purchasedAt ?? '' : '';
    setStage('reading');
    // PDFs become one picture per page first, so every page is read just like a screenshot.
    const pages: string[] = [];
    // Each page's links (PDFs only), to find the store's photo id beside each piece.
    const pageLinks: PageLink[][] = [];
    // Each PDF page drawn bigger when its photos hold more detail, to cut the photos from.
    const sharpPages: Array<string | null> = [];
    // Where each PDF page draws its pictures; undefined for a screenshot.
    const pagePhotos: Array<Box[] | undefined> = [];
    const pageText: Array<OcrLine[] | undefined> = [];
    const notes: string[] = [];
    for (const file of files) {
      if (!isPdfFile(file)) {
        pages.push(await blobToDataUrl(file));
        pageLinks.push([]);
        sharpPages.push(null);
        pagePhotos.push(undefined);
        pageText.push(undefined);
        continue;
      }
      setProgress({ label: 'Opening the PDF…', fraction: 0.02 });
      try {
        const pdf = await pdfToPageImages(file, (done, total) =>
          setProgress({ label: `Opening the PDF: page ${done} of ${total}…`, fraction: 0.02 })
        );
        pages.push(...pdf.pages);
        pageLinks.push(...pdf.pages.map((_, n) => pdf.links[n] ?? []));
        sharpPages.push(...pdf.pages.map((_, n) => pdf.sharp[n] ?? null));
        pagePhotos.push(...pdf.pages.map((_, n) => pdf.photos[n] ?? []));
        pageText.push(...pdf.pages.map((_, n) => pdf.text[n] ?? []));
        if (pdf.totalPages > pdf.pages.length) {
          notes.push(`Only the first ${MAX_PDF_PAGES} of the PDF's ${pdf.totalPages} pages were read.`);
        }
      } catch (err) {
        console.error(err);
        failed++;
        notes.push(
          err instanceof PdfLockedError
            ? "That PDF is password-protected, so it can't be read. Save or print it again without a password."
            : "Couldn't open that PDF. It may be damaged; try saving it again, or use screenshots."
        );
      }
    }
    const total = pages.length + failed;
    for (let i = 0; i < pages.length; i++) {
      const prefix = pages.length > 1 ? `Page ${i + 1} of ${pages.length}: ` : '';
      try {
        const dataUrl = pages[i];
        const result = alreadyRead ?? await readOrderScreenshot(
          dataUrl,
          (label, fraction) => setProgress({ label: prefix + label, fraction: (i + fraction) / pages.length }),
          pagePhotos[i] ? { sharp: sharpPages[i], pictures: pagePhotos[i], text: pageText[i] } : undefined
        );
        texts = [texts, result.text].filter(Boolean).join('\n\n');
        // A layout the built-in reader doesn't know: ask the AI key from Settings, sending only the text.
        if (!result.items.length && aiReady && result.text.trim()) {
          setProgress({ label: `${prefix}Asking AI to sort out this layout…`, fraction: (i + 0.97) / pages.length });
          try {
            const pieces = piecesFromAI(await extractOrderPiecesWithAI(result.text, settings), result.text);
            if (pieces.length) {
              // The AI only saw the text; the photos are cut from beside each piece's name.
              const photos = result.photosFor(pieces.map((p) => p.name));
              result.items = pieces.map((p, k) => ({ ...p, screenshotPhoto: photos[k] }));
              aiReads++;
            }
          } catch (err) {
            console.warn('AI order reading failed', err);
          }
        }
        if (!storeName && result.store) storeName = result.store;
        if (!batchDate && result.orderDate) batchDate = result.orderDate;
        const screenshotDate = result.orderDate ?? '';
        // Where screenshots overlap, a piece already read from an earlier one is counted once.
        const earlier = [...keptRows, ...newRows];
        const { added, overlapping } = mergeScreenshotPieces(earlier, result.items);
        overlaps += overlapping;
        // Pieces already in the wardrobe, or repeated in the order, start unticked.
        const dupes = findDuplicates(existingItems, [...earlier, ...added]).slice(earlier.length);
        added.forEach((item, j) =>
          newRows.push(
            toRow(
              item,
              !dupes[j].owned && dupes[j].repeatOf === undefined,
              earlier.length + j,
              screenshotDate,
              productLinkNear(item.box, pageLinks[i] ?? []) ?? '',
              // A piece AI found from the whole text has no place on the page of its own.
              item.box.x1 > item.box.x0 ? pieceText(item, result.lines) : ''
            )
          )
        );
      } catch (err) {
        console.error(err);
        failed++;
      }
    }
    setReadText(texts);
    setOverlapCount(overlaps);
    setScreenshotCount((c) => (append ? c : 0) + total - failed);
    setAiReadCount((c) => (append ? c : 0) + aiReads);
    if (failed === total) {
      setError(
        notes[0] ??
          (total > 1
            ? "Couldn't read those screenshots. Check you're online the first time you use this, then try again."
            : "Couldn't read that screenshot. Check you're online the first time you use this, then try again.")
      );
      if (!append) setStage('pick');
      else setStage('review');
      return;
    }
    const pageFailures = failed - notes.filter((n) => !n.startsWith('Only')).length;
    const problems = [
      ...notes,
      ...(pageFailures > 0 ? [`Couldn't read ${pageFailures} of ${total} pages. The rest are below.`] : []),
    ];
    setError(problems.length ? problems.join(' ') : null);
    // No store name in the text: the product links may say whose it is.
    if (!storeName) storeName = newRows.map((r) => storeForLink(r.purchaseUrl)?.name).find(Boolean) ?? '';
    setStore(storeName);
    for (const row of newRows) if (!row.purchasedAt) row.purchasedAt = batchDate;
    // Fixes she made on earlier imports from this store.
    const fixes = loadImportFixes();
    for (const [k, row] of newRows.entries()) {
      const { piece, applied } = applyImportFixes(row, storeName, fixes);
      newRows[k] = { ...piece, remembered: applied };
    }
    setRows([...keptRows, ...newRows]);
    setStage('review');
    findStorePhotos(newRows, storeName);
    void checkRows(newRows);
  };

  const startedRef = useRef(false);
  useEffect(() => {
    if (!start || startedRef.current) return;
    startedRef.current = true;
    void handleScreenshots([start.file], false, start.read);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start]);

  const startOver = () => {
    setRows([]);
    setStore('');
    setReadText('');
    setOverlapCount(0);
    setScreenshotCount(0);
    setAiReadCount(0);
    setError(null);
    setStage('pick');
  };

  // Paste a screenshot or PDF straight from the clipboard (not while one is being read).
  usePasteListener((e) => {
    const files = Array.from(e.clipboardData?.files ?? []).filter(isOrderFile);
    if (files.length) {
      e.preventDefault();
      void handleScreenshots(files, stage === 'review' && rows.length > 0);
    }
  }, stage !== 'reading');

  const photoFor = (row: Row) => (row.useScreenshotPhoto ? row.screenshotPhoto : row.storePhoto ?? row.screenshotPhoto);

  const buildItem = async (row: Row): Promise<WardrobeItem> => {
    const now = new Date().toISOString();
    const photo = photoFor(row);
    const processed = photo ? await dataUrlToProcessedImages(photo).catch(() => null) : null;
    const fromPhoto = processed ? inferColorsFromFingerprint(processed.fingerprint) : null;
    const colors = row.colors.length ? row.colors : fromPhoto?.colors ?? ['Neutral'];
    const primaryHex = row.colors[0] ? getColorHexByName(row.colors[0]) : fromPhoto?.primaryHex ?? '#8F9299';
    const image = processed?.imageDataUrl ?? swatchImage(store || row.subcategory, primaryHex);
    const price = Number(row.price);
    const brand = brandFor(store.trim(), row.name);
    const colorNote = row.colorName && !row.colors.some((c) => c.toLowerCase() === row.colorName.toLowerCase());
    const details = storeDetails(row, store.trim());
    return {
      id: generateId('item'),
      name: row.name.trim(),
      category: row.category,
      subcategory: row.subcategory,
      brand: brand || undefined,
      size: normalizeSize(row.size.trim()) || undefined,
      colors,
      primaryHex,
      pattern: 'solid',
      seasons: guessSeasons({ category: row.category, subcategory: row.subcategory, name: row.name }),
      seasonsSource: 'auto',
      occasions: ['casual'],
      notes: colorNote ? `Color: ${[row.colorCode, row.colorName].filter(Boolean).join(' ')}` : undefined,
      price: row.price.trim() && Number.isFinite(price) ? price : undefined,
      purchaseUrl: details.purchaseUrl,
      storeImageId: details.storeImageId,
      productCode: details.productCode,
      colorCode: details.colorCode,
      sku: row.sku.trim() || undefined,
      purchasedAt: /^\d{4}-\d{2}-\d{2}$/.test(row.purchasedAt) ? row.purchasedAt : undefined,
      imageDataUrl: image,
      thumbnailDataUrl: processed?.thumbnailDataUrl ?? image,
      fingerprint: processed?.fingerprint ?? {
        dominantColors: [{ hex: primaryHex, weight: 1 }],
        colorHistogram: Array.from({ length: 48 }, () => 0),
        dHash: '0000000000000000',
        aspectRatio: 1,
        brightness: 0.5,
        saturation: 0.1,
        edgeDensity: 0.1,
      },
      favorite: false,
      wearCount: 0,
      createdAt: now,
      updatedAt: now,
    };
  };

  const duplicates = findDuplicates(existingItems, rows);
  /** What each row would fill in on the piece it matches, if it's already owned. */
  const fills = rows.map((row, i) => {
    const owned = duplicates[i].owned;
    if (!owned) return [];
    const price = Number(row.price);
    const details = storeDetails(row, store);
    return missingDetails(owned, {
      brand: brandFor(store.trim(), row.name) || undefined,
      size: normalizeSize(row.size.trim()) || undefined,
      price: row.price.trim() && Number.isFinite(price) ? price : undefined,
      purchasedAt: row.purchasedAt || undefined,
      productCode: details.productCode,
      colorCode: details.colorCode,
      sku: row.sku.trim() || undefined,
      purchaseUrl: details.purchaseUrl,
      storeImageId: details.storeImageId,
      hasPhoto: Boolean(photoFor(row)),
    });
  });
  const updating = rows.filter((row, i) => !row.include && row.update && fills[i].length > 0);
  const duplicateCount = duplicates.filter((d) => d.owned || d.repeatOf !== undefined).length;
  const chosen = rows.filter((r) => r.include);
  const missingName = chosen.some((r) => !r.name.trim());

  const handleAdd = async () => {
    if ((!chosen.length && !updating.length) || missingName) return;
    setSaving(true);
    try {
      const items: WardrobeItem[] = [];
      for (const row of chosen) items.push(await buildItem(row));
      const updated: WardrobeItem[] = [];
      for (const row of updating) {
        const owned = duplicates[rows.indexOf(row)].owned;
        if (owned) updated.push(fillMissingDetails(owned, await buildItem(row)));
      }
      // Remember what she changed from the first reading, for the next order from this store.
      for (const row of [...chosen, ...updating]) for (const fix of fixesFrom(row.read, row, store)) upsertImportFix(fix);
      await onSave(items, updated);
    } catch (err) {
      console.error(err);
      setError(err instanceof Error && err.message ? err.message : 'Something went wrong saving these pieces. Please try again.');
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={closeIfEmpty}>
      <div ref={panel} className="modal-panel modal-panel-wide" role="dialog" aria-modal="true" aria-label="Import from an order" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">Import from an order</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,application/pdf,.pdf"
          multiple
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            if (files.length) void handleScreenshots(files, stage === 'review' && rows.length > 0);
            e.target.value = '';
          }}
        />

        <div className="modal-body stack-md">
          {error && <div className="alert-banner error">{error}</div>}

          {start && onUseAsPhoto && stage === 'review' && (
            <div className="text-xs muted">
              Your picture looked like an order, so its pieces were read out of it.{' '}
              <button
                type="button"
                className="text-xs muted"
                style={{ textDecoration: 'underline' }}
                disabled={saving}
                onClick={async () => onUseAsPhoto(await blobToDataUrl(start.file))}
              >
                Use the whole picture as a photo instead
              </button>
            </div>
          )}

          {stage === 'pick' && (
            <div
              className={`dropzone ${dragging ? 'dragging' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const files = Array.from(e.dataTransfer.files ?? []);
                if (files.length) void handleScreenshots(files);
              }}
            >
              <div className="empty-icon" style={{ margin: 0, background: 'var(--surface)' }}>
                <FileText size={24} />
              </div>
              <div>
                <div className="fw-600">Add screenshots or a PDF of your order</div>
                <div className="text-xs muted" style={{ marginTop: 3 }}>
                  From an order email or the store's order page, or a receipt saved as a PDF. For a long order, pick
                  all its screenshots at once; pieces that show up in two screenshots or pages are only counted once.
                  {' '}
                  <span className="mouse-only">You can also drop them here, or press Ctrl/Cmd+V to paste. </span>Each piece is filled in for you to check before adding.
                </div>
              </div>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => fileInputRef.current?.click()}>
                <Upload size={14} /> Upload screenshots or PDF
              </button>
              <div className="text-xs muted">Read on your device. Screenshots and PDFs aren't sent anywhere.</div>
            </div>
          )}

          {stage === 'reading' && (
            <div className="empty-state" role="status">
              <Loader2 size={28} className="spin" style={{ margin: '0 auto 12px' }} />
              <div className="fw-600">{progress.label || 'Reading your order…'}</div>
              <div className="order-progress" aria-hidden="true">
                <div style={{ width: `${Math.round(progress.fraction * 100)}%` }} />
              </div>
              <div className="text-xs muted">The first time takes a little longer while the reader downloads.</div>
            </div>
          )}

          {stage === 'review' && rows.length === 0 && (
            <div className="stack-sm">
              <div className="alert-banner warn">
                <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  Couldn't find any pieces in that screenshot. It works best when each piece shows its name with
                  details like Color, Size or a price under it. Try a closer, sharper screenshot.
                  {!aiReady && ' Adding a free Gemini key in Settings lets AI sort out layouts the app doesn\'t know.'}
                </div>
              </div>
              {readText && (
                <details>
                  <summary className="text-xs muted">Text that was read</summary>
                  <pre className="order-read-text">{readText}</pre>
                </details>
              )}
              <button type="button" className="btn btn-secondary btn-sm" onClick={startOver}>
                Try another screenshot
              </button>
            </div>
          )}

          {stage === 'review' && rows.length > 0 && (
            <>
              <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                <div className="text-sm">
                  Found <strong>{rows.length}</strong> {rows.length === 1 ? 'piece' : 'pieces'}
                  {screenshotCount > 1 ? ` in ${screenshotCount} pages` : ''}. Check the details, then add.
                  {aiReadCount > 0 && (
                    <div className="text-xs muted" style={{ marginTop: 3 }}>
                      Sorted out with your AI key from Settings (only the text was sent, not the screenshot). Double-check
                      the details.
                    </div>
                  )}
                  {overlapCount > 0 && (
                    <div className="text-xs muted" style={{ marginTop: 3 }}>
                      {overlapCount} {overlapCount === 1 ? 'piece was' : 'pieces were'} in more than one screenshot and{' '}
                      {overlapCount === 1 ? 'is' : 'are'} only listed once.
                    </div>
                  )}
                </div>
                <label className="field order-store">
                  <span className="field-label">Store</span>
                  <input
                    className="input"
                    placeholder="Uniqlo, Zara…"
                    value={store}
                    onChange={(e) => setStore(e.target.value)}
                    onBlur={() => findStorePhotos(rows.filter((r) => !r.storePhoto), store)}
                  />
                </label>
              </div>

              {duplicateCount > 0 && (
                <div className="alert-banner warn" role="status">
                  <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    {duplicateCount === rows.length ? (
                      <strong>
                        {rows.length === 1 ? 'This piece is' : `All ${rows.length} pieces are`} already in your wardrobe.
                      </strong>
                    ) : (
                      <strong>
                        {duplicateCount} of {rows.length} pieces {duplicateCount === 1 ? 'is' : 'are'} already in your
                        wardrobe or repeated.
                      </strong>
                    )}{' '}
                    {duplicateCount === 1 ? "It's" : "They're"} unticked so {duplicateCount === 1 ? "it isn't" : "they aren't"} added
                    twice. Tick one if you really own another.
                    {updating.length > 0 &&
                      ` ${updating.length === 1 ? 'One has' : `${updating.length} have`} details your piece is missing, which will be filled in.`}
                  </div>
                </div>
              )}

              {rows.map((row, index) => {
                const photo = photoFor(row);
                const { owned, repeatOf } = duplicates[index];
                const fill = fills[index];
                const problems = rowProblems(row);
                const warn = new Set(problems.map((p) => p.field));
                return (
                  <div
                    key={row.key}
                    className={`card card-pad order-row ${row.include || updating.includes(row) ? '' : 'order-row-off'} ${owned || repeatOf !== undefined ? 'order-row-dupe' : ''}`}
                  >
                    <div className="order-photo">
                      {photo ? (
                        <img src={photo} alt={row.name} />
                      ) : (
                        <div className="order-photo-empty">{row.findingPhoto ? <Loader2 size={18} className="spin" /> : 'No photo'}</div>
                      )}
                      {row.storePhoto && row.screenshotPhoto && (
                        <button
                          type="button"
                          className="text-xs muted"
                          style={{ textDecoration: 'underline' }}
                          onClick={() => updateRow(row.key, { useScreenshotPhoto: !row.useScreenshotPhoto })}
                        >
                          {row.useScreenshotPhoto ? 'Store photo' : 'Screenshot photo'}
                        </button>
                      )}
                    </div>
                    <div className="order-head stack-sm">
                      <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                        <label className="row-wrap text-sm fw-600 order-check">
                          <input
                            type="checkbox"
                            checked={row.include}
                            onChange={(e) => updateRow(row.key, { include: e.target.checked })}
                          />
                          Add this piece
                        </label>
                        {owned ? (
                          <span className="order-owned">
                            <AlertTriangle size={14} /> Already in your wardrobe{owned.name !== row.name ? `: ${owned.name}` : ''}
                          </span>
                        ) : repeatOf !== undefined ? (
                          <span className="order-owned">
                            <AlertTriangle size={14} /> Same as piece {repeatOf + 1} above
                          </span>
                        ) : row.returned ? (
                          <span className="order-owned">
                            <AlertTriangle size={14} /> Returned, per the order
                          </span>
                        ) : null}
                      </div>
                      {owned && fill.length > 0 && (
                        <label className="row-wrap text-sm order-check order-fill">
                          <input
                            type="checkbox"
                            checked={row.update && !row.include}
                            onChange={(e) =>
                              updateRow(row.key, e.target.checked ? { update: true, include: false } : { update: false })
                            }
                          />
                          <span>
                            Fill in what's missing on your piece: <strong>{fill.join(', ')}</strong>
                          </span>
                        </label>
                      )}
                      <label className="field">
                        <span className="field-label">Item name</span>
                        <input
                          className={`input ${warn.has('name') ? 'input-warn' : ''}`}
                          value={row.name}
                          onChange={(e) => updateRow(row.key, { name: e.target.value })}
                        />
                      </label>
                      {row.rechecking ? (
                        <div className="order-checks">
                          <Loader2 size={14} className="spin" /> Something looked off, so AI is reading this piece again…
                        </div>
                      ) : problems.length > 0 ? (
                        <div className="order-checks" role="status">
                          <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                          <div>
                            <strong>Check this:</strong>{' '}
                            {problems.map((p) => `${FIELD_LABELS[p.field]}: ${p.message.charAt(0).toLowerCase()}${p.message.slice(1)}`).join('. ')}.
                          </div>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => updateRow(row.key, { confirmed: [...row.confirmed, ...problems.map((p) => p.field)] })}
                          >
                            Looks right
                          </button>
                        </div>
                      ) : row.remembered.length > 0 ? (
                        <div className="text-xs muted">
                          <Check size={12} /> Used your fix from an earlier order for the{' '}
                          {row.remembered.map((f) => (f === 'colors' ? 'color' : f)).join(' and ')}.
                        </div>
                      ) : row.aiFixed.length > 0 ? (
                        <div className="text-xs muted">
                          <Check size={12} /> AI fixed the {row.aiFixed.map((f) => FIELD_LABELS[f].toLowerCase()).join(' and ')} after a check.
                        </div>
                      ) : null}
                    </div>
                    <div className="order-fields stack-sm">
                      <div className="order-grid order-grid-3">
                        <label className="field">
                          <span className="field-label">Category</span>
                          <select
                            className={`input ${warn.has('category') ? 'input-warn' : ''}`}
                            value={row.category}
                            onChange={(e) => {
                              const category = e.target.value as Category;
                              updateRow(row.key, { category, subcategory: SUBCATEGORIES[category][0] });
                            }}
                          >
                            {CATEGORIES.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="field">
                          <span className="field-label">Type</span>
                          <select
                            className="input"
                            value={row.subcategory}
                            onChange={(e) => updateRow(row.key, { subcategory: e.target.value })}
                          >
                            {SUBCATEGORIES[row.category].map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="field">
                          <span className="field-label">Bought on</span>
                          <input
                            className="input"
                            type="date"
                            max={toLocalDateKey()}
                            value={row.purchasedAt}
                            onChange={(e) => updateRow(row.key, { purchasedAt: e.target.value })}
                          />
                        </label>
                      </div>
                      <div className="order-grid order-grid-3">
                        <label className="field">
                          <span className="field-label">
                            {row.category === 'shoes' || row.colors.length > 1 ? 'Main color' : 'Color'}
                          </span>
                          <select
                            className={`input ${warn.has('color') ? 'input-warn' : ''}`}
                            value={row.colors[0] ?? ''}
                            onChange={(e) =>
                              updateRow(row.key, {
                                // Changing the main colour keeps the second one.
                                colors: [e.target.value, ...row.colors.slice(1)]
                                  .filter(Boolean)
                                  .filter((c, i, all) => all.indexOf(c) === i),
                              })
                            }
                          >
                            <option value="">{row.colorName ? `${titleCase(row.colorName)} (pick)` : 'From photo'}</option>
                            {NAMED_COLORS.map((c) => (
                              <option key={c.name} value={c.name}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        {(row.category === 'shoes' || row.colors.length > 1) && (
                          <div className="field">
                            <span className="field-label">Other colors</span>
                            <div className="order-colors">
                              {row.colors.slice(1).map((c) => (
                                <span key={c} className="chip order-color-chip">
                                  <span className="color-dot" style={{ background: getColorHexByName(c) }} />
                                  {c}
                                  <button
                                    type="button"
                                    aria-label={`Remove ${c}`}
                                    onClick={() => updateRow(row.key, { colors: row.colors.filter((x) => x !== c) })}
                                  >
                                    <X size={12} />
                                  </button>
                                </span>
                              ))}
                              <select
                                className="input order-color-add"
                                value=""
                                aria-label="Add a color"
                                onChange={(e) =>
                                  e.target.value &&
                                  updateRow(row.key, {
                                    colors: [...row.colors, e.target.value].filter((c, i, all) => all.indexOf(c) === i),
                                  })
                                }
                              >
                                <option value="">{row.colors.length > 1 ? '+ Add' : 'None, + Add'}</option>
                                {NAMED_COLORS.filter((c) => !row.colors.includes(c.name)).map((c) => (
                                  <option key={c.name} value={c.name}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        )}
                        <label className="field">
                          <span className="field-label">Size</span>
                          <input
                            className={`input ${warn.has('size') ? 'input-warn' : ''}`}
                            value={row.size}
                            onChange={(e) => updateRow(row.key, { size: e.target.value })}
                          />
                        </label>
                        <label className="field">
                          <span className="field-label">Price ($)</span>
                          <input
                            className={`input ${warn.has('price') ? 'input-warn' : ''}`}
                            inputMode="decimal"
                            value={row.price}
                            onChange={(e) => updateRow(row.key, { price: e.target.value })}
                          />
                        </label>
                      </div>
                      <details className="more-details">
                        <summary>
                          More details
                          <span className="text-xs muted">
                            {[row.productCode && `Product ID ${row.productCode}`, row.colorCode && `Color ${row.colorCode}`, row.sku && `SKU ${row.sku}`]
                              .filter(Boolean)
                              .join(' · ') || 'Product ID, color code, SKU'}
                          </span>
                        </summary>
                        <div className="order-grid order-grid-3">
                        <label className="field">
                          <span className="field-label">Product ID</span>
                          <input className="input" value={row.productCode} onChange={(e) => updateRow(row.key, { productCode: e.target.value })} />
                        </label>
                        <label className="field">
                          <span className="field-label">Color Code</span>
                          <input className="input" value={row.colorCode} onChange={(e) => updateRow(row.key, { colorCode: e.target.value })} />
                        </label>
                        <label className="field">
                          <span className="field-label">SKU</span>
                          <input
                            className="input"
                            placeholder="Optional"
                            value={row.sku}
                            onChange={(e) => updateRow(row.key, { sku: e.target.value })}
                          />
                        </label>
                        </div>
                      </details>
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>

        {stage === 'review' && rows.length > 0 && (
          <div className="modal-footer order-footer">
            {missingName && <span className="text-xs muted">Every piece needs a name.</span>}
            <button type="button" className="btn btn-ghost" onClick={startOver} disabled={saving}>
              Start over
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => fileInputRef.current?.click()}
              disabled={saving}
            >
              <Upload size={16} /> Add more screenshots or PDFs
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleAdd}
              disabled={saving || (!chosen.length && !updating.length) || missingName}
            >
              {saving ? <Loader2 size={16} className="spin" /> : <Check size={16} />}
              {[
                chosen.length || !updating.length ? `Add ${chosen.length} ${chosen.length === 1 ? 'piece' : 'pieces'}` : '',
                updating.length ? `${chosen.length ? 'update' : 'Update'} ${updating.length}` : '',
              ]
                .filter(Boolean)
                .join(', ')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
