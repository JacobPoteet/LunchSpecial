// Christmas: the staff party.
//
// The crew decorated the diner themselves. Old-fashioned C7 bulbs strung down
// the windows, a ceramic tree by the register with its little plug-in pegs, a
// construction-paper chain across the menu and a kid's cut-paper snowflake
// taped to its corner. The menu is reprinted in holly red and pine (its own
// token swap, like Thanksgiving's), and the neon wears a Santa hat.
//
// Loaded only while it is worn (src/occasions/store.ts). Everything here is
// decoration: aria-hidden, behind or beside the type, never under it. The one
// thing you can press is the cloche, and it says what it did.
//
// Nothing flashes. The bulbs and the pegs glow up and down slowly, the chain
// sways, and all of it stops under reduced motion (the block at the bottom of
// christmas.css).

import { useEffect, useRef, useState } from "react";
import { playSfx } from "../../audio";
import type { OccasionKit, Room } from "../kit";
import { noteOccasionMoment } from "../store";
import { useT } from "../../i18n/store";
import gingerUrl from "./art/ai-gingerbread.svg";
import brokenUrl from "./art/ai-gingerbread-broken.svg";
import snowflakeUrl from "./art/ai-snowflake.svg";
import "./christmas.css";

/** The colours a C7 bulb, a peg or a paper link comes in. CSS gives each its colour. */
const HUES = ["red", "green", "gold", "blue"] as const;

/** A Santa hat, for the first letter of the sign. */
function Hat({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 32 24" aria-hidden="true" focusable="false">
      <path className="xm-hat__cap" d="M3 19C6 9 14 2.6 22.4 4.2c3.4.6 5.4 3.4 5.8 7.4-2.2-2.2-4.6-2.6-6.4-1.4C19.6 12 18 16 17.4 19z" />
      <rect className="xm-hat__fur" x="1" y="17.4" width="19" height="5.2" rx="2.6" />
      <circle className="xm-hat__fur" cx="28.4" cy="13.2" r="3" />
    </svg>
  );
}

/** A sprig of holly: two leaves and three berries. */
function Holly({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path className="xm-holly__leaf" d="M11 13C8 13 6.6 10.6 3.4 11.2l1.2-1.8-2.2-1.2 2.4-.8-.4-2.2 2.6 1 1.4-1.8 1.2 2.4C11 8.6 11.6 10.8 11 13z" />
      <path className="xm-holly__leaf" d="M13 13c3 0 4.4-2.4 7.6-1.8l-1.2-1.8 2.2-1.2-2.4-.8.4-2.2-2.6 1-1.4-1.8-1.2 2.4C13 8.6 12.4 10.8 13 13z" />
      <circle className="xm-holly__berry" cx="10.4" cy="15.4" r="2.2" />
      <circle className="xm-holly__berry" cx="13.8" cy="15.6" r="2.2" />
      <circle className="xm-holly__berry" cx="12.1" cy="18.4" r="2.2" />
    </svg>
  );
}

/** The neon in its party clothes: a Santa hat on the first letter, holly off the last. */
function Sign({ text }: { text: string; room: Room }) {
  return (
    <span className="xm-sign">
      {/* The words are said once, whole; the hat and the holly are pictures. */}
      <span className="sr-only">{text}</span>
      <span className="xm-sign__tube" aria-hidden="true">
        <Hat className="xm-sign__hat" />
        {text}
        <Holly className="xm-sign__holly" />
      </span>
    </span>
  );
}

/**
 * C7 bulbs strung down the windows, one strand in each margin, so none hangs
 * behind a word. A fixed layout, never Math.random, so a re-render never
 * moves one. Each glows down and back up on its own slow clock.
 */
const STRAND = Array.from({ length: 11 }, (_, i) => ({
  top: 6 + i * 8.6,
  hue: HUES[i % HUES.length],
  delay: -((i * 1.3) % 3.6),
}));

/** The pegs on the ceramic tree, in viewBox units, and the order they light. */
const PEGS = [
  [30, 22], [24, 34], [37, 33], [19, 47], [31, 46], [43, 49],
  [14, 61], [26, 60], [38, 62], [48, 60], [21, 73], [42, 74],
].map(([x, y], i) => ({ x, y, hue: HUES[(i * 3 + 1) % HUES.length], delay: i * 0.5 }));

