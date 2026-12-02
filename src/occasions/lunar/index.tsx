// Lunar New Year: red envelopes.
//
// The diner already dresses in cherry and cream, so this costume is a light
// reprint: a lacquer red, a warmer stock, jade for teal, and gold neon. Paper
// lanterns hang in the windows and across the top of the menu, a red envelope
// is taped to its corner with the year's animal printed on it, and under the
// cloche there is an envelope for you.
//
// Kept to what Chinese, Korean and Vietnamese New Year share (red envelopes,
// lanterns, tangerines, the zodiac) and drawn plainly: no lettering anywhere,
// no "oriental" display face, no fortune cookies, and no food that could hint
// at a dish on the menu.
//
// Loaded only while it is worn (src/occasions/store.ts). Everything here is
// decoration: aria-hidden, behind or beside the type, never under it. The one
// thing you can press is the cloche, and it says what it did.
//
// Nothing flashes. The lanterns sway and the sign glows, slowly, and all of it
// stops under reduced motion (the block at the bottom of lunar.css).

import { useEffect, useRef, useState } from "react";
import { lunarAnimalNear } from "../../../shared/occasions";
import { playSfx } from "../../audio";
import type { OccasionKit, Room } from "../kit";
import { currentOccasion, noteOccasionMoment, useOccasion } from "../store";
import { useT } from "../../i18n/store";
import goatUrl from "./art/ai-envelope-goat.svg";
import envelopeUrl from "./art/ai-envelope.svg";
import openUrl from "./art/ai-envelope-open.svg";
import tangerineUrl from "./art/ai-tangerine.svg";
import "./lunar.css";

/** The corner envelope, by the year's animal. A year not drawn yet gets a plain one. */
const ANIMAL_ART: Partial<Record<NonNullable<ReturnType<typeof lunarAnimalNear>>, string>> = {
  goat: goatUrl,
};

/** A round paper lantern: gold caps, red body with its ribs, a tassel. CSS colours it. */
function Lantern({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 24 30" aria-hidden="true" focusable="false">
      <path className="lny-lantern__cord" d="M12 0v3" />
      <rect className="lny-lantern__cap" x="8.4" y="3" width="7.2" height="2" rx=".6" />
      <ellipse className="lny-lantern__body" cx="12" cy="11.4" rx="8" ry="6.6" />
      <path
        className="lny-lantern__rib"
        d="M12 4.8c-2.4 1.6-2.4 11.6 0 13.2M12 4.8c2.4 1.6 2.4 11.6 0 13.2M8 5.8c-4 2.4-4 8.8 0 11.2M16 5.8c4 2.4 4 8.8 0 11.2"
      />
      <rect className="lny-lantern__cap" x="8.4" y="17.6" width="7.2" height="2" rx=".6" />
      <path className="lny-lantern__tassel" d="M12 19.6v8M10.6 20v6.4M13.4 20v6.4" />
    </svg>
  );
}

/** The neon in gold, with a lantern hung off the end of the sign. */
function Sign({ text }: { text: string; room: Room }) {
  return (
    <span className="lny-sign">
      {/* The words are said once, whole; the lantern is a picture. */}
      <span className="sr-only">{text}</span>
      <span className="lny-sign__tube" aria-hidden="true">
        {text}
        <span className="lny-sign__hang">
          <Lantern className="lny-sign__lantern" />
        </span>
      </span>
    </span>
  );
}

/**
 * Lanterns hung in the windows either side of the card, on cords of different
 * lengths. A fixed set, never Math.random, so a re-render never moves one.
 */
const WINDOW = Array.from({ length: 8 }, (_, i) => ({
  side: i % 2 === 0 ? "left" : "right",
  x: 2 + ((i * 5) % 9),
  drop: 40 + ((i * 53) % 170),
  size: 30 + ((i * 11) % 18),
  delay: -((i * 1.3) % 6),
}));

function Room({ room }: { room: Room }) {
  return (
    <div className={`lny-window lny-window--${room}`} aria-hidden="true">
      {WINDOW.map((l, i) => (
        <span
          key={i}
          className="lny-window__hang"
          style={
            {
              [l.side]: `${l.x}%`,
              "--drop": `${l.drop}px`,
              "--size": `${l.size}px`,
              animationDelay: `${l.delay}s`,
            } as React.CSSProperties
          }
        >
          <Lantern className="lny-window__lantern" />
        </span>
      ))}
    </div>
  );
}

/**
 * Small lanterns on a cord across the top of the card in two swags, hung from
 * the cord's curve: at t along a swag, 3 + 64·t·(1 − t) px down (Thanksgiving's
 * garland, Halloween's bulbs).
 */
const STRING = Array.from({ length: 10 }, (_, i) => {
  const u = (i + 0.5) / 10;
  const t = (u % 0.5) / 0.5;
  return { left: u * 100, top: 3 + 64 * t * (1 - t) };
});

/** The lantern string, and a red envelope taped in the corner with the year's animal on it. */
function Card() {
  const { day } = useOccasion();
  const animal = day ? lunarAnimalNear(day) : null;
  const art = (animal && ANIMAL_ART[animal]) || envelopeUrl;
  return (
    <>
      <span className="lny-string" aria-hidden="true">
        <svg className="lny-string__cord" viewBox="0 0 100 30" preserveAspectRatio="none" focusable="false">
          <path d="M0,3 Q25,35 50,3 Q75,35 100,3" vectorEffect="non-scaling-stroke" />
        </svg>
        {STRING.map((s, i) => (
          <span key={i} className="lny-string__hang" style={{ left: `${s.left}%`, top: `${s.top}px`, animationDelay: `${-(i * 0.7)}s` }}>
            <Lantern className="lny-string__lantern" />
          </span>
        ))}
      </span>
      <img className="lny-corner" src={art} alt="" aria-hidden="true" />
    </>
  );
}

