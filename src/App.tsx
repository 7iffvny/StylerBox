import { useCallback, useEffect, useRef, useState } from 'react';
import {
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
  clearAllDiaryEntries,
  clearAllInspiration,
  clearAllItems,
  clearAllOutfits,
  clearAllStyleFeedback,
  deleteInspiration as dbDeleteInspiration,
  deleteDiaryEntry as dbDeleteDiaryEntry,
  deleteItem as dbDeleteItem,
  deleteOutfit as dbDeleteOutfit,
  generateId,
  getAllDiaryEntries,
  getAllInspiration,
  getAllItems,
  getAllOutfits,
  getAllStyleFeedback,
  loadSettings,
  markSeeded,
  saveDiaryEntry as dbSaveDiaryEntry,
  saveInspiration as dbSaveInspiration,
  saveStyleFeedback as dbSaveStyleFeedback,
  saveItem as dbSaveItem,
  saveOutfit as dbSaveOutfit,
  saveSettings as persistSettings,
  toLocalDateKey,
} from './lib/db';
import { WardrobeView } from './components/WardrobeView';
import {
  dropSwappedOriginal,
  fetchStorePhotos,
  findSmallStorePhotos,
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
import { AddFromLinkModal } from './components/AddFromLinkModal';
import { ItemDetailModal } from './components/ItemDetailModal';
import { BackupReminderBanner } from './components/BackupReminderBanner';
import { useCloudSync } from './hooks/useCloudSync';
import { requestPersistentStorage } from './lib/dataSafety';

function BrandMark() {
  return (
    <div className="brand-mark" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
        <path
          d="M12 5a2 2 0 1 1 2 2c-.7 0-1.3.4-1.6 1L12 9 3.8 14.2a1.6 1.6 0 0 0 .9 2.9h14.6a1.6 1.6 0 0 0 .9-2.9L12 9"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="19.5" r="1.4" fill="#C47457" />
      </svg>
    </div>
  );
}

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
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [showImportOrder, setShowImportOrder] = useState(false);
  const [editItem, setEditItem] = useState<WardrobeItem | null>(null);
  const [prefillImage, setPrefillImage] = useState<string | null>(null);
  const [prefillName, setPrefillName] = useState('');
  const [prefillProduct, setPrefillProduct] = useState<OnlineProductResult | null>(null);
  const [selectedItem, setSelectedItem] = useState<WardrobeItem | null>(null);
  const [outfitAnchorId, setOutfitAnchorId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2600);
  }, []);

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

  // Optional cloud sync. Does nothing until it's set up and signed in.
  const cloud = useCloudSync(refreshAll);

  useEffect(() => {
    let active = true;
    async function boot() {
      try {
        let [loadedItems, loadedOutfits, loadedDiary] = await Promise.all([
          getAllItems(),
          getAllOutfits(),
          getAllDiaryEntries(),
        ]);
        // Automatically remove legacy sample wardrobe entries if present
        const sampleItems = loadedItems.filter((it) => it.id.startsWith('seed_'));
        const sampleOutfits = loadedOutfits.filter((o) =>
          o.id.startsWith('outfit_seed_')
        );
        if (sampleItems.length > 0 || sampleOutfits.length > 0) {
          for (const it of sampleItems) await dbDeleteItem(it.id);
          for (const o of sampleOutfits) await dbDeleteOutfit(o.id);
          loadedItems = loadedItems.filter((it) => !it.id.startsWith('seed_'));
          loadedOutfits = loadedOutfits.filter(
            (o) => !o.id.startsWith('outfit_seed_')
          );
          markSeeded();
        }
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
  // screenshots. Then look for Uniqlo pieces whose photo is small enough to look blurry.
  const [smallStorePhotos, setSmallStorePhotos] = useState<WardrobeItem[]>([]);
  const photoCheckRunning = useRef(false);
  const smallPhotosFound = useRef(false);
  useEffect(() => {
    if (loading || photoCheckRunning.current || items.length === 0) return;
    photoCheckRunning.current = true;
    (async () => {
      let current = items;
      // Once: names that picked up store notices ("This product is discontinued.").
      if (await cleanStoredNames(items, dbSaveItem).catch(() => 0)) {
        current = await getAllItems();
        setItems(current);
      }
      const fixed = await tidyNewPhotos(current, dbSaveItem).catch(() => 0);
      if (fixed) {
        current = await getAllItems();
        setItems(current);
        notify(`Tidied the photo edges on ${fixed} ${fixed === 1 ? 'piece' : 'pieces'}`);
      }
      // Store-photo swaps used to keep the old photo; she'd rather save the space.
      if (!storeOriginalsDropped()) {
        let dropped = 0;
        for (const item of current) {
          const lean = await dropSwappedOriginal(item);
          if (lean) {
            await dbSaveItem(lean);
            dropped++;
          }
        }
        markStoreOriginalsDropped();
        if (dropped) {
          current = await getAllItems();
          setItems(current);
        }
      }
      if (!smallPhotosFound.current) {
        smallPhotosFound.current = true;
        setSmallStorePhotos(await findSmallStorePhotos(current));
      }
    })().finally(() => {
      photoCheckRunning.current = false;
    });
  }, [loading, items]);

  /** Swaps photos for the store's own sharp ones, reporting progress as it goes. */
  const handleFetchStorePhotos = async (
    toUpdate: WardrobeItem[],
    onProgress?: (done: number, total: number) => void
  ): Promise<StorePhotoResult> => {
    const result = await fetchStorePhotos(toUpdate, dbSaveItem, onProgress);
    await refreshAll();
    const updatedIds = new Set([...result.updated, ...result.missing].map((i) => i.id));
    setSmallStorePhotos((prev) => prev.filter((i) => !updatedIds.has(i.id)));
    if (result.updated.length) {
      notify(`Updated ${result.updated.length} ${result.updated.length === 1 ? 'photo' : 'photos'}`);
    }
    return result;
  };

  const handleSaveItem = async (item: WardrobeItem) => {
    await dbSaveItem(item);
    if (items.length === 0) void requestPersistentStorage();
    await refreshAll();
    setShowAddModal(false);
    setEditItem(null);
    setPrefillImage(null);
    setPrefillName('');
    setPrefillProduct(null);
    setSelectedItem((curr) => (curr?.id === item.id ? item : curr));
    notify(editItem ? 'Piece updated' : `Added "${item.name}"`);
  };

  /** Saves a change made inside the piece's detail view (like a cleaned photo) without closing it. */
  const handleUpdateItem = async (item: WardrobeItem) => {
    await dbSaveItem(item);
    await refreshAll();
    setSelectedItem((curr) => (curr?.id === item.id ? item : curr));
  };

  const handleImportOrder = async (newItems: WardrobeItem[], updated: WardrobeItem[] = []) => {
    for (const item of [...newItems, ...updated]) await dbSaveItem(item);
    await refreshAll();
    setShowImportOrder(false);
    const added = newItems.length === 1 ? `Added "${newItems[0].name}"` : `Added ${newItems.length} pieces from your order`;
    const filled = updated.length === 1 ? `filled in details on "${updated[0].name}"` : `filled in details on ${updated.length} pieces`;
    notify(
      !updated.length ? added : !newItems.length ? filled.charAt(0).toUpperCase() + filled.slice(1) : `${added}, ${filled}`
    );
  };

  const handleDeleteItem = async (id: string) => {
    await dbDeleteItem(id);
    // Clean deleted item ID from outfits
    const updatedOutfits = outfits.map((o) => ({
      ...o,
      itemIds: o.itemIds.filter((x) => x !== id),
    }));
    for (const o of updatedOutfits) {
      await dbSaveOutfit(o);
    }
    await refreshAll();
    setSelectedItem(null);
    notify('Piece removed');
  };

  const handleReguessSeasons = async (toUpdate: WardrobeItem[]) => {
    const now = new Date().toISOString();
    for (const item of toUpdate) {
      await dbSaveItem({ ...withGuessedSeasons(item), updatedAt: now });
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
    await dbSaveItem(next);
    setItems((prev) => prev.map((x) => (x.id === next.id ? next : x)));
    setSelectedItem((curr) => (curr?.id === next.id ? next : curr));
  };

  const handleLogWear = async (item: WardrobeItem) => {
    const now = new Date().toISOString();
    const next: WardrobeItem = {
      ...item,
      wearCount: item.wearCount + 1,
      lastWornAt: now,
      updatedAt: now,
    };
    await dbSaveItem(next);
    // Also record in today's Outfit Diary
    const todayEntry: DiaryEntry = {
      id: generateId('diary'),
      date: toLocalDateKey(),
      itemIds: [item.id],
      occasion: item.occasions[0] || 'casual',
      createdAt: now,
    };
    await dbSaveDiaryEntry(todayEntry);
    await refreshAll();
    setSelectedItem((curr) => (curr?.id === next.id ? next : curr));
    notify(`Logged "${item.name}" in today's diary`);
  };

  const handleSaveOutfit = async (outfit: Outfit) => {
    await dbSaveOutfit(outfit);
    await refreshAll();
    notify(`Saved "${outfit.name}"`);
  };

  const handleDeleteOutfit = async (id: string) => {
    await dbDeleteOutfit(id);
    await refreshAll();
    notify('Outfit deleted');
  };

  const handleWearOutfit = async (outfit: Outfit) => {
    const now = new Date().toISOString();
    const updatedOutfit: Outfit = {
      ...outfit,
      wearCount: outfit.wearCount + 1,
      lastWornAt: now,
    };
    await dbSaveOutfit(updatedOutfit);
    for (const id of outfit.itemIds) {
      const it = items.find((x) => x.id === id);
      if (it) {
        await dbSaveItem({
          ...it,
          wearCount: it.wearCount + 1,
          lastWornAt: now,
          updatedAt: now,
        });
      }
    }
    await dbSaveDiaryEntry({
      id: generateId('diary'),
      date: toLocalDateKey(),
      itemIds: [...outfit.itemIds],
      outfitId: outfit.id,
      outfitName: outfit.name,
      occasion: outfit.occasion,
      createdAt: now,
    });
    await refreshAll();
    notify(`Logged "${outfit.name}" in today's diary`);
  };

  const handleLogDiaryEntry = async (
    entry: DiaryEntry,
    bumpWearCounts: boolean
  ) => {
    await dbSaveDiaryEntry(entry);
    if (bumpWearCounts) {
      const now = new Date().toISOString();
      if (entry.outfitId) {
        const o = outfits.find((x) => x.id === entry.outfitId);
        if (o) {
          await dbSaveOutfit({ ...o, wearCount: o.wearCount + 1, lastWornAt: now });
        }
      }
      for (const id of entry.itemIds) {
        const it = items.find((x) => x.id === id);
        if (it) {
          await dbSaveItem({
            ...it,
            wearCount: it.wearCount + 1,
            lastWornAt: now,
            updatedAt: now,
          });
        }
      }
    }
    await refreshAll();
    notify('Saved to Outfit Diary');
  };

  const handleDeleteDiaryEntry = async (id: string) => {
    await dbDeleteDiaryEntry(id);
    await refreshAll();
    notify('Diary entry removed');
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
    await dbDeleteInspiration(id);
    setInspiration((prev) => prev.filter((p) => p.id !== id));
  };

  const handleStyleFeedback = async (entry: StyleFeedback) => {
    await dbSaveStyleFeedback(entry);
    setStyleFeedback((prev) => [entry, ...prev.filter((f) => f.id !== entry.id)]);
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
    ]);
    markSeeded();
    await refreshAll();
    notify('All wardrobe data cleared');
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
    setTab('outfits');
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
          onClick={() => setTab('wardrobe')}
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
              onClick={() => setTab(id)}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </nav>

        <div className="topbar-actions">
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
        {!loading && tab !== 'settings' && (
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
            onAddClick={() => openAddNew()}
            onAddFromLinkClick={() => setShowLinkModal(true)}
            onImportOrderClick={() => setShowImportOrder(true)}
            onSelectItem={setSelectedItem}
            onToggleFavorite={handleToggleFavorite}
            onReguessSeasons={handleReguessSeasons}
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
            onSaveInspiration={handleSaveInspiration}
            onDeleteInspiration={handleDeleteInspiration}
            onStyleFeedback={handleStyleFeedback}
            onResetLearning={handleResetLearning}
            onNotify={notify}
            initialAnchorItemId={outfitAnchorId}
            onClearAnchor={() => setOutfitAnchorId(null)}
            onSaveOutfit={handleSaveOutfit}
            onDeleteOutfit={handleDeleteOutfit}
            onWearOutfit={handleWearOutfit}
            onSelectItem={setSelectedItem}
          />
        ) : tab === 'diary' ? (
          <DiaryView
            items={items}
            outfits={outfits}
            entries={diaryEntries}
            onLogEntry={handleLogDiaryEntry}
            onDeleteEntry={handleDeleteDiaryEntry}
            onSelectItem={setSelectedItem}
          />
        ) : (
          <SettingsView
            settings={settings}
            itemCount={items.length}
            outfitCount={outfits.length}
            onUpdateSettings={handleUpdateSettings}
            onClearAll={handleClearAll}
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
            onClick={() => setTab(id)}
          >
            <Icon size={20} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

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
          onClose={() => setShowImportOrder(false)}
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
          onDelete={handleDeleteItem}
          onToggleFavorite={handleToggleFavorite}
          onLogWear={handleLogWear}
          onBuildOutfit={openStylePiece}
          onUpdateItem={handleUpdateItem}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          <Check size={15} />
          {toast}
        </div>
      )}
    </div>
  );
}
