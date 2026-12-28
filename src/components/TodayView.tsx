import { useMemo, useState, type ReactNode } from 'react';
import { Check, Eye, Loader2, PenLine, Shuffle, Sparkles, Sun, ThumbsDown } from 'lucide-react';
import type { AppSettings, DiaryEntry, Occasion, StyleFeedback, WardrobeItem } from '../types';
import { isAIConfigured } from '../lib/ai';
import { generateId, toLocalDateKey } from '../lib/db';
import { feedbackFromOutfit, outfitKey } from '../lib/styleProfile';
import { loadStyleRules, MAX_RULES, saveStyleRules } from '../lib/styleRules';
import { DAY_PLANS, pickToday, type OutfitPick, type StylistContext } from '../lib/stylist';
import type { PieceDetailsState } from '../hooks/usePieceDetails';
import { todaysPlan, useTodayPick } from '../hooks/useTodayPick';

interface TodayViewProps {
  /** Everything the stylist needs besides the date, the plan and her rules. */
  context: Omit<StylistContext, 'date' | 'plan' | 'rules'>;
  settings: AppSettings;
  /** False while the forecast is still loading. */
  weatherKnown: boolean;
  /** The city the forecast is for, or '' without one. */
  place: string;
  /** The weather strip, shared with Ideas. */
  weather: ReactNode;
  onStyleFeedback: (entry: StyleFeedback) => Promise<void>;
  onLogWear: (entry: DiaryEntry, bumpWearCounts: boolean) => Promise<void>;
  pieceDetails: PieceDetailsState;
  onStylistPhotos: (allowed: boolean) => void;
  onSelectItem: (item: WardrobeItem) => void;
  onSeeIdeas: () => void;
}

const PROBLEMS = {
  limit: "The AI's free limit is used up for now, so StylerBox picked this one itself.",
  failed: "The AI stylist didn't answer, so StylerBox picked this one itself.",
  rejected: "None of the AI's outfits passed its second check, so StylerBox picked this one itself.",
};

