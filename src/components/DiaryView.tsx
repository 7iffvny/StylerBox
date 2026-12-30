import { useMemo, useState } from 'react';
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { DiaryEntry, Occasion, Outfit, WardrobeItem } from '../types';
import { OCCASION_LABEL, OCCASIONS } from '../lib/constants';
import { generateId, toLocalDateKey } from '../lib/db';
import { PiecePicker } from './PiecePicker';
import { PieceTile } from './PieceTile';
import { useModalBehavior } from '../hooks/useModalBehavior';

interface DiaryViewProps {
  items: WardrobeItem[];
  outfits: Outfit[];
  entries: DiaryEntry[];
  /** False when it couldn't be saved. */
  onLogEntry: (entry: DiaryEntry) => Promise<boolean>;
  /** The same, for an entry already in the diary. */
  onEditEntry: (entry: DiaryEntry) => Promise<boolean>;
  onDeleteEntry: (id: string) => Promise<void>;
  onSelectItem: (item: WardrobeItem) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatNiceDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

const samePieces = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

/** The form for a new diary entry, or for changing `entry`. */
function LogWearModal({
  entry,
  initialDate,
  items,
  outfits,
  onSave,
  onClose,
}: {
  entry?: DiaryEntry;
  initialDate: string;
  items: WardrobeItem[];
  outfits: Outfit[];
  onSave: (entry: DiaryEntry) => void;
  onClose: () => void;
}) {
  const [date, setDate] = useState(initialDate);
  const [selectedOutfitId, setSelectedOutfitId] = useState(entry?.outfitId ?? '');
  // Pieces deleted from the closet since can't be shown here, but stay on the entry.
  const [gone] = useState(() => (entry?.itemIds ?? []).filter((id) => !items.some((i) => i.id === id)));
  const [firstPicked] = useState(() => (entry?.itemIds ?? []).filter((id) => !gone.includes(id)));
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>(firstPicked);
  const [occasion, setOccasion] = useState<Occasion>(entry?.occasion ?? 'casual');
  const [notes, setNotes] = useState(entry?.notes ?? '');
  // A stray tap outside or Escape shouldn't throw away what's been picked.
  const closeIfEmpty = () => {
    const untouched =
      samePieces(selectedItemIds, firstPicked) &&
      notes.trim() === (entry?.notes ?? '') &&
      (!entry || (date === entry.date && occasion === (entry.occasion ?? 'casual')));
    if (untouched) onClose();
  };
  const panel = useModalBehavior(closeIfEmpty);

  const pickOutfit = (outfitId: string) => {
    setSelectedOutfitId(outfitId);
    const o = outfits.find((x) => x.id === outfitId);
    if (o) {
      setSelectedItemIds([...o.itemIds]);
      setOccasion(o.occasion);
    }
  };

  const toggleItem = (id: string) => {
    setSelectedOutfitId('');
    setSelectedItemIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const nothingPicked = selectedItemIds.length === 0 && gone.length === 0;
  // The date box's own limit doesn't stop a typed date.
  const badDate = !date ? 'Pick the day you wore it.' : date > toLocalDateKey() ? "That day hasn't happened yet. Pick today or an earlier day." : null;
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (nothingPicked || badDate) return;
    const matchedOutfit = outfits.find((o) => o.id === selectedOutfitId);
    // The same pieces keep the outfit's name, even one from Today or one deleted since.
    const sameOutfit = entry && samePieces(selectedItemIds, firstPicked) && (!matchedOutfit || matchedOutfit.id === entry.outfitId);
    onSave({
      ...entry,
      id: entry?.id ?? generateId('diary'),
      date,
      itemIds: [...selectedItemIds, ...gone],
      outfitId: sameOutfit ? entry.outfitId : matchedOutfit?.id,
      outfitName: sameOutfit ? entry.outfitName : matchedOutfit?.name,
      occasion,
      notes: notes.trim() || undefined,
      createdAt: entry?.createdAt ?? new Date().toISOString(),
    });
  };

  return (
    <div className="modal-backdrop" onClick={closeIfEmpty}>
      <div ref={panel} className="modal-panel" role="dialog" aria-modal="true" aria-label={entry ? 'Edit diary entry' : 'Log outfit'} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">{entry ? 'Edit Entry' : 'Log Outfit'}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body stack-md">
          <div className="form-grid form-grid-2">
            <label className="field">
              <span className="field-label">Date</span>
              <input
                className="input"
                type="date"
                value={date}
                max={toLocalDateKey()}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>

            <label className="field">
              <span className="field-label">Occasion</span>
              <select
                className="select"
                value={occasion}
                onChange={(e) => setOccasion(e.target.value as Occasion)}
              >
                {OCCASIONS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {badDate && (
            <div className="alert-banner warn text-sm" role="alert">
              {badDate}
            </div>
          )}

          {outfits.length > 0 && (
            <div className="field">
              <span className="field-label">Quick pick a saved outfit</span>
              <div className="chip-group">
                {outfits.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={`chip ${selectedOutfitId === o.id ? 'selected' : ''}`}
                    onClick={() => pickOutfit(o.id)}
                  >
                    {o.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="field">
            <span className="field-label">
              {outfits.length > 0 ? 'Or pick individual pieces' : 'Pick pieces'} ({selectedItemIds.length} selected)
            </span>
            {items.length === 0 ? (
              <div className="text-sm muted">
                Add a piece to your wardrobe first to log what you wore.
              </div>
            ) : (
              <PiecePicker items={items} pickedIds={selectedItemIds} onToggle={toggleItem} maxHeight={280} showPicked />
            )}
          </div>

          <label className="field">
            <span className="field-label">Notes (optional)</span>
            <input
              className="input"
              placeholder="Dinner downtown, super comfortable, warm weather…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>
        </form>

        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={nothingPicked || Boolean(badDate)}
            onClick={handleSubmit}
          >
            <Check size={15} /> {entry ? 'Save Changes' : 'Save Entry'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function DiaryView({
  items,
  outfits,
  entries,
  onLogEntry,
  onEditEntry,
  onDeleteEntry,
  onSelectItem,
}: DiaryViewProps) {
  const todayKey = toLocalDateKey();
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  const [showLogModal, setShowLogModal] = useState(false);
  const [editing, setEditing] = useState<DiaryEntry | null>(null);

  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const entriesByDate = useMemo(() => {
    const map = new Map<string, DiaryEntry[]>();
    for (const e of entries) {
      const list = map.get(e.date) || [];
      list.push(e);
      map.set(e.date, list);
    }
    return map;
  }, [entries]);

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const monthLabel = cursor.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });
  const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;

  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ key: string; day: number | null; dateKey?: string }> = [];
    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ key: `pad_${i}`, day: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(
        d
      ).padStart(2, '0')}`;
      cells.push({ key: dateKey, day: d, dateKey });
    }
    return cells;
  }, [year, month]);

  const monthStats = useMemo(() => {
    const monthEntries = entries.filter((e) => e.date.startsWith(monthPrefix));
    const uniqueDays = new Set(monthEntries.map((e) => e.date)).size;
    const counts = new Map<string, number>();
    for (const e of monthEntries) {
      for (const id of e.itemIds) {
        counts.set(id, (counts.get(id) || 0) + 1);
      }
    }
    const topPair = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0];
    const topItem = topPair ? itemById.get(topPair[0]) : undefined;

    // Streak ending today or yesterday
    let streak = 0;
    const d = new Date();
    if (!entriesByDate.has(toLocalDateKey(d))) {
      d.setDate(d.getDate() - 1);
    }
    while (entriesByDate.has(toLocalDateKey(d))) {
      streak++;
      d.setDate(d.getDate() - 1);
    }

    return {
      uniqueDays,
      totalLogs: monthEntries.length,
      topItem,
      streak,
    };
  }, [entries, monthPrefix, itemById, entriesByDate]);

  const isFuture = selectedDate > todayKey;
  const selectedEntries = entriesByDate.get(selectedDate) || [];
  const recentEntries = entries.slice(0, 12);

  return (
    <div className="stack-lg">
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="page-title">Outfit Diary</h1>
          <p className="page-subtitle">
            A day-by-day look back at what you wore. Tap any day to log or review.
          </p>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => setShowLogModal(true)}
        >
          <Plus size={16} /> Log Outfit
        </button>
      </div>

      {/* Stats */}
      <div className="stats-strip" style={{ marginBottom: 0 }}>
        <div className="stat-card">
          <div className="stat-label">Days Logged</div>
          <div className="stat-value">{monthStats.uniqueDays}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Current Streak</div>
          <div className="stat-value">
            {monthStats.streak}
            <span className="text-sm muted" style={{ marginLeft: 4 }}>
              {monthStats.streak === 1 ? 'day' : 'days'}
            </span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Entries This Month</div>
          <div className="stat-value">{monthStats.totalLogs}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Top Piece</div>
          <div
            className="text-sm fw-600"
            style={{
              marginTop: 10,
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {monthStats.topItem?.name || '—'}
          </div>
        </div>
      </div>

      <div className="checker-layout">
        {/* Calendar */}
        <section className="card card-pad stack-md">
          <div className="row-between">
            <button
              className="icon-btn"
              onClick={() => setCursor(new Date(year, month - 1, 1))}
              aria-label="Previous month"
            >
              <ChevronLeft size={19} />
            </button>
            <h2 className="section-title" style={{ fontSize: 22 }}>
              {monthLabel}
            </h2>
            <button
              className="icon-btn"
              onClick={() => setCursor(new Date(year, month + 1, 1))}
              aria-label="Next month"
            >
              <ChevronRight size={19} />
            </button>
          </div>

          <div className="diary-grid diary-weekdays">
            {WEEKDAYS.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </div>

          <div className="diary-grid">
            {calendarCells.map((cell) => {
              if (!cell.day || !cell.dateKey) {
                return <div key={cell.key} />;
              }
              const dayEntries = entriesByDate.get(cell.dateKey) || [];
              const firstPiece = dayEntries
                .flatMap((e) => e.itemIds)
                .map((id) => itemById.get(id))
                .find((it) => it?.thumbnailDataUrl || it?.imageDataUrl);
              const isToday = cell.dateKey === todayKey;
              const isSelected = cell.dateKey === selectedDate;
              return (
                <button
                  key={cell.key}
                  type="button"
                  className={`diary-day ${isSelected ? 'selected' : ''} ${
                    isToday ? 'today' : ''
                  } ${firstPiece ? 'has-photo' : ''}`}
                  aria-pressed={isSelected}
                  aria-label={`${formatNiceDate(cell.dateKey)}${dayEntries.length > 0 ? ', outfit logged' : ''}`}
                  onClick={() => setSelectedDate(cell.dateKey!)}
                >
                  {firstPiece && <PieceTile item={firstPiece} className="diary-day-thumb" />}
                  <span className="diary-day-num">{cell.day}</span>
                  {dayEntries.length > 0 && !firstPiece && <span className="diary-dot" />}
                </button>
              );
            })}
          </div>
        </section>

        {/* Selected Day Details */}
        <section className="card card-pad stack-md">
          <div className="row-between">
            <div>
              <h2 className="section-title" style={{ fontSize: 22 }}>
                {selectedDate === todayKey ? 'Today' : formatNiceDate(selectedDate)}
              </h2>
              {selectedDate === todayKey && (
                <div className="text-xs muted">{formatNiceDate(selectedDate)}</div>
              )}
            </div>
            {!isFuture && (
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setShowLogModal(true)}
              >
                <Plus size={14} /> Add
              </button>
            )}
          </div>

          {selectedEntries.length === 0 ? (
            <div className="empty-state" style={{ padding: '32px 16px' }}>
              <div className="empty-icon">
                <CalendarDays size={22} />
              </div>
              <div className="text-sm secondary">
                {isFuture ? "This day hasn't happened yet. Come back to log it." : 'Nothing logged for this day yet.'}
              </div>
              {!isFuture && (
                <button
                  className="btn btn-primary btn-sm"
                  style={{ marginTop: 12 }}
                  onClick={() => setShowLogModal(true)}
                >
                  <Plus size={14} /> Log what you wore
                </button>
              )}
            </div>
          ) : (
            <div className="stack-md">
              {selectedEntries.map((entry) => {
                const eItems = entry.itemIds
                  .map((id) => itemById.get(id))
                  .filter((x): x is WardrobeItem => Boolean(x));
                return (
                  <div
                    key={entry.id}
                    style={{
                      background: 'var(--surface-muted)',
                      borderRadius: 'var(--radius-md)',
                      padding: 14,
                    }}
                    className="stack-sm"
                  >
                    <div className="row-between">
                      <div className="row-wrap">
                        <span className="fw-600 text-sm">
                          {entry.outfitName || `${eItems.length} piece${eItems.length === 1 ? '' : 's'}`}
                        </span>
                        {entry.occasion && (
                          <span className="pill pill-soft">
                            {OCCASION_LABEL[entry.occasion]}
                          </span>
                        )}
                      </div>
                      <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                        <button className="icon-btn" aria-label="Edit diary entry" onClick={() => setEditing(entry)}>
                          <Pencil size={15} />
                        </button>
                        <button
                          className="icon-btn"
                          aria-label="Delete diary entry"
                          onClick={() => onDeleteEntry(entry.id)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>

                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fill, minmax(72px, 1fr))',
                        gap: 8,
                      }}
                    >
                      {eItems.map((it) => (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => onSelectItem(it)}
                          style={{
                            borderRadius: 10,
                            overflow: 'hidden',
                            border: '1px solid var(--border)',
                            background: 'var(--surface)',
                          }}
                          title={it.name}
                        >
                          <PieceTile
                            item={it}
                            alt={it.name}
                            style={{ width: '100%', aspectRatio: '1/1', objectFit: 'cover' }}
                          />
                        </button>
                      ))}
                    </div>

                    {entry.notes && (
                      <div className="text-xs secondary">{entry.notes}</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Recent Timeline */}
      {recentEntries.length > 0 && (
        <section className="stack-sm">
          <h2 className="section-title">Recent History</h2>
          <div className="stack-sm">
            {recentEntries.map((entry) => {
              const eItems = entry.itemIds
                .map((id) => itemById.get(id))
                .filter((x): x is WardrobeItem => Boolean(x));
              return (
                <button
                  key={entry.id}
                  type="button"
                  className="match-row"
                  onClick={() => setSelectedDate(entry.date)}
                >
                  <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                    {eItems.slice(0, 3).map((it) => (
                      <PieceTile
                        key={it.id}
                        item={it}
                        alt={it.name}
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 8,
                          objectFit: 'cover',
                          background: 'var(--surface-muted)',
                          border: '1px solid var(--border)',
                        }}
                      />
                    ))}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="fw-600 text-sm">
                      {entry.outfitName || eItems.map((i) => i.name).join(', ')}
                    </div>
                    <div className="text-xs muted">
                      {formatNiceDate(entry.date)}
                      {entry.occasion ? ` · ${OCCASION_LABEL[entry.occasion]}` : ''}
                      {entry.notes ? ` · ${entry.notes}` : ''}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {showLogModal && (
        <LogWearModal
          initialDate={isFuture ? todayKey : selectedDate}
          items={items}
          outfits={outfits}
          onSave={async (entry) => {
            if (!(await onLogEntry(entry))) return;
            setSelectedDate(entry.date);
            setShowLogModal(false);
          }}
          onClose={() => setShowLogModal(false)}
        />
      )}

      {editing && (
        <LogWearModal
          entry={editing}
          initialDate={editing.date}
          items={items}
          outfits={outfits}
          onSave={async (entry) => {
            if (!(await onEditEntry(entry))) return;
            setSelectedDate(entry.date);
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
