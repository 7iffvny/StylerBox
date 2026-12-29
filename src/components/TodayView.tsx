import { useMemo, useState, type ReactNode } from 'react';
import { ArrowLeftRight, Check, Eye, Loader2, PenLine, Shirt, Shuffle, Sparkles, ThumbsDown, X } from 'lucide-react';
import type { AppSettings, DiaryEntry, Occasion, StyleFeedback, WardrobeItem } from '../types';
import { isAIConfigured } from '../lib/ai';
import { generateId, toLocalDateKey } from '../lib/db';
import { feedbackFromOutfit, outfitKey } from '../lib/styleProfile';
import { unreadRules } from '../lib/ruleReader';
import { loadStyleRules, MAX_RULES, saveStyleRules } from '../lib/styleRules';
import { canLeaveOut, swapsFor } from '../lib/ownStylist';
import { appPicks, askStylist, DAY_PLANS, isLayerTip, leaveOut, leaveOutLike, swapPiece, todaysPool, type OutfitPick, type StylistContext } from '../lib/stylist';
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
  onLogWear: (entry: DiaryEntry) => Promise<unknown>;
  pieceDetails: PieceDetailsState;
  onStylistPhotos: (allowed: boolean) => void;
  onSelectItem: (item: WardrobeItem) => void;
  onSeeIdeas: () => void;
}

