import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Dumbbell, ScanSearch, SkipForward, ThumbsDown, ThumbsUp } from 'lucide-react';
import type { StyleFeedback, WardrobeItem } from '../types';
import type { TasteModel } from '../lib/tasteModel';
import type { LookStatus } from '../hooks/useLookAlike';
import { feedbackFromOutfit } from '../lib/styleProfile';
import { pickNext, trainerPool } from '../lib/trainer';
import { OutfitCollage } from './OutfitCollage';

interface TrainerViewProps {
  items: WardrobeItem[];
  tasteModel: TasteModel | null;
  likeness?: ReadonlyMap<string, number>;
  styleFeedback: StyleFeedback[];
  lookStatus: LookStatus;
  onStyleFeedback: (entry: StyleFeedback) => Promise<void>;
  onSelectItem: (item: WardrobeItem) => void;
  onSeeIdeas: () => void;
  onOpenMyStyle: () => void;
}

/**
 * Trainer: one outfit from her closet at a time, thumbs up or down. Each answer is saved like a
 * saved or skipped idea, so the taste model retrains at once and Ideas follow it.
 */
export function TrainerView({
  items,
  tasteModel,
  likeness,
  styleFeedback,
  lookStatus,
  onStyleFeedback,
  onSelectItem,
  onSeeIdeas,
  onOpenMyStyle,
}: TrainerViewProps) {
  const pool = useMemo(() => trainerPool(items), [items]);
  const rated = useMemo(() => new Set(styleFeedback.map((f) => f.id)), [styleFeedback]);
  const [turn, setTurn] = useState(0);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(() => new Set());
  const [lastTopId, setLastTopId] = useState<string | undefined>();
  const [rateThisVisit, setRateThisVisit] = useState(0);

  // Chosen once per turn, so the card doesn't change under her while the model retrains.
  const [current, setCurrent] = useState<ReturnType<typeof pickNext>>(null);
  useEffect(() => {
    setCurrent(pickNext(pool, tasteModel, new Set([...rated, ...skipped]), turn, lastTopId, likeness));
    // Only on a new turn or a new closet: the model changing after an answer shouldn't swap the card.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn, pool]);

  const next = (outfit: NonNullable<typeof current>['outfit']) => {
    setLastTopId(outfit.items.find((i) => i.category === 'tops' || i.category === 'dresses')?.id);
    setTurn((t) => t + 1);
  };
  const vote = (up: boolean) => {
    if (!current) return;
    void onStyleFeedback(feedbackFromOutfit(current.outfit.items, up ? 'saved' : 'skipped'));
    setRateThisVisit((n) => n + 1);
    next(current.outfit);
  };
  const skip = () => {
    if (!current) return;
    setSkipped((prev) => new Set(prev).add(current.outfit.key));
    next(current.outfit);
  };

  // Arrow keys: left for no, right for yes, down to skip.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (e.key === 'ArrowLeft') vote(false);
      else if (e.key === 'ArrowRight') vote(true);
      else if (e.key === 'ArrowDown') skip();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const answers = tasteModel ? tasteModel.counts.saved + tasteModel.counts.skipped : rated.size;
  const progress =
    answers < 15 ? 'just getting to know your taste' : answers < 50 ? 'getting a feel for your taste' : 'knows your taste well';

  return (
    <div className="stack-md" style={{ maxWidth: 440, margin: '0 auto', width: '100%' }}>
      {current ? (
        <article className="outfit-card" key={current.outfit.key}>
          <OutfitCollage pieces={current.outfit.items} onSelectItem={onSelectItem} />
          <div className="outfit-card-body stack-sm">
            <h3 className="section-title" style={{ fontSize: 21 }}>
              {current.outfit.title}
            </h3>
            <div className="text-xs muted">
              {current.outfit.items.map((i) => i.name).join(' · ')}
            </div>
            {current.guess !== null && (
              <div className="text-xs secondary">
                Its guess: you&apos;d {current.guess >= 0.6 ? 'like' : current.guess <= 0.4 ? 'pass on' : 'maybe like'} this
                ({Math.round(current.guess * 100)}%)
              </div>
            )}
            <div className="row" style={{ gap: 6, marginTop: 4, flexWrap: 'nowrap' }}>
              <button className="btn btn-secondary" style={{ flex: 1, minWidth: 0, paddingInline: 10 }} onClick={() => vote(false)} aria-label="Not for me">
                <ThumbsDown size={16} /> Not for me
              </button>
              <button className="btn btn-ghost btn-sm" style={{ flexShrink: 0, paddingInline: 6 }} onClick={skip} aria-label="Skip">
                <SkipForward size={14} /> Skip
              </button>
              <button className="btn btn-primary" style={{ flex: 1, minWidth: 0, paddingInline: 10 }} onClick={() => vote(true)} aria-label="I like it">
                <ThumbsUp size={16} /> I like it
              </button>
            </div>
            <div className="text-xs muted mouse-only" style={{ textAlign: 'center' }}>
              Keys: ← not for me · → like it · ↓ skip
            </div>
          </div>
        </article>
      ) : (
        <div className="card empty-state">
          <h3 className="section-title" style={{ marginBottom: 6 }}>
            {items.length < 3 ? 'Add a few more pieces' : "You've rated every outfit here"}
          </h3>
          <p className="muted text-sm" style={{ maxWidth: 380, margin: '0 auto' }}>
            {items.length < 3
              ? 'The Trainer needs at least a top and bottoms to pair.'
              : 'Add pieces to get new pairings to rate.'}
          </p>
        </div>
      )}

      <section className="card card-pad stack-sm">
        <div className="row">
          <Dumbbell size={18} style={{ color: 'var(--accent)' }} />
          <h3 className="section-title">Trainer</h3>
        </div>
        <p className="text-sm secondary" style={{ margin: 0 }}>
          Say yes or no to outfits from your closet. StylerBox learns from each answer, on this
          device, and Ideas change to match straight away.
        </p>
        <div className="text-xs muted">
          {answers} answer{answers === 1 ? '' : 's'} so far
          {rateThisVisit > 0 && ` · ${rateThisVisit} just now`} · {progress}
        </div>
        {lookStatus === 'off' && (
          <div className="row-between text-xs" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span className="muted">
              Turn on photo matching and it also learns how pieces look (shape, fabric, fit), not
              just their colors.
            </span>
            <button className="btn btn-ghost btn-sm" onClick={onOpenMyStyle}>
              <ScanSearch size={14} /> Turn it on
            </button>
          </div>
        )}
      </section>

      <button className="btn btn-secondary" onClick={onSeeIdeas} style={{ alignSelf: 'center' }}>
        See your updated Ideas <ArrowRight size={15} />
      </button>
    </div>
  );
}