/** An envelope that opens: the flap folds back and a crisp bill comes up out of it. */
function Envelope({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 24 32" aria-hidden="true" focusable="false">
      <g className="lny-envelope__bill">
        <rect x="6" y="10" width="12" height="16" rx=".6" />
        <rect className="lny-envelope__print" x="7.6" y="12" width="8.8" height="5" rx=".4" />
        <circle className="lny-envelope__print" cx="12" cy="21" r="1.8" />
      </g>
      <rect className="lny-envelope__body" x="3" y="14" width="18" height="17" rx="1" />
      <rect className="lny-envelope__rim" x="4" y="15" width="16" height="15" rx=".6" />
      <circle className="lny-envelope__seal" cx="12" cy="22.5" r="2.4" />
      <path className="lny-envelope__flap" d="M3 14h18l-9 7z" />
    </svg>
  );
}

/** How long the lid stays up after a press, before the cloche settles. */
const OPEN_MS = 3200;
/** When the flap opens, inside the press (see lny-flap in the CSS). */
const FLAP_MS = 700;

/**
 * Lift the cloche: a red envelope under it, and it's yours. The flap opens and
 * a new bill comes up, with a word from the house.
 *
 * A real button, so a keyboard opens it too. Its label says what it is ("Open
 * the red envelope"), and what's inside is said as well as drawn: the live
 * region below speaks the house's note.
 */
function Cloche({ src }: { src: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState("");
  const timer = useRef(0);
  const turn = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const press = () => {
    if (open) return;
    const notes = t.occasions.lunar.notes;
    // In turn, so pressing again brings the next note rather than the same one twice.
    const note = notes[turn.current % notes.length];
    turn.current += 1;
    playSfx("knock", { delayMs: FLAP_MS });
    // Who found it: the Events page counts devices that opened it.
    noteOccasionMoment("envelope");
    setOpen(true);
    setSaid(note);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setOpen(false);
      setSaid("");
    }, OPEN_MS);
  };

  return (
    <span className="lny-cloche">
      <button
        type="button"
        className={open ? "lny-cloche__btn lny-cloche__btn--open" : "lny-cloche__btn"}
        aria-label={t.occasions.lunar.open}
        onClick={press}
      >
        <img className="lny-cloche__img" src={src} alt="" />
        {open && <Envelope className="lny-cloche__envelope" />}
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {said}
      </span>
    </span>
  );
}

/** Red and gold paper comes down over the win toast, once, and is gone with it. */
const WIN_PAPER = Array.from({ length: 22 }, (_, i) => ({
  left: (i * 37 + 7) % 100,
  delay: (i * 71) % 700,
  spin: (i % 2 === 0 ? 1 : -1) * (160 + ((i * 53) % 260)),
  sway: (i % 3 === 0 ? -1 : 1) * (12 + ((i * 13) % 28)),
  w: 6 + ((i * 5) % 6),
  h: 9 + ((i * 7) % 7),
  hue: i % 3 === 0 ? "gold" : "red",
}));

function Win() {
  return (
    <div className="lny-shower" aria-hidden="true">
      {WIN_PAPER.map((p, i) => (
        <span
          key={i}
          className={`lny-shower__piece lny-shower__piece--${p.hue}`}
          style={
            {
              left: `${p.left}%`,
              animationDelay: `${p.delay}ms`,
              "--spin": `${p.spin}deg`,
              "--sway": `${p.sway}px`,
              width: `${p.w}px`,
              height: `${p.h}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

/** Beside the verdict: an opened envelope on a win, a tangerine anyway on a loss. */
function Verdict({ won }: { won: boolean }) {
  return (
    <img
      className={`lny-verdict lny-verdict--${won ? "envelope" : "tangerine"}`}
      src={won ? openUrl : tangerineUrl}
      alt=""
      aria-hidden="true"
    />
  );
}

/** The walk to the bar: as the room goes dark, a string of lanterns comes on, one by one. */
const NIGHT_STRING = Array.from({ length: 7 }, (_, i) => ({
  left: 8 + i * 14,
  top: 18 + Math.round(70 * ((i / 6) * (1 - i / 6))),
}));

function LightsOut() {
  return (
    <div className="lny-night">
      {NIGHT_STRING.map((l, i) => (
        <span key={i} className="lny-night__hang" style={{ left: `${l.left}%`, top: `${l.top}px`, animationDelay: `${0.15 + i * 0.12}s` }}>
          <Lantern className="lny-night__lantern" />
        </span>
      ))}
    </div>
  );
}

const lunar: OccasionKit = {
  Sign,
  Room,
  Card,
  Cloche,
  Win,
  Verdict,
  LightsOut,
  copy: (t) => {
    const words = t.occasions.lunar;
    const day = currentOccasion().day;
    const animal = day ? lunarAnimalNear(day) : null;
    return { ...words.copy, sub: animal ? words.subYear(words.years[animal]) : words.copy.sub };
  },
};

export default lunar;