const PROBLEMS = {
  limit: "'s free limit is used up for now, so this is still StylerBox's own pick.",
  failed: " didn't answer, so this is still StylerBox's own pick.",
  rejected: " had nothing that passed its second check, so this is still StylerBox's own pick.",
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
  const aiOn = isAIConfigured(settings);
  const aiName = settings.aiProvider === 'openai' ? 'OpenAI' : 'Gemini';
  const [asking, setAsking] = useState(false);
  const unread = unreadRules(rules);
  const taught = context.tasteModel ? context.tasteModel.counts.saved + context.tasteModel.counts.skipped + context.tasteModel.counts.worn : 0;

  const wornToday = useMemo(
    () => new Set(diary.filter((d) => d.date === date).map((d) => outfitKey(d.itemIds.map((id) => ({ id }))))),
    [diary, date]
  );
  // The rules are read when it's asked, so saving them and picking again uses the new ones.
  const dayContext = (): StylistContext => ({ ...context, date, plan, rules: loadStyleRules() });
  const { pick, worn, busy, problem, another, again, second, passed, repicked, change } = useTodayPick({
    ready: weatherKnown && items.length > 0,
    date,
    plan,
    place,
    items,
    isWorn: (p) => wornToday.has(outfitKey(p.itemIds.map((id) => ({ id })))),
    reading: Boolean(pieceDetails.progress),
    ask: async (shown) => ({ picks: appPicks(dayContext(), shown) }),
    askAI: async (shown) => {
      setAsking(true);
      try {
        return await askStylist(dayContext(), settings, shown);
      } finally {
        setAsking(false);
      }
    },
    leaveOutLike: (next, last) => leaveOutLike(next, last, dayContext()),
  });

  const pieces = pick ? pick.itemIds.map((id) => items.find((i) => i.id === id)).filter((i): i is WardrobeItem => Boolean(i)) : [];
  const left = (pick?.leftOut ?? []).map((id) => items.find((i) => i.id === id)).filter((i): i is WardrobeItem => Boolean(i));
  const pool = pick && !worn ? todaysPool(dayContext()) : [];
  const wear = async (p: OutfitPick) => {
    setLogging(true);
    try {
      await onLogWear({ id: generateId('diary'), date, itemIds: p.itemIds, outfitName: p.title, occasion: plan, ...(passed.length && { passedOver: passed.slice(-8) }), createdAt: new Date().toISOString() });
    } finally {
      setLogging(false);
    }
  };
  const saveRules = () => {
    saveStyleRules(draft ?? '');
    setDraft(null);
    if (!worn) again();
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
        <div className={`today-why ${pick || busy || !weatherKnown ? '' : 'today-why-short'}`}>
          <h2 className="section-title today-title">{pick?.title ?? 'What to wear today'}</h2>
          {pick && <p className="text-sm secondary" style={{ margin: 0 }}>{pick.why}</p>}
        </div>

        {pick ? (
          <>
            <div className={`today-pieces ${busy ? 'is-busy' : ''}`}>
              {pieces.map((it) => (
                <div key={it.id} className="today-piece">
                  <button type="button" className="today-piece-open" onClick={() => onSelectItem(it)}>
                    <img src={it.thumbnailDataUrl || it.imageDataUrl} alt="" />
                    <span className="today-piece-words">
                      <strong className="text-sm" title={it.name}>{it.name}</strong>
                      {pick.notes[it.id] && !isLayerTip(it, pick.notes[it.id]) && <span className="text-sm secondary">{pick.notes[it.id]}</span>}
                    </span>
                  </button>
                  {!worn && swapsFor(dayContext(), pool, pieces, it).length > 0 && (
                    <button
                      type="button"
                      className="today-leave today-swap"
                      aria-label={`Swap ${it.name}`}
                      title="Swap it for another"
                      disabled={busy}
                      onClick={() => change(swapPiece(pick, it.id, dayContext()))}
                    >
                      <ArrowLeftRight size={15} />
                    </button>
                  )}
                  {!worn && canLeaveOut(it, pieces) && (
                    <button
                      type="button"
                      className="today-leave"
                      aria-label={`Leave out ${it.name}`}
                      title="Leave it out today"
                      disabled={busy}
                      onClick={() => change(leaveOut(pick, [...(pick.leftOut ?? []), it.id], dayContext()))}
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {left.length > 0 && !worn && (
              <p className="text-sm secondary today-left">
                Left out: {left.map((i) => i.name).join(', ')}.{' '}
                <button type="button" className="text-sm today-retry" disabled={busy} onClick={() => change(leaveOut(pick, [], dayContext()))}>
                  Put {left.length > 1 ? 'them' : 'it'} back
                </button>
              </p>
            )}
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
            <Loader2 size={20} className="spin" /> Picking your outfit…
          </div>
        ) : (
          <div className="today-empty today-none muted text-sm">
            <Shirt size={20} style={{ flexShrink: 0 }} /> Add at least a top, a bottom (or a dress) and shoes, and your outfit shows up here.
          </div>
        )}

        {pick && (
          <p className="text-xs muted today-by">
            <Sparkles size={13} />
            <span>
              {pick.by === 'ai'
                ? pick.sawDetails
                  ? `Picked by ${aiName} from your pieces' names, colors and what it noted from their photos.`
                  : `Picked by ${aiName} from your pieces' names and colors. No photos are sent.`
                : problem
                  ? `${aiName}${PROBLEMS[problem]}`
                  : taught
                    ? `Picked by StylerBox on this device. It has learned from ${taught} of your saves, skips and wears.`
                    : 'Picked by StylerBox on this device. It learns your taste from what you save, wear and skip.'}
              {asking && ` Asking ${aiName}. This can take up to a minute.`}
              {aiOn && !worn && !asking && (
                <>
                  {' '}
                  <button type="button" className="text-xs today-retry" disabled={busy} onClick={second}>
                    {pick.by === 'ai' || problem ? `Ask ${aiName} again` : `Ask ${aiName} instead`}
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
      {(pieceDetails.progress || pieceDetails.paused || pieceDetails.finished > 0) && (
        <div className="alert-banner info text-sm" role="status">
          {pieceDetails.progress ? <Loader2 size={16} className="spin" style={{ flexShrink: 0, marginTop: 1 }} /> : <Eye size={16} style={{ flexShrink: 0, marginTop: 1 }} />}
          <div>
            {pieceDetails.progress
              ? `Your stylist is looking at your clothes: ${pieceDetails.progress.done} of ${pieceDetails.progress.total}.`
              : pieceDetails.paused
                ? `Your stylist stopped looking at your clothes for now: ${pieceDetails.paused === 'limit' ? 'the free limit is used up' : "Gemini didn't answer"}. It goes on the next time you open StylerBox.`
                : `Your stylist has looked at ${pieceDetails.finished} ${pieceDetails.finished === 1 ? 'piece' : 'pieces'}${repicked && !worn ? ', and today was picked again with what it noticed' : ''}.`}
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
          <p className="text-sm secondary today-rules">{rules || 'Tell the stylist how you dress, like "no shorts in winter" or "always wear a hat".'}</p>
        ) : (
          <>
            <textarea
              className="textarea"
              aria-label="Your rules"
              rows={4}
              maxLength={MAX_RULES}
              value={draft}
              placeholder={'No shorts in winter\nAlways wear a hat\nFitted tops with baggy pants'}
              onChange={(e) => setDraft(e.target.value)}
            />
            <div className="row">
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={saveRules}>
                Save{worn ? '' : ' and pick again'}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraft(null)}>
                Cancel
              </button>
            </div>
          </>
        )}
        {draft === null && unread.length > 0 && (
          <p className="text-xs muted" style={{ margin: 0 }}>
            StylerBox can&apos;t follow {unread.length === 1 ? 'this one' : 'these'} by itself: {unread.map((r) => `"${r}"`).join(', ')}.{' '}
            {aiOn ? `${aiName} can, when you ask it.` : 'Try short ones, like "no shorts in winter".'}
          </p>
        )}
      </section>

      <button type="button" className="btn btn-secondary" style={{ alignSelf: 'center' }} onClick={onSeeIdeas}>
        <Sparkles size={15} /> See six more ideas
      </button>
    </div>
  );
}