/** The ceramic tree by the register: a cone of glazed pine with plug-in pegs. */
function Tree() {
  return (
    <svg className="xm-tree" viewBox="0 0 60 96" aria-hidden="true" focusable="false">
      <path className="xm-tree__star" d="M30 2l2.4 5 5.4.6-4 3.6 1.2 5.4L30 14l-5 2.6 1.2-5.4-4-3.6 5.4-.6z" />
      <path className="xm-tree__body" d="M30 15C27 30 18 50 8 80h44C42 50 33 30 30 15z" />
      <path className="xm-tree__glaze" d="M30 20c-2 12-7 26-12 40M30 26c2 14 6 30 10 46" />
      <path className="xm-tree__base" d="M14 80h32l-3 12H17z" />
      {PEGS.map((p, i) => (
        <circle key={i} className={`xm-peg xm-hue--${p.hue}`} cx={p.x} cy={p.y} r="2.2" style={{ animationDelay: `${p.delay}s` }} />
      ))}
    </svg>
  );
}

/** Both rooms: the bulbs at the windows, the tree by the register. The bar's are dimmer. */
function Room({ room }: { room: Room }) {
  return (
    <div className={`xm-room xm-room--${room}`} aria-hidden="true">
      {(["left", "right"] as const).map((side) => (
        <div key={side} className={`xm-strand xm-strand--${side}`}>
          <svg className="xm-strand__wire" viewBox="0 0 20 100" preserveAspectRatio="none" focusable="false">
            <path d="M10 0 Q2 4.3 10 8.6 T10 17.2 T10 25.8 T10 34.4 T10 43 T10 51.6 T10 60.2 T10 68.8 T10 77.4 T10 86 T10 94.6 T10 103" vectorEffect="non-scaling-stroke" />
          </svg>
          {STRAND.map((b, i) => (
            <span
              key={i}
              className={`xm-c7 xm-hue--${b.hue}`}
              style={{ top: `${b.top}vh`, animationDelay: `${side === "left" ? b.delay : b.delay - 1.7}s` }}
            />
          ))}
        </div>
      ))}
      <Tree />
    </div>
  );
}

/**
 * The paper chain across the top of the card, in two swags, like the
 * garlands before it: each link hangs from the swag's curve, at t along it,
 * 4 + 56·t·(1 − t) px down, turned to follow the slope.
 */
const CHAIN = Array.from({ length: 26 }, (_, i) => {
  const u = (i + 0.5) / 26;
  const t = (u % 0.5) / 0.5;
  const slope = Math.atan((56 * (1 - 2 * t)) / 300) * (180 / Math.PI);
  return { left: u * 100, top: 4 + 56 * t * (1 - t), hue: HUES[i % HUES.length], tilt: slope, flat: i % 2 === 1 };
});

/** The paper chain across the top, the snowflake taped to its corner. */
function Card() {
  return (
    <>
      <span className="xm-chain" aria-hidden="true">
        {CHAIN.map((l, i) => (
          <span
            key={i}
            className="xm-chain__hang"
            style={{ left: `${l.left}%`, top: `${l.top}px`, animationDelay: `${-(i * 0.35)}s` }}
          >
            <span
              className={`xm-chain__link xm-paper--${l.hue}${l.flat ? " xm-chain__link--flat" : ""}`}
              style={{ transform: `rotate(${l.tilt}deg)` }}
            />
          </span>
        ))}
      </span>
      <img className="xm-snowflake" src={snowflakeUrl} alt="" aria-hidden="true" />
    </>
  );
}

/** How long the lid stays up after unwrapping, before the cloche settles. */
const OPEN_MS = 2800;
/** When the paper comes off, inside the opening (see xm-unwrap in the CSS). */
const UNWRAP_MS = 900;

/** What can be in the box. */
type Gift = "cane" | "ornament";

/** A wrapped present: red paper, a gold ribbon and a bow. */
function Present({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect className="xm-present__box" x="3" y="9" width="18" height="13" rx="1" />
      <rect className="xm-present__lid" x="2" y="6.5" width="20" height="4" rx="1" />
      <path className="xm-present__ribbon" d="M12 6.5V22M3 15.5h18" />
      <path className="xm-present__bow" d="M12 6.5C9 2 5.4 3.4 7 5.6c.8 1 3 1 5 .9zM12 6.5c3-4.5 6.6-3.1 5-.9-.8 1-3 1-5 .9z" />
    </svg>
  );
}

