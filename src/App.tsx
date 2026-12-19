import { useCallback, useEffect, useState } from 'react';
import {
  Camera,
  Check,
  Layers,
  Loader2,
  SearchCheck,
  Settings,
  Shirt,
} from 'lucide-react';
import type { AppSettings, AppTab, Outfit, WardrobeItem } from './types';
import {
  clearAllItems,
  clearAllOutfits,
  deleteItem as dbDeleteItem,
  deleteOutfit as dbDeleteOutfit,
  getAllItems,
  getAllOutfits,
  hasSeeded,
  loadSettings,
  markSeeded,
  saveItem as dbSaveItem,
  saveOutfit as dbSaveOutfit,
  saveSettings as persistSettings,
} from './lib/db';
import { createSeedWardrobe } from './lib/sampleData';
import { WardrobeView } from './components/WardrobeView';
import { CheckOwnedView } from './components/CheckOwnedView';
import { OutfitsView } from './components/OutfitsView';
import { SettingsView } from './components/SettingsView';
import { AddItemModal } from './components/AddItemModal';
import { ItemDetailModal } from './components/ItemDetailModal';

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
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  const [showAddModal, setShowAddModal] = useState(false);
  const [editItem, setEditItem] = useState<WardrobeItem | null>(null);
  const [prefillImage, setPrefillImage] = useState<string | null>(null);
  const [prefillName, setPrefillName] = useState('');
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
    const [loadedItems, loadedOutfits] = await Promise.all([
      getAllItems(),
      getAllOutfits(),
    ]);
    setItems(loadedItems);
    setOutfits(loadedOutfits);
  }, []);

  useEffect(() => {
    let active = true;
    async function boot() {
      try {
        let [loadedItems, loadedOutfits] = await Promise.all([
          getAllItems(),
          getAllOutfits(),
        ]);
        if (loadedItems.length === 0 && !hasSeeded()) {
          const seed = await createSeedWardrobe();
          for (const it of seed.items) await dbSaveItem(it);
          for (const ofit of seed.outfits) await dbSaveOutfit(ofit);
          markSeeded();
          loadedItems = seed.items;
          loadedOutfits = seed.outfits;
        }
        if (active) {
          setItems(loadedItems);
          setOutfits(loadedOutfits);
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

  const handleSaveItem = async (item: WardrobeItem) => {
    await dbSaveItem(item);
    await refreshAll();
    setShowAddModal(false);
    setEditItem(null);
    setPrefillImage(null);
    setPrefillName('');
    setSelectedItem((curr) => (curr?.id === item.id ? item : curr));
    notify(editItem ? 'Piece updated' : `Added "${item.name}"`);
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
    const next: WardrobeItem = {
      ...item,
      wearCount: item.wearCount + 1,
      lastWornAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await dbSaveItem(next);
    setItems((prev) => prev.map((x) => (x.id === next.id ? next : x)));
    setSelectedItem((curr) => (curr?.id === next.id ? next : curr));
    notify(`Logged wear for "${item.name}"`);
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
    await refreshAll();
    notify(`Logged "${outfit.name}" for today`);
  };

  const handleUpdateSettings = (next: AppSettings) => {
    setSettings(next);
    persistSettings(next);
  };

  const handleReloadSample = async () => {
    const seed = await createSeedWardrobe();
    for (const it of seed.items) await dbSaveItem(it);
    for (const ofit of seed.outfits) await dbSaveOutfit(ofit);
    markSeeded();
    await refreshAll();
    notify('Sample capsule loaded');
  };

  const handleClearAll = async () => {
    await Promise.all([clearAllItems(), clearAllOutfits()]);
    markSeeded();
    await refreshAll();
    notify('All wardrobe data cleared');
  };

  const openAddNew = (img: string | null = null, name = '') => {
    setEditItem(null);
    setPrefillImage(img);
    setPrefillName(name);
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
            onSelectItem={setSelectedItem}
            onToggleFavorite={handleToggleFavorite}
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
            initialAnchorItemId={outfitAnchorId}
            onClearAnchor={() => setOutfitAnchorId(null)}
            onSaveOutfit={handleSaveOutfit}
            onDeleteOutfit={handleDeleteOutfit}
            onWearOutfit={handleWearOutfit}
            onSelectItem={setSelectedItem}
          />
        ) : (
          <SettingsView
            settings={settings}
            itemCount={items.length}
            outfitCount={outfits.length}
            onUpdateSettings={handleUpdateSettings}
            onReloadSample={handleReloadSample}
            onClearAll={handleClearAll}
            onImported={refreshAll}
            onNotify={notify}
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

      {showAddModal && (
        <AddItemModal
          existingItems={items}
          editItem={editItem}
          initialImageDataUrl={prefillImage}
          initialName={prefillName}
          settings={settings}
          onSave={handleSaveItem}
          onClose={() => {
            setShowAddModal(false);
            setEditItem(null);
            setPrefillImage(null);
            setPrefillName('');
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
