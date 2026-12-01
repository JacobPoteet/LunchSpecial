// Presentational pieces of the game screen: guess rows, clue tickets,
// autocomplete input, modal shell, countdown.

import { useEffect, useId, useMemo, useRef, useState, type ComponentType } from "react";
import type {
  DishSummary,
  DrinkGuessFeedback,
  DrinkSummary,
  GuessFeedback,
  MatchLevel,
  NearIngredient,
  Region,
} from "../../shared/types";
import { MATCH_MARKS } from "../../shared/announce";
import { useT } from "../i18n/store";
import { gameToday, hms, msUntilGameMidnight } from "../../shared/time";
import { rankByName } from "../../shared/search";
import { playSfx, setMuffled } from "../audio";
import { Icon } from "./Icon";

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

// How long the modal's slide-down exit runs — keep in sync with the
// `modal-out` / `backdrop-out` keyframe durations in game.css.
const MODAL_EXIT_MS = 220;

// Everything the browser will hand a Tab to, in document order. Used to find
// the two ends of the loop the dialog keeps focus inside; `[tabindex="-1"]` is
// excluded because that's the card itself, which is a focus *target* on open
// but never a stop on the way round.
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Modal({
  onClose,
  label,
  variant,
  className,
  footer,
  children,
}: {
  onClose?: () => void;
  /**
   * The dialog's accessible name. `role="dialog"` with nothing to call it is
   * announced as an unnamed group, which is most of the way to not announcing
   * it at all — and the card's own heading isn't always the first thing in it.
   */
  label?: string;
  /**
   * Cosmetic skin only — the three-zone layout comes from `footer`. `notice`
   * also swaps the enter/exit animation (it swings down from the top instead of
   * sliding up), so an announcement never reads as the check.
   */
  variant?: "receipt" | "archive" | "notice" | "kids";
  /** Extra classes on the card, for a skin that lives outside game.css (the admin's device check). */
  className?: string;
  /**
   * Actions pinned to the bottom edge of the card. When present the body
   * becomes its own scroll container, so a long body can never push the
   * buttons off a phone screen. Modals without a footer keep the old shape
   * (the card itself scrolls).
   */
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const t = useT();
  const [closing, setClosing] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  // Slides up from the bottom on mount, and the sound matches the motion: the
  // check prints rather than sliding, and a notice drops in from *above* and
  // bounces. That opposition is how a player tells the three apart at a glance
  // (see the notice variant's note in CLAUDE.md), so the audio has to agree
  // with it or it argues with the picture.
  //
  // The bed is low-passed for as long as any card is open — the music carries
  // on in the next room. Unmuffling is the cleanup, so a modal torn down
  // without its exit animation (a mode switch, a tab restore) still puts the
  // music back.
  useEffect(() => {
    playSfx(variant === "receipt" ? "receipt-print" : variant === "notice" ? "notice-drop" : "modal-open");
    setMuffled(true);
    return () => setMuffled(false);
  }, [variant]);

  // Play the exit animation, then actually unmount. With reduced motion (or if
  // there's nothing to close to) we skip straight to unmounting so nothing gets
  // stuck open waiting on an animation that never runs.
  const requestClose = () => {
    if (!onClose || closing) return;
    playSfx("modal-close");
    if (prefersReducedMotion()) {
      onClose();
      return;
    }
    setClosing(true);
  };

  useEffect(() => {
    if (!closing) return;
    // Fallback in case animationend doesn't fire (e.g. tab backgrounded).
    const t = setTimeout(() => onClose?.(), MODAL_EXIT_MS + 80);
    return () => clearTimeout(t);
  }, [closing, onClose]);

  // The keyboard half of `aria-modal="true"`. That attribute tells a screen
  // reader the rest of the page is inert; without the two effects below it was
  // an assertion the implementation didn't keep — Tab walked straight out into
  // the board behind, and the check, which opens itself at game over, couldn't
  // be dismissed from the keyboard at all.
  //
  // Held in a ref rather than the dependency list so the listener is bound once
  // per open: `requestClose` is rebuilt every render, and re-subscribing on each
  // one is noise on the one path that has to be reliable.
  const closeRef = useRef(requestClose);
  // eslint-disable-next-line react/refs -- the "latest ref" pattern; the write is the point
  closeRef.current = requestClose;

  useEffect(() => {
    // Whatever opened this — restored on unmount so a keyboard user lands back
    // on the button they pressed rather than at the top of the document. The
    // auto-opened check has no opener, in which case this is <body> and putting
    // focus back is a no-op.
    const opener = document.activeElement as HTMLElement | null;
    // The card, not the close button: a dialog that steals focus onto its own
    // dismiss control reads as "you probably want to leave".
    cardRef.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const card = cardRef.current;
      if (!card) return;
      if (e.key === "Escape") {
        // GuessInput's own Escape (which closes the autocomplete) stops
        // propagating while its list is open, so the list closes first and the
        // dialog second — never both on one press.
        closeRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const stops = Array.from(card.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (stops.length === 0) {
        // Nothing to land on: keep the ring inside the card rather than letting
        // it escape to the page underneath.
        e.preventDefault();
        card.focus();
        return;
      }
      const first = stops[0];
      const last = stops[stops.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === card)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div
      className={closing ? "modal-backdrop modal-backdrop--closing" : "modal-backdrop"}
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        ref={cardRef}
        className={
          "modal" +
          (footer ? " modal--paneled" : "") +
          (variant ? ` modal--${variant}` : "") +
          (className ? ` ${className}` : "") +
          (closing ? " modal--closing" : "")
        }
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onAnimationEnd={(e) => {
          if (closing && e.target === e.currentTarget) onClose?.();
        }}
      >
        {onClose && (
          <button className="modal__close" onClick={requestClose} aria-label={t.close}>
            ×
          </button>
        )}
        {footer ? (
          <>
            <div className="modal__scroll">{children}</div>
            <div className="modal__footer">{footer}</div>
          </>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

// `index` only drives the reveal stagger (--i). The `--revealed` class is what
// the flip animation hangs off: it marks a tile carrying real feedback, so the
// placeholder tiles of the optimistic row can't cascade too.
function AttrTile({
  label,
  value,
  match,
  index,
  region,
}: {
  label: string;
  value: string;
  match: MatchLevel;
  index: number;
  /**
   * The guess's region bucket, country tiles only. A near tile names it in
   * place of its label: "~" says the player is warm, and the name says which
   * of the game's nine buckets the game means, which is not always the
   * atlas's (GitHub #187). It takes the label's line rather than a line of
   * its own, so every tile in every row stands the same height — a second
   * line on one tile stretched its three siblings and the whole row (#202).
   * Absent on rows saved before the field shipped.
   */
  region?: Region;
}) {
  const t = useT();
  const near = match === "near" && region ? t.regions[region] : null;
  return (
    <div
      className={`attr-tile attr-tile--revealed attr-tile--${match}${near ? " attr-tile--region" : ""}`}
      style={{ "--i": index } as React.CSSProperties}
      title={`${label}: ${value} (${t.announce.match[match]}${near ? `, ${near}` : ""})`}
    >
      {/* Hit / near / miss used to be background colour and nothing else, which
          left a player who can't separate the green from the mustard with no
          way to read a guess at all (WCAG 1.4.1) — the tile's text is the
          *value*, never the verdict. Two redundant channels, from one table in
          shared/announce.ts: a glyph for the eye, a hidden word for the
          screen reader. `title` is neither — it never appears on touch. */}
      <span className="attr-tile__label">
        <span className="attr-tile__mark" aria-hidden="true">
          {MATCH_MARKS[match]}
        </span>
        <span className={`attr-tile__label-text${near ? " attr-tile__label-text--region" : ""}`}>
          {near ?? label}
        </span>
      </span>
      <span className="attr-tile__value">{value}</span>
      <span className="sr-only">
        {t.announce.match[match]}
        {near ? ` (${near})` : ""}
      </span>
    </div>
  );
}

/** What both boards' ingredient lines read off a guess. */
type IngredientSides = {
  matchedIngredients: string[];
  unmatchedIngredients: string[];
  nearIngredients?: NearIngredient[];
};

/** " · 2 close" beside the count, and nothing when no ingredient is a cousin. */
function CloseCount({ guess }: { guess: IngredientSides }) {
  const t = useT();
  const n = guess.nearIngredients?.length ?? 0;
  return n > 0 ? <>{t.row.close(n)}</> : null;
}

/**
 * One guess's ingredient chips, in three runs: the matches, then the ones close
 * to something in the Special (a different ingredient of the same family, see
 * shared/families.ts), then the misses. Close chips lead with a dashed border and
 * a `≈`, so they never rest on yellow alone, and the family rides in a hidden
 * sentence because `title` does not reach touch or most screen readers.
 *
 * Matched chips pop first and the rest follow: `--i` counts through all three
 * runs, so the stagger stays one continuous sweep.
 */
function IngredientChips({ guess }: { guess: IngredientSides }) {
  const t = useT();
  const families = new Map((guess.nearIngredients ?? []).map((n) => [n.ingredient, n.family]));
  const close = guess.unmatchedIngredients.filter((i) => families.has(i));
  const rest = guess.unmatchedIngredients.filter((i) => !families.has(i));
  const at = (i: number) => ({ "--i": i }) as React.CSSProperties;
  return (
    <div className="chips">
      {guess.matchedIngredients.map((ing, i) => (
        <span key={ing} className="chip chip--match" style={at(i)}>
          ✓ {ing}
        </span>
      ))}
      {close.map((ing, i) => (
        <span key={ing} className="chip chip--close" style={at(guess.matchedIngredients.length + i)}>
          <span aria-hidden="true">≈ </span>
          {ing}
          <span className="sr-only">{t.row.closeChip(families.get(ing) ?? "")}</span>
        </span>
      ))}
      {rest.map((ing, i) => (
        <span key={ing} className="chip chip--matchless" style={at(guess.matchedIngredients.length + close.length + i)}>
          {ing}
        </span>
      ))}
    </div>
  );
}

export function GuessRow({
  guess,
  dish,
  ingredientCount,
}: {
  guess?: GuessFeedback;
  dish?: DishSummary;
  ingredientCount: number;
}) {
  const t = useT();
  const labels = [t.tiles.country, t.tiles.course, t.tiles.served, t.tiles.protein];
  // Optimistic "pending" row: the order's been fired to the kitchen but the
  // feedback hasn't come back yet. It drops in immediately (so the animation
  // never waits on the network) showing just the dish name and placeholder
  // tiles; when the feedback lands the parent swaps in the filled `guess` on
  // the SAME element, so the drop-in doesn't replay.
  if (!guess) {
    return (
      <div className="guess-row guess-row--pending">
        <p className="guess-row__name">
          <span className="guess-row__dish">{dish?.name}</span>
          <span className="leader" aria-hidden="true" />
          <span className="guess-row__count">{t.row.askingKitchen}</span>
        </p>
        <div className="attr-tiles">
          {labels.map((label) => (
            <div key={label} className="attr-tile attr-tile--pending">
              <span className="attr-tile__label">{label}</span>
              <span className="attr-tile__value">·&nbsp;·&nbsp;·</span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  const a = guess.attributes;
  return (
    <div className={guess.correct ? "guess-row guess-row--correct" : "guess-row"}>
      <p className="guess-row__name">
        <span className="guess-row__dish">
          {guess.correct && <Icon name="bell" />}
          {guess.dish.name}
        </span>
        <span className="leader" aria-hidden="true" />
        <span className="guess-row__count">
          {t.row.ingredients(guess.matchedIngredients.length, ingredientCount)}
          <CloseCount guess={guess} />
        </span>
      </p>
      <div className="attr-tiles">
        <AttrTile label={t.tiles.country} value={a.country.value} match={a.country.match} region={a.country.region} index={0} />
        <AttrTile label={t.tiles.course} value={t.courses[a.course.value]} match={a.course.match} index={1} />
        <AttrTile label={t.tiles.served} value={t.temperatures[a.temperature.value]} match={a.temperature.match} index={2} />
        <AttrTile label={t.tiles.protein} value={t.proteins[a.protein.value]} match={a.protein.match} index={3} />
      </div>
      <IngredientChips guess={guess} />
    </div>
  );
}

/**
 * The clues, collapsed. The check opens compact, so the players who want the
 * whole trail can open it without everyone else scrolling past it. Lists every
 * one, including the last repeated above as the definition — the numbering has
 * to run 1 -> N or a panel labelled "all N clues" looks like it dropped one.
 *
 * Shared by the check and the tab: the diner prints clues, the bar prints
 * coasters (docs/index.html owns both words), and that noun is the only thing
 * the two surfaces disagree on.
 */
export function StoryDetails({ clues, noun }: { clues: string[]; noun: "clues" | "coasters" }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (clues.length === 0) return null;
  return (
    <div className="story">
      <button
        className="story__toggle"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="receipt-story"
      >
        <span>
          <Icon name="search" />{" "}
          {noun === "clues"
            ? open
              ? t.story.hideClues
              : t.story.allClues(clues.length)
            : open
              ? t.story.hideCoasters
              : t.story.allCoasters(clues.length)}
        </span>
        <span className={open ? "story__chevron story__chevron--open" : "story__chevron"} aria-hidden="true">
          ▾
        </span>
      </button>
      <div className={open ? "story__panel story__panel--open" : "story__panel"} id="receipt-story">
        <div className="story__inner">
          <ol className="story__list">
            {clues.map((clue, i) => (
              <li className="story__item" key={clue} style={{ "--i": i } as React.CSSProperties}>
                <span className="story__num">{i + 1}</span>
                <span className="story__text">{clue}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}

/**
 * The guess budget as a punch card: a hole per order, punched as each one goes
 * in. The holes are for the eye and hidden from a screen reader; the words
 * beside them say the same thing. Shared by the diner (six) and the bar (four).
 *
 * The last hole gets its own treatment: this genre's whole tension sits on the
 * final guess, and "1 guess left" used to print in the same weight as "5 guesses
 * left" — the one beat in the round's arc that wasn't staged at all. Text
 * carries the fact on its own ("Last order"), so the colour is the fast channel
 * and never the only one.
 */
export function PunchCard({ used, total }: { used: number; total: number }) {
  const t = useT();
  const left = total - used;
  const final = left === 1;
  return (
    <p className={final ? "tally tally--final" : "tally"}>
      <span className="tally__holes" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={i < used ? "tally__hole tally__hole--punched" : "tally__hole"} />
        ))}
      </span>
      <span className="tally__text">{final ? t.punchCard.last : t.punchCard.left(left)}</span>
    </p>
  );
}

export interface TicketPieceProps {
  index: number;
  text: string;
  /** The newest piece rings its bell (or clinks its glass) as it finishes printing. */
  ring?: boolean;
}

export function ClueTicket({ index, text, ring }: TicketPieceProps) {
  const t = useT();
  return (
    <div className="ticket">
      <p className="ticket__head">
        {ring && <Icon name="bell" className="ticket__bell" />}
        {t.ticket.clue(index)}
      </p>
      <p className="ticket__text">{text}</p>
    </div>
  );
}

// ---- the ticket slot ----
//
// The newest clue prints into a slot under the punch card, above the guesses.
// Three things keep that slot from reading as a loading bug:
//
// 1. It is never a hole. The previous ticket stays where it is through the
//    1.14s hold, and the new one takes no space at all until it starts to
//    print. Before the first miss the slot is simply not there.
// 2. It prints by growing, pushing the rows under it down as the paper feeds
//    out, rather than being unveiled in a box that was already there.
// 3. The ticket it replaces folds away as the new one prints, and joins the
//    older stack under the guesses.
//
// `leaving` is the piece being replaced, held in the slot until its own
// animation ends. Reduced motion skips it: the swap is immediate.

interface TicketItem {
  index: number;
  text: string;
}

interface Leaving {
  key: string;
  item: TicketItem;
}

export interface TicketStack {
  newest: TicketItem | undefined;
  leaving: Leaving | null;
  earlier: TicketItem[];
  done: () => void;
}

// Belt for the animationend that clears `leaving`: if the event never fires
// (tab hidden, animation cancelled), the stack settles anyway.
const LEAVE_FALLBACK_MS = 4000;

export function useTicketStack(items: TicketItem[]): TicketStack {
  const newest = items[items.length - 1];
  const key = newest ? `c${newest.index}` : "none";
  const [prev, setPrev] = useState<{ key: string; item: TicketItem | null }>({
    key,
    item: newest ?? null,
  });
  const [leaving, setLeaving] = useState<Leaving | null>(null);

  // Derived during render, the way React documents it: the slot changed, so
  // what was in it is now on its way out. Only a clue replacing a clue does
  // this; a fresh round (the slot emptying) just resets.
  if (prev.key !== key) {
    setPrev({ key, item: newest ?? null });
    if (newest && prev.item && !prefersReducedMotion()) {
      setLeaving({ key: prev.key, item: prev.item });
    } else {
      setLeaving(null);
    }
  }

  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setLeaving(null), LEAVE_FALLBACK_MS);
    return () => clearTimeout(t);
  }, [leaving]);

  const gone = leaving?.item?.index;
  const earlier = items
    .slice(0, -1)
    .filter((i) => i.index !== gone)
    .reverse();
  return {
    newest,
    leaving,
    earlier,
    done: () => setLeaving(null),
  };
}

/** The slot itself. Renders nothing until the first clue. `nudge` rings the
 * newest piece, for a player with nothing else to go on (shared/stuck.ts). */
export function TicketSlot({
  stack,
  Piece,
  nudge = false,
}: {
  stack: TicketStack;
  Piece: ComponentType<TicketPieceProps>;
  nudge?: boolean;
}) {
  const { newest, leaving, done } = stack;
  if (!newest && !leaving) return null;
  return (
    <div className="tickets tickets--slot">
      {newest && (
        <div
          className={nudge ? "ticket-feed ticket-feed--print ticket-feed--nudge" : "ticket-feed ticket-feed--print"}
          key={`c${newest.index}`}
        >
          <div className="ticket-feed__inner">
            <Piece index={newest.index} text={newest.text} ring />
          </div>
        </div>
      )}
      {leaving && (
        <div
          className="ticket-feed ticket-feed--leaving"
          key={leaving.key}
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget) done();
          }}
        >
          <div className="ticket-feed__inner">
            <Piece index={leaving.item.index} text={leaving.item.text} />
          </div>
        </div>
      )}
    </div>
  );
}

/** The older tickets, newest first, under the guesses. */
export function EarlierTickets({
  stack,
  Piece,
}: {
  stack: TicketStack;
  Piece: ComponentType<TicketPieceProps>;
}) {
  if (stack.earlier.length === 0) return null;
  return (
    <div className="tickets tickets--earlier">
      {stack.earlier.map((c) => (
        <Piece key={c.index} index={c.index} text={c.text} />
      ))}
    </div>
  );
}

/**
 * The order bar. Takes anything with an id and a name, so the diner passes
 * dishes and the bar passes drinks — the search, the hand-drawn listbox and the
 * keyboard handling are identical and there was never a reason for two of them.
 * Which pool it is given is the caller's business, and the pools never mix.
 */
export function GuessInput<T extends { id: number; name: string }>({
  dishes,
  excludeIds,
  disabled,
  onGuess,
  placeholder,
  label,
  coach,
  describedBy,
  onMatches,
  lead,
  trail,
  hint,
}: {
  dishes: T[];
  excludeIds: Set<number>;
  disabled: boolean;
  onGuess: (dish: T) => void;
  placeholder?: string;
  label?: string;
  /**
   * The first visit (see Coach.tsx). `order` rings the field, `pick` rings
   * the list once there is something in it to pick. Undefined for
   * everyone who has played before.
   */
  coach?: "order" | "pick";
  /** The id of the callout explaining the field, for aria-describedby. */
  describedBy?: string;
  /** How many dishes the list is offering right now; the coach reads it. */
  onMatches?: (count: number) => void;
  /** Rendered above the row, inside this stacking context. The coach mark. */
  lead?: React.ReactNode;
  /**
   * Rendered beside the field, in the row. Lunch's Kids' Menu pill from the
   * fourth miss; the bar passes nothing and the field keeps the whole row.
   */
  trail?: React.ReactNode;
  /**
   * A short handle shown beside each name in the list ("Vietnam"). Shown and
   * never searched: matching stays on the name alone, or typing a country
   * would fill the list with dishes that have nothing to do with the query.
   * The admin's schedule picker learned this from `<datalist>`.
   */
  hint?: (item: T) => string | undefined;
}) {
  const t = useT();
  const inputPlaceholder = placeholder ?? t.input.placeholder;
  const inputLabel = label ?? t.input.label;
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Only pull focus back on desktop (mouse + hover). On touch, auto-focusing
  // would pop the on-screen keyboard up after every guess.
  const interacted = useRef(false);
  // The combobox wiring: the input names the list it controls and the option
  // the arrow keys have landed on, so a screen reader follows the highlight
  // without focus ever leaving the text field. The list itself carries the
  // name — an unnamed listbox is what the a11y scan reported the first time it
  // measured this list open rather than clicked through (GitHub #179).
  const listId = useId();

  // Prefix matches first, then the rest (GitHub #204): a plain contains filter
  // over a catalogue sorted by name put "Shepherd's Pie" above "Pho" for "p".
  const options = useMemo(
    () => rankByName(text, dishes.filter((d) => !excludeIds.has(d.id)), 8),
    [text, dishes, excludeIds],
  );

  useEffect(() => {
    setHighlight(0);
  }, [text]);

  // Reported as a count rather than the list itself: the parent only ever asks
  // "is there something to pick", and handing it the options would rebuild the
  // coach mark on every keystroke.
  useEffect(() => {
    onMatches?.(options.length);
  }, [options.length, onMatches]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  // On desktop the cursor is already in the bar, so you can start typing the
  // moment the page is up, and it comes back after each guess. Two cases:
  //
  // - After a guess: submitting flips `disabled` on (parent goes busy) then off
  //   again, which drops the input's focus, so it is put back.
  // - On arrival: `disabled` is true until the puzzle loads and false after, and
  //   that is the first moment there is anything to type into. Only taken when
  //   nothing else has focus and no dialog is up, so a notice, the how-to or a
  //   returning player's own click is never pulled away from.
  //
  // Touch never takes it: focusing would raise the on-screen keyboard before the
  // player has looked at the board.
  useEffect(() => {
    if (disabled) return;
    if (!window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) return;
    if (!interacted.current) {
      const held = document.activeElement;
      if (held && held !== document.body) return;
      if (document.querySelector('[role="dialog"]')) return;
    }
    inputRef.current?.focus();
  }, [disabled]);

  const pick = (dish: T) => {
    setText("");
    setOpen(false);
    interacted.current = true;
    onGuess(dish);
  };

  const listOpen = open && text.trim().length > 0;

  return (
    <div className={coach ? `guess-input guess-input--coach-${coach}` : "guess-input"} ref={rootRef}>
      {lead}
      {/* No Order button beside the field. All it could do was order the
          highlighted row, and the highlight follows the mouse, so a pointer
          crossing the list on its way to the button ordered whatever it passed
          over. A guess is a row tapped or clicked, or Enter on the highlight.
          The slot it left holds `trail` (the Kids' Menu pill) or nothing. */}
      <div className="guess-input__row">
        <input
          ref={inputRef}
          type="text"
          value={text}
          disabled={disabled}
          placeholder={inputPlaceholder}
          aria-label={inputLabel}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={listOpen}
          aria-controls={listOpen ? listId : undefined}
          aria-activedescendant={listOpen && options[highlight] ? `${listId}-${options[highlight].id}` : undefined}
          aria-describedby={describedBy}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            // The tick is on the arrow keys and deliberately not on
            // `onMouseEnter` below: hovering the list fires that on every
            // mouse move across it, which is a stream of clicks nobody asked
            // for. Keyboard navigation is discrete, so it can be sounded.
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const next =
                e.key === "ArrowDown"
                  ? Math.min(highlight + 1, options.length - 1)
                  : Math.max(highlight - 1, 0);
              // Computed out here rather than inside the updater: a state
              // updater must stay pure, and StrictMode runs it twice in dev —
              // which would double every tick. Silent at the ends of the list,
              // where nothing actually moved.
              if (next !== highlight) playSfx("option-tick");
              setHighlight(next);
            } else if (e.key === "Enter" && options[highlight]) {
              e.preventDefault();
              pick(options[highlight]);
            } else if (e.key === "Escape") {
              // Swallowed only while there's a list to close. Inside a dialog
              // the two Escape handlers would otherwise both fire on one press
              // — the list should close first, the dialog second.
              if (open && text.trim()) e.stopPropagation();
              setOpen(false);
            }
          }}
        />
        {trail}
      </div>
      {listOpen && (
        <ul className="guess-input__list" role="listbox" id={listId} aria-label={t.input.matches(inputLabel)}>
          {options.length === 0 && <li className="guess-input__empty">{t.input.empty}</li>}
          {options.map((d, i) => (
            <li
              key={d.id}
              id={`${listId}-${d.id}`}
              className="guess-input__option"
              role="option"
              aria-selected={i === highlight}
              onMouseEnter={() => setHighlight(i)}
              onClick={() => pick(d)}
            >
              {d.name}
              {hint?.(d) && <span className="guess-input__hint">{hint(d)}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * True once the game date has rolled past `mountedToday` — i.e. midnight ET
 * arrived while this tab sat open.
 *
 * The page resolves "today" once at mount and keys the round, the board and
 * localStorage off it, so a tab left open overnight keeps serving yesterday's
 * Special while the countdown quietly restarts at 23:59:59. Nothing is broken,
 * but the player has no way to tell — hence a banner rather than a silent swap
 * (yanking the board out from under an unfinished round would be worse).
 *
 * Two triggers, because neither alone is enough: a timer aimed at the next ET
 * midnight catches a tab that's genuinely sat open and visible, and a
 * visibility/focus check catches the far more common case of a backgrounded tab
 * whose timers the browser throttled or froze overnight.
 */
export function useNewDayAvailable(mountedToday: string): boolean {
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (stale) return;
    let timer = 0;

    const rolledOver = () => gameToday() !== mountedToday;
    const check = () => {
      if (!rolledOver()) return false;
      setStale(true);
      window.clearTimeout(timer);
      return true;
    };
    // +1s of slack so we land *after* the boundary, never a tick short of it;
    // if we somehow wake early, re-arm rather than reporting a new day that
    // hasn't started yet.
    const arm = () => {
      timer = window.setTimeout(() => {
        if (!check()) arm();
      }, msUntilGameMidnight() + 1000);
    };
    arm();

    const onWake = () => check();
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", onWake);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("focus", onWake);
    };
  }, [mountedToday, stale]);

  return stale;
}

export function Countdown({ compact }: { compact?: boolean }) {
  const t = useT();
  const [ms, setMs] = useState(() => msUntilGameMidnight());
  useEffect(() => {
    const timer = setInterval(() => setMs(msUntilGameMidnight()), 1000);
    return () => clearInterval(timer);
  }, []);
  const { h, m, s } = hms(ms);
  // Keying the seconds on their own value remounts just that span every tick,
  // which is what re-runs the CSS pulse — a clock that visibly moves reads as
  // live rather than as a static string that happens to change.
  const secs = (
    <span className="countdown__sec" key={s}>
      {s}
    </span>
  );
  // Compact stacks the label over the clock so it can sit beside the share
  // button in the check's action bar instead of eating its own full-width line.
  if (compact) {
    return (
      <div className="countdown countdown--compact">
        <span className="countdown__label">{t.countdown.label}</span>
        <strong className="countdown__time">
          {h}:{m}:{secs}
        </strong>
      </div>
    );
  }
  return (
    <p className="countdown">
      {t.countdown.inline}{" "}
      <strong>
        {h}:{m}:{secs}
      </strong>
    </p>
  );
}

// ---- After Dark ----
//
// The bar's board reuses every class the diner's does, because the theme is a
// token swap and not a second stylesheet: a guess row is a guess row with the
// lights off. What differs is the two middle tiles and the paper the clue
// arrives on.

export function DrinkGuessRow({
  guess,
  drink,
  ingredientCount,
}: {
  guess?: DrinkGuessFeedback;
  drink?: DrinkSummary;
  ingredientCount: number;
}) {
  const t = useT();
  const labels = [t.tiles.country, t.tiles.spirit, t.tiles.served, t.tiles.profile];
  // Same optimistic row as the diner's: the order goes in immediately with
  // placeholder tiles so the drop-in never waits on the network, and the parent
  // swaps the filled guess onto the SAME element by key so it doesn't replay.
  if (!guess) {
    return (
      <div className="guess-row guess-row--pending">
        <p className="guess-row__name">
          <span className="guess-row__dish">{drink?.name}</span>
          <span className="leader" aria-hidden="true" />
          <span className="guess-row__count">{t.row.askingBar}</span>
        </p>
        <div className="attr-tiles">
          {labels.map((label) => (
            <div key={label} className="attr-tile attr-tile--pending">
              <span className="attr-tile__label">{label}</span>
              <span className="attr-tile__value">·&nbsp;·&nbsp;·</span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  const a = guess.attributes;
  return (
    <div className={guess.correct ? "guess-row guess-row--correct" : "guess-row"}>
      <p className="guess-row__name">
        <span className="guess-row__dish">
          {guess.correct && <Icon name="glass" />}
          {guess.drink.name}
        </span>
        <span className="leader" aria-hidden="true" />
        <span className="guess-row__count">
          {t.row.ingredients(guess.matchedIngredients.length, ingredientCount)}
          <CloseCount guess={guess} />
        </span>
      </p>
      <div className="attr-tiles">
        <AttrTile label={t.tiles.country} value={a.country.value} match={a.country.match} region={a.country.region} index={0} />
        {/* A spiritless drink says so in the tile rather than showing "none",
            which reads as missing data on a row where every other cell is a
            value. It is a value: two mocktails match each other. */}
        <AttrTile
          label={t.tiles.spirit}
          value={a.spirit.value === "none" ? t.tiles.noSpirit : t.spirits[a.spirit.value]}
          match={a.spirit.match}
          index={1}
        />
        <AttrTile label={t.tiles.served} value={t.temperatures[a.temperature.value]} match={a.temperature.match} index={2} />
        <AttrTile label={t.tiles.profile} value={t.profiles[a.profile.value]} match={a.profile.match} index={3} />
      </div>
      <IngredientChips guess={guess} />
    </div>
  );
}

/** A coaster slid across the bar. The bar's clue ticket. */
export function Coaster({ index, text, ring }: TicketPieceProps) {
  const t = useT();
  return (
    // data-index lets a costume tell the three apart (Halloween cuts the third,
    // Last call, as a headstone).
    <div className="ticket ticket--coaster" data-index={index}>
      <p className="ticket__head">
        {ring && <Icon name="glass" className="ticket__bell" />}
        {t.ticket.coaster(index)}
      </p>
      <p className="ticket__text">{text}</p>
    </div>
  );
}