/** One full outfit for today, with how to wear each piece. */
export function TodayView({ context, settings, weatherKnown, place, weather, onStyleFeedback, onLogWear, pieceDetails, onStylistPhotos, onSelectItem, onSeeIdeas }: TodayViewProps) {
  const { items, diary } = context;
  const date = toLocalDateKey();
  const [plan, setPlan] = useState<Occasion>(() => DAY_PLANS.find((p) => p.id === todaysPlan(date))?.id ?? 'casual');
  // Read each time, so rules synced from another device show up.
  const rules = loadStyleRules();
  const [draft, setDraft] = useState<string | null>(null);
  const [logging, setLogging] = useState(false);
  // Offered once it has looked at her photos: today's pick was made without them.
  const [repicked, setRepicked] = useState(false);
  const aiOn = isAIConfigured(settings);

  const wornToday = useMemo(
    () => new Set(diary.filter((d) => d.date === date).map((d) => outfitKey(d.itemIds.map((id) => ({ id }))))),
    [diary, date]
  );
  const { pick, worn, busy, problem, another, again } = useTodayPick({
    ready: weatherKnown && items.length > 0,
    date,
    plan,
    place,
    withAI: aiOn,
    items,
    isWorn: (p) => wornToday.has(outfitKey(p.itemIds.map((id) => ({ id })))),
    // The rules are read when it asks, so saving them and picking again uses the new ones.
    ask: (shown) => pickToday({ ...context, date, plan, rules: loadStyleRules() }, settings, shown),
  });

  const pieces = pick ? pick.itemIds.map((id) => items.find((i) => i.id === id)).filter((i): i is WardrobeItem => Boolean(i)) : [];
  const wear = async (p: OutfitPick) => {
    setLogging(true);
    try {
      await onLogWear({ id: generateId('diary'), date, itemIds: p.itemIds, outfitName: p.title, occasion: plan, createdAt: new Date().toISOString() }, true);
    } finally {
      setLogging(false);
    }
  };
  const saveRules = () => {
    saveStyleRules(draft ?? '');
    setDraft(null);
    if (aiOn && !worn) again();
  };

  return (
    <div className="stack-md">
      {weather}

      <section className="card today-card" aria-busy={busy}>
        <div className="today-head">
          <span className="text-sm muted">
            {new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
          </span>
          <select className="select-pill" aria-label="What's today?" value={plan} onChange={(e) => setPlan(e.target.value as Occasion)}>
            {DAY_PLANS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <div className="today-why">
          <h2 className="section-title today-title">{pick?.title ?? 'What to wear today'}</h2>
          {pick && <p className="text-sm secondary" style={{ margin: 0 }}>{pick.why}</p>}
        </div>

        {pick ? (
          <>
            <div className={`today-pieces ${busy ? 'is-busy' : ''}`}>
              {pieces.map((it) => (
                <button key={it.id} type="button" className="today-piece" onClick={() => onSelectItem(it)}>
                  <img src={it.thumbnailDataUrl || it.imageDataUrl} alt="" />
                  <span className="today-piece-words">
                    <strong className="text-sm">{it.name}</strong>
                    {pick.notes[it.id] && <span className="text-sm secondary">{pick.notes[it.id]}</span>}
                  </span>
                </button>
              ))}
            </div>
            <div className="today-actions">
              {worn ? (
                <span className="today-worn text-sm">
                  <Check size={16} /> Wearing today
                </span>
              ) : (
                <button type="button" className="btn btn-primary" disabled={busy || logging} onClick={() => void wear(pick)}>
                  <Check size={16} /> Wear this
                </button>
              )}
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={another}>
                {busy ? <Loader2 size={16} className="spin" /> : <Shuffle size={16} />} {busy ? 'Picking…' : 'Something else'}
              </button>
              {!worn && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Not my style"
                  title="Not my style (won't suggest it again)"
                  disabled={busy}
                  onClick={() => {
                    void onStyleFeedback(feedbackFromOutfit(pieces, 'skipped'));
                    another();
                  }}
                >
                  <ThumbsDown size={16} />
                </button>
              )}
            </div>
          </>
        ) : busy || !weatherKnown ? (
          <div className="today-empty muted text-sm">
            <Loader2 size={20} className="spin" /> Picking your outfit…{aiOn && ' This can take up to a minute.'}
          </div>
        ) : (
          <div className="today-empty muted text-sm">
            <Sun size={20} /> Add at least a top, a bottom (or a dress) and shoes, and your outfit shows up here.
          </div>
        )}

        {pick && (
          <p className="text-xs muted today-by">
            <Sparkles size={13} />
            <span>
              {pick.by === 'ai'
                ? pick.sawDetails
                  ? "Picked by your AI stylist from your pieces' names, colors and what it noted from their photos."
                  : "Picked by your AI stylist from your pieces' names and colors. No photos are sent."
                : problem
                  ? PROBLEMS[problem]
                  : 'Picked by StylerBox. Add a free Gemini key in Settings and an AI stylist picks, with notes on how to wear each piece.'}
              {pick.by === 'app' && problem && rules && " It can't follow your rules."}
              {pick.by === 'app' && problem && !worn && (
                <>
                  {' '}
                  <button type="button" className="text-xs today-retry" disabled={busy} onClick={again}>
                    Ask the AI again
                  </button>
                </>
              )}
            </span>
          </p>
        )}
      </section>

      {pieceDetails.shouldAsk && (
        <section className="card card-pad stack-sm">
          <h3 className="section-title" style={{ fontSize: 19, margin: 0 }}>
            Let your stylist see your clothes?
          </h3>
          <p className="text-sm secondary" style={{ margin: 0 }}>
            Right now it only knows their names and colors. Gemini can look at each clothing photo once and note its fit, length,
            fabric, warmth and how dressy it is, so its outfits go together better.
          </p>
          <p className="text-xs muted" style={{ margin: 0 }}>
            It&apos;s free, but on the free plan Google may use the photos to improve its products, and people may review them.
          </p>
          <div className="row">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onStylistPhotos(true)}>
              <Eye size={14} /> Yes, look at them
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onStylistPhotos(false)}>
              No thanks
            </button>
          </div>
        </section>
      )}
      {(pieceDetails.progress || pieceDetails.paused || (pieceDetails.finished > 0 && !repicked)) && (
        <div className="alert-banner info text-sm" role="status">
          {pieceDetails.progress ? <Loader2 size={16} className="spin" style={{ flexShrink: 0, marginTop: 1 }} /> : <Eye size={16} style={{ flexShrink: 0, marginTop: 1 }} />}
          <div>
            {pieceDetails.progress
              ? `Your stylist is looking at your clothes: ${pieceDetails.progress.done} of ${pieceDetails.progress.total}.`
              : pieceDetails.paused
                ? `Your stylist stopped looking at your clothes for now: ${pieceDetails.paused === 'limit' ? 'the free limit is used up' : "Gemini didn't answer"}. It goes on the next time you open StylerBox.`
                : `Your stylist has looked at ${pieceDetails.finished} ${pieceDetails.finished === 1 ? 'piece' : 'pieces'}.`}
            {!pieceDetails.progress && !pieceDetails.paused && !worn && pick && (
              <>
                {' '}
                <button
                  type="button"
                  className="text-sm today-retry"
                  disabled={busy}
                  onClick={() => {
                    setRepicked(true);
                    again();
                  }}
                >
                  Pick today&apos;s outfit again
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <section className="card card-pad stack-sm">
        <div className="row-between">
          <h3 className="section-title" style={{ fontSize: 19, margin: 0 }}>
            Your rules
          </h3>
          {draft === null && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraft(rules)}>
              <PenLine size={14} /> {rules ? 'Edit' : 'Add rules'}
            </button>
          )}
        </div>
        {draft === null ? (
          <p className="text-sm secondary today-rules">{rules || 'Tell the stylist how you dress, like "no shorts in winter" or "fitted tops with baggy pants".'}</p>
        ) : (
          <>
            <textarea
              className="textarea"
              aria-label="Your rules"
              rows={4}
              maxLength={MAX_RULES}
              value={draft}
              placeholder={'No shorts in winter\nFitted tops with baggy pants'}
              onChange={(e) => setDraft(e.target.value)}
            />
            <div className="row">
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={saveRules}>
                Save{aiOn && !worn ? ' and pick again' : ''}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraft(null)}>
                Cancel
              </button>
            </div>
          </>
        )}
        {!aiOn && (draft !== null || rules) && <p className="text-xs muted" style={{ margin: 0 }}>Rules are followed by the AI stylist, which needs a free Gemini key in Settings.</p>}
      </section>

      <button type="button" className="btn btn-secondary" style={{ alignSelf: 'center' }} onClick={onSeeIdeas}>
        <Sparkles size={15} /> See six more ideas
      </button>
    </div>
  );
}
