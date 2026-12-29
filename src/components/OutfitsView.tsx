import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  Bookmark,
  CalendarCheck,
  Check,
  Lightbulb,
  Loader2,
  Plus,
  Shuffle,
  Sparkles,
  Sun,
  Thermometer,
  ThumbsDown,
  Trash2,
} from 'lucide-react';
import type {
  AppSettings,
  DayWeather,
  DiaryEntry,
  InspirationPhoto,
  Occasion,
  Outfit,
  Season,
  StyleFeedback,
  WardrobeItem,
} from '../types';
import {
  CATEGORY_LABEL,
  OCCASION_LABEL,
  OCCASIONS,
  SEASON_LABEL,
  SEASONS,
} from '../lib/constants';
import { generateOutfitSuggestions, keepIdeas, type SuggestedOutfit } from '../lib/outfits';
import { generateId } from '../lib/db';
import { outfitSeasons, sortSeasons } from '../lib/seasons';
import { getColorHexByName } from '../lib/vision';
import { buildStyleProfile, describeTone, feedbackFromOutfit } from '../lib/styleProfile';
import { isAIConfigured, styleTipsWithAI } from '../lib/ai';
import { StyleBoard } from './StyleBoard';
import { TodayWeather } from './TodayWeather';
import { TodayView } from './TodayView';
import { OutfitCollage } from './OutfitCollage';
import { TripsView } from './TripsView';
import { TrainerView } from './TrainerView';
import { loadWeatherPrefs } from '../lib/weather';
import { generateWeatherOutfits } from '../lib/weatherStyle';
import { useLookAlike } from '../hooks/useLookAlike';
import type { PieceDetailsState } from '../hooks/usePieceDetails';
import { learnTaste } from '../lib/tasteModel';
import { editProfile, editTasteModel } from '../lib/styleEdits';
import { onStyleRulesChange, removedStyleSnapshot } from '../lib/styleRules';
import { matchPieces, photoLikeness, recreateLook } from '../lib/lookMatch';

const WEATHER_ON_KEY = 'stylerbox_weather_ideas_v1';

interface OutfitsViewProps {
  items: WardrobeItem[];
  outfits: Outfit[];
  settings: AppSettings;
  inspiration: InspirationPhoto[];
  styleFeedback: StyleFeedback[];
  /** Days she logged what she wore; the taste model learns from them. */
  diary: DiaryEntry[];
  onSaveInspiration: (photo: InspirationPhoto) => Promise<void>;
  onDeleteInspiration: (id: string) => Promise<void>;
  onStyleFeedback: (entry: StyleFeedback) => Promise<void>;
  onResetLearning: () => Promise<void>;
  onNotify: (msg: string) => void;
  initialAnchorItemId?: string | null;
  onClearAnchor: () => void;
  /** False when it couldn't be saved. */
  onSaveOutfit: (outfit: Outfit) => Promise<boolean>;
  onDeleteOutfit: (id: string) => void;
  onWearOutfit: (outfit: Outfit) => void;
  onLogWear: (entry: DiaryEntry) => Promise<unknown>;
  /** How far the stylist is with looking at the closet's photos. */
  pieceDetails: PieceDetailsState;
  /** This person's answer to whether it may. */
  onStylistPhotos: (allowed: boolean) => void;
  onSelectItem: (item: WardrobeItem) => void;
}

type OutfitSubTab = 'today' | 'suggest' | 'train' | 'saved' | 'build' | 'trips' | 'style';

