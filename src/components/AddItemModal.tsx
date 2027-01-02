import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Link2,
  Loader2,
  Sparkles,
  Undo2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  Category,
  Occasion,
  OnlineProductResult,
  Pattern,
  Season,
  SeasonsSource,
  VisualFingerprint,
  WardrobeItem,
} from '../types';
import {
  CATEGORIES,
  CATEGORY_LABEL,
  NAMED_COLORS,
  OCCASIONS,
  PATTERNS,
  SEASONS,
  SUBCATEGORIES,
} from '../lib/constants';
import {
  dataUrlToProcessedImages,
  fileToCompressedImages,
  getColorHexByName,
  inferColorsFromFingerprint,
  swatchImage,
} from '../lib/vision';
import { checkOwned } from '../lib/ownedCheck';
import { photoScores } from '../lib/photoAlike';
import { analyzeGarmentWithAI, isAIConfigured } from '../lib/ai';
import { generateId } from '../lib/db';
import { canReguessSeasons, guessSeasons, sortSeasons } from '../lib/seasons';
import { CameraCapture } from './CameraCapture';
import { normalizeSize } from '../lib/orderParse';
import { photoFromOrder, spotOrder, type SpottedOrder } from '../lib/orderSpot';
import { useModalBehavior } from '../hooks/useModalBehavior';
import { usePasteListener } from '../hooks/usePasteListener';
import { findUniqloPhoto, importProductLink, isUniqlo, photoMissMessage, uniqloProductUrl } from '../lib/linkImport';
import { skuForSize } from '../lib/productCodes';
import { cleanPhoto, loadAutoClean, saveAutoClean } from '../lib/backgroundRemoval';

interface AddItemModalProps {
  existingItems: WardrobeItem[];
  editItem?: WardrobeItem | null;
  initialImageDataUrl?: string | null;
  initialName?: string;
  initialProduct?: OnlineProductResult | null;
  settings: AppSettings;
  /** Rejects when the piece couldn't be saved; the form then says why and stays open. */
  onSave: (item: WardrobeItem) => Promise<void>;
  /** An order screenshot was uploaded as a new piece's photo: read its pieces instead. */
  onOrderFound?: (order: SpottedOrder) => void;
  onClose: () => void;
}