/** What was in the box: a candy cane or a glass ornament. */
function Prize({ className, gift }: { className: string; gift: Gift }) {
  return (
    <svg className={className} viewBox="0 0 24 28" aria-hidden="true" focusable="false">
      {gift === "cane" ? (
        <>
          <path className="xm-cane__body" d="M15 26V9a4 4 0 0 0-8 0v1.6" />
          <path className="xm-cane__stripe" d="M15 26V9a4 4 0 0 0-8 0v1.6" />
        </>
      ) : (
        <>
          <path className="xm-bauble__hook" d="M12 1.4c1.8 0 2.4 1.2 1.6 2" />
          <rect className="xm-bauble__cap" x="9.8" y="3" width="4.4" height="3.2" rx=".8" />
          <circle className="xm-bauble__glass" cx="12" cy="15" r="8.4" />
          <path className="xm-bauble__band" d="M4.2 13.6c2.6 1.4 5.2 2 7.8 2s5.2-.6 7.8-2" />
          <ellipse className="xm-bauble__shine" cx="8.8" cy="11.4" rx="2.2" ry="1.4" transform="rotate(-30 8.8 11.4)" />
        </>
      )}
    </svg>
  );
}

/**
 * Lift the cloche: a present under it. The paper comes off and there's a candy
 * cane or a glass ornament inside, at even odds.
 *
 * A real button, so a keyboard opens it too. Its label says what it is
 * ("Unwrap the gift on the counter"), and what was inside is said as well as
 * drawn: the live region below speaks it.
 */
function Cloche({ src }: { src: string }) {
  const t = useT();
  const [open, setOpen] = useState<Gift | null>(null);
  const [said, setSaid] = useState("");
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const press = () => {
    if (open) return;
    const gift: Gift = Math.random() < 0.5 ? "cane" : "ornament";
    playSfx("knock", { delayMs: UNWRAP_MS });
    // Who found it: the Events page counts devices that unwrapped it.
    noteOccasionMoment("gift");
    setOpen(gift);
    setSaid(t.occasions.christmas[gift]);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setOpen(null);
      setSaid("");
    }, OPEN_MS);
  };

  return (
    <span className="xm-cloche">
      <button
        type="button"
        className={open ? `xm-cloche__btn xm-cloche__btn--open xm-cloche__btn--${open}` : "xm-cloche__btn"}
        aria-label={t.occasions.christmas.unwrap}
        onClick={press}
      >
        <img className="xm-cloche__img" src={src} alt="" />
        {open && (
          <span className="xm-cloche__gift">
            <Present className="xm-cloche__present" />
            <Prize className="xm-cloche__prize" gift={open} />
          </span>
        )}
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {said}
      </span>
    </span>
  );
}

/** Tinsel comes down over the win toast, once, and is gone with it. */
const TINSEL = Array.from({ length: 28 }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  delay: (i * 83) % 800,
  spin: (i % 2 === 0 ? 1 : -1) * (180 + ((i * 47) % 300)),
  sway: (i % 3 === 0 ? -1 : 1) * (12 + ((i * 13) % 28)),
  hue: (["red", "green", "gold", "silver"] as const)[i % 4],
}));

function Win() {
  return (
    <div className="xm-shower" aria-hidden="true">
      {TINSEL.map((p, i) => (
        <span
          key={i}
          className={`xm-shower__piece xm-tinsel--${p.hue}`}
          style={
            {
              left: `${p.left}%`,
              animationDelay: `${p.delay}ms`,
              "--spin": `${p.spin}deg`,
              "--sway": `${p.sway}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

/** Beside the verdict: a whole gingerbread man on a win, a broken one on a loss. */
function Verdict({ won }: { won: boolean }) {
  return (
    <img
      className={`xm-verdict xm-verdict--${won ? "whole" : "broken"}`}
      src={won ? gingerUrl : brokenUrl}
      alt=""
      aria-hidden="true"
    />
  );
}

/** The walk to the bar: the party's lights go off one at a time, left to right. */
const LAST_STRAND = Array.from({ length: 12 }, (_, i) => ({ hue: HUES[i % HUES.length], delay: 0.1 + i * 0.08 }));

function LightsOut() {
  return (
    <div className="xm-closing">
      <svg className="xm-closing__wire" viewBox="0 0 100 20" preserveAspectRatio="none" focusable="false">
        <path d="M0 4 Q12.5 18 25 4 T50 4 T75 4 T100 4" vectorEffect="non-scaling-stroke" />
      </svg>
      {LAST_STRAND.map((b, i) => {
        const u = (i + 0.5) / LAST_STRAND.length;
        const t = (u % 0.25) / 0.25;
        return (
          <span
            key={i}
            className={`xm-c7 xm-c7--closing xm-hue--${b.hue}`}
            style={{ left: `${u * 100}%`, top: `${4 + 56 * t * (1 - t)}px`, animationDelay: `${b.delay}s` }}
          />
        );
      })}
    </div>
  );
}

const christmas: OccasionKit = {
  Sign,
  Room,
  Card,
  Cloche,
  Win,
  Verdict,
  LightsOut,
  copy: (t) => t.occasions.christmas.copy,
};

export default christmas;
