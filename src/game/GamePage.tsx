import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ApiError,
  beaconComplete,
  beaconShare,
  beaconStart,
  errorText,
  fetchAnnouncements,
  fetchDaily,
  fetchDishes,
  fetchReveal,
  fetchTally,
  localToday,
  markAnnouncementSeen,
  newAnalyticsId,
  postGuess,
} from "../api";
import type { Announcement, DailyInfo, DailyTally, DishPoolEntry, DishSummary, RevealInfo, RoundKind } from "../../shared/types";
import { MAX_GUESSES } from "../../shared/types";
import {
  ClueTicket,
  Countdown,
  EarlierTickets,
  GuessInput,
  GuessRow,
  Modal,
  PunchCard,
  StoryDetails,
  TicketSlot,
  useNewDayAvailable,
  useTicketStack,
} from "./components";
import { Icon } from "./Icon";
import { reportFault } from "../faults";
import AnnouncementModal from "./AnnouncementModal";
import ArchiveModal from "./ArchiveModal";
import { BuildTag } from "./BuildTag";
import { LanguagePicker } from "./LanguagePicker";
import { Byline } from "./Byline";
import { FanStamp, RequestForm } from "./RequestForm";
import { CoachMark, CoachSpotlight } from "./Coach";
import { coachBeat as pickCoachBeat, coachingDone } from "../../shared/coach";
import { boardStreakMark, checkStreakLine, liveStreak } from "../../shared/streak";
import { tallyLine } from "../../shared/tally";
import { isStuck } from "../../shared/stuck";
import { dateLabel } from "./archive";
import { resolveMode } from "../../shared/mode";
import { useRoundTelemetry } from "./useRoundTelemetry";
import { useShare } from "./useShare";
import { useBarInvite, type BarInvite } from "./night";
import { lunchAdmits } from "../../shared/night";
import { useCheckOpening } from "./roundLifecycle";
import { currentSurface, surfaceUrl } from "../discord/bootstrap";
import { devUrl } from "./devHarness";
import { canInvite, onParticipantCount, openInvite } from "../discord/social";
import { clueAnnouncement, guessAnnouncement } from "../../shared/announce";
import { TICKET_MS } from "../../shared/audio";
import { buildScorecard } from "../../shared/scorecard";
import { playGuessArc, playSfx, setupAudio } from "../audio";
import { SoundToggle } from "./SoundToggle";
import { buildShareText, shareMessage } from "./share";
import {
  dailyFinishedOn,
  emptyRound,
  getPlayerId,
  hasSeenHowTo,
  hasSeenKidsMenuIntro,
  isReturningPlayer,
  loadArchiveRound,
  loadRound,
  loadStats,
  markHowToSeen,
  markKidsMenuIntroSeen,
  recordResult,
  rememberAnnouncementSeen,
  saveArchiveRound,
  saveRound,
  seenAnnouncements,
  type GameStatus,
  type RoundState,
  type Stats,
} from "./storage";
import { KidsMenuCard, KidsMenuCoach, KidsMenuPill } from "./KidsMenu";
import { kidsMenuIntroDue, kidsMenuOpen, MENU_AFTER } from "../../shared/kidsmenu";
import { seededShowcaseRound } from "./showcase";
import { useOccasion, useWearOccasion } from "../occasions/store";
import { useLocale, useT } from "../i18n/store";
import { InlineMarkdown } from "./Markdown";
import clocheUrl from "../assets/art/ai-cloche.svg";

// Web vs Discord Activity — stable for the page's lifetime, so resolve it once
// and stamp it on every analytics beacon.
const SURFACE = currentSurface();

/** A fresh random seed for a random recipe; the server maps it to a random dish. */
function newSeed(): string {
  return crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * How many *other* people are in this Discord Activity instance right now — 0
 * everywhere else, and 0 when it's just you.
 *
 * Subtracting yourself is the whole point: "1 person here" is a worse thing to
 * read than nothing at all, because it names an empty room. The count is the
 * only fact that leaves src/discord/social.ts; who those people are never does.
 */
function useCounterCompany(): number {
  const [count, setCount] = useState(0);
  useEffect(() => onParticipantCount(setCount), []);
  return Math.max(0, count - 1);
}

function WinToast({ text }: { text: string }) {
  return (
    <div className="win-toast" role="status" aria-live="polite">
      <span className="win-toast__bell" aria-hidden="true">
        <Icon name="bell" />
      </span>
      {text}
    </div>
  );
}

/**
 * The rules, for whoever asks. This used to open itself on a first visit and
 * was the first thing a new player saw: five paragraphs about a board they
 * hadn't looked at yet (GitHub #180). The board teaches now (see Coach.tsx);
 * this is the reference, cut to what the coach marks don't say, and it opens
 * on a press and never on its own.
 */
function HowToModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  return (
    <Modal onClose={onClose} label={t.menuCard.howToPlay}>
      <div className="howto">
        <h2>{t.menuCard.howToPlay}</h2>
        <p>
          <InlineMarkdown source={t.howTo.goal(MAX_GUESSES)} />
        </p>
        <p>{t.howTo.feedback}</p>
        {/* The mark leads, and the colour is named second. The board draws the
            same three glyphs on every tile, so a player who can't separate the
            green from the mustard still has something here that maps onto what
            they're looking at. */}
        <div className="legend">
          <span className="chip chip--hit">{t.howTo.legendHit}</span>
          <span className="chip chip--near">{t.howTo.legendNear}</span>
          <span className="chip chip--miss">{t.howTo.legendMiss}</span>
        </div>
        <p>{t.howTo.yellow}</p>
        <p>
          <InlineMarkdown source={t.howTo.clues} />
        </p>
        <p>
          <InlineMarkdown source={t.howTo.leftovers} />
        </p>
      </div>
    </Modal>
  );
}

/**
 * `highlight` is the guess count that just won, so its row lights up the way
 * Wordle marks the bar you landed on. Omitted outside a fresh win (the "My
 * stats" modal, or a loss), where no single row is "yours".
 */
