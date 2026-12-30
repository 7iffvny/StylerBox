import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Search } from 'lucide-react';
import type { Category, WardrobeItem } from '../types';
import { CATEGORIES } from '../lib/constants';
import { matchesSearch } from '../lib/searchWords';
import { prepareTiles } from '../lib/tiles';
import { getColorHexByName } from '../lib/vision';
import { PieceTile } from './PieceTile';

interface PiecePickerProps {
  items: WardrobeItem[];
  pickedIds: string[];
  onToggle: (id: string) => void;
  /** The height its list scrolls in. */
  maxHeight: number;
  /** Shows what's picked above the list, for screens that don't show it anywhere else. */
  showPicked?: boolean;
}

/** One piece to tap. Drawn again only when it's picked, put back or filtered, not on every letter typed. */
const PickerPiece = memo(function PickerPiece({
  item,
  active,
  hidden,
  onToggle,
}: {
  item: WardrobeItem;
  active: boolean;
  hidden: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <button type="button" hidden={hidden} className={`picker-piece ${active ? 'picked' : ''}`} aria-pressed={active} onClick={() => onToggle(item.id)}>
      <PieceTile item={item} />
      {active && (
        <span className="picker-check">
          <Check size={13} />
        </span>
      )}
      <span className="picker-name">
        <span className="color-dot" style={{ width: 9, height: 9, flexShrink: 0, background: getColorHexByName(item.colors[0] || '') }} />
        <span>{item.name}</span>
      </span>
    </button>
  );
});

/** The closet as small tiles to tap, with a search box and a category filter. */
export function PiecePicker({ items, pickedIds, onToggle, maxHeight, showPicked }: PiecePickerProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<Category | 'all'>('all');
  const list = useRef<HTMLDivElement>(null);

  // The first ones on screen first: one by one, the last tile drawn would be the first made.
  useEffect(() => prepareTiles(items), [items]);
  // The tiles keep one handler, so a tap draws again only the piece tapped.
  const latestToggle = useRef(onToggle);
  useEffect(() => {
    latestToggle.current = onToggle;
  });
  const toggle = useCallback((id: string) => latestToggle.current(id), []);

  const categories = CATEGORIES.map((c) => ({ ...c, count: items.filter((i) => i.category === c.id).length })).filter(
    (c) => c.count > 0
  );
  // The letter shows at once; the list follows.
  const searched = useDeferredValue(search);
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [searched, category]);
  const shown = useMemo(
    () => new Set(items.filter((i) => (category === 'all' || i.category === category) && matchesSearch(i, searched)).map((i) => i.id)),
    [items, category, searched]
  );
  const picked = showPicked ? pickedIds.map((id) => items.find((i) => i.id === id)).filter((i): i is WardrobeItem => Boolean(i)) : [];

  return (
    <div className="stack-sm">
      <div className="picker-controls">
        <div className="search-box">
          <Search size={16} />
          <input
            className="search-input"
            enterKeyHint="done"
            aria-label="Search pieces to pick"
            placeholder="Search, like black tee"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              // Done on the keyboard closes it, and never saves the form around the picker.
              if (e.key !== 'Enter') return;
              e.preventDefault();
              e.currentTarget.blur();
            }}
          />
        </div>
        {categories.length > 1 && (
          <select
            className="select-pill"
            aria-label="Filter pieces by category"
            value={category}
            onChange={(e) => setCategory(e.target.value as Category | 'all')}
          >
            <option value="all">All ({items.length})</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label} ({c.count})
              </option>
            ))}
          </select>
        )}
      </div>

      {picked.length > 0 && (
        <div className="picker-picked">
          {picked.map((it) => (
            <button key={it.id} type="button" className="picker-picked-piece" onClick={() => onToggle(it.id)} aria-label={`Take out ${it.name}`} title={`Take out ${it.name}`}>
              <PieceTile item={it} />
            </button>
          ))}
        </div>
      )}

      {shown.size === 0 && (
        <div className="text-sm muted" role="status" style={{ padding: '20px 4px' }}>
          Nothing in your closet fits that. Try fewer words or another category.
        </div>
      )}
      {/* Pieces that don't fit are hidden, not taken out: putting them back is what made typing slow. */}
      <div ref={list} className="picker-grid" style={{ maxHeight }} hidden={shown.size === 0}>
        {items.map((it) => (
          <PickerPiece key={it.id} item={it} active={pickedIds.includes(it.id)} hidden={!shown.has(it.id)} onToggle={toggle} />
        ))}
      </div>
    </div>
  );
}
