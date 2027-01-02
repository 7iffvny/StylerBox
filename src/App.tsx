import { repairCloset } from './lib/closetCheck';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bug,
  CalendarDays,
  Camera,
  Check,
  Layers,
  Loader2,
  SearchCheck,
  Settings,
  Shirt,
} from 'lucide-react';
import type {
  AppSettings,
  AppTab,
  DiaryEntry,
  InspirationPhoto,
  OnlineProductResult,
  Outfit,
  StyleFeedback,
  WardrobeItem,
} from './types';
import {
  changeItem,
  clearAllDiaryEntries,
  clearAllInspiration,
  clearAllItems,
  clearAllOutfits,
  clearAllStyleFeedback,
  deleteInspiration as dbDeleteInspiration,
  deleteItem as dbDeleteItem,
  deleteOutfit as dbDeleteOutfit,
  generateId,
  getAllDiaryEntries,
  getAllInspiration,
  getAllItems,
  getAllOutfits,
  getAllStyleFeedback,
  loadSettings,
  saveInspiration as dbSaveInspiration,
  saveStyleFeedback as dbSaveStyleFeedback,
  saveItem as dbSaveItem,
  saveItems as dbSaveItems,
  saveOutfit as dbSaveOutfit,
  saveSettings as persistSettings,
  toLocalDateKey,
} from './lib/db';
import { BrandMark } from './components/BrandMark';
import { NO_FILTERS, WardrobeView, type WardrobeFilters } from './components/WardrobeView';
import {
  dropSwappedOriginal,
  fetchStorePhotos,
  findSmallStorePhotos,
  refitCutouts,
  swapInStorePhotos,
  markStoreOriginalsDropped,
  storeOriginalsDropped,
  tidyNewPhotos,
  type StorePhotoResult,
} from './lib/photoRepair';
import { cleanStoredNames } from './lib/nameRepair';
import { CheckOwnedView } from './components/CheckOwnedView';
import { OutfitsView } from './components/OutfitsView';
import { DiaryView } from './components/DiaryView';
import { SettingsView } from './components/SettingsView';
import { AddItemModal } from './components/AddItemModal';
import { withGuessedSeasons } from './lib/seasons';
import { ImportOrderModal } from './components/ImportOrderModal';
import type { SpottedOrder } from './lib/orderSpot';
import { AddFromLinkModal } from './components/AddFromLinkModal';
import { ItemDetailModal } from './components/ItemDetailModal';
import { BackupReminderBanner } from './components/BackupReminderBanner';
import { useCloudSync } from './hooks/useCloudSync';
import { usePieceDetails } from './hooks/usePieceDetails';
import { ReportBugModal } from './components/ReportBugModal';
import { closetArrival } from './lib/closetArrival';
import { saveTrips } from './lib/trips';
import { removeStyleRules } from './lib/styleRules';
import { clearImportFixes } from './lib/importFixes';
import { clearLooks } from './lib/lookCache';
import { clearTiles, prepareTiles } from './lib/tiles';
import { clearTodayPick } from './hooks/useTodayPick';
import { addWear, editWear, removeWear } from './lib/wears';
import { requestPersistentStorage } from './lib/dataSafety';
import { reportCrash, setPieceCount } from './lib/selfReport';
import { timed } from './lib/speedLog';

const NO_ITEMS: WardrobeItem[] = [];