export function OutfitsView({
  items,
  outfits,
  settings,
  inspiration,
  styleFeedback,
  diary,
  onSaveInspiration,
  onDeleteInspiration,
  onStyleFeedback,
  onResetLearning,
  onNotify,
  initialAnchorItemId,
  onClearAnchor,
  onSaveOutfit,
  onDeleteOutfit,
  onWearOutfit,
  onLogWear,
  pieceDetails,
  onStylistPhotos,
  onSelectItem,
}: OutfitsViewProps) {
  const [subTab, setSubTab] = useState<OutfitSubTab>(initialAnchorItemId ? 'suggest' : 'today');
  const [occasion, setOccasion] = useState<Occasion | 'all'>('all');
  const [season, setSeason] = useState<Season | 'all'>('all');
  const [anchorId, setAnchorId] = useState<string>(initialAnchorItemId || '');
  const [seedOffset, setSeedOffset] = useState(0);
  // Pieces the ideas showed before the last shuffle, so the next ideas use other ones.
  const [avoidIds, setAvoidIds] = useState<ReadonlySet<string>>(() => new Set());

  // Builder state
  const [builderIds, setBuilderIds] = useState<string[]>(
    initialAnchorItemId ? [initialAnchorItemId] : []
  );
  const [outfitName, setOutfitName] = useState('');
  const [builderOccasion, setBuilderOccasion] = useState<Occasion>('casual');
  // null = follow the picked pieces' seasons until she taps a season chip.
  const [builderSeasons, setBuilderSeasons] = useState<Season[] | null>(null);
  const [builderNotes, setBuilderNotes] = useState('');

  // Sync if user jumped in from "Style This Piece"
  useEffect(() => {
    if (initialAnchorItemId) {
      setAnchorId(initialAnchorItemId);
      setSubTab('suggest');
      onClearAnchor();
    }
  }, [initialAnchorItemId, onClearAnchor]);

  const itemById = useMemo(
    () => new Map(items.map((i) => [i.id, i])),
    [items]
  );

  const builderAutoSeasons = useMemo(
    () =>
      outfitSeasons(
        builderIds.map((id) => itemById.get(id)).filter((i): i is WardrobeItem => Boolean(i))
      ),
    [builderIds, itemById]
  );
  const shownBuilderSeasons = builderSeasons ?? builderAutoSeasons;

  // What she took off "Your Style So Far" stays off and no longer sways any outfit.
  const removedText = useSyncExternalStore(onStyleRulesChange, removedStyleSnapshot);
  const removedStyle = useMemo(() => new Set(JSON.parse(removedText) as string[]), [removedText]);

  const learnedProfile = useMemo(
    () => buildStyleProfile(inspiration, styleFeedback, items),
    [inspiration, styleFeedback, items]
  );

  const profile = useMemo(() => editProfile(learnedProfile, removedStyle), [learnedProfile, removedStyle]);

  // Photo matching (on-device models, off until she turns it on) and her personal taste model.
  const lookAlike = useLookAlike(items, inspiration);
  const { itemLooks, itemTones, photoPieces } = lookAlike;
  const likeness = useMemo(
    () =>
      itemLooks.size && photoPieces.size
        ? photoLikeness(items, itemLooks, [...photoPieces.values()], itemTones)
        : undefined,
    [items, itemLooks, itemTones, photoPieces]
  );
  const learnedModel = useMemo(
    () =>
      learnTaste({
        items,
        feedback: styleFeedback,
        outfits,
        diary,
        photos: inspiration,
        photoPieces,
        likeness,
        itemLooks,
      }),
    [items, styleFeedback, outfits, diary, inspiration, photoPieces, likeness, itemLooks]
  );
  const tasteModel = useMemo(() => editTasteModel(learnedModel, removedStyle, items), [learnedModel, removedStyle, items]);
  // The outfit photo Ideas is recreating from her closet, if any.
  const [recreateId, setRecreateId] = useState<string | null>(null);
  const recreatePhoto = recreateId ? inspiration.find((p) => p.id === recreateId) : undefined;
  const recreated = useMemo(() => {
    const pieces = recreateId ? photoPieces.get(recreateId) : undefined;
    if (!pieces) return null;
    return recreateLook(matchPieces(pieces, items, itemLooks, itemTones), new Set(profile.skippedKeys));
  }, [recreateId, photoPieces, items, itemLooks, itemTones, profile.skippedKeys]);
  const showRecreate = (photoId: string) => {
    setRecreateId(photoId);
    setSubTab('suggest');
  };

  // When today's weather is known and the switch is on, Ideas follow it.
  const [todayWeather, setTodayWeather] = useState<DayWeather | null>(null);
  // The stylist waits for the forecast, but not for ever on a bad connection.
  const [weatherKnown, setWeatherKnown] = useState(false);
  const [weatherPlace, setWeatherPlace] = useState('');
  const handleWeather = useCallback((day: DayWeather | null) => {
    setTodayWeather(day);
    setWeatherPlace(day ? (loadWeatherPrefs().place?.name ?? '') : '');
    setWeatherKnown(true);
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => setWeatherKnown(true), 8000);
    return () => window.clearTimeout(timer);
  }, []);
  const [weatherOn, setWeatherOn] = useState(() => localStorage.getItem(WEATHER_ON_KEY) !== '0');
  const toggleWeather = (on: boolean) => {
    setWeatherOn(on);
    localStorage.setItem(WEATHER_ON_KEY, on ? '1' : '0');
  };
  const byWeather = weatherOn && todayWeather !== null;

  type Idea = SuggestedOutfit & { weatherNote?: string };
  const makeIdeas = useCallback(
    (seed: number): Idea[] => {
      if (recreated) return recreated;
      const options = {
        occasion,
        anchorItemId: anchorId || undefined,
        seedOffset: seed,
        profile,
        avoidIds,
        tasteModel,
        likeness,
      };
      if (byWeather && todayWeather) return generateWeatherOutfits(items, todayWeather, options);
      return generateOutfitSuggestions(items, { ...options, season });
    },
    [recreated, items, occasion, season, anchorId, profile, avoidIds, byWeather, todayWeather, tasteModel, likeness]
  );
  const freshIdeas = useMemo(() => makeIdeas(seedOffset).slice(0, 6), [makeIdeas, seedOffset]);

  // The ideas stay as they are while she saves and skips; only what she asked for changes them,
  // or coming back from teaching the app something in the Trainer or My Style.
  const [visit, setVisit] = useState(0);
  const asked = [
    recreated ? recreateId : '', occasion, season, anchorId, seedOffset, visit, items.length, inspiration.length,
    byWeather ? `${todayWeather?.date} ${todayWeather?.tempMax}` : '', Boolean(likeness),
  ].join('|');
  const [held, setHeld] = useState<{ asked: string; ideas: Idea[] }>({ asked, ideas: freshIdeas });
  const ideas =
    held.asked === asked && held.ideas.length
      ? keepIdeas(held.ideas, () => [0, 1, 2, 3, 4].flatMap((n) => makeIdeas(seedOffset + n)), profile.skippedKeys, new Set(itemById.keys()))
      : freshIdeas;
  if (held.asked !== asked || held.ideas !== ideas) setHeld({ asked, ideas });
  const suggestions = useMemo(
    () => ideas.map((s) => ({ ...s, items: s.items.map((i) => itemById.get(i.id) ?? i) })),
    [ideas, itemById]
  );

  // Written styling tips, by outfit key. Asked for one outfit at a time to stay within free limits.
  const [tips, setTips] = useState<Record<string, string[]>>({});
  const [tipsLoading, setTipsLoading] = useState<string | null>(null);
  const aiOn = isAIConfigured(settings);

  const handleGetTips = async (s: SuggestedOutfit) => {
    setTipsLoading(s.key);
    try {
      const styleWords = [...profile.vibes, ...profile.silhouettes, ...describeTone(profile)];
      const next = await styleTipsWithAI(s.items, settings, styleWords);
      setTips((prev) => ({ ...prev, [s.key]: next }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not get tips right now.');
    } finally {
      setTipsLoading(null);
    }
  };

  const handleSkipSuggestion = (s: SuggestedOutfit) => {
    void onStyleFeedback(feedbackFromOutfit(s.items, 'skipped'));
  };

  const handleSaveSuggestion = (s: SuggestedOutfit) => {
    void onStyleFeedback(feedbackFromOutfit(s.items, 'saved'));
    onSaveOutfit({
      id: generateId('outfit'),
      name: s.title,
      occasion: s.occasion,
      seasons: s.seasons,
      itemIds: s.items.map((i) => i.id),
      notes: tips[s.key] ? tips[s.key].join(' ') : s.note,
      wearCount: 0,
      createdAt: new Date().toISOString(),
    });
  };

  const handleSaveCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (builderIds.length < 2) return;
    const picked = builderIds
      .map((id) => itemById.get(id))
      .filter((i): i is WardrobeItem => Boolean(i));
    const saved = await onSaveOutfit({
      id: generateId('outfit'),
      name: outfitName.trim() || `${OCCASION_LABEL[builderOccasion]} Look`,
      occasion: builderOccasion,
      seasons: shownBuilderSeasons.length ? sortSeasons(shownBuilderSeasons) : builderAutoSeasons,
      itemIds: builderIds,
      notes: builderNotes.trim() || undefined,
      wearCount: 0,
      createdAt: new Date().toISOString(),
    });
    if (!saved) return;
    void onStyleFeedback(feedbackFromOutfit(picked, 'saved'));
    setBuilderIds([]);
    setBuilderSeasons(null);
    setOutfitName('');
    setBuilderNotes('');
    setSubTab('saved');
  };

  const toggleBuilderItem = (id: string) => {
    setBuilderIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const builderItems = builderIds
    .map((id) => itemById.get(id))
    .filter((i): i is WardrobeItem => Boolean(i));

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Outfit Studio</h1>
          {subTab !== 'today' && (
            <p className="page-subtitle not-on-phone">
              What to wear today, new ideas, and the outfits you&apos;ve saved.
            </p>
          )}
        </div>

        <div className="segmented outfit-tabs">
          <button
            className={subTab === 'today' ? 'active' : ''}
            aria-pressed={subTab === 'today'}
            onClick={() => setSubTab('today')}
          >
            Today
          </button>
          <button
            className={subTab === 'suggest' ? 'active' : ''}
            aria-pressed={subTab === 'suggest'}
            onClick={() => {
              if (subTab !== 'suggest' && subTab !== 'saved') setVisit((n) => n + 1);
              setSubTab('suggest');
            }}
          >
            Ideas
          </button>
          <button
            className={subTab === 'train' ? 'active' : ''}
            aria-pressed={subTab === 'train'}
            onClick={() => setSubTab('train')}
          >
            Trainer
          </button>
          <button
            className={subTab === 'saved' ? 'active' : ''}
            aria-pressed={subTab === 'saved'}
            onClick={() => setSubTab('saved')}
          >
            Saved ({outfits.length})
          </button>
          <button
            className={subTab === 'build' ? 'active' : ''}
            aria-pressed={subTab === 'build'}
            onClick={() => setSubTab('build')}
          >
            Create
          </button>
          <button
            className={subTab === 'trips' ? 'active' : ''}
            aria-pressed={subTab === 'trips'}
            onClick={() => setSubTab('trips')}
          >
            Trips
          </button>
          <button
            className={subTab === 'style' ? 'active' : ''}
            aria-pressed={subTab === 'style'}
            onClick={() => setSubTab('style')}
          >
            My Style
          </button>
        </div>
      </div>

      {subTab === 'style' && (
        <StyleBoard
          photos={inspiration}
          profile={learnedProfile}
          items={items}
          lookAlike={lookAlike}
          tasteModel={learnedModel}
          removed={removedStyle}
          onRecreate={showRecreate}
          onSelectItem={onSelectItem}
          feedbackCount={styleFeedback.length}
          settings={settings}
          onSave={onSaveInspiration}
          onDelete={onDeleteInspiration}
          onResetLearning={onResetLearning}
          onNotify={onNotify}
        />
      )}

      {subTab === 'train' && (
        <TrainerView
          items={items}
          tasteModel={tasteModel}
          likeness={likeness}
          styleFeedback={styleFeedback}
          lookStatus={lookAlike.status}
          onStyleFeedback={onStyleFeedback}
          onSelectItem={onSelectItem}
          onSeeIdeas={() => {
            setRecreateId(null);
            setSubTab('suggest');
          }}
          onOpenMyStyle={() => setSubTab('style')}
        />
      )}

      {subTab === 'trips' && (
        <TripsView
          items={items}
          profile={profile}
          onSaveOutfit={onSaveOutfit}
          onSelectItem={onSelectItem}
          onNotify={onNotify}
        />
      )}

      {subTab === 'today' && (
        <TodayView
          context={{
            items,
            day: todayWeather,
            unit: loadWeatherPrefs().unit,
            profile,
            tasteModel,
            likeness,
            diary,
            feedback: styleFeedback,
            outfits,
            styleWords: [...profile.vibes, ...profile.silhouettes, ...describeTone(profile)],
          }}
          settings={settings}
          weatherKnown={weatherKnown}
          place={weatherPlace}
          weather={<TodayWeather compact enabled={weatherOn} onToggle={toggleWeather} onWeather={handleWeather} />}
          onStyleFeedback={onStyleFeedback}
          onLogWear={onLogWear}
          pieceDetails={pieceDetails}
          onStylistPhotos={onStylistPhotos}
          onSelectItem={onSelectItem}
          onSeeIdeas={() => setSubTab('suggest')}
        />
      )}

      {/* SMART SUGGESTIONS */}
      {subTab === 'suggest' && (
        <div className="stack-md">
          <TodayWeather enabled={weatherOn} onToggle={toggleWeather} onWeather={handleWeather} />
          <div className="controls-row idea-controls">
            <select
              className="select-pill"
              aria-label="Occasion"
              value={occasion}
              onChange={(e) => setOccasion(e.target.value as Occasion | 'all')}
            >
              <option value="all">Any occasion</option>
              {OCCASIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>

            {!byWeather && (
            <select
              className="select-pill"
              aria-label="Season"
              value={season}
              onChange={(e) => setSeason(e.target.value as Season | 'all')}
            >
              <option value="all">Any season</option>
              {SEASONS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            )}

            <select
              className="select-pill idea-anchor"
              aria-label="Build ideas around a piece"
              value={anchorId}
              onChange={(e) => setAnchorId(e.target.value)}
            >
              <option value="">Any piece</option>
              {items.map((it) => (
                <option key={it.id} value={it.id}>
                  Around: {it.name}
                  {it.colors[0] ? ` · ${it.colors[0]}` : ''}
                </option>
              ))}
            </select>

            <button
              className="btn btn-primary btn-sm idea-shuffle"
              onClick={() => {
                setRecreateId(null);
                setAvoidIds(new Set(suggestions.flatMap((s) => s.items.map((i) => i.id))));
                setSeedOffset((n) => n + 1);
              }}
            >
              <Shuffle size={15} /> Shuffle
            </button>
          </div>

          {recreatePhoto && (
            <div className="card card-pad row" style={{ gap: 12, alignItems: 'center' }}>
              <img
                src={recreatePhoto.thumbnailDataUrl || recreatePhoto.imageDataUrl}
                alt="The outfit photo being recreated"
                style={{ width: 56, height: 70, objectFit: 'cover', borderRadius: 10 }}
              />
              <div className="stack-sm" style={{ flex: 1, gap: 2 }}>
                <strong className="text-sm">Recreating this look from your closet</strong>
                <span className="text-xs muted">
                  {recreated && recreated.length > 0
                    ? 'The pieces you own that look most like the ones in your photo.'
                    : 'Nothing in your closet is close enough to this photo yet.'}
                </span>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={() => setRecreateId(null)}>
                Show all ideas
              </button>
            </div>
          )}

          {recreatePhoto && suggestions.length === 0 ? null : suggestions.length === 0 && items.length >= 3 && profile.skippedKeys.length > 0 ? (
            <div className="card empty-state">
              <div className="empty-icon">
                <Shuffle size={24} />
              </div>
              <h3 className="section-title" style={{ marginBottom: 6 }}>
                No new ideas here
              </h3>
              <p className="muted text-sm" style={{ maxWidth: 380, margin: '0 auto' }}>
                You&apos;ve skipped every pairing for these filters. Try Shuffle, another
                occasion or season, or add a few more pieces.
              </p>
            </div>
          ) : suggestions.length === 0 && byWeather && items.length >= 3 ? (
            <div className="card empty-state">
              <div className="empty-icon">
                <Sun size={24} />
              </div>
              <h3 className="section-title" style={{ marginBottom: 6 }}>
                Nothing here suits today&apos;s weather
              </h3>
              <p className="muted text-sm" style={{ maxWidth: 380, margin: '0 auto' }}>
                Add a few pieces for this weather, or turn off Match weather to see every idea.
              </p>
            </div>
          ) : suggestions.length === 0 ? (
            <div className="card empty-state">
              <div className="empty-icon">
                <Sparkles size={24} />
              </div>
              <h3 className="section-title" style={{ marginBottom: 6 }}>
                Add a few more pieces
              </h3>
              <p className="muted text-sm" style={{ maxWidth: 380, margin: '0 auto' }}>
                Add at least a top, bottom (or dress), and shoes so StylerBox can pair
                outfits automatically.
              </p>
            </div>
          ) : (
            <div className="outfits-grid">
              {suggestions.map((s) => {
                const alreadySaved = outfits.some(
                  (o) =>
                    [...o.itemIds].sort().join('|') === s.key
                );
                return (
                  <article key={s.key} className="outfit-card">
                    <OutfitCollage pieces={s.items} onSelectItem={onSelectItem} />
                    <div className="outfit-card-body">
                      <div className="row-between">
                        <h3 className="section-title" style={{ fontSize: 21 }}>
                          {s.title}
                        </h3>
                      </div>

                      <div className="row-wrap text-xs muted">
                        <span className="pill pill-soft">
                          {OCCASION_LABEL[s.occasion]}
                        </span>
                        <span>{s.note}</span>
                      </div>
                      {s.weatherNote && (
                        <div className="text-xs weather-note">
                          <Thermometer size={12} /> {s.weatherNote}
                        </div>
                      )}

                      <div className="row-wrap">
                        {s.items.map((it) => (
                          <span
                            key={it.id}
                            className="color-dot"
                            style={{ background: it.primaryHex, width: 14, height: 14 }}
                            title={it.name}
                          />
                        ))}
                        <span className="text-xs muted">
                          {s.items.length} piece{s.items.length === 1 ? '' : 's'}
                        </span>
                      </div>

                      {tips[s.key] ? (
                        <ul className="style-tips text-xs secondary">
                          {tips[s.key].map((t) => (
                            <li key={t}>{t}</li>
                          ))}
                        </ul>
                      ) : aiOn ? (
                        <button
                          className="btn btn-ghost btn-sm"
                          style={{ alignSelf: 'flex-start' }}
                          disabled={tipsLoading !== null}
                          onClick={() => void handleGetTips(s)}
                        >
                          {tipsLoading === s.key ? (
                            <>
                              <Loader2 size={13} className="spin" /> Writing tips…
                            </>
                          ) : (
                            <>
                              <Lightbulb size={13} /> Styling tips
                            </>
                          )}
                        </button>
                      ) : null}

                      <div className="row" style={{ marginTop: 'auto', paddingTop: 6 }}>
                        <button
                          className="btn btn-primary btn-sm"
                          style={{ flex: 1 }}
                          disabled={alreadySaved}
                          onClick={() => handleSaveSuggestion(s)}
                        >
                          {alreadySaved ? (
                            <>
                              <Check size={14} /> Saved
                            </>
                          ) : (
                            <>
                              <Bookmark size={14} /> Save Outfit
                            </>
                          )}
                        </button>
                        {!alreadySaved && (
                          <button
                            className="icon-btn"
                            aria-label="Not my style"
                            title="Not my style (won't suggest it again)"
                            onClick={() => handleSkipSuggestion(s)}
                          >
                            <ThumbsDown size={16} />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          <div className="style-hint text-xs muted">
            <Sparkles size={14} style={{ color: 'var(--accent)' }} />
            {profile.signals > 0 || tasteModel ? (
              <span>
                Leaning toward your style, learned from {inspiration.length} photo
                {inspiration.length === 1 ? '' : 's'}, {styleFeedback.length} saved or skipped
                idea{styleFeedback.length === 1 ? '' : 's'} and {profile.favoriteIds.length} hearted
                piece{profile.favoriteIds.length === 1 ? '' : 's'}.
              </span>
            ) : (
              <span>Ideas are based on color harmony.</span>
            )}
            {!aiOn && <span>Add a free Gemini key in Settings to get written styling tips.</span>}
            <button
              className="text-xs"
              style={{ textDecoration: 'underline', color: 'var(--accent)' }}
              onClick={() => setSubTab('style')}
            >
              {profile.signals > 0 || tasteModel ? 'See your style' : 'Teach it your style'}
            </button>
          </div>
        </div>
      )}

      {/* SAVED OUTFITS */}
      {subTab === 'saved' && (
        <>
          {outfits.length === 0 ? (
            <div className="card empty-state">
              <div className="empty-icon">
                <Bookmark size={24} />
              </div>
              <h3 className="section-title" style={{ marginBottom: 6 }}>
                No saved outfits yet
              </h3>
              <p className="muted text-sm" style={{ margin: '0 auto 18px', maxWidth: 360 }}>
                Save a generated outfit from Ideas or put one together yourself.
              </p>
              <button className="btn btn-primary" onClick={() => setSubTab('build')}>
                <Plus size={16} /> Build an Outfit
              </button>
            </div>
          ) : (
            <div className="outfits-grid">
              {outfits.map((outfit) => {
                const oItems = outfit.itemIds
                  .map((id) => itemById.get(id))
                  .filter((i): i is WardrobeItem => Boolean(i));
                return (
                  <article key={outfit.id} className="outfit-card">
                    {oItems.length > 0 && <OutfitCollage pieces={oItems} onSelectItem={onSelectItem} />}
                    <div className="outfit-card-body">
                      <div className="row-between">
                        <h3 className="section-title" style={{ fontSize: 22 }}>
                          {outfit.name}
                        </h3>
                        <span className="text-xs muted">{outfit.wearCount}×</span>
                      </div>

                      <div className="row-wrap">
                        <span className="pill pill-soft">
                          {OCCASION_LABEL[outfit.occasion]}
                        </span>
                        {outfit.seasons.map((s) => (
                          <span key={s} className="pill pill-soft">
                            {SEASON_LABEL[s]}
                          </span>
                        ))}
                      </div>

                      {outfit.notes && (
                        <p className="text-xs secondary" style={{ margin: 0 }}>
                          {outfit.notes}
                        </p>
                      )}

                      <div className="row" style={{ marginTop: 'auto', paddingTop: 6 }}>
                        <button
                          className="btn btn-primary btn-sm"
                          style={{ flex: 1 }}
                          onClick={() => onWearOutfit(outfit)}
                        >
                          <CalendarCheck size={14} /> Wore Today
                        </button>
                        <button
                          className="icon-btn"
                          aria-label="Delete outfit"
                          onClick={() => {
                            if (window.confirm(`Delete outfit "${outfit.name}"?`)) {
                              onDeleteOutfit(outfit.id);
                            }
                          }}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* CUSTOM BUILDER */}
      {subTab === 'build' && (
        <div className="checker-layout">
          <form onSubmit={handleSaveCustom} className="card card-pad stack-md">
            <h3 className="section-title">Your Outfit Canvas</h3>

            {builderItems.length === 0 ? (
              <div
                style={{
                  border: '2px dashed var(--border-strong)',
                  borderRadius: 'var(--radius-md)',
                  padding: '36px 20px',
                  textAlign: 'center',
                }}
                className="muted text-sm"
              >
                Tap at least 2 pieces under Pick Pieces to add them here.
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))',
                  gap: 10,
                }}
              >
                {builderItems.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    style={{
                      textAlign: 'left',
                      borderRadius: 12,
                      overflow: 'hidden',
                      border: '1px solid var(--border)',
                      background: 'var(--surface-muted)',
                    }}
                    onClick={() => toggleBuilderItem(it.id)}
                    title="Remove"
                    aria-label={`Remove ${it.name}`}
                  >
                    <img
                      src={it.thumbnailDataUrl || it.imageDataUrl}
                      alt={it.name}
                      style={{ width: '100%', aspectRatio: '1/1', objectFit: 'cover' }}
                    />
                    <div
                      className="text-xs"
                      style={{
                        padding: '5px 6px',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {it.name}
                    </div>
                  </button>
                ))}
              </div>
            )}

            <label className="field">
              <span className="field-label">Outfit Name</span>
              <input
                className="input"
                placeholder="e.g. Friday Dinner Look"
                value={outfitName}
                onChange={(e) => setOutfitName(e.target.value)}
              />
            </label>

            <div className="form-grid form-grid-2">
              <label className="field">
                <span className="field-label">Occasion</span>
                <select
                  className="select"
                  value={builderOccasion}
                  onChange={(e) => setBuilderOccasion(e.target.value as Occasion)}
                >
                  {OCCASIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>

              <div className="field">
                <span className="field-label">Seasons</span>
                <div className="chip-group">
                  {SEASONS.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className={`chip ${shownBuilderSeasons.includes(s.id) ? 'selected' : ''}`}
                      aria-pressed={shownBuilderSeasons.includes(s.id)}
                      onClick={() =>
                        setBuilderSeasons(
                          shownBuilderSeasons.includes(s.id)
                            ? shownBuilderSeasons.filter((x) => x !== s.id)
                            : [...shownBuilderSeasons, s.id]
                        )
                      }
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <label className="field">
              <span className="field-label">Notes (optional)</span>
              <input
                className="input"
                placeholder="Tuck in the shirt, roll sleeves…"
                value={builderNotes}
                onChange={(e) => setBuilderNotes(e.target.value)}
              />
            </label>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={builderIds.length < 2}
            >
              <Bookmark size={15} /> Save Outfit ({builderIds.length} {builderIds.length === 1 ? 'piece' : 'pieces'})
            </button>
          </form>

          <div className="card card-pad stack-sm">
            <h3 className="section-title">Pick Pieces</h3>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(112px, 1fr))',
                // Without this, a big closet squeezes every row to fit the height below.
                gridAutoRows: 'max-content',
                gap: 10,
                maxHeight: 540,
                overflowY: 'auto',
                paddingRight: 4,
              }}
            >
              {items.map((it) => {
                const selected = builderIds.includes(it.id);
                return (
                  <button
                    key={it.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleBuilderItem(it.id)}
                    style={{
                      textAlign: 'left',
                      borderRadius: 12,
                      overflow: 'hidden',
                      border: selected
                        ? '2px solid var(--accent)'
                        : '1px solid var(--border)',
                      background: 'var(--surface)',
                      position: 'relative',
                    }}
                  >
                    <img
                      src={it.thumbnailDataUrl || it.imageDataUrl}
                      alt={it.name}
                      style={{ width: '100%', aspectRatio: '1/1', objectFit: 'cover' }}
                    />
                    {selected && (
                      <div
                        style={{
                          position: 'absolute',
                          top: 6,
                          right: 6,
                          width: 22,
                          height: 22,
                          borderRadius: '50%',
                          background: 'var(--accent)',
                          color: '#fff',
                          display: 'grid',
                          placeItems: 'center',
                        }}
                      >
                        <Check size={13} />
                      </div>
                    )}
                    <div style={{ padding: '6px 7px' }}>
                      <div
                        className="text-xs fw-600"
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {it.name}
                      </div>
                      <div className="row text-xs muted" style={{ gap: 4 }}>
                        <span
                          className="color-dot"
                          style={{
                            width: 9,
                            height: 9,
                            background: getColorHexByName(it.colors[0] || ''),
                          }}
                        />
                        {CATEGORY_LABEL[it.category]}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