export function AddItemModal({
  existingItems,
  editItem,
  initialImageDataUrl,
  initialName,
  initialProduct,
  settings,
  onSave,
  onOrderFound,
  onClose,
}: AddItemModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mobileCameraRef = useRef<HTMLInputElement>(null);

  const [showCamera, setShowCamera] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [processingImg, setProcessingImg] = useState(false);
  /** Reading a screenshot, to see whether it's an order. */
  const [checkingOrder, setCheckingOrder] = useState(false);
  const [photoNote, setPhotoNote] = useState<string | null>(null);
  /** Counts the photos picked, so a slow read of an earlier one (or after closing) is dropped. */
  const pickRef = useRef(0);
  useEffect(() => () => void pickRef.current++, []);
  const [analyzingAI, setAnalyzingAI] = useState(false);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const [imageDataUrl, setImageDataUrl] = useState(editItem?.imageDataUrl || '');
  const [thumbnailDataUrl, setThumbnailDataUrl] = useState(editItem?.thumbnailDataUrl || '');
  const [fingerprint, setFingerprint] = useState<VisualFingerprint | null>(
    editItem?.fingerprint || null
  );
  /** The photo before its background was removed; empty when the photo is untouched. */
  const [originalImage, setOriginalImage] = useState(editItem?.originalImageDataUrl || '');
  const [autoClean, setAutoClean] = useState(loadAutoClean);
  const [cleaning, setCleaning] = useState(false);
  const [cleanError, setCleanError] = useState<string | null>(null);

  const [name, setName] = useState(
    editItem?.name || initialProduct?.title || initialName || ''
  );
  /** The piece's name from the store or typed by the user (never a guessed one). Guides AI Auto-Tag. */
  const knownPieceRef = useRef(editItem?.name || initialProduct?.title || initialName || '');
  /** True when the category and type came from the saved piece, the store or her own pick. */
  const categoryKnownRef = useRef(Boolean(editItem || initialProduct?.category));
  const [category, setCategory] = useState<Category>(
    editItem?.category || initialProduct?.category || 'tops'
  );
  const [subcategory, setSubcategory] = useState(
    editItem?.subcategory ||
      initialProduct?.subcategory ||
      SUBCATEGORIES[initialProduct?.category || 'tops'][0]
  );
  const [brand, setBrand] = useState(
    editItem?.brand || initialProduct?.brand || ''
  );
  const [size, setSize] = useState(editItem?.size || '');
  const [price, setPrice] = useState(
    editItem?.price
      ? String(editItem.price)
      : initialProduct?.price
      ? String(initialProduct.price)
      : ''
  );
  const [colors, setColors] = useState<string[]>(
    editItem?.colors || initialProduct?.colors || []
  );
  const [primaryHex, setPrimaryHex] = useState(
    editItem?.primaryHex ||
      (initialProduct?.colors?.[0]
        ? getColorHexByName(initialProduct.colors[0])
        : '#8F9299')
  );
  const [pattern, setPattern] = useState<Pattern>(editItem?.pattern || 'solid');
  const [seasons, setSeasons] = useState<Season[]>(
    () =>
      (editItem && (canReguessSeasons(editItem) ? guessSeasons(editItem) : editItem.seasons)) ||
      guessSeasons({
        category: initialProduct?.category || 'tops',
        subcategory: initialProduct?.subcategory,
        name: initialProduct?.title || initialName,
      })
  );
  // 'auto' seasons follow the name, type and fabric as they change; AI or her own taps stop that.
  const [seasonsSource, setSeasonsSource] = useState<SeasonsSource>(() => {
    if (!editItem) return 'auto';
    return canReguessSeasons(editItem) ? 'auto' : editItem.seasonsSource ?? 'manual';
  });
  const [occasions, setOccasions] = useState<Occasion[]>(
    editItem?.occasions || ['casual']
  );
  const [notes, setNotes] = useState(editItem?.notes || '');
  const [purchaseUrl, setPurchaseUrl] = useState(
    editItem?.purchaseUrl || initialProduct?.productUrl || ''
  );
  const [productCode, setProductCode] = useState(editItem?.productCode || initialProduct?.productCode || '');
  const [colorCode, setColorCode] = useState(editItem?.colorCode || initialProduct?.colorCode || '');
  const colorCodeRef = useRef(colorCode);
  colorCodeRef.current = colorCode;
  const [sku, setSku] = useState(editItem?.sku || '');
  const [purchasedAt, setPurchasedAt] = useState(editItem?.purchasedAt || '');
  const variants = initialProduct?.variants ?? [];
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupMessage, setLookupMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // A stray tap outside or Escape shouldn't throw away a piece being added or edited.
  const filledIn = JSON.stringify([
    imageDataUrl.length, name, category, subcategory, brand, size, price, colors, primaryHex, pattern,
    seasons, occasions, notes, purchaseUrl, productCode, colorCode, sku, purchasedAt,
  ]);
  const [openedWith] = useState(filledIn);
  const closeIfUnchanged = () => {
    const fromStore = Boolean(initialProduct) && !editItem;
    if (filledIn === openedWith && !fromStore && !processingImg && !cleaning) onClose();
  };
  const panel = useModalBehavior(closeIfUnchanged);

  const aiReady = isAIConfigured(settings);

  // Re-guess seasons when the name, type or category changes, unless AI or she set them.
  // Skips the first render so opening an existing piece never changes it by itself.
  const seasonGuessReady = useRef(false);
  useEffect(() => {
    if (!seasonGuessReady.current) {
      seasonGuessReady.current = true;
      return;
    }
    if (seasonsSource !== 'auto') return;
    setSeasons(guessSeasons({ category, subcategory, name }));
  }, [category, subcategory, name, seasonsSource]);

  // Load initial image if passed from Duplicate Checker
  useEffect(() => {
    if (initialImageDataUrl && !editItem) {
      handleProcessedDataUrl(initialImageDataUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialImageDataUrl]);

  // Paste a photo straight from the clipboard.
  usePasteListener((e) => {
    for (const item of e.clipboardData?.items ?? []) {
      if (!item.type.startsWith('image/')) continue;
      const blob = item.getAsFile();
      if (blob) {
        e.preventDefault();
        handleImageFile(blob);
        break;
      }
    }
  });

  // Update default subcategory when switching category
  const handleCategoryChange = (cat: Category) => {
    categoryKnownRef.current = true;
    setCategory(cat);
    if (!SUBCATEGORIES[cat].includes(subcategory)) {
      setSubcategory(SUBCATEGORIES[cat][0]);
    }
  };

  const applyFingerprintDefaults = (fp: VisualFingerprint) => {
    const inferred = inferColorsFromFingerprint(fp);
    setColors(inferred.colors);
    setPrimaryHex(inferred.primaryHex);
    if (!editItem && fp.edgeDensity > 0.34) {
      setPattern('striped');
    }
  };

  const runAIAnalysis = async (imgUrl: string) => {
    if (!aiReady) return;
    // When the store or the user already named the piece, the AI describes that piece only
    // (store photos often show a whole outfit) and keeps what she or the store already set.
    const known = knownPieceRef.current.trim();
    const code = colorCodeRef.current.trim();
    const keepType = categoryKnownRef.current;
    const hint = known
      ? [
          known,
          keepType ? `${CATEGORY_LABEL[category]} > ${subcategory}` : '',
          code ? `color ${code}` : '',
        ]
          .filter(Boolean)
          .join(', ')
      : '';
    setAnalyzingAI(true);
    setAiError(null);
    setAiMessage(null);
    try {
      const detected = await analyzeGarmentWithAI(imgUrl, settings, hint);
      if (detected.name && !known) setName(detected.name);
      if (keepType) {
        // Category and type came from the piece itself or from her: leave them.
      } else if (detected.category) {
        setCategory(detected.category);
        if (detected.subcategory) {
          setSubcategory(detected.subcategory);
        } else {
          setSubcategory(SUBCATEGORIES[detected.category][0]);
        }
      } else if (detected.subcategory) {
        setSubcategory(detected.subcategory);
      }
      if (detected.colors?.length) {
        setColors(detected.colors);
        setPrimaryHex(detected.primaryHex || getColorHexByName(detected.colors[0]));
      }
      if (detected.pattern) setPattern(detected.pattern);
      if (detected.seasons?.length && seasonsSource !== 'manual') {
        setSeasons(sortSeasons(detected.seasons));
        setSeasonsSource('ai');
      }
      if (detected.occasions?.length) setOccasions(detected.occasions);
      if (detected.brand) setBrand((prev) => (prev.trim() ? prev : detected.brand!));
      if (detected.notes) setNotes((prev) => (prev.trim() ? prev : detected.notes!));
      setAiMessage('Details auto-filled by AI — review and adjust anything below.');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI auto-tag failed.');
    } finally {
      setAnalyzingAI(false);
    }
  };

  const handleImageFile = async (picked: File | Blob, fromCamera = false) => {
    const pick = ++pickRef.current;
    setProcessingImg(true);
    setPhotoNote(null);
    setShowCamera(false);
    setAiError(null);
    setAiMessage(null);
    setCleanError(null);
    try {
      // An order screenshot isn't a photo of a piece. Checked before anything else, so the
      // page's name and address never go to AI as if they were.
      let photo: string | null = null;
      const order = fromCamera ? null : await spotOrder(picked, () => setCheckingOrder(true));
      if (pick !== pickRef.current) return;
      setCheckingOrder(false);
      if (order) {
        const named = knownPieceRef.current.trim();
        if (!named && onOrderFound) {
          onOrderFound(order);
          return;
        }
        // A piece already named keeps its details and only takes its photo from the order.
        photo = photoFromOrder(order.read, named);
        if (!photo) {
          setPhotoNote("That's an order, and it isn't clear which photo in it is this piece. Crop the screenshot to the piece, or use Import Order in Wardrobe.");
          return;
        }
        setPhotoNote('That was an order screenshot, so only the photo of the piece was used.');
      }
      let processed = photo ? await dataUrlToProcessedImages(photo) : await fileToCompressedImages(picked);
      let original = '';
      if (autoClean) {
        setCleaning(true);
        try {
          const cleaned = await cleanPhoto(processed.imageDataUrl);
          original = processed.imageDataUrl;
          processed = cleaned;
        } catch (err) {
          setCleanError(err instanceof Error ? err.message : 'Could not remove the background.');
        } finally {
          setCleaning(false);
        }
      }
      setOriginalImage(original);
      setImageDataUrl(processed.imageDataUrl);
      setThumbnailDataUrl(processed.thumbnailDataUrl);
      setFingerprint(processed.fingerprint);
      applyFingerprintDefaults(processed.fingerprint);
      if (!name.trim()) {
        const inferred = inferColorsFromFingerprint(processed.fingerprint);
        if (inferred.colors[0]) {
          setName(`${inferred.colors[0]} ${subcategory}`);
        }
      }
      if (aiReady) {
        runAIAnalysis(processed.imageDataUrl);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not process image.');
    } finally {
      if (pick === pickRef.current) {
        setProcessingImg(false);
        setCheckingOrder(false);
      }
    }
  };

  const handleProcessedDataUrl = async (dataUrl: string) => {
    setProcessingImg(true);
    try {
      const processed = await dataUrlToProcessedImages(dataUrl);
      setImageDataUrl(processed.imageDataUrl);
      setThumbnailDataUrl(processed.thumbnailDataUrl);
      setFingerprint(processed.fingerprint);
      applyFingerprintDefaults(processed.fingerprint);
      if (aiReady) {
        runAIAnalysis(processed.imageDataUrl);
      }
    } catch {
      // ignore invalid initial image
    } finally {
      setProcessingImg(false);
    }
  };

  /** Removes the photo's background, or puts the original photo back. */
  const toggleCleanPhoto = async () => {
    if (!imageDataUrl || cleaning) return;
    setCleanError(null);
    setCleaning(true);
    try {
      const restoring = Boolean(originalImage);
      const next = restoring
        ? await dataUrlToProcessedImages(originalImage)
        : await cleanPhoto(imageDataUrl);
      setOriginalImage(restoring ? '' : imageDataUrl);
      setImageDataUrl(next.imageDataUrl);
      setThumbnailDataUrl(next.thumbnailDataUrl);
      setFingerprint(next.fingerprint);
      // A new piece's colours come from the photo, so read them again; an existing piece keeps hers.
      if (!editItem) applyFingerprintDefaults(next.fingerprint);
    } catch (err) {
      setCleanError(err instanceof Error ? err.message : 'Could not remove the background.');
    } finally {
      setCleaning(false);
    }
  };

  // Live duplicate check against existing wardrobe (exclude self when editing)
  const [alike, setAlike] = useState<Map<string, number> | null>(null);
  useEffect(() => {
    if (!imageDataUrl || editItem) return;
    let gone = false;
    photoScores(imageDataUrl, existingItems)
      .then((scores) => !gone && setAlike(scores))
      .catch(() => {});
    return () => {
      gone = true;
      setAlike(null);
    };
  }, [imageDataUrl, editItem, existingItems]);
  const duplicateWarning = (() => {
    if (!alike || editItem) return null;
    const { verdict, matches } = checkOwned(existingItems, { photo: alike, text: '', threshold: settings.duplicateThreshold });
    return verdict === 'yes' ? matches[0] : null;
  })();

  const toggleColor = (cName: string, hex: string) => {
    setColors((prev) => {
      if (prev.includes(cName)) {
        const next = prev.filter((c) => c !== cName);
        if (next[0]) setPrimaryHex(getColorHexByName(next[0]));
        return next;
      }
      const next = [...prev, cName].slice(-3);
      if (next.length === 1) setPrimaryHex(hex);
      return next;
    });
  };

  const toggleSeason = (s: Season) => {
    setSeasonsSource('manual');
    setSeasons((prev) =>
      prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]
    );
  };

  const toggleOccasion = (o: Occasion) => {
    setOccasions((prev) =>
      prev.includes(o) ? prev.filter((x) => x !== o) : [...prev, o]
    );
  };

  const canLookUp = Boolean(purchaseUrl.trim() || (isUniqlo(brand) && /^\d{6}$/.test(productCode.trim())));

  /** Fills the photo and any empty details from the product link, or for Uniqlo from the product ID and colour code. */
  const handleLookUp = async () => {
    setLookingUp(true);
    setLookupMessage(null);
    try {
      const code = productCode.trim();
      const uniqloByCode = isUniqlo(brand) && /^\d{6}$/.test(code);
      const url = purchaseUrl.trim() || (uniqloByCode ? uniqloProductUrl(code, colorCode.trim() || undefined) : '');
      const { product, imageDataUrl: found, photoMiss } = await importProductLink(url);
      // An exact Uniqlo colour photo from the codes wins over the page's default photo.
      const exact =
        uniqloByCode && colorCode.trim()
          ? (await findUniqloPhoto({ productCode: code, colorCode: colorCode.trim() }))?.dataUrl
          : null;
      const photo = exact || found;
      const fromPage = product.title && !product.title.endsWith(' Item');
      if (!knownPieceRef.current.trim() && fromPage) {
        setName(product.title);
        knownPieceRef.current = product.title;
      }
      if (!colorCode.trim() && product.colorCode) colorCodeRef.current = product.colorCode;
      if (photo) await handleProcessedDataUrl(photo);
      if (!brand.trim() && product.brand) setBrand(product.brand);
      if (!price.trim() && product.price) setPrice(String(product.price));
      if (!productCode.trim() && product.productCode) setProductCode(product.productCode);
      if (!colorCode.trim() && product.colorCode) setColorCode(product.colorCode);
      if (!purchaseUrl.trim()) setPurchaseUrl(product.productUrl || url);
      if (!sku.trim()) {
        const match = skuForSize(product.variants ?? [], size);
        if (match) setSku(match);
      }
      setLookupMessage(
        photo
          ? 'Photo and details filled in from the store.'
          : photoMissMessage(photoMiss, product.brand)
      );
    } catch {
      setLookupMessage('That link doesn\'t look right. Paste the full product link starting with https://');
    } finally {
      setLookingUp(false);
    }
  };

  const [saving, setSaving] = useState(false);
  const formTop = useRef<HTMLDivElement>(null);
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!name.trim()) {
      setFormError('Please enter a name for this piece.');
      return;
    }
    if (!imageDataUrl && !initialProduct) {
      setFormError('Please take or upload a photo of the item.');
      return;
    }
    setFormError(null);

    const finalImage =
      imageDataUrl ||
      swatchImage(
        brand.trim() || subcategory,
        colors[0] ? getColorHexByName(colors[0]) : primaryHex
      );

    const now = new Date().toISOString();
    const numericPrice = price.trim() ? Number(price) : undefined;

    const item: WardrobeItem = {
      id: editItem?.id || generateId('item'),
      name: name.trim(),
      category,
      subcategory: subcategory.trim() || SUBCATEGORIES[category][0],
      brand: brand.trim() || undefined,
      size: normalizeSize(size.trim()) || undefined,
      colors: colors.length ? colors : ['Neutral'],
      primaryHex: colors[0] ? getColorHexByName(colors[0]) : primaryHex,
      pattern,
      seasons: seasons.length ? sortSeasons(seasons) : guessSeasons({ category, subcategory, name }),
      seasonsSource: seasons.length ? seasonsSource : 'auto',
      occasions: occasions.length ? occasions : ['casual'],
      notes: notes.trim() || undefined,
      price: numericPrice && !Number.isNaN(numericPrice) ? numericPrice : undefined,
      purchaseUrl: purchaseUrl.trim() || undefined,
      productCode: productCode.trim() || undefined,
      colorCode: colorCode.trim() || undefined,
      sku: sku.trim() || undefined,
      purchasedAt: /^\d{4}-\d{2}-\d{2}$/.test(purchasedAt) ? purchasedAt : undefined,
      imageDataUrl: finalImage,
      thumbnailDataUrl: thumbnailDataUrl || finalImage,
      originalImageDataUrl: imageDataUrl && originalImage ? originalImage : undefined,
      // Still the store's own photo, unless a new one was picked.
      photoSource: editItem && finalImage === editItem.imageDataUrl ? editItem.photoSource : undefined,
      fingerprint: fingerprint || {
        dominantColors: [{ hex: primaryHex, weight: 1 }],
        colorHistogram: Array.from({ length: 48 }, () => 0),
        dHash: '0000000000000000',
        aspectRatio: 1,
        brightness: 0.5,
        saturation: 0.1,
        edgeDensity: 0.1,
      },
      // Kept from the piece being edited: the form has no field for these.
      storeImageId: editItem?.storeImageId,
      lookedRight: editItem?.lookedRight,
      details: editItem?.details,
      favorite: editItem?.favorite ?? false,
      wearCount: editItem?.wearCount ?? 0,
      lastWornAt: editItem?.lastWornAt,
      createdAt: editItem?.createdAt || now,
      updatedAt: now,
    };

    setSaving(true);
    try {
      await onSave(item);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Saving failed. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  // Save sits at the bottom and the reason shows at the top, so bring it into view.
  useEffect(() => {
    if (formError) formTop.current?.scrollIntoView?.({ block: 'center' });
  }, [formError]);

  return (
    <div className="modal-backdrop" onClick={closeIfUnchanged}>
      <div ref={panel} className="modal-panel" role="dialog" aria-modal="true" aria-label={editItem ? 'Edit piece' : 'Add to wardrobe'} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">
            {editItem ? 'Edit piece' : 'Add to wardrobe'}
          </h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body stack-md">
          {formError && <div ref={formTop} role="alert" className="alert-banner error">{formError}</div>}

          {duplicateWarning && (
            <div className="alert-banner warn">
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>Heads up — possible duplicate!</strong> This looks{' '}
                <strong>{duplicateWarning.score}% similar</strong> to{' '}
                <em>{duplicateWarning.item.name}</em> already in your closet.
              </div>
            </div>
          )}

          <div className="split-grid">
            {/* Left column: Photo capture / preview */}
            <div className="stack-sm">
              {showCamera ? (
                <CameraCapture
                  onCapture={(blob) => handleImageFile(blob, true)}
                  onCancel={() => setShowCamera(false)}
                />
              ) : imageDataUrl ? (
                <div className="stack-sm">
                  <div className="preview-box">
                    <img src={imageDataUrl} alt="Item preview" />
                    {checkingOrder && (
                      <div className="preview-busy" role="status">
                        <Loader2 size={18} className="spin" /> Reading your screenshot…
                      </div>
                    )}
                    {cleaning && (
                      <div className="preview-busy">
                        <Loader2 size={18} className="spin" /> Removing background…
                      </div>
                    )}
                  </div>
                  <div className="row-wrap">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setShowCamera(true)}
                    >
                      <Camera size={14} /> Retake
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload size={14} /> Replace
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={toggleCleanPhoto}
                      disabled={cleaning}
                      title={
                        originalImage
                          ? 'Put the photo back as it was taken'
                          : 'Cut the piece out onto a clean white background, on this device'
                      }
                    >
                      {cleaning ? (
                        <Loader2 size={14} className="spin" />
                      ) : originalImage ? (
                        <Undo2 size={14} />
                      ) : (
                        <Wand2 size={14} />
                      )}
                      {originalImage ? 'Original photo' : 'Clean background'}
                    </button>
                    {aiReady && (
                      <button
                        type="button"
                        className="btn btn-accent btn-sm"
                        onClick={() => runAIAnalysis(imageDataUrl)}
                        disabled={analyzingAI}
                      >
                        {analyzingAI ? (
                          <Loader2 size={14} className="spin" />
                        ) : (
                          <Sparkles size={14} />
                        )}
                        {analyzingAI ? 'Tagging…' : 'AI Auto-Tag'}
                      </button>
                    )}
                  </div>
                  {fingerprint && fingerprint.dominantColors.length > 0 && (
                    <div className="row-wrap text-xs muted">
                      <span>Detected tones:</span>
                      {fingerprint.dominantColors.slice(0, 4).map((dc, idx) => (
                        <span
                          key={idx}
                          className="color-dot"
                          style={{ background: dc.hex, width: 15, height: 15 }}
                          title={dc.hex}
                        />
                      ))}
                    </div>
                  )}
                </div>
              ) : (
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
                    const file = e.dataTransfer.files?.[0];
                    if (file) handleImageFile(file);
                  }}
                >
                  <div
                    className="empty-icon"
                    style={{ margin: 0, background: 'var(--surface)' }}
                  >
                    {processingImg ? (
                      <Loader2 size={24} className="spin" />
                    ) : (
                      <Camera size={24} />
                    )}
                  </div>
                  <div>
                    <div className="fw-600" role="status">{checkingOrder ? 'Reading your screenshot…' : 'Add a photo'}</div>
                    <div className="text-xs muted" style={{ marginTop: 3 }}>
                      Use your camera, or upload a photo or an order screenshot
                      <span className="mouse-only">, drop one here, or press Ctrl/Cmd+V to paste</span>
                    </div>
                  </div>
                  <div className="row-wrap" style={{ justifyContent: 'center' }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => setShowCamera(true)}
                    >
                      <Camera size={14} /> Open Camera
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload size={14} /> Upload
                    </button>
                  </div>
                  <button
                    type="button"
                    className="text-xs muted"
                    style={{ textDecoration: 'underline' }}
                    onClick={() => mobileCameraRef.current?.click()}
                  >
                    Use phone camera app
                  </button>
                </div>
              )}
              {!showCamera && (
                <label className="row text-xs muted auto-clean-toggle">
                  <input
                    type="checkbox"
                    checked={autoClean}
                    onChange={(e) => {
                      setAutoClean(e.target.checked);
                      saveAutoClean(e.target.checked);
                    }}
                  />
                  Clean backgrounds of new photos automatically (on this device, original kept)
                </label>
              )}
              {photoNote && <div className="text-xs muted" role="status">{photoNote}</div>}
              {cleanError && (
                <div className="text-xs" role="alert" style={{ color: 'var(--yes)' }}>
                  {cleanError}
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleImageFile(file);
                  e.target.value = '';
                }}
              />
              <input
                ref={mobileCameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleImageFile(file, true);
                  e.target.value = '';
                }}
              />

              {aiMessage && (
                <div className="alert-banner info text-xs">
                  <Sparkles size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                  <div>{aiMessage}</div>
                </div>
              )}
              {aiError && <div className="alert-banner error text-xs">{aiError}</div>}
              {!aiReady && imageDataUrl && (
                <div className="text-xs muted">
                  The colors were read on your device. Add a free Gemini key in Settings to
                  have the other details filled in too.
                </div>
              )}
            </div>

            {/* Right column: Attributes */}
            <div className="form-grid">
              <label className="field">
                <span className="field-label">Item Name</span>
                <input
                  className="input"
                  placeholder="e.g. Cream Knit Cardigan"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    knownPieceRef.current = e.target.value;
                  }}
                />
              </label>

              <div className="form-grid form-grid-pair">
                <label className="field">
                  <span className="field-label">Category</span>
                  <select
                    className="select"
                    value={category}
                    onChange={(e) => handleCategoryChange(e.target.value as Category)}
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
                    className="select"
                    value={
                      SUBCATEGORIES[category].includes(subcategory)
                        ? subcategory
                        : '__custom__'
                    }
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') {
                        categoryKnownRef.current = true;
                        setSubcategory(e.target.value);
                      }
                    }}
                  >
                    {SUBCATEGORIES[category].map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                    {!SUBCATEGORIES[category].includes(subcategory) && (
                      <option value="__custom__">{subcategory}</option>
                    )}
                  </select>
                </label>
              </div>

              <div className="form-grid form-grid-2">
                <label className="field">
                  <span className="field-label">Brand (optional)</span>
                  <input
                    className="input"
                    placeholder="Uniqlo, COS, Levi's…"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                  />
                </label>

                <div className="form-grid form-grid-pair">
                  <label className="field">
                    <span className="field-label">Size</span>
                    <input
                      className="input"
                      placeholder="M, 8…"
                      value={size}
                      onChange={(e) => {
                        const next = e.target.value;
                        setSize(next);
                        const match = skuForSize(variants, next);
                        if (match && (!sku || variants.some((v) => v.sku === sku))) setSku(match);
                      }}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">Price ($)</span>
                    <input
                      className="input"
                      type="number"
                      min="0"
                      step="1"
                      placeholder="48"
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                    />
                  </label>
                </div>

                <label className="field">
                  <span className="field-label">Bought on</span>
                  <input
                    className="input"
                    type="date"
                    max={new Date().toLocaleDateString('en-CA')}
                    value={purchasedAt}
                    onChange={(e) => setPurchasedAt(e.target.value)}
                  />
                </label>
              </div>

              <div className="field">
                <span className="field-label">Colors (up to 3)</span>
                <div className="chip-group">
                  {NAMED_COLORS.map((c) => {
                    const selected = colors.includes(c.name);
                    return (
                      <button
                        key={c.name}
                        type="button"
                        className={`chip ${selected ? 'selected' : ''}`} aria-pressed={selected}
                        onClick={() => toggleColor(c.name, c.hex)}
                      >
                        <span
                          className="color-dot"
                          style={{ background: c.hex }}
                        />
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="field">
                <span className="field-label">Pattern</span>
                <div className="chip-group">
                  {PATTERNS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`chip ${pattern === p.id ? 'selected' : ''}`} aria-pressed={pattern === p.id}
                      onClick={() => setPattern(p.id)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="form-grid form-grid-2">
                <div className="field">
                  <span className="field-label">Seasons</span>
                  <div className="chip-group">
                    {SEASONS.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className={`chip ${seasons.includes(s.id) ? 'selected' : ''}`} aria-pressed={seasons.includes(s.id)}
                        onClick={() => toggleSeason(s.id)}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                  <span className="text-xs muted">
                    {seasonsSource === 'auto'
                      ? 'Guessed from the name, type and fabric. Tap to change.'
                      : seasonsSource === 'ai'
                      ? 'Picked by AI Auto-Tag. Tap to change.'
                      : 'Set by you.'}
                  </span>
                </div>

                <div className="field">
                  <span className="field-label">Occasions</span>
                  <div className="chip-group">
                    {OCCASIONS.map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        className={`chip ${occasions.includes(o.id) ? 'selected' : ''}`} aria-pressed={occasions.includes(o.id)}
                        onClick={() => toggleOccasion(o.id)}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <label className="field">
                <span className="field-label">Notes (optional)</span>
                <textarea
                  className="textarea"
                  placeholder="Fit, fabric, care notes, where you bought it…"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </label>

              <label className="field">
                <span className="field-label">Product Link (optional)</span>
                <input
                  className="input"
                  type="url"
                  placeholder="https://…"
                  value={purchaseUrl}
                  onChange={(e) => setPurchaseUrl(e.target.value)}
                />
              </label>
              <details className="more-details">
                <summary>
                  More details
                  <span className="text-xs muted">
                    {[productCode && `Product ID ${productCode}`, colorCode && `Color ${colorCode}`, sku && `SKU ${sku}`]
                      .filter(Boolean)
                      .join(' · ') || 'Product ID, color code, SKU'}
                  </span>
                </summary>
              <div className="form-grid form-grid-3">
                <label className="field">
                  <span className="field-label">Product ID</span>
                  <input
                    className="input"
                    placeholder="482942"
                    value={productCode}
                    onChange={(e) => setProductCode(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Color Code</span>
                  <input
                    className="input"
                    placeholder="57"
                    value={colorCode}
                    onChange={(e) => setColorCode(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">SKU</span>
                  <input
                    className="input"
                    placeholder={variants.length ? 'Pick a size to fill' : 'Optional'}
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    list={variants.length ? 'stylerbox-variant-skus' : undefined}
                  />
                  {variants.length > 0 && (
                    <datalist id="stylerbox-variant-skus">
                      {variants.map((v) => (
                        <option key={v.sku} value={v.sku}>
                          {v.label}
                        </option>
                      ))}
                    </datalist>
                  )}
                </label>
              </div>
              </details>
              <div className="row-wrap" style={{ alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleLookUp}
                  disabled={!canLookUp || lookingUp}
                >
                  {lookingUp ? <Loader2 size={14} className="spin" /> : <Link2 size={14} />}
                  Fill in photo &amp; details
                </button>
                <span className="text-xs muted">
                  {lookupMessage ??
                    (isUniqlo(brand)
                      ? 'Uses the link, or the Product ID and Color Code under More details.'
                      : 'Uses the product link above.')}
                </span>
              </div>
            </div>
          </div>
        </form>

        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSubmit}
            disabled={processingImg || analyzingAI || saving}
          >
            <Check size={16} />
            {editItem ? 'Save Changes' : 'Add to Wardrobe'}
          </button>
        </div>
      </div>
    </div>
  );
}