export default function App() {
  const [tab, setTab] = useState<AppTab>('wardrobe');
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<WardrobeItem[]>([]);
  const [outfits, setOutfits] = useState<Outfit[]>([]);
  const [diaryEntries, setDiaryEntries] = useState<DiaryEntry[]>([]);
  const [inspiration, setInspiration] = useState<InspirationPhoto[]>([]);
  const [styleFeedback, setStyleFeedback] = useState<StyleFeedback[]>([]);
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  const [showAddModal, setShowAddModal] = useState(false);
  const [wardrobeFilters, setWardrobeFilters] = useState<WardrobeFilters>(NO_FILTERS);
  // Every tab opens at its top, except Wardrobe, which goes back to where it was left.
  const wardrobeScroll = useRef(0);
  const goTo = (next: AppTab) => {
    if (next === tab) window.scrollTo({ top: 0 });
    else if (tab === 'wardrobe') wardrobeScroll.current = window.scrollY;
    setTab(next);
  };
  const shownTab = useRef(tab);
  useLayoutEffect(() => {
    if (shownTab.current === tab) return;
    shownTab.current = tab;
    window.scrollTo({ top: tab === 'wardrobe' ? wardrobeScroll.current : 0 });
  }, [tab]);
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [showReportBug, setShowReportBug] = useState(false);
  const [showImportOrder, setShowImportOrder] = useState(false);
  /** An order screenshot uploaded on Add to wardrobe, handed to Import Order already read. */
  const [spottedOrder, setSpottedOrder] = useState<SpottedOrder | null>(null);
  const [editItem, setEditItem] = useState<WardrobeItem | null>(null);
  const [prefillImage, setPrefillImage] = useState<string | null>(null);
  const [prefillName, setPrefillName] = useState('');
  const [prefillProduct, setPrefillProduct] = useState<OnlineProductResult | null>(null);
  const [selectedItem, setSelectedItem] = useState<WardrobeItem | null>(null);
  const [outfitAnchorId, setOutfitAnchorId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; undo?: () => void; failed?: boolean } | null>(null);

  /** A short message at the bottom; with `undo`, it stays longer and has an Undo button. */
  const notify = useCallback((msg: string, undo?: () => void, failed = false) => {
    const next = { msg, undo, failed };
    setToast(next);
    window.setTimeout(() => {
      setToast((curr) => (curr === next ? null : curr));
    }, undo || failed ? 8000 : 2600);
  }, []);

  /** Runs a change and, when it can't be saved, says why instead of looking done. True when it worked. */
  const attempt = useCallback(
    async (change: () => Promise<unknown>): Promise<boolean> => {
      try {
        await timed('save a change', change);
        return true;
      } catch (err) {
        console.error(err);
        void reportCrash(err, 'Saving a change');
        notify(err instanceof Error && err.message ? err.message : 'Saving failed. Please try again.', undefined, true);
        return false;
      }
    },
    [notify]
  );

  const refreshAll = useCallback(async () => {
    const [loadedItems, loadedOutfits, loadedDiary, loadedInspiration, loadedFeedback] =
      await Promise.all([
        getAllItems(),
        getAllOutfits(),
        getAllDiaryEntries(),
        getAllInspiration(),
        getAllStyleFeedback(),
      ]);
    setItems(loadedItems);
    setOutfits(loadedOutfits);
    setDiaryEntries(loadedDiary);
    setInspiration(loadedInspiration);
    setStyleFeedback(loadedFeedback);
  }, []);

  useEffect(() => setPieceCount(items.length), [items.length]);

  // Optional cloud sync. Does nothing until it's set up and signed in.
  const cloud = useCloudSync(refreshAll);

  useEffect(() => {
    let active = true;
    async function boot() {
      try {
        const [loadedItems, loadedOutfits, loadedDiary] = await timed('read the closet', () =>
          Promise.all([getAllItems(), getAllOutfits(), getAllDiaryEntries()])
        );
        if (active) {
          setItems(loadedItems);
          setOutfits(loadedOutfits);
          setDiaryEntries(loadedDiary);
        }
        // Once there's a closet worth keeping, ask the browser not to clear it.
        if (loadedItems.length > 0) void requestPersistentStorage();
        // The style board loads on its own so a problem there never blocks the closet.
        const [loadedInspiration, loadedFeedback] = await Promise.all([
          getAllInspiration(),
          getAllStyleFeedback(),
        ]).catch(() => [[], []] as [InspirationPhoto[], StyleFeedback[]]);
        if (active) {
          setInspiration(loadedInspiration);
          setStyleFeedback(loadedFeedback);
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    boot();
    return () => {
      active = false;
    };
  }, []);

  // Once, after loading: trim the white strips left around photos cut from order
  // screenshots. Then look for pieces whose photo is small enough to look blurry and that
  // have a store photo to swap in (Uniqlo by codes, Abercrombie by saved photo id).
  const [smallStorePhotos, setSmallStorePhotos] = useState<WardrobeItem[]>([]);
  const photoCheckRunning = useRef(false);
  const smallPhotosFound = useRef(false);
  const storePhotosTried = useRef(new Set<string>());
  const syncing = cloud.status === 'syncing';
  const arrival = closetArrival(cloud, items.length);

  // Get the small photos for Log Outfit and the Diary ready before they're opened.
  useEffect(() => {
    if (loading || syncing) return;
    const timer = window.setTimeout(() => prepareTiles(items), 1500);
    return () => window.clearTimeout(timer);
  }, [loading, syncing, items]);

  useEffect(() => {
    // Not while pieces are still coming down: it would check half a closet.
    if (loading || syncing || photoCheckRunning.current || items.length === 0) return;
    photoCheckRunning.current = true;
    (async () => {
      let current = items;
      // Once: names that picked up store notices ("This product is discontinued.").
      if (await cleanStoredNames(items, changeItem).catch(() => 0)) {
        current = await getAllItems();
        setItems(current);
      }
      // The closet check: junk cut off names (a page title, a size, a date) wherever it came from.
      const renamed = await repairCloset(current, changeItem).catch(() => 0);
      if (renamed) {
        current = await getAllItems();
        setItems(current);
        notify(`Fixed the names of ${renamed} ${renamed === 1 ? 'piece' : 'pieces'}`);
      }
      const fixed = await tidyNewPhotos(current, changeItem).catch(() => 0);
      if (fixed) {
        current = await getAllItems();
        setItems(current);
        notify(`Tidied the photos on ${fixed} ${fixed === 1 ? 'piece' : 'pieces'}`);
      }
      // Store-photo swaps used to keep the old photo; she'd rather save the space.
      if (!storeOriginalsDropped()) {
        let dropped = 0;
        for (const item of current) {
          const lean = await dropSwappedOriginal(item);
          if (lean) {
            await changeItem(lean, item);
            dropped++;
          }
        }
        markStoreOriginalsDropped();
        if (dropped) {
          current = await getAllItems();
          setItems(current);
        }
      }
      if (await refitCutouts(current, changeItem).catch(() => 0)) {
        current = await getAllItems();
        setItems(current);
      }
      // Blurry photos cut from an order: the store's own sharp one goes in by itself.
      const sharpened = await swapInStorePhotos(current, changeItem, storePhotosTried.current).catch(() => 0);
      if (sharpened) {
        current = await getAllItems();
        setItems(current);
        notify(`Got sharp store photos for ${sharpened} ${sharpened === 1 ? 'piece' : 'pieces'}`);
      }
      if (!smallPhotosFound.current) {
        smallPhotosFound.current = true;
        setSmallStorePhotos(await findSmallStorePhotos(current));
      }
    })().finally(() => {
      photoCheckRunning.current = false;
    });
  }, [loading, syncing, items, notify]);

  // Once this person said yes, the stylist looks at each piece's photo, but not while a sync is
  // still bringing pieces in: another device may have read them already.
  const pieceDetails = usePieceDetails(loading || syncing ? NO_ITEMS : items, settings, refreshAll);

  /** Swaps photos for the store's own sharp ones, reporting progress as it goes. */
  const handleFetchStorePhotos = async (
    toUpdate: WardrobeItem[],
    onProgress?: (done: number, total: number) => void
  ): Promise<StorePhotoResult> => {
    let result: StorePhotoResult = { updated: [], missing: [], later: [] };
    const saved = await attempt(async () => {
      result = await fetchStorePhotos(toUpdate, changeItem, onProgress);
    });
    await refreshAll();
    if (!saved) throw new Error('Not every photo could be saved.');
    const updatedIds = new Set([...result.updated, ...result.missing].map((i) => i.id));
    setSmallStorePhotos((prev) => prev.filter((i) => !updatedIds.has(i.id)));
    if (result.updated.length) {
      notify(`Updated ${result.updated.length} ${result.updated.length === 1 ? 'photo' : 'photos'}`);
    }
    return result;
  };

  const handleSaveItem = async (item: WardrobeItem) => {
    // The form can stay open a while: keep a wear or a new photo saved behind it.
    const saved = (editItem && (await changeItem(item, editItem, true))) || item;
    if (saved === item) await dbSaveItem(item);
    if (items.length === 0) void requestPersistentStorage();
    await refreshAll();
    setShowAddModal(false);
    setEditItem(null);
    setPrefillImage(null);
    setPrefillName('');
    setPrefillProduct(null);
    setSelectedItem((curr) => (curr?.id === item.id ? saved : curr));
    notify(editItem ? 'Piece updated' : `Added "${item.name}"`);
  };

  /** Saves a change made inside the piece's detail view (like a cleaned photo) without closing it. */
  const handleUpdateItem = async (item: WardrobeItem, was: WardrobeItem) => {
    const saved = await changeItem(item, was);
    await refreshAll();
    if (saved) setSelectedItem((curr) => (curr?.id === saved.id ? saved : curr));
  };

  const closeImportOrder = () => {
    setShowImportOrder(false);
    setSpottedOrder(null);
  };

  const handleImportOrder = async (newItems: WardrobeItem[], updated: WardrobeItem[] = []) => {
    await dbSaveItems([...newItems, ...updated]);
    await refreshAll();
    closeImportOrder();
    const added = newItems.length === 1 ? `Added "${newItems[0].name}"` : `Added ${newItems.length} pieces from your order`;
    const filled = updated.length === 1 ? `filled in details on "${updated[0].name}"` : `filled in details on ${updated.length} pieces`;
    notify(
      !updated.length ? added : !newItems.length ? filled.charAt(0).toUpperCase() + filled.slice(1) : `${added}, ${filled}`
    );
  };

  const handleDeleteItem = async (id: string) => {
    await dbDeleteItem(id);
    // Take it out of the outfits that had it.
    for (const o of outfits) {
      if (o.itemIds.includes(id)) await dbSaveOutfit({ ...o, itemIds: o.itemIds.filter((x) => x !== id) });
    }
    await refreshAll();
    setSelectedItem(null);
    notify('Piece removed');
  };

  const handleReguessSeasons = async (toUpdate: WardrobeItem[]) => {
    const now = new Date().toISOString();
    for (const item of toUpdate) {
      await changeItem({ ...withGuessedSeasons(item), updatedAt: now }, item);
    }
    await refreshAll();
    notify(`Updated seasons on ${toUpdate.length} ${toUpdate.length === 1 ? 'piece' : 'pieces'}`);
  };

  const handleToggleFavorite = async (item: WardrobeItem) => {
    const next: WardrobeItem = {
      ...item,
      favorite: !item.favorite,
      updatedAt: new Date().toISOString(),
    };
    const saved = await changeItem(next, item);
    if (!saved) return;
    setItems((prev) => prev.map((x) => (x.id === saved.id ? saved : x)));
    setSelectedItem((curr) => (curr?.id === saved.id ? saved : curr));
  };

  // One wear is logged at a time, so a double tap can't count twice.
  const loggingWear = useRef(false);
  /** Logs a wear, unless `already` finds it in the diary for that day. */
  const logWear = async (
    entry: DiaryEntry,
    saved: string,
    already?: (e: DiaryEntry) => boolean,
    save: (entry: DiaryEntry) => Promise<WardrobeItem[]> = addWear
  ): Promise<boolean> => {
    if (loggingWear.current) return false;
    loggingWear.current = true;
    try {
      return await attempt(async () => {
        if (already && (await getAllDiaryEntries()).some((e) => e.date === entry.date && already(e))) {
          notify("Already in today's diary");
          return;
        }
        const worn = new Map((await save(entry)).map((i) => [i.id, i]));
        // Only what changed: reading the whole closet's photos again takes a phone a while.
        const [nowOutfits, nowDiary] = await Promise.all([getAllOutfits(), getAllDiaryEntries()]);
        setItems((prev) => prev.map((i) => worn.get(i.id) ?? i));
        setOutfits(nowOutfits);
        setDiaryEntries(nowDiary);
        notify(saved);
      });
    } finally {
      loggingWear.current = false;
    }
  };

  const handleLogWear = async (item: WardrobeItem) => {
    await logWear(
      {
        id: generateId('diary'),
        date: toLocalDateKey(),
        itemIds: [item.id],
        occasion: item.occasions[0] || 'casual',
        createdAt: new Date().toISOString(),
      },
      `Logged "${item.name}" in today's diary`,
      (e) => e.itemIds.includes(item.id)
    );
    const next = (await getAllItems()).find((x) => x.id === item.id);
    if (next) setSelectedItem((curr) => (curr?.id === next.id ? next : curr));
  };

  const handleSaveOutfit = (outfit: Outfit) =>
    attempt(async () => {
      await dbSaveOutfit(outfit);
      await refreshAll();
      notify(`Saved "${outfit.name}"`);
    });

  const handleDeleteOutfit = async (id: string) => {
    await dbDeleteOutfit(id);
    await refreshAll();
    notify('Outfit deleted');
  };

  const handleWearOutfit = (outfit: Outfit) =>
    logWear(
      {
        id: generateId('diary'),
        date: toLocalDateKey(),
        itemIds: [...outfit.itemIds],
        outfitId: outfit.id,
        outfitName: outfit.name,
        occasion: outfit.occasion,
        createdAt: new Date().toISOString(),
      },
      `Logged "${outfit.name}" in today's diary`,
      (e) => e.outfitId === outfit.id
    );

  const handleLogDiaryEntry = (entry: DiaryEntry) => logWear(entry, 'Saved to Outfit Diary');

  const handleEditDiaryEntry = (entry: DiaryEntry) => logWear(entry, 'Diary entry updated', undefined, editWear);

  const handleDeleteDiaryEntry = async (id: string) => {
    const putBack = await removeWear(id);
    await refreshAll();
    if (!putBack) return;
    notify('Diary entry removed', async () => {
      await putBack();
      await refreshAll();
      notify('Diary entry is back');
    });
  };

  const handleSaveInspiration = async (photo: InspirationPhoto) => {
    await dbSaveInspiration(photo);
    setInspiration((prev) =>
      prev.some((p) => p.id === photo.id)
        ? prev.map((p) => (p.id === photo.id ? photo : p))
        : [photo, ...prev]
    );
  };

  const handleDeleteInspiration = async (id: string) => {
    const photo = inspiration.find((p) => p.id === id);
    await dbDeleteInspiration(id);
    setInspiration((prev) => prev.filter((p) => p.id !== id));
    if (!photo) return;
    notify('Photo removed', async () => {
      await dbSaveInspiration(photo);
      await refreshAll();
      notify('Photo is back');
    });
  };

  const handleStyleFeedback = async (entry: StyleFeedback) => {
    await attempt(async () => {
      await dbSaveStyleFeedback(entry);
      setStyleFeedback((prev) => [entry, ...prev.filter((f) => f.id !== entry.id)]);
    });
  };

  const handleResetLearning = async () => {
    await clearAllStyleFeedback();
    setStyleFeedback([]);
    notify('Saves and skips forgotten');
  };

  const handleUpdateSettings = (next: AppSettings) => {
    setSettings(next);
    persistSettings(next);
  };

  const handleClearAll = async () => {
    await Promise.all([
      clearAllItems(),
      clearAllOutfits(),
      clearAllDiaryEntries(),
      clearAllInspiration(),
      clearAllStyleFeedback(),
      // What photo matching read is only a cache; a problem there doesn't stop the rest.
      clearLooks().catch(() => undefined),
      clearTiles().catch(() => undefined),
    ]);
    saveTrips([]);
    removeStyleRules();
    clearImportFixes();
    clearTodayPick();
    await refreshAll();
    notify('Everything in your closet was cleared');
  };

  const openAddNew = (img: string | null = null, name = '') => {
    setEditItem(null);
    setPrefillImage(img);
    setPrefillName(name);
    setPrefillProduct(null);
    setShowAddModal(true);
  };

  const handleSelectOnlineProduct = (
    product: OnlineProductResult,
    imgDataUrl: string | null
  ) => {
    setShowLinkModal(false);
    setEditItem(null);
    setPrefillImage(imgDataUrl);
    setPrefillName(product.title);
    setPrefillProduct(product);
    setShowAddModal(true);
  };

  const openStylePiece = (item: WardrobeItem) => {
    setSelectedItem(null);
    setOutfitAnchorId(item.id);
    goTo('outfits');
  };

  const navItems: Array<{ id: AppTab; label: string; Icon: typeof Shirt }> = [
    { id: 'wardrobe', label: 'Wardrobe', Icon: Shirt },
    { id: 'check', label: 'Check', Icon: SearchCheck },
    { id: 'outfits', label: 'Outfits', Icon: Layers },
    { id: 'diary', label: 'Diary', Icon: CalendarDays },
    { id: 'settings', label: 'Settings', Icon: Settings },
  ];

  return (
    <div className="app-shell">
      <header className="topbar">
        <button
          className="brand"
          onClick={() => goTo('wardrobe')}
          aria-label="StylerBox home"
        >
          <BrandMark />
          <span className="brand-name">StylerBox</span>
        </button>

        <nav className="desktop-nav" aria-label="Primary navigation">
          {navItems.map(({ id, label, Icon }) => (
            <button
              key={id}
              className={`desktop-nav-btn ${tab === id ? 'active' : ''}`}
              aria-current={tab === id ? 'page' : undefined}
              onClick={() => goTo(id)}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </nav>

        <div className="topbar-actions">
          {cloud.builtIn && cloud.user && (
            <button className="icon-btn" onClick={() => setShowReportBug(true)} aria-label="Report a bug" title="Report a bug">
              <Bug size={19} />
            </button>
          )}
          <button
            className="btn btn-primary btn-sm"
            onClick={() => openAddNew()}
          >
            <Camera size={15} />
            <span>Add</span>
          </button>
        </div>
      </header>

      <main className="main-content">
        {!loading && !arrival && tab !== 'settings' && (
          <BackupReminderBanner
            itemCount={items.length}
            lastCloudSyncAt={cloud.user && !cloud.lastError ? cloud.lastSyncAt : undefined}
            onNotify={notify}
          />
        )}
        {loading ? (
          <div className="empty-state">
            <Loader2 size={28} className="spin" style={{ margin: '0 auto 12px' }} />
            <div className="muted text-sm">Opening your closet…</div>
          </div>
        ) : tab === 'wardrobe' ? (
          <WardrobeView
            items={items}
            outfitCount={outfits.length}
            filters={wardrobeFilters}
            onFilters={setWardrobeFilters}
            onAddClick={() => openAddNew()}
            onAddFromLinkClick={() => setShowLinkModal(true)}
            onImportOrderClick={() => setShowImportOrder(true)}
            onSelectItem={setSelectedItem}
            onToggleFavorite={async (it) => void (await attempt(() => handleToggleFavorite(it)))}
            onReguessSeasons={async (list) => void (await attempt(() => handleReguessSeasons(list)))}
            arrival={arrival}
            onRetrySync={() => void cloud.syncNow()}
            smallStorePhotos={smallStorePhotos}
            onFetchStorePhotos={handleFetchStorePhotos}
          />
        ) : tab === 'check' ? (
          <CheckOwnedView
            items={items}
            settings={settings}
            onSelectItem={setSelectedItem}
            onAddNewFromCheck={(img, txt) => openAddNew(img, txt)}
          />
        ) : tab === 'outfits' ? (
          <OutfitsView
            items={items}
            outfits={outfits}
            settings={settings}
            inspiration={inspiration}
            styleFeedback={styleFeedback}
            diary={diaryEntries}
            onSaveInspiration={handleSaveInspiration}
            onDeleteInspiration={async (id) => void (await attempt(() => handleDeleteInspiration(id)))}
            onStyleFeedback={handleStyleFeedback}
            onResetLearning={async () => void (await attempt(() => handleResetLearning()))}
            onNotify={notify}
            initialAnchorItemId={outfitAnchorId}
            onClearAnchor={() => setOutfitAnchorId(null)}
            onSaveOutfit={handleSaveOutfit}
            onDeleteOutfit={async (id) => void (await attempt(() => handleDeleteOutfit(id)))}
            onWearOutfit={handleWearOutfit}
            onLogWear={handleLogDiaryEntry}
            pieceDetails={pieceDetails}
            onStylistPhotos={(stylistPhotos) => handleUpdateSettings({ ...settings, stylistPhotos })}
            onSelectItem={setSelectedItem}
          />
        ) : tab === 'diary' ? (
          <DiaryView
            items={items}
            outfits={outfits}
            entries={diaryEntries}
            onLogEntry={handleLogDiaryEntry}
            onEditEntry={handleEditDiaryEntry}
            onDeleteEntry={async (id) => void (await attempt(() => handleDeleteDiaryEntry(id)))}
            onSelectItem={setSelectedItem}
          />
        ) : (
          <SettingsView
            settings={settings}
            itemCount={items.length}
            outfitCount={outfits.length}
            onUpdateSettings={handleUpdateSettings}
            onClearAll={async () => void (await attempt(() => handleClearAll()))}
            onImported={refreshAll}
            onNotify={notify}
            cloud={cloud}
          />
        )}
      </main>

      <nav className="bottom-nav" aria-label="Mobile navigation">
        {navItems.map(({ id, label, Icon }) => (
          <button
            key={id}
            className={`bottom-nav-btn ${tab === id ? 'active' : ''}`}
            aria-current={tab === id ? 'page' : undefined}
              onClick={() => goTo(id)}
          >
            <Icon size={20} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {showReportBug && (
        <ReportBugModal
          screen={navItems.find((n) => n.id === tab)?.label ?? tab}
          onClose={() => setShowReportBug(false)}
        />
      )}

      {showLinkModal && (
        <AddFromLinkModal
          onSelectProduct={handleSelectOnlineProduct}
          onClose={() => setShowLinkModal(false)}
        />
      )}

      {showImportOrder && (
        <ImportOrderModal
          existingItems={items}
          settings={settings}
          onSave={handleImportOrder}
          onClose={closeImportOrder}
          start={spottedOrder}
          onUseAsPhoto={(img) => {
            closeImportOrder();
            openAddNew(img);
          }}
        />
      )}

      {showAddModal && (
        <AddItemModal
          existingItems={items}
          editItem={editItem}
          initialImageDataUrl={prefillImage}
          initialName={prefillName}
          initialProduct={prefillProduct}
          settings={settings}
          onSave={handleSaveItem}
          onOrderFound={(order) => {
            setShowAddModal(false);
            setSpottedOrder(order);
            setShowImportOrder(true);
          }}
          onClose={() => {
            setShowAddModal(false);
            setEditItem(null);
            setPrefillImage(null);
            setPrefillName('');
            setPrefillProduct(null);
          }}
        />
      )}

      {selectedItem && (
        <ItemDetailModal
          item={selectedItem}
          onClose={() => setSelectedItem(null)}
          onEdit={(it) => {
            setSelectedItem(null);
            setEditItem(it);
            setShowAddModal(true);
          }}
          onDelete={async (id) => void (await attempt(() => handleDeleteItem(id)))}
          onToggleFavorite={async (it) => void (await attempt(() => handleToggleFavorite(it)))}
          onLogWear={handleLogWear}
          wornToday={diaryEntries.some((e) => e.date === toLocalDateKey() && e.itemIds.includes(selectedItem.id))}
          onBuildOutfit={openStylePiece}
          onUpdateItem={handleUpdateItem}
        />
      )}

      {toast && (
        <div className="toast" role={toast.failed ? 'alert' : 'status'}>
          {toast.failed ? <AlertTriangle size={15} style={{ flexShrink: 0 }} /> : <Check size={15} />}
          {toast.msg}
          {toast.undo && (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                setToast(null);
                toast.undo?.();
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