function StatsPanel({ stats, today, highlight }: { stats: Stats; today: string; highlight?: number }) {
  const t = useT();
  const winPct = stats.played === 0 ? 0 : Math.round((stats.wins / stats.played) * 100);
  const maxDist = Math.max(1, ...stats.dist);
  // The stored count only moves when a round is recorded, so a streak that
  // died last week still reads as 5 in storage. shared/streak.ts decides
  // whether it is alive; a dead one prints as 0 here rather than as a number
  // the next win is about to reset anyway.
  const streak = liveStreak({ ...stats, today });

  // One accent, on the bar that is *yours* — the row `dist__row--current`
  // highlights after a fresh win. Sounding every bar as it grows would turn the
  // panel into a xylophone and say nothing; there's no highlight on the "My
  // stats" modal or after a loss, and correspondingly no sound.
  useEffect(() => {
    if (highlight === undefined) return;
    // Rides the stats grid's own entrance (0.48s) plus the bars' stagger.
    playSfx("stat-pop", { delayMs: 560 });
  }, [highlight]);

  return (
    <>
      <div className="stats-grid">
        <div><span className="stat__num">{stats.played}</span><span className="stat__label">{t.stats.played}</span></div>
        <div><span className="stat__num">{winPct}%</span><span className="stat__label">{t.stats.winRate}</span></div>
        <div><span className="stat__num">{streak}</span><span className="stat__label">{t.stats.streak}</span></div>
        <div><span className="stat__num">{stats.maxStreak}</span><span className="stat__label">{t.stats.best}</span></div>
      </div>
      {stats.played === 0 && highlight === undefined ? (
        <p className="dist-empty">{t.stats.empty}</p>
      ) : (
        <div className="dist">
          {stats.dist.map((n, i) => (
            <div
              className={highlight === i + 1 ? "dist__row dist__row--current" : "dist__row"}
              key={i}
              // Drives both the bar's grown width and its stagger delay in CSS.
              style={{ "--i": i, "--w": `${8 + (n / maxDist) * 80}%` } as React.CSSProperties}
            >
              <span>{i + 1}</span>
              <span className="dist__bar">{n}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * Shown in place of the board when the *initial* load fails — no dish list, no
 * puzzle, nothing to play. Distinct from the inline `error-note`, which is for a
 * single guess that didn't land while the game is otherwise fine: without this,
 * an outage renders as a working-looking search box that matches nothing, which
 * reads as "my dish isn't in the game" rather than "the site is down".
 */
function KitchenClosed({ detail, onRetry }: { detail: string | null; onRetry: () => void }) {
  const t = useT();
  useEffect(() => {
    playSfx("error");
  }, []);

  return (
    <div className="closed" role="alert">
      <p className="closed__sign">{t.closed.sign}</p>
      <p className="closed__body">{t.closed.body}</p>
      {detail && <p className="closed__detail">{detail}</p>}
      <button className="replay-btn" onClick={() => { playSfx("ui-click"); onRetry(); }}>
        <Icon name="bell" /> {t.closed.retry}
      </button>
    </div>
  );
}

/**
 * The door to After Dark, on the check.
 *
 * Three rules it exists to obey, all of them about not shoving anyone through:
 *
 * 1. **It is never a fourth button in the replay row.** The check is the tallest
 *    card in the game at 375px and that row already holds up to three. This is
 *    its own band underneath.
 * 2. **It fades in a beat after the check settles**, not with it. Someone
 *    reading their result should get to finish reading it; the animation's
 *    delay is what makes this an offer rather than an interruption.
 * 3. **It never navigates on its own.** Nothing about the bar happens until
 *    this is pressed.
 *
 * `soon` is deliberately not a button. There is nothing to press yet, and a
 * disabled control that becomes enabled in two hours is worse than a sentence.
 *
 * The flare on it — the halo, the lit tube inside the edge, the arrow's nudge —
 * is one 2.6s heartbeat shared by all three, starting only once the entrance
 * has finished. It is the sign out front, shrunk to fit on a receipt: the bar
 * is the one thing on this screen the player has not seen before, and a band
 * that just sits there gets read as a footer. None of it touches the text's
 * background, so the fill stays at its measured 4.85 for the whole cycle.
 */
function BarBand({ invite, onEnter }: { invite: BarInvite; onEnter: () => void }) {
  const t = useT();
  if (invite === "none") return null;
  if (invite === "soon") {
    return (
      <p className="bar-band bar-band--soon">
        <Icon name="glass" /> {t.barBand.soon}
      </p>
    );
  }
  const settled = invite === "settled";
  return (
    <div className="bar-band">
      <button
        className="bar-band__btn"
        onClick={() => {
          playSfx("ui-click");
          onEnter();
        }}
      >
        <span className="bar-band__text">
          <span className="bar-band__tag">
            <Icon name="glass" /> {settled ? t.barBand.settled : t.barBand.open}
          </span>
          <span className="bar-band__sub">
            {settled ? t.barBand.settledSub : t.barBand.openSub}
          </span>
        </span>
        <span className="bar-band__arrow" aria-hidden="true">
          <Icon name="arrow" />
        </span>
      </button>
    </div>
  );
}

/** 2026-09-23 -> 9/23/26 (23/9/26 in Spain), the way it's written on a pad.
 * Formatted at UTC noon off the string, so no timezone can move the day. */
function padDate(date: string, locale: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, { year: "2-digit", month: "numeric", day: "numeric", timeZone: "UTC" }).format(
    Date.UTC(y, m - 1, d, 12),
  );
}

/**
 * The printed head of a diner guest check: the house, the check number in red,
 * and a ruled row of boxes. Each box is a fact about this round rather than
 * decoration: when it was, how many orders it took, which menu it came off. A
 * Chef's Choice has no Special number, so it has no check number either.
 */
function GuestCheckHead({
  checkNo,
  date,
  orders,
  menu,
}: {
  checkNo: number | null;
  date: string;
  orders: number;
  menu: string;
}) {
  const { t, intl } = useLocale();
  return (
    <div className="guest-check">
      <div className="guest-check__top">
        <p className="guest-check__house">Lunch Special</p>
        {checkNo !== null && checkNo > 0 && (
          <p className="guest-check__no">
            <small>{t.check.number}</small>
            {checkNo}
          </p>
        )}
      </div>
      <dl className="guest-check__boxes">
        <div className="guest-check__box">
          <dt>{t.check.date}</dt>
          <dd>{padDate(date, intl)}</dd>
        </div>
        <div className="guest-check__box">
          <dt>{t.check.orders}</dt>
          <dd>{t.check.ordersOf(orders, MAX_GUESSES)}</dd>
        </div>
        <div className="guest-check__box">
          <dt>{t.check.menu}</dt>
          <dd>{menu}</dd>
        </div>
      </dl>
    </div>
  );
}

function ResultModal({
  round,
  daily,
  reveal,
  stats,
  today,
  asDaily,
  isToday,
  isRandom,
  kind,
  canShare,
  canArchive,
  barInvite,
  onEnterBar,
  onNewGame,
  onArchive,
  onClose,
}: {
  round: RoundState;
  daily: DailyInfo;
  reveal: RevealInfo | null;
  stats: Stats;
  /** Today's ET day, for deciding whether the streak is alive. */
  today: string;
  /**
   * The real daily, and only that: the tally is a fact about today's Special
   * and a rehearsal round (preview, playtest) is a different dish dressed as
   * it, so `asDaily` is deliberately not enough here.
   */
  isToday: boolean;
  /**
   * Wear the daily's finish: countdown, share button, stats panel. True for the
   * real daily and for the two rehearsal modes — an admin preview and a
   * playtest — which exist to try this screen before players reach it.
   */
  asDaily: boolean;
  isRandom: boolean;
  kind: RoundKind;
  canShare: boolean;
  canArchive: boolean;
  /** Whether, and how, to offer After Dark. Hidden outside the daily. */
  barInvite: BarInvite;
  onEnterBar: () => void;
  onNewGame: () => void;
  onArchive: () => void;
  onClose: () => void;
}) {
  const won = round.status === "won";
  const t = useT();
  // The costume the board behind this check is wearing. Its line rides the
  // share text; its art sits beside the verdict and in the card's corner.
  const { id: occasion, kit } = useOccasion();
  // The dispatcher and the label, shared with the bar's tab (useShare.ts). The
  // daily and leftover replays both carry an analytics id; the test modes
  // (preview, playtest) never get one, so their share stays untracked.
  const sharing = useShare({
    surface: SURFACE,
    message: () =>
      shareMessage(buildShareText(daily.puzzleNumber, round.guesses, won, daily.ingredientCount, t), t, occasion),
    card: () => ({ ...buildScorecard(daily.puzzleNumber, round.guesses, won, daily.ingredientCount, t), occasion }),
    onShare: () => {
      if (round.analyticsId) {
        beaconShare({ roundId: round.analyticsId, puzzleNumber: daily.puzzleNumber, date: round.date, kind, surface: SURFACE });
      }
    },
  });
  // How the room did (GitHub #186). Asked for as the check opens and never
  // waited on; a failed fetch prints nothing, and so does a thin sample —
  // tallyLine() is where the floor lives. Null until it has something to say.
  const [counts, setCounts] = useState<DailyTally | null>(null);
  useEffect(() => {
    if (!isToday) return;
    let live = true;
    fetchTally(round.date).then(
      (c) => live && setCounts(c),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [isToday, round.date]);
  // Worded at render, so a change of language rewords it without a refetch.
  const tally = counts ? tallyLine(counts, t) : null;
  // Resolved once as the check opens: off Discord, or in a DM where there's no
  // channel to invite anyone to, there's no button.
  const [showInvite] = useState(() => SURFACE === "discord" && canInvite());
  // Clue 5 is the near-giveaway — everything about the dish but its name — so it
  // doubles as a one-line definition under the answer. The collapsed story below
  // still lists all five in order: a panel that stopped at 4 read as a bug, and
  // seeing the trail run 1 -> 5 is the part players actually come back for.
  const definition = reveal?.clues.at(-1);

  // The replay row pins under the share row only when nothing else is pinned
  // with it. On a finished daily the bar's band takes that slot, and with the
  // countdown, Share, Play again and the band the footer ran to ~290px of an
  // 812px phone, which left the receipt 40% hidden when it opened. So there the
  // row scrolls with the body, last before the suggestion form; Leftovers are
  // also one tap from the toolbar. A Chef's Choice has no band, so "New random
  // dish" stays pinned where the loop is.
  const pinReplay = barInvite === "none";
  const replayRow = (isRandom || canArchive || showInvite) && (
    <div className="replay-actions">
      {isRandom && (
        <button className="replay-btn" onClick={() => { playSfx("ui-click"); onNewGame(); }}>
          <Icon name="dice" /> {t.board.newRandom}
        </button>
      )}
      {canArchive && (
        <button className="replay-btn" onClick={() => { playSfx("ui-click"); onArchive(); }}>
          <Icon name="calendar" /> {t.check.playAgain}
        </button>
      )}
      {/* The check is where an invite belongs — Discord's own guidance is
          that it goes at the moment the experience wants company, not on
          the start screen where nobody has anything to invite anyone to
          yet. You've just finished; who else should be doing this? */}
      {showInvite && (
        <button className="replay-btn" onClick={openInvite}>
          <Icon name="cutlery" /> {t.check.invite}
        </button>
      )}
    </div>
  );

  // Actions live in the card's pinned footer so they stay on screen no matter
  // how far the body scrolls. Countdown + share share one row (Wordle's shape).
  const actions = (
    <>
      {(asDaily || canShare) && (
        <div className="check-actions">
          {asDaily && <Countdown compact />}
          {canShare && (
            <button className="share-btn share-btn--primary" onClick={sharing.share} disabled={sharing.busy}>
              {/* Keyed on the state so the label remounts and cross-fades
                  instead of hot-swapping text under the player's thumb. */}
              <span className="share-btn__label" key={sharing.state}>
                {sharing.state === "idle" && <Icon name="share" />} {sharing.label}
              </span>
            </button>
          )}
        </div>
      )}
      {pinReplay && replayRow}
      <BarBand invite={barInvite} onEnter={onEnterBar} />
    </>
  );
  return (
    <Modal onClose={onClose} variant="receipt" footer={actions} label={t.board.yourCheck}>
      <div className="receipt__head">
        <GuestCheckHead
          checkNo={isRandom ? null : daily.puzzleNumber}
          date={round.date}
          orders={round.guesses.length}
          menu={isRandom ? t.check.menuRandom : asDaily ? t.check.menuDaily : t.check.menuLeftover}
        />
        {/* "Tomorrow" is a promise only the daily can make: a Leftover or a
            Chef's Choice can be played again right now. */}
        <p className="receipt__verdict">
          {won ? t.check.won : asDaily ? t.check.lostDaily : t.check.lostOther}
          {kit?.Verdict && <kit.Verdict won={won} />}
        </p>
      </div>
      {reveal && (
        <>
          <p className="receipt__dish">{reveal.name}</p>
          {/* On a win the guess row behind the modal already shows these as
              green tiles and matched chips, so repeating them here is ~90px of
              pure duplication. On a loss they're the payoff. */}
          {!won && (
            <>
              <p className="receipt__facts">
                {reveal.country} · {t.courses[reveal.course]} · {t.check.served(t.temperatures[reveal.temperature])} ·{" "}
                {t.proteins[reveal.protein]}
              </p>
              {reveal.ingredients.length > 0 && (
                <p className="receipt__ingredients">{reveal.ingredients.join(" · ")}</p>
              )}
            </>
          )}
          {definition && <p className="receipt__definition">{definition}</p>}
          <StoryDetails clues={reveal.clues} noun="clues" />
        </>
      )}
      {/* A rehearsal round (preview, playtest) shows the panel but hasn't been
          folded into it — the numbers are the ones you walked in with, since
          nothing was recorded. */}
      {asDaily && (
        <>
          <StatsPanel stats={stats} today={today} highlight={won ? round.guesses.length : undefined} />
          {/* One line, not two: the streak (about tomorrow, not today — the
              stats were recorded before this rendered, so a win's streak
              already counts this round, GitHub #185) and the tally (about the
              room) used to stack as separate paragraphs, which is two lines of
              fine print doing the job of one on the game's tallest card. The
              streak line's own full stop is dropped only here, at the join —
              checkStreakLine's tested string is untouched — since a period
              right before a middot reads as two sentences colliding. */}
          <p className="receipt__streak">
            {tally
              ? `${checkStreakLine({ ...stats, today, won }, t).replace(/\.$/, "")} · ${tally}`
              : checkStreakLine({ ...stats, today, won }, t)}
          </p>
        </>
      )}
      {!pinReplay && replayRow}
      {reveal?.isFanSubmission && <FanStamp name={reveal.name} kind="dish" />}
      <RequestForm kind="dish" promoted={reveal?.isFanSubmission === true} />
    </Modal>
  );
}

export default function GamePage({ onEnterBar }: { onEnterBar: () => void }) {
  const today = useMemo(() => localToday(), []);
  const { t, intl } = useLocale();

  // Which round this is, read off the URL once (shared/mode.ts, tested). The
  // reasoning behind each flag — why a showcase isn't a preview, why a
  // playtest is dressed as the daily, what `tracked` gates — lives there.
  const {
    date,
    preview,
    playtest,
    isDaily,
    isArchive,
    isRandom,
    isPreview,
    isShowcase,
    ephemeral,
    tracked,
    dressedAsDaily,
    analyticsKind,
  } = useMemo(
    () =>
      resolveMode({
        search: window.location.search,
        pathname: window.location.pathname,
        dev: import.meta.env.DEV,
        today,
      }),
    [today],
  );

  // A random round is keyed by a random seed; a new seed = a new random dish.
  const [seed, setSeed] = useState(() => newSeed());
  const random = isRandom ? seed : undefined;

  const [dishes, setDishes] = useState<DishPoolEntry[]>([]);
  const [daily, setDaily] = useState<DailyInfo | null>(null);
  const [round, setRound] = useState<RoundState>(() => {
    // Seeded before the mount (see src/main.tsx), so the check opens instantly
    // rather than running the win choreography over a board nobody played.
    // Falls back to an unplayed board if the kitchen didn't answer.
    if (isShowcase) return seededShowcaseRound() ?? emptyRound(date);
    return isDaily ? loadRound(date) : isArchive ? loadArchiveRound(date) : emptyRound(date);
  });
  const [reveal, setReveal] = useState<RevealInfo | null>(null);
  // Dressed for the round's own day, fixed at entry: a Leftover from Oct 31
  // wears Halloween in March. See src/occasions/store.ts.
  useWearOccasion(date, "diner", tracked);
  const { kit } = useOccasion();
  const [stats, setStats] = useState<Stats>(() => loadStats());
  // Errors are kept whole and worded at render (errorText), so the player's
  // language reaches a failure the Worker reported as a code.
  const [error, setError] = useState<Error | null>(null);
  // Initial-load failure, kept apart from `error` (a single guess that didn't
  // land): only this one replaces the board with the closed sign.
  const [loadError, setLoadError] = useState<Error | null>(null);
  // Bumped by the retry button to re-run the load effect on unchanged inputs.
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  // The dish just ordered, shown as an optimistic row while the kitchen replies.
  const [pending, setPending] = useState<DishSummary | null>(null);
  const [showHowTo, setShowHowTo] = useState(false);
  // The first visit. A device that has never been walked through the game gets
  // the three coach marks in Coach.tsx instead of a modal of rules. Read once
  // at mount; a showcase visitor is looking at a finished board and has
  // nothing to be taught on it. The key is the one the old how-to modal wrote,
  // so nobody who has played already gets coached.
  const [coaching, setCoaching] = useState(() => !isShowcase && !hasSeenHowTo());
  // Whether the dim behind the order bar is still up. Gone on the first
  // pointer, key or focus anywhere; the callout itself stays until the guess.
  const [spotlit, setSpotlit] = useState(true);
  // How many dishes the order bar is currently offering, so the callout can
  // switch from "order any dish" to "pick one" the moment there is one to pick.
  const [matches, setMatches] = useState(0);
  const [showStats, setShowStats] = useState(false);
  const [showArchive, setShowArchive] = useState(false);
  // The Kids' Menu (KidsMenu.tsx). The card never opens itself; the coach card
  // beside the pill shows once per device, the first round it could be opened.
  const [showKidsMenu, setShowKidsMenu] = useState(false);
  const [kidsSeen, setKidsSeen] = useState(() => isShowcase || hasSeenKidsMenuIntro());
  // Unseen notices from the kitchen, oldest first, shown one after another.
  const [notices, setNotices] = useState<Announcement[]>([]);
  const [noticeIndex, setNoticeIndex] = useState(0);
  // The end-of-round choreography — the beat before the check prints, the win
  // toast over it, and the instant open for a round restored from storage.
  // Shared with the bar; see src/game/roundLifecycle.ts.
  const check = useCheckOpening(round.status, round.guesses.length, (n) => t.winToasts[n - 1] ?? t.winToasts[0]);
  const { toast, showCheck: showResult, setShowCheck: setShowResult } = check;
  // When this sitting started, for the elapsed timer on a Discord profile. This
  // sitting, not the round: a board restored from localStorage was begun on a
  // page load we no longer have, and dating the timer to it would report hours.
  const [openedAt, setOpenedAt] = useState(() => Date.now());

  // Bring the audio graph up. Cheap and silent until the player interacts: the
  // context is built suspended, the effects decode during idle time, and the
  // bed isn't even fetched until a gesture has unlocked playback. Mounted here
  // rather than in main.tsx so /admin never pays for any of it.
  useEffect(() => {
    setupAudio(SURFACE);
  }, []);

  // Persist a round to the right place: daily → today's slot; archive → its
  // dated slot; preview/random → nowhere.
  const persist = useCallback(
    (next: RoundState) => {
      if (isShowcase) return; // a demo link leaves nothing behind
      if (isDaily) saveRound(next);
      else if (isArchive) saveArchiveRound(next);
    },
    [isDaily, isArchive, isShowcase],
  );

  // Whether today's daily is finished — the archive unlocks only after that.
  // A playtest round stands in for it, so finishing one unlocks the archive the
  // same way (its own status, since it was never written to localStorage).
  const dailyStatus: GameStatus = useMemo(
    () => (dressedAsDaily ? round.status : loadRound(today).status),
    [dressedAsDaily, round.status, today],
  );
  const dailyDone = dailyStatus !== "playing";
  const canArchive = !isPreview && (dailyDone || isArchive || isRandom);

  // Which coach mark is up, read off the round rather than stepped through
  // (shared/coach.ts). Ending it writes the same key the how-to used to.
  const coachBeat = pickCoachBeat({
    coaching,
    status: round.status,
    guesses: round.guesses.length,
    matches,
  });
  const endCoaching = useCallback(() => {
    markHowToSeen();
    setCoaching(false);
  }, []);
  useEffect(() => {
    if (coaching && coachingDone({ status: round.status, guesses: round.guesses.length })) endCoaching();
  }, [coaching, round.status, round.guesses.length, endCoaching]);
  // The spotlight is only worth drawing over a board that exists, and it goes
  // on the first sign of a hand or a keyboard: the callout underneath carries
  // on, the dim was only ever there to say where to look.
  const showSpotlight = spotlit && coachBeat === "order" && !!daily && !loadError;
  useEffect(() => {
    if (!showSpotlight) return;
    const off = () => setSpotlit(false);
    document.addEventListener("pointerdown", off);
    document.addEventListener("focusin", off);
    document.addEventListener("keydown", off);
    return () => {
      document.removeEventListener("pointerdown", off);
      document.removeEventListener("focusin", off);
      document.removeEventListener("keydown", off);
    };
  }, [showSpotlight]);
  const coachId = "coach-order";

  // After Dark. Which night it is, and whether its Nightcap is settled, are
  // re-read every tick: a diner left open overnight must see tomorrow's door.
  const { invite: clockInvite, night: tonight } = useBarInvite();
  // A showcase link holds the door open regardless of the hour. This is the one
  // place the client's reading of the bar's clock is overridden, and it is
  // cosmetic: it decides whether the invitation is drawn, never whether the
  // Worker pours. The signature on the token is what actually gets you in.
  const invite: BarInvite = isShowcase ? "open" : clockInvite;
  // The BAND is the hand-off, so it belongs to the daily's check and nowhere
  // else: a Leftover or a Chef's Choice is a side door, and offering the bar at
  // the end of one would be offering it off a round that isn't today's.
  const barInvite: BarInvite = isDaily && dailyDone ? invite : "none";
  // The PILL is navigation, so it belongs anywhere a player who has already
  // finished lunch might be standing — including a Leftover, where the bar was
  // otherwise two hops away (back to today, then the pill). `tracked` keeps it
  // off a preview and a playtest, which are rehearsals and not rounds; a
  // showcase is the exception, because closing the check would otherwise strand
  // a visitor one dismissed modal away from the thing they were sent to see.
  //
  // Past ET midnight "today" is a Special the player may not have touched while
  // they are still out on last night, so the pill asks the bar's own question
  // (shared/night.ts lunchAdmits) rather than reading `dailyDone` alone.
  const barEarned = useMemo(
    () => lunchAdmits(tonight, today, (d) => (d === today ? dailyDone : dailyFinishedOn(d))),
    [tonight, today, dailyDone],
  );
  const barPill: BarInvite = (tracked || isShowcase) && barEarned ? invite : "none";

  // ---- Notices from the kitchen ----
  //
  // Only Today's Special carries them. An archive replay, a Chef's Choice, a
  // preview or a playtest are all side doors into the game, and a notice
  // interrupting one of those is noise rather than news.
  //
  // Fetched the moment the page opens but held back until the coached first
  // round is over, so a brand-new player meets the game itself before the
  // diner's announcements.
  useEffect(() => {
    if (!isDaily) return;
    let cancelled = false;
    fetchAnnouncements(isReturningPlayer(), getPlayerId()).then(
      (list) => {
        if (cancelled) return;
        const seen = new Set(seenAnnouncements());
        setNotices(list.filter((a) => !seen.has(a.id)));
      },
      () => {
        // A note that won't load costs the player nothing — the board is the
        // product, and it never waits on this.
      },
    );
    return () => {
      cancelled = true;
    };
  }, [isDaily]);

  // One at a time, and never stacked on another modal: the check that auto-opens
  // for an already-finished round gets to go first, then the notice.
  const activeNotice =
    !coaching && !showHowTo && !showResult && !showStats && !showArchive && !showKidsMenu
      ? (notices[noticeIndex] ?? null)
      : null;

  // Counted the moment it's on screen, not when it's dismissed — someone who
  // reads a note and closes the tab still read it. localStorage is what stops it
  // coming back; the POST is what the admin panel's reach numbers count. Both
  // are idempotent, so a notice re-shown after another modal closes is still one
  // player reached.
  useEffect(() => {
    if (!activeNotice) return;
    rememberAnnouncementSeen(activeNotice.id);
    markAnnouncementSeen({ id: activeNotice.id, playerId: getPlayerId(), surface: SURFACE });
  }, [activeNotice]);

  const dismissNotice = useCallback(() => setNoticeIndex((i) => i + 1), []);

  // Midnight ET landed while this tab sat open, so everything below is keyed to
  // yesterday. Suppressed in preview, which has no "today" to go stale.
  const rolledOver = useNewDayAvailable(today);
  const newDayAvailable = rolledOver && !isPreview;

  // The service bell, for the one thing in the game that happens without the
  // player doing anything. Reuses the win bell's file (see the alias in
  // shared/audio.ts) because it is the same bell — a new Special going up is
  // the kitchen calling the room, which is what that sound already means.
  useEffect(() => {
    if (newDayAvailable) playSfx("new-day-bell");
  }, [newDayAvailable]);
  const company = useCounterCompany();

  // Navigation between modes is URL-driven (the app has no router). Every hop
  // goes through surfaceUrl() so a Discord Activity keeps its iframe params —
  // otherwise the new URL loses `frame_id` and the round logs as a web play.
  const goToday = useCallback(() => window.location.assign(surfaceUrl(devUrl("/"))), []);

  // The daily board keyed to a day that has ended. Guesses against it would be
  // scored on yesterday's Special and recorded as today's daily, so it stops
  // taking them; the banner's "Serve it" is the way forward. A board with no
  // guess on it has nothing to lose, so it swaps without asking.
  const staleDaily = rolledOver && isDaily && round.status === "playing";
  useEffect(() => {
    if (staleDaily && round.guesses.length === 0) goToday();
  }, [staleDaily, round.guesses.length, goToday]);
  const goRandom = useCallback(() => window.location.assign(surfaceUrl(devUrl("/?random"))), []);
  const openArchiveDate = useCallback(
    (d: string) => window.location.assign(surfaceUrl(devUrl(d === today ? "/" : `/?date=${d}`))),
    [today],
  );

  // Start a fresh random round on a new random dish (no reload).
  const newGame = useCallback(() => {
    setSeed(newSeed());
    setRound(emptyRound(date));
    setOpenedAt(Date.now()); // a fresh dish is a fresh sitting
    setReveal(null);
    setError(null);
    // The next round is played fresh in this session, so it earns the full
    // toast-then-check treatment again.
    check.reset();
    setDaily(null); // triggers a reload below with the new seed
    // `check` is a stable bag of setters; keying on it would rebuild newGame
    // every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    Promise.all([fetchDishes(), fetchDaily(date, preview, random, playtest)])
      .then(([dishList, dailyInfo]) => {
        if (cancelled) return;
        setDishes(dishList);
        setDaily(dailyInfo);
      })
      .catch((e: Error) => {
        if (!(e instanceof ApiError)) reportFault("load", e);
        if (!cancelled) setLoadError(e);
      });
    return () => {
      cancelled = true;
    };
  }, [date, preview, random, playtest, reloadKey]);

  // A finished round (including one restored from localStorage) needs the reveal.
  // Fetched the moment the round ends, so it's already in hand by the time the
  // delayed check below actually opens.
  useEffect(() => {
    if (round.status !== "playing" && !reveal) {
      fetchReveal(date, preview, random, playtest).then(setReveal).catch(() => {});
    }
  }, [round.status, reveal, date, preview, random, playtest]);

  // The analytics id, the seated beacon, Rich Presence and the Discord
  // progress message, in one hook shared with the bar (useRoundTelemetry.ts).
  // `tracked` is the one gate for all four; the test modes never reach any.
  useRoundTelemetry({
    tracked,
    surface: SURFACE,
    ready: daily !== null,
    round: { status: round.status, guesses: round.guesses.length, analyticsId: round.analyticsId },
    kind: analyticsKind,
    puzzleNumber: daily?.puzzleNumber ?? 0,
    openedAt,
    // A new board is a new progress message: the date, a fresh random seed or
    // a different pinned dish each start one.
    boardKey: `${date}|${random ?? ""}|${playtest ?? ""}`,
    buildCard: () =>
      buildScorecard(daily?.puzzleNumber ?? 0, round.guesses, round.status === "won", daily?.ingredientCount ?? 0, t),
    assignId: (id) => {
      // Persist the id where the round lives (daily/archive); random keeps it
      // in memory only, which is enough to link its own beacons this session.
      const started = { ...round, analyticsId: id };
      setRound(started);
      persist(started);
    },
  });

  /**
   * What a screen reader hears when a guess lands (GitHub #127). Submitting an
   * order changes the board in three places and used to announce none of them,
   * so the only way to find out what the kitchen said was to go and read the
   * guess column.
   *
   * Two regions rather than one, because the clue ticket is deliberately
   * staggered ~1.14s behind the row (--ticket-start in game.css, TICKET_MS in
   * shared/audio.ts) and one region written twice in quick succession drops the
   * first message. The wording is a pure fold in shared/announce.ts.
   */
  const [liveGuess, setLiveGuess] = useState("");
  const [liveClue, setLiveClue] = useState("");
  const clueTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(clueTimer.current), []);

  const submitGuess = useCallback(
    async (dish: DishSummary, fromKidsMenu = false) => {
      if (!daily || busy || staleDaily || round.status !== "playing") return;
      setBusy(true);
      setError(null);
      // Drop the guess row in right away (and sound the order) so the animation
      // never waits on the request; the feedback fills the same row when it lands.
      setPending(dish);
      playSfx("guess-submit");
      try {
        const guessNumber = round.guesses.length + 1;
        // Tracked rounds only: the Worker records the guess against this id, and
        // the start/complete beacons below carry the same one. Minted here if
        // the telemetry hook hasn't stamped the round yet, so the two can never
        // diverge. The test modes never send one.
        const roundId = tracked ? (round.analyticsId ?? newAnalyticsId()) : undefined;
        const feedback = await postGuess({
          date,
          dishId: dish.id,
          guessNumber,
          preview,
          random,
          special: playtest,
          roundId,
          playerId: roundId ? getPlayerId() : undefined,
          fromKidsMenu: fromKidsMenu || undefined,
        });
        const next: RoundState = {
          ...round,
          analyticsId: roundId ?? round.analyticsId,
          guesses: [...round.guesses, feedback],
          clues: feedback.clue ? [...round.clues, feedback.clue] : round.clues,
          status: feedback.correct ? "won" : guessNumber >= MAX_GUESSES ? "lost" : "playing",
          // Stamped on every save so the grid can be redrawn from storage alone
          // — the After Dark tab shares today's lunch grid beside its own.
          ingredientCount: daily.ingredientCount,
        };
        setRound(next);
        setPending(null);
        // The whole sound of this guess landing, handed over in one burst so it
        // can be scheduled on the audio clock rather than a chain of timers:
        // the tiles flipping, the chips settling, the bell or the sting, and
        // the ticket printing a full 1.14s later. See guessArc in
        // shared/audio.ts — every offset in it mirrors the animation dial at
        // the top of game.css.
        playGuessArc({
          correct: feedback.correct,
          lost: next.status === "lost",
          hasClue: Boolean(feedback.clue),
        });
        // Said, not just drawn. The clue rides the same delay as its ticket and
        // its printer, so the three arrive together rather than the sentence
        // landing a second before the paper.
        setLiveGuess(
          guessAnnouncement(
            {
              guess: feedback,
              ingredientCount: daily.ingredientCount,
              guessNumber,
              maxGuesses: MAX_GUESSES,
            },
            t,
          ),
        );
        const clue = feedback.clue;
        window.clearTimeout(clueTimer.current);
        if (clue) {
          clueTimer.current = window.setTimeout(
            () => setLiveClue(clueAnnouncement(clue.index, clue.text, t)),
            TICKET_MS,
          );
        }
        // Daily + leftover persist to localStorage; the throwaway modes don't.
        if (!ephemeral) persist(next);
        // Real play counts toward analytics (daily, leftover, chef) — the test
        // modes don't.
        if (roundId) {
          // A game counts as "started" on the first submitted guess — not on
          // page open. (GitHub #27.)
          if (guessNumber === 1) {
            beaconStart({
              roundId,
              puzzleNumber: daily.puzzleNumber,
              date,
              kind: analyticsKind,
              surface: SURFACE,
              playerId: getPlayerId(),
              seed: random,
            });
          }
          if (next.status !== "playing") {
            // Lifetime player stats + streak stay daily-only (Wordle model).
            if (isDaily) setStats(recordResult(date, next.status === "won", next.guesses.length));
            beaconComplete({
              roundId,
              puzzleNumber: daily.puzzleNumber,
              date,
              kind: analyticsKind,
              surface: SURFACE,
              guesses: next.guesses.length,
              solved: next.status === "won",
              seed: random,
            });
          }
        }
      } catch (e) {
        if (!(e instanceof ApiError)) reportFault("guess", e);
        setError(e as Error);
        setPending(null); // roll the optimistic row back off the board
      } finally {
        setBusy(false);
      }
    },
    [daily, busy, staleDaily, round, date, preview, random, playtest, ephemeral, tracked, isDaily, analyticsKind, persist, t],
  );

  const guessedIds = useMemo(() => new Set(round.guesses.map((g) => g.dish.id)), [round.guesses]);

  // ---- The Kids' Menu ----
  //
  // The pill sits beside My stats from the fourth miss while the round is
  // playing (shared/kidsmenu.ts).
  // `fresh` is whether it appeared during this sitting, which is what the
  // entrance hangs off: a board reloaded at four misses just has it there.
  const kidsAvailable = kidsMenuOpen(round.status, round.guesses.length) && !!daily && !staleDaily;
  const [mountGuesses] = useState(() => round.guesses.length);
  const kidsFresh = mountGuesses < MENU_AFTER;
  const kidsIntro = kidsAvailable && kidsMenuIntroDue({ seen: kidsSeen, status: round.status, guesses: round.guesses.length });
  const endKidsIntro = useCallback(() => {
    markKidsMenuIntroSeen();
    setKidsSeen(true);
  }, []);
  // A coach card the round outlived has done its job, the same rule as the
  // walkthrough's: the next round that reaches a fourth miss is left alone.
  const kidsIntroShown = useRef(false);
  useEffect(() => {
    if (kidsIntro) kidsIntroShown.current = true;
    if (kidsIntroShown.current && !kidsSeen && round.status !== "playing") endKidsIntro();
  }, [kidsIntro, round.status, kidsSeen, endKidsIntro]);
  const openKidsMenu = useCallback(() => {
    if (!kidsSeen) endKidsIntro();
    setShowKidsMenu(true);
  }, [kidsSeen, endKidsIntro]);
  const kidsCoachId = "coach-kids";
  const kidsPillRef = useRef<HTMLButtonElement>(null);
  // The streak beside the date, on Today's Special only: it is a fact about
  // the daily, and a Leftover or a Chef's Choice never touches it. Read off
  // `stats`, which recordResult replaces the moment a round ends, so a win
  // ticks it up on the board behind the check.
  const streakMark = isDaily ? boardStreakMark({ ...stats, today }, t) : null;
  const remaining = MAX_GUESSES - round.guesses.length;
  const tickets = useTicketStack(round.clues);

  return (
    <div className="scene">
      {/* Off-screen, and the only two things on the page that speak. Kept up
          here at the top of the scene so nothing about where they sit in the
          DOM can be mistaken for layout. */}
      <p className="sr-only" role="status" aria-live="polite">
        {liveGuess}
      </p>
      <p className="sr-only" role="status" aria-live="polite">
        {liveClue}
      </p>
      {toast && <WinToast text={toast} />}
      {toast && kit?.Win && <kit.Win />}
      <header className="marquee">
        <h1 className="marquee__script">
          {kit?.Sign ? <kit.Sign text="Lunch Special" room="diner" /> : "Lunch Special"}
        </h1>
        <p className="marquee__sub">{kit?.copy?.(t).sub ?? t.board.sub}</p>
      </header>

      <main className="menu-card">
        {kit?.Card && <kit.Card room="diner" />}
        {isPreview && (
          <p className="preview-banner">{t.board.previewAdmin}</p>
        )}
        {playtest && <p className="preview-banner">{t.board.playtest(playtest)}</p>}
        {/* A showcase visitor arrives on a board somebody else won, which needs
            saying: without it the check reads as a bug they caused. Addressed to
            a stranger, unlike the two above, which are addressed to the admin. */}
        {isShowcase && (
          <p className="preview-banner">{t.board.showcase}</p>
        )}
        {/* Sits above every other bar: if the day has turned, that reframes
            whatever mode the player is in, so it needs to be read first. */}
        {newDayAvailable && (
          <div className="newday-bar" role="status" aria-live="polite">
            <span className="newday-bar__tag"><Icon name="bell" /> {t.board.newDay}</span>
            <button className="newday-bar__btn" onClick={() => { playSfx("ui-click"); goToday(); }}>
              {t.board.serveIt}
            </button>
          </div>
        )}
        {isArchive && (
          <div className="archive-bar">
            <span className="archive-bar__tag"><Icon name="calendar" /> {t.board.archive}</span>
            <button className="archive-bar__btn" onClick={() => { playSfx("ui-click"); goToday(); }}>{t.board.backToToday}</button>
          </div>
        )}
        {isRandom && (
          <div className="freeplay-bar">
            <span className="freeplay-bar__tag"><Icon name="dice" /> {t.board.random}</span>
            <button className="freeplay-bar__btn" onClick={() => { playSfx("ui-click"); newGame(); }}>{t.board.newRandom}</button>
          </div>
        )}
        {/* Last of the bars: the others are about what you're playing, this is
            just who else is in the room. Absent on the web, and absent inside
            Discord until somebody else actually turns up. */}
        {company > 0 && (
          <div className="counter-bar" role="status" aria-live="polite">
            <span className="counter-bar__tag">
              <Icon name="cutlery" /> {t.board.company(company)}
            </span>
          </div>
        )}
        <div className="menu-card__header">
          <h2 className="menu-card__title">{isArchive ? t.board.titleArchive : t.board.titleToday}</h2>
          <p className="menu-card__meta">
            {daily && (!ephemeral || dressedAsDaily) ? t.board.specialNo(daily.puzzleNumber) : null}
            {dateLabel(date, intl)}
            {streakMark && (
              <>
                {" · "}
                <span className="menu-card__streak">
                  <Icon name="flame" />
                  {streakMark}
                </span>
              </>
            )}
          </p>
          <div className="menu-card__toolbar">
            <button className="icon-btn" onClick={() => { playSfx("ui-click"); setShowStats(true); }}>
              <Icon name="stats" /> {t.stats.title}
            </button>
            {canArchive && (
              <button className="icon-btn icon-btn--leftovers" onClick={() => { playSfx("ui-click"); setShowArchive(true); }}>
                <Icon name="calendar" /> {t.board.leftovers}
              </button>
            )}
            {round.status !== "playing" && (
              <button className="icon-btn" onClick={() => { playSfx("ui-click"); setShowResult(true); }}>
                <Icon name="receipt" /> {t.board.yourCheck}
              </button>
            )}
            {/* A returning player who finished lunch at noon shouldn't have to
                reopen their check to find the bar. Only while it's actually
                open — a pill that explains itself is a band, not a pill. */}
            {(barPill === "open" || barPill === "settled") && (
              <button
                className="icon-btn icon-btn--bar"
                onClick={() => { playSfx("ui-click"); onEnterBar(); }}
              >
                <Icon name="glass" /> After Dark
              </button>
            )}
          </div>
        </div>

        {/* No dish list and no puzzle means there's nothing to order from, so
            the closed sign takes the board's place rather than sitting above a
            search box that can't match anything. */}
        {loadError && !daily ? (
          <KitchenClosed detail={errorText(loadError, t)} onRetry={() => setReloadKey((k) => k + 1)} />
        ) : (
          <>
            <div className={showSpotlight ? "special-line special-line--lit" : "special-line"}>
              {kit?.Cloche ? <kit.Cloche src={clocheUrl} /> : <img src={clocheUrl} alt="" aria-hidden="true" />}
              <div className="special-line__body">
                <p className="special-line__label">
                  <span>{isRandom ? t.board.specialRandom : t.board.specialDaily}</span>
                  <span className="leader" aria-hidden="true" />
                  <span className="special-line__price">{t.board.onTheHouse}</span>
                </p>
                <p className="special-line__hint">
                  {daily ? <InlineMarkdown source={t.board.hint(daily.ingredientCount)} /> : t.board.loading}
                </p>
              </div>
            </div>

            {round.status === "playing" && (
              <>
                {/* The callout rides inside the order bar, above the row, so it
                    reads top-down, the dropdown never covers it and the
                    spotlight leaves it lit. The Kids' Menu's tip rides there
                    too, its caret pointing down at the pill beside the field:
                    by the fourth miss that row is where the player looks, and
                    the toolbar, where the pill used to be, was scrolled off. */}
                <GuessInput
                  dishes={dishes}
                  excludeIds={guessedIds}
                  disabled={!daily || busy || staleDaily}
                  onGuess={submitGuess}
                  coach={coachBeat === "order" || coachBeat === "pick" ? coachBeat : undefined}
                  describedBy={coachBeat === "order" || coachBeat === "pick" ? coachId : undefined}
                  onMatches={setMatches}
                  hint={(d) => d.country}
                  lead={
                    coachBeat === "order" || coachBeat === "pick" ? (
                      <CoachMark beat={coachBeat} id={coachId} onDismiss={endCoaching} />
                    ) : kidsAvailable && !pending && kidsIntro ? (
                      <KidsMenuCoach id={kidsCoachId} fresh={kidsFresh} anchor={kidsPillRef} onDismiss={endKidsIntro} />
                    ) : null
                  }
                  trail={
                    kidsAvailable && !pending ? (
                      <KidsMenuPill
                        fresh={kidsFresh}
                        coached={kidsIntro}
                        buttonRef={kidsPillRef}
                        describedBy={kidsIntro ? kidsCoachId : undefined}
                        onOpen={openKidsMenu}
                      />
                    ) : null
                  }
                />
                <PunchCard used={MAX_GUESSES - remaining} total={MAX_GUESSES} />
              </>
            )}
          </>
        )}

        {error && (
          <p className="error-note">
            {t.board.guessFailed}
            <span className="error-note__detail">{errorText(error, t)}</span>
          </p>
        )}

        {/* The newest clue prints into a slot above the guesses: a miss is what
            earns one, and on a phone four guess rows pushed every ticket two
            screens below the order bar. Older tickets stay under the guesses,
            where they are looked back at rather than read. See TicketSlot. */}
        <TicketSlot
          stack={tickets}
          Piece={ClueTicket}
          nudge={round.status === "playing" && isStuck(round.guesses)}
        />

        <div className="guesses">
          {coachBeat === "read" && !pending && <CoachMark beat="read" onDismiss={endCoaching} />}
          {/* One flat, keyed list so the optimistic row and its filled-in
              replacement share a key (the dish id) and React reuses the same
              DOM node — the drop-in animation plays once, not again on reply. */}
          {[
            ...(pending
              ? [<GuessRow key={pending.id} dish={pending} ingredientCount={daily?.ingredientCount ?? 0} />]
              : []),
            ...[...round.guesses]
              .reverse()
              .map((g) => <GuessRow key={g.dish.id} guess={g} ingredientCount={daily?.ingredientCount ?? 0} />),
          ]}
        </div>

        <EarlierTickets stack={tickets} Piece={ClueTicket} />

        <footer className="menu-card__thanks">
          <p className="menu-card__thanks-script">{kit?.copy?.(t).thanks ?? t.menuCard.thanks}</p>
          <p className="menu-card__thanks-fine">{kit?.copy?.(t).fine ?? t.menuCard.fine}</p>
          {/* How-to and Sound moved off the main toolbar: neither is
              time-sensitive the way Leftovers, Your check or After Dark are,
              and the toolbar was showing up to six controls on a 375px card
              (well past a comfortable glance). This is the reference-and-prefs
              corner, not navigation. */}
          <div className="menu-card__utility">
            <button
              className="icon-btn icon-btn--solo"
              aria-label={t.menuCard.howToPlay}
              onClick={() => { playSfx("ui-click"); setShowHowTo(true); }}
            >
              <Icon name="help" />
            </button>
            <SoundToggle />
          </div>
        </footer>
      </main>

      <footer className="footer-note">
        <Byline />
        <p className="footer-note__links">
          <a href="/privacy">{t.footer.privacy}</a> · <a href="/terms">{t.footer.terms}</a> ·{" "}
          <a href="/press">{t.footer.press}</a>
        </p>
        <div className="footer-note__meta">
          <LanguagePicker />
          <BuildTag />
        </div>
      </footer>

      {showSpotlight && <CoachSpotlight />}
      {showHowTo && <HowToModal onClose={() => setShowHowTo(false)} />}
      {activeNotice && (
        <AnnouncementModal
          key={activeNotice.id}
          announcement={activeNotice}
          position={noticeIndex + 1}
          total={notices.length}
          onClose={dismissNotice}
        />
      )}
      {showKidsMenu && kidsAvailable && (
        <KidsMenuCard
          board={{
            date,
            preview,
            random,
            special: playtest,
            guessed: round.guesses.map((g) => g.dish.id),
            roundId: tracked ? round.analyticsId : undefined,
            playerId: tracked && round.analyticsId ? getPlayerId() : undefined,
          }}
          guesses={round.guesses}
          onOrder={(dish) => {
            // Closed first so the row lands and the clue prints where the
            // player can see them; the pill stays for the next one.
            setShowKidsMenu(false);
            void submitGuess(dish, true);
          }}
          onClose={() => setShowKidsMenu(false)}
        />
      )}
      {showStats && (
        <Modal onClose={() => setShowStats(false)} label={t.stats.title}>
          <h2 className="receipt__title" style={{ textAlign: "center" }}>{t.stats.title}</h2>
          <StatsPanel stats={stats} today={today} />
        </Modal>
      )}
      {showArchive && (
        <ArchiveModal
          today={today}
          todayStatus={dailyStatus}
          onPick={openArchiveDate}
          onRandom={goRandom}
          onClose={() => setShowArchive(false)}
        />
      )}
      {showResult && daily && round.status !== "playing" && (
        <ResultModal
          round={round}
          daily={daily}
          reveal={reveal}
          stats={stats}
          today={today}
          asDaily={dressedAsDaily}
          isToday={isDaily}
          isRandom={isRandom}
          kind={analyticsKind}
          canShare={dressedAsDaily || isArchive}
          canArchive={canArchive}
          barInvite={barInvite}
          onEnterBar={onEnterBar}
          onNewGame={newGame}
          onArchive={() => {
            setShowResult(false);
            setShowArchive(true);
          }}
          onClose={() => setShowResult(false)}
        />
      )}
    </div>
  );
}
