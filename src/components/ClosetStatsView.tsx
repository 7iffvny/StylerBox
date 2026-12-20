import { useMemo, useState } from 'react';
import { BarChart3, ChevronLeft, ChevronRight, Table2 } from 'lucide-react';
import type { WardrobeItem } from '../types';
import { computeClosetStats, costPerWear, type Share } from '../lib/closetStats';
import { formatMoney } from '../lib/money';

interface ClosetStatsViewProps {
  items: WardrobeItem[];
  onSelectItem: (item: WardrobeItem) => void;
}

/** Whole dollars; with `cents`, small amounts (like a cost per wear) keep theirs. */
const money = (value: number, cents = false) => formatMoney(value, cents && value < 10);

function shortDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function wears(n: number): string {
  return n === 1 ? '1 wear' : `${n} wears`;
}

function PieceList({
  title,
  hint,
  items,
  detail,
  empty,
  onSelectItem,
}: {
  title: string;
  hint?: string;
  items: WardrobeItem[];
  detail: (item: WardrobeItem) => string;
  empty: string;
  onSelectItem: (item: WardrobeItem) => void;
}) {
  return (
    <section className="card card-pad stats-panel">
      <h3 className="stats-panel-title">{title}</h3>
      {hint && <p className="text-xs muted stats-panel-hint">{hint}</p>}
      {items.length === 0 ? (
        <p className="text-sm muted">{empty}</p>
      ) : (
        <ul className="stats-pieces">
          {items.map((item) => (
            <li key={item.id}>
              <button type="button" className="stats-piece" onClick={() => onSelectItem(item)}>
                <img src={item.thumbnailDataUrl || item.imageDataUrl} alt="" />
                <span className="stats-piece-name">{item.name}</span>
                <span className="stats-piece-detail">{detail(item)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Horizontal bars, one per row, with the name and numbers written out beside each bar. */
function Breakdown({
  title,
  rows,
  showValue,
  swatches,
  asTable,
}: {
  title: string;
  rows: Share[];
  showValue?: boolean;
  swatches?: boolean;
  asTable: boolean;
}) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <section className="card card-pad stats-panel">
      <h3 className="stats-panel-title">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm muted">Nothing to show yet.</p>
      ) : asTable ? (
        <table className="stats-table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Pieces</th>
              <th scope="col">Share</th>
              {showValue && <th scope="col">Spent</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.label}</td>
                <td>{r.count}</td>
                <td>{Math.round(r.share * 100)}%</td>
                {showValue && <td>{money(r.value)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <ul className="stats-bars">
          {rows.map((r) => {
            const tip = `${r.label}: ${r.count} ${r.count === 1 ? 'piece' : 'pieces'} (${Math.round(r.share * 100)}%)${showValue && r.value ? `, ${money(r.value)} spent` : ''}`;
            return (
              <li key={r.key} className="stats-bar-row" title={tip}>
                <span className="stats-bar-label">
                  {swatches && (
                    <span className="color-dot" style={{ background: r.hex || '#ccc' }} aria-hidden="true" />
                  )}
                  {r.label}
                </span>
                <span className="stats-bar-track" aria-hidden="true">
                  <span className="stats-bar-fill" style={{ width: `${(r.count / max) * 100}%` }} />
                </span>
                <span className="stats-bar-value">
                  {r.count} · {Math.round(r.share * 100)}%
                  {showValue && r.value > 0 && <span className="muted"> · {money(r.value)}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function ClosetStatsView({ items, onSelectItem }: ClosetStatsViewProps) {
  const stats = useMemo(() => computeClosetStats(items), [items]);
  const [asTable, setAsTable] = useState(false);
  const [hoverMonth, setHoverMonth] = useState<number | null>(null);
  /** The year the spending chart shows; null means the latest. */
  const [pickedYear, setPickedYear] = useState<number | null>(null);

  if (items.length === 0) {
    return (
      <div className="card empty-state">
        <div className="empty-icon">
          <BarChart3 size={26} />
        </div>
        <h3 className="section-title" style={{ marginBottom: 6 }}>
          No stats yet
        </h3>
        <p className="muted text-sm" style={{ margin: '0 auto', maxWidth: 360 }}>
          Add a few pieces and log what you wear to see your most and least worn pieces, cost
          per wear and the colors you lean on.
        </p>
      </div>
    );
  }

  const years = stats.spendByYear;
  const yearIdx = Math.max(0, pickedYear === null ? years.length - 1 : years.findIndex((y) => y.year === pickedYear));
  const shownYear = years[yearIdx];
  const showYear = (idx: number) => {
    setPickedYear(years[idx].year);
    setHoverMonth(null);
  };
  const maxMonth = Math.max(1, ...shownYear.months.map((m) => m.value));
  const shownMonth = hoverMonth !== null ? shownYear.months[hoverMonth] : null;
  const cpwText = (item: WardrobeItem) => {
    const cpw = costPerWear(item);
    return cpw === undefined ? wears(item.wearCount) : `${money(cpw, true)}/wear · ${wears(item.wearCount)}`;
  };

  return (
    <div className="stack-md">
      <div className="stats-strip stats-strip-3">
        <div className="stat-card">
          <div className="stat-label">Total Spent</div>
          <div className="stat-value">{money(stats.totalSpend)}</div>
          <div className="text-xs muted">
            {stats.pricedPieces} of {stats.pieces} pieces have a price
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Never Worn</div>
          <div className="stat-value">{stats.neverWorn.length}</div>
          <div className="text-xs muted">
            {stats.pieces ? Math.round((stats.neverWorn.length / stats.pieces) * 100) : 0}% of your closet
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Worn Lately</div>
          <div className="stat-value">{Math.round(stats.activeShare * 100)}%</div>
          <div className="text-xs muted">of pieces in the last 90 days</div>
        </div>
      </div>

      <div className="stats-grid">
        <PieceList
          title="Most worn"
          items={stats.mostWorn}
          detail={(i) => wears(i.wearCount)}
          empty="Log what you wear (Wore Today or the Diary) to see your favorites here."
          onSelectItem={onSelectItem}
        />
        <PieceList
          title="Least worn"
          hint="Worn, but not often"
          items={stats.leastWorn}
          detail={(i) => `${wears(i.wearCount)} · last ${shortDate(i.lastWornAt)}`}
          empty="Nothing logged yet."
          onSelectItem={onSelectItem}
        />
        <PieceList
          title={`Never worn (${stats.neverWorn.length})`}
          hint="Waiting longest first"
          items={stats.neverWorn.slice(0, 5)}
          detail={(i) => (i.purchasedAt ? `Bought ${shortDate(i.purchasedAt + 'T12:00:00')}` : `Added ${shortDate(i.createdAt)}`)}
          empty="You've worn everything you own. Nice!"
          onSelectItem={onSelectItem}
        />
        <PieceList
          title="Not worn in 90 days"
          items={stats.dusty}
          detail={(i) => `Last ${shortDate(i.lastWornAt)}`}
          empty="Everything you've worn has been out lately."
          onSelectItem={onSelectItem}
        />
        <PieceList
          title="Best value"
          hint="Lowest cost per wear"
          items={stats.bestValue}
          detail={cpwText}
          empty="Add prices and log wears to see cost per wear."
          onSelectItem={onSelectItem}
        />
        <PieceList
          title="Priciest per wear"
          hint="Wear these more to bring it down"
          items={stats.worstValue}
          detail={cpwText}
          empty="Add prices to your pieces to see cost per wear."
          onSelectItem={onSelectItem}
        />
      </div>

      <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
        <h2 className="section-title" style={{ margin: 0 }}>
          Breakdown
        </h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAsTable((v) => !v)}>
          {asTable ? <BarChart3 size={14} /> : <Table2 size={14} />}
          {asTable ? 'Show bars' : 'Show as table'}
        </button>
      </div>

      <div className="stats-grid">
        <Breakdown title="Colors you lean on" rows={stats.colors} swatches asTable={asTable} />
        <Breakdown title="Categories" rows={stats.categories} showValue asTable={asTable} />
        <Breakdown title="Patterns" rows={stats.patterns} asTable={asTable} />
        <Breakdown title="Top brands" rows={stats.brands} showValue asTable={asTable} />
      </div>

      <section className="card card-pad stats-panel">
        <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div className="row" style={{ gap: 4 }}>
            <button
              type="button"
              className="icon-btn"
              onClick={() => showYear(yearIdx - 1)}
              disabled={yearIdx === 0}
              aria-label="Previous year"
            >
              <ChevronLeft size={18} />
            </button>
            <h3 className="stats-panel-title" style={{ margin: 0 }} aria-live="polite">
              Spending in {shownYear.year}
            </h3>
            <button
              type="button"
              className="icon-btn"
              onClick={() => showYear(yearIdx + 1)}
              disabled={yearIdx === years.length - 1}
              aria-label="Next year"
            >
              <ChevronRight size={18} />
            </button>
          </div>
          <span className="text-sm fw-600">
            {shownMonth
              ? `${shownMonth.label}: ${money(shownMonth.value)} · ${shownMonth.count} ${shownMonth.count === 1 ? 'piece' : 'pieces'}`
              : `${money(shownYear.value)} total · ${shownYear.count} ${shownYear.count === 1 ? 'piece' : 'pieces'}`}
          </span>
        </div>
        <p className="text-xs muted stats-panel-hint">By the month each piece was bought (or added, when it has no purchase date), back to {years[0].year}, with an average of {stats.averagePrice !== undefined ? money(stats.averagePrice) : '—'} per piece.</p>
        {asTable ? (
          <table className="stats-table">
            <thead>
              <tr>
                <th scope="col">Month</th>
                <th scope="col">Pieces</th>
                <th scope="col">Spent</th>
              </tr>
            </thead>
            <tbody>
              {shownYear.months.map((m) => (
                <tr key={m.key}>
                  <td>{m.label} {m.key.slice(0, 4)}</td>
                  <td>{m.count}</td>
                  <td>{money(m.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="stats-months" onMouseLeave={() => setHoverMonth(null)}>
            {shownYear.months.map((m, idx) => (
              <button
                type="button"
                key={m.key}
                className={`stats-month ${hoverMonth === idx ? 'active' : ''}`}
                onMouseEnter={() => setHoverMonth(idx)}
                onFocus={() => setHoverMonth(idx)}
                onBlur={() => setHoverMonth(null)}
                onClick={() => setHoverMonth(hoverMonth === idx ? null : idx)}
                aria-label={`${m.label} ${m.key.slice(0, 4)}: ${money(m.value)}, ${m.count} pieces`}
              >
                <span className="stats-month-plot">
                  <span
                    className="stats-month-fill"
                    style={{ height: m.value > 0 ? `${Math.max(3, (m.value / maxMonth) * 100)}%` : 0 }}
                  />
                </span>
                <span className="stats-month-label">{m.label}</span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
