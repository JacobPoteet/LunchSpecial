// Automated accessibility pass over the player-facing game (GitHub #130).
//
// Every accessibility finding in this game so far was found by reading source
// by hand, and at least two of them, the two contrast failures, are exactly what
// a tool reports for free. Automated checks catch roughly a third of WCAG, so
// this closes one specific gap rather than the whole problem: it stops the
// mechanical regressions, and it costs nothing per run now that it exists.
//
// Four things are load-bearing:
//
// 1. **It plays.** A bare page load has no guess column, no attribute tiles and
//    no ingredient chips, so it misses every element the contrast and
//    colour-encoding issues were about — a scan of an empty board is a scan
//    that passes because there is nothing on it. Each state below is reached by
//    driving the real UI, which is also why this is Playwright rather than the
//    @axe-core/cli the issue first sketched: the CLI can load a URL and nothing
//    else.
// 2. **The round is pinned, so the run is deterministic.** ?special=<slug>
//    fixes the target (dev-only on the client, and this only ever runs against
//    the dev server), so "guess a dish that is not the answer" is a fact rather
//    than a 1-in-366 bet. The daily would drift with the schedule and the date.
// 3. **serious + critical only**, at least to begin with, so the check doesn't
//    go red on the day it lands over a moderate finding nobody has triaged.
//    Everything below that threshold is still printed, just not fatal.
// 4. **/admin is out of scope** — a password-gated single-user back office.
//    Nothing here logs in.
// 5. **The browser asks for reduced motion**, and that is not incidental. Axe
//    samples the pixels that are actually painted, so a card caught mid-entrance
//    reports the colour of a half-faded element — cherry at 60% opacity on
//    cream is a real 3.4:1 and a completely useless finding. The game disables
//    ~40 animations under prefers-reduced-motion already, so asking for it is
//    both the cheapest way to hold the page still and a free check that the
//    reduced-motion path renders what everyone else eventually sees.
// 6. **Selectors never read the screen's words.** Every shipped language is
//    scanned (`?locale=`), so a control is found by its class or role, never
//    by an aria-label or its text. Dish and drink names are content and stay
//    English in every language until phase 2 of #269.

import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright-core";

const BASE = process.env.A11Y_BASE_URL ?? "http://localhost:5173";
/** Fatal levels. Anything below is reported and doesn't fail the run. */
const FATAL = new Set(["serious", "critical"]);
/** The dish the board is pinned to, and one that is definitely not it. */
const TARGET_SLUG = "ramen";
const WRONG_GUESS = "Spaghetti Carbonara";
/** Four misses against ramen that earn a few facts, so the Kids' Menu is short. */
const KIDS_MISSES = ["Mapo Tofu", "Full English Breakfast", "Fish Tacos", "Pavlova"];

/** The same, for After Dark. `handoff=1` is what makes it reachable at noon. */
const TARGET_DRINK = "negroni";
const WRONG_POUR = "Margarita";

/** The order bar, at the diner and the bar alike: one per page. */
const INPUT = '.guess-input input[role="combobox"]';
const BAR_INPUT = INPUT;

/**
 * The scans, in the order a player meets them. Each returns after leaving the
 * page in the state it wants measured; the runner scans whatever is on screen.
 */
const SCANS = [
  {
    name: "first visit (the spotlight and the first coach mark)",
    async setup(page) {
      // A fresh browser context has never been walked through the game, so it
      // gets the coach marks — which is the state a first-time player lands
      // in. Nothing opens as a dialog any more; the board itself teaches.
      await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".coach--order");
      await page.waitForSelector(".coach-spotlight");
    },
  },
  {
    name: "board, before a guess (callout, spotlight dismissed)",
    async setup(page) {
      // The first pointer anywhere drops the dim. Notices from the kitchen
      // wait until the coached round is over, so there is no dialog to close
      // here; closeAllModals stays as a guard against a state that grows one.
      await page.mouse.click(4, 4);
      await closeAllModals(page);
      await page.waitForSelector(".coach-spotlight", { state: "detached" });
      await page.waitForSelector(INPUT);
    },
  },
  {
    name: "board, first guess (tiles, chips, clue ticket, the legend coach mark)",
    async setup(page) {
      // Still coached: the key is only written on the second guess, so the
      // playtest below is that device's first round too, and the legend
      // callout lands above the row.
      await page.goto(`${BASE}/?special=${TARGET_SLUG}`, { waitUntil: "domcontentloaded" });
      await guess(page, WRONG_GUESS);
      // The row lands optimistically; wait for the filled tiles and the ticket
      // the miss prints, or the scan races the thing it came to look at.
      await page.waitForSelector(".attr-tile--revealed");
      await page.waitForSelector(".ticket");
      await page.waitForSelector(".coach--read");
    },
  },
  {
    name: "the check (game over)",
    async setup(page) {
      // Guessing the pinned dish ends the round in one move. The check prints
      // on a delay, so wait for the dialog rather than for the guess.
      await guess(page, "Ramen");
      await page.waitForSelector(".modal--receipt");
    },
  },
  // The Kids' Menu: the pill beside the order bar and its one coach card after the
  // fourth miss, then the card itself with a dish circled.
  {
    name: "Kids' Menu: the pill and its coach card (fourth miss)",
    async setup(page) {
      await page.goto(`${BASE}/?special=${TARGET_SLUG}`, { waitUntil: "domcontentloaded" });
      await missFourTimes(page);
      await page.waitForSelector(".coach--kids");
    },
  },
  {
    name: "Kids' Menu: the card (a dish circled)",
    async setup(page) {
      await page.click(".guess-input .kids-pill");
      await page.waitForSelector(".kids-row");
      await page.click('.kids-row[data-row="live"] .kids-row__dish >> nth=0');
      await page.waitForSelector(".kids-mark--circle");
    },
  },
  // After Dark runs the SAME components under a different palette, which is
  // exactly why it has to be scanned rather than assumed: the whole night theme
  // is a token swap, so every contrast pair in the game changes value at once
  // and the only cheap way to know they all still clear is to measure them on
  // the painted page.
  {
    name: "bar, the order list open (highlighted pour)",
    async setup(page) {
      // `handoff=1` seeds a finished Special and waives the clock. Both are
      // needed: the bar's door is a real gate, so `barhours=off` alone now
      // lands on "Kitchen first" rather than the board.
      await page.goto(`${BASE}/?bar=1&handoff=1&nightcap=${TARGET_DRINK}`, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForSelector(BAR_INPUT);
      // The list is measured with its top row highlighted, not clicked
      // through. Every state before this one typed a name and took the first
      // option in the same breath, so the highlight — mustard, with the
      // theme's ink on it — was never on screen when axe looked (GitHub #179).
      await page.fill(BAR_INPUT, WRONG_POUR);
      await page.waitForSelector('.guess-input__option[aria-selected="true"]');
    },
  },
  {
    name: "bar, mid-round (night palette, tiles, coaster)",
    async setup(page) {
      await pour(page, WRONG_POUR);
      await page.waitForSelector(".attr-tile--revealed");
      await page.waitForSelector(".ticket--coaster");
    },
  },
  {
    name: "the tab (night game over)",
    async setup(page) {
      await pour(page, "Negroni");
      await page.waitForSelector(".modal--receipt");
    },
  },
  {
    name: "the bar's closed sign (hours, or the door)",
    async setup(page) {
      // What a player meets at the bar without a way in. Which of the two signs
      // renders depends on the clock — "the bar's closed" outside opening
      // hours, "Kitchen first" inside them with lunch unplayed — and they are
      // the same component with different copy, so either is a valid scan.
      //
      // The lunch round is cleared first, from a page where the game is NOT
      // mounted. Without the clear, a CI run that happened to start between
      // 20:00 and 03:00 UTC found the bar open AND lunch finished by the states
      // above, went straight to the board, and timed out waiting for a sign
      // that was never going to appear. And clearing it from `/` was not
      // enough on its own: GamePage restores the finished round the hand-off
      // state seeded, and its effects write it straight back, racing the
      // removeItem (#172). /privacy is same-origin static HTML — same
      // localStorage, nothing running against it. Not addInitScript, which
      // would persist across every later navigation and the archive state
      // below needs its finished round.
      await page.goto(`${BASE}/privacy`, { waitUntil: "domcontentloaded" });
      // The archive and the night round too: the door also admits on a
      // finished Special kept in the archive under the night's key, and on a
      // Nightcap already started (shared/night.ts lunchAdmits, NightPage).
      await page.evaluate(() => {
        for (const key of ["lunch-special:round", "lunch-special:archive", "lunch-special:nightcap"]) {
          localStorage.removeItem(key);
        }
      });
      await page.goto(`${BASE}/?bar=1`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".closed--bar");
    },
  },
  {
    name: "menu archive calendar",
    async setup(page) {
      // Back to the diner, and only reachable once a round is settled — which
      // it is, since the pinned round above finished it.
      await page.goto(`${BASE}/?special=${TARGET_SLUG}`, { waitUntil: "domcontentloaded" });
      await guess(page, "Ramen");
      await page.waitForSelector(".modal--receipt");
      await page.click(".modal__close");
      await page.waitForSelector(".modal--receipt", { state: "detached" });
      await page.click(".icon-btn--leftovers");
      await page.waitForSelector(".archive-cal__day");
    },
  },
  // Occasions (src/occasions/<id>/). A costume is decoration only, but it sits
  // beside and behind the type in both palettes, and it brings the one control
  // a costume may add (the cloche). So each room is measured in costume, the
  // way the bar is measured in its own palette. `?occasion=` is cosmetic and
  // works on any build; it is what puts Halloween on in July.
  {
    name: "Halloween: board after a miss (palette, sign, lights, pumpkins, cloche)",
    async setup(page) {
      await page.goto(`${BASE}/?special=${TARGET_SLUG}&occasion=halloween`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".hw-cloche__btn");
      await guess(page, WRONG_GUESS);
      await page.waitForSelector(".attr-tile--revealed");
      await page.waitForSelector(".ticket");
    },
  },
  {
    // The palette swap reaches the check too: pumpkin share button, black
    // frame, orange stock under the stats.
    name: "Halloween: the check (orange-and-black palette, verdict art)",
    async setup(page) {
      await guess(page, "Ramen");
      await page.waitForSelector(".modal--receipt");
      await page.waitForSelector(".hw-verdict");
    },
  },
  // The Kids' Menu in costume. The pill and the title are crayon red
  // (--cherry), which the costume's palette swap reaches. The coach card was
  // dismissed by the uncostumed state above (same browser context), so this
  // measures the pill on its own.
  {
    name: "Halloween: Kids' Menu pill (fourth miss, in costume)",
    async setup(page) {
      await page.goto(`${BASE}/?special=${TARGET_SLUG}&occasion=halloween`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".hw-cloche__btn");
      await missFourTimes(page);
    },
  },
  {
    name: "Halloween: Kids' Menu card (a dish circled, in costume)",
    async setup(page) {
      await page.click(".guess-input .kids-pill");
      await page.waitForSelector(".kids-row");
      await page.click('.kids-row[data-row="live"] .kids-row__dish >> nth=0');
      await page.waitForSelector(".kids-mark--circle");
    },
  },
  {
    name: "Halloween: bar mid-round (night palette in costume, coaster)",
    async setup(page) {
      await page.goto(`${BASE}/?bar=1&handoff=1&nightcap=${TARGET_DRINK}&occasion=halloween`, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForSelector(BAR_INPUT);
      await pour(page, WRONG_POUR);
      await page.waitForSelector(".ticket--coaster");
      await page.waitForSelector(".hw-sign");
    },
  },
  {
    name: "Thanksgiving: board after a miss (palette, sign, garland, pies, cloche)",
    async setup(page) {
      await page.goto(`${BASE}/?special=${TARGET_SLUG}&occasion=thanksgiving`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".tg-cloche__btn");
      await guess(page, WRONG_GUESS);
      await page.waitForSelector(".attr-tile--revealed");
      await page.waitForSelector(".ticket");
    },
  },
  {
    // The wishbone pulled: the cloche's live region has spoken.
    name: "Thanksgiving: the wishbone pulled",
    async setup(page) {
      await page.click(".tg-cloche__btn");
      await page.waitForSelector(".tg-cloche__bone");
    },
  },
  {
    // The palette swap reaches the check: cranberry share button and frame,
    // butter-crust stock under the stats.
    name: "Thanksgiving: the check (harvest palette, verdict art)",
    async setup(page) {
      await guess(page, "Ramen");
      await page.waitForSelector(".modal--receipt");
      await page.waitForSelector(".tg-verdict");
    },
  },
  {
    name: "Thanksgiving: Kids' Menu pill (fourth miss, in costume)",
    async setup(page) {
      await page.goto(`${BASE}/?special=${TARGET_SLUG}&occasion=thanksgiving`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".tg-cloche__btn");
      await missFourTimes(page);
    },
  },
  {
    name: "Thanksgiving: bar mid-round (amber neon in costume, coaster)",
    async setup(page) {
      await page.goto(`${BASE}/?bar=1&handoff=1&nightcap=${TARGET_DRINK}&occasion=thanksgiving`, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForSelector(BAR_INPUT);
      await pour(page, WRONG_POUR);
      await page.waitForSelector(".ticket--coaster");
      await page.waitForSelector(".tg-sign");
    },
  },
  {
    name: "Christmas: board after a miss (palette, sign, chain, baubles, cloche)",
    async setup(page) {
      await page.goto(`${BASE}/?special=${TARGET_SLUG}&occasion=christmas`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".xm-cloche__btn");
      await guess(page, WRONG_GUESS);
      await page.waitForSelector(".attr-tile--revealed");
      await page.waitForSelector(".ticket");
    },
  },
  {
    // The gift unwrapped: the cloche's live region has spoken.
    name: "Christmas: the gift unwrapped",
    async setup(page) {
      await page.click(".xm-cloche__btn");
      await page.waitForSelector(".xm-cloche__prize");
    },
  },
  {
    // The palette swap reaches the check: holly-red share button and frame.
    name: "Christmas: the check (holly palette, verdict art)",
    async setup(page) {
      await guess(page, "Ramen");
      await page.waitForSelector(".modal--receipt");
      await page.waitForSelector(".xm-verdict");
    },
  },
  {
    name: "Christmas: Kids' Menu pill (fourth miss, in costume)",
    async setup(page) {
      await page.goto(`${BASE}/?special=${TARGET_SLUG}&occasion=christmas`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".xm-cloche__btn");
      await missFourTimes(page);
    },
  },
  {
    name: "Christmas: bar mid-round (green neon in costume, coaster)",
    async setup(page) {
      await page.goto(`${BASE}/?bar=1&handoff=1&nightcap=${TARGET_DRINK}&occasion=christmas`, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForSelector(BAR_INPUT);
      await pour(page, WRONG_POUR);
      await page.waitForSelector(".ticket--coaster");
      await page.waitForSelector(".xm-sign");
    },
  },
  {
    name: "Lunar New Year: board after a miss (palette, sign, lanterns, tangerines, cloche)",
    async setup(page) {
      await page.goto(`${BASE}/?special=${TARGET_SLUG}&occasion=lunar`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".lny-cloche__btn");
      await guess(page, WRONG_GUESS);
      await page.waitForSelector(".attr-tile--revealed");
      await page.waitForSelector(".ticket");
    },
  },
  {
    // The envelope opened: the cloche's live region has spoken.
    name: "Lunar New Year: the red envelope opened",
    async setup(page) {
      await page.click(".lny-cloche__btn");
      await page.waitForSelector(".lny-cloche__envelope");
    },
  },
  {
    // The palette swap reaches the check: lacquer-red share button and frame.
    name: "Lunar New Year: the check (red palette, verdict art)",
    async setup(page) {
      await guess(page, "Ramen");
      await page.waitForSelector(".modal--receipt");
      await page.waitForSelector(".lny-verdict");
    },
  },
  {
    name: "Lunar New Year: Kids' Menu pill (fourth miss, in costume)",
    async setup(page) {
      await page.goto(`${BASE}/?special=${TARGET_SLUG}&occasion=lunar`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".lny-cloche__btn");
      await missFourTimes(page);
    },
  },
  {
    name: "Lunar New Year: bar mid-round (gold neon in costume, coaster)",
    async setup(page) {
      await page.goto(`${BASE}/?bar=1&handoff=1&nightcap=${TARGET_DRINK}&occasion=lunar`, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForSelector(BAR_INPUT);
      await pour(page, WRONG_POUR);
      await page.waitForSelector(".ticket--coaster");
      await page.waitForSelector(".lny-sign");
    },
  },
  // Spanish (`?locale=es`), the first real second language. Longer words on
  // the same tiles, pills and tickets, so the states where the words are
  // tightest and the ones where the bar's palette meets them. A draft is
  // reachable by link, which is how it is scanned before review.
  {
    name: "Spanish: board, first guess (tiles, chips, clue ticket)",
    async setup(page) {
      await page.goto(`${BASE}/?special=${TARGET_SLUG}&locale=es`, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => document.documentElement.lang === "es");
      await guess(page, WRONG_GUESS);
      await page.waitForSelector(".attr-tile--revealed");
      await page.waitForSelector(".ticket");
    },
  },
  {
    name: "Spanish: the language list open",
    async setup(page) {
      await page.click(".lang-picker__btn");
      await page.waitForSelector('.lang-picker__list [role="option"]');
    },
  },
  {
    name: "Spanish: the check (game over)",
    async setup(page) {
      await page.keyboard.press("Escape");
      await guess(page, "Ramen");
      await page.waitForSelector(".modal--receipt");
    },
  },
  {
    name: "Spanish: Kids' Menu card (a dish circled)",
    async setup(page) {
      await page.goto(`${BASE}/?special=${TARGET_SLUG}&locale=es`, { waitUntil: "domcontentloaded" });
      await missFourTimes(page);
      await page.click(".guess-input .kids-pill");
      await page.waitForSelector(".kids-row");
      await page.click('.kids-row[data-row="live"] .kids-row__dish >> nth=0');
      await page.waitForSelector(".kids-mark--circle");
    },
  },
  {
    name: "Spanish: bar mid-round (night palette, tiles, coaster)",
    async setup(page) {
      await page.goto(`${BASE}/?bar=1&handoff=1&nightcap=${TARGET_DRINK}&locale=es`, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForSelector(BAR_INPUT);
      await pour(page, WRONG_POUR);
      await page.waitForSelector(".attr-tile--revealed");
      await page.waitForSelector(".ticket--coaster");
    },
  },
  {
    name: "Spanish: the tab (night game over)",
    async setup(page) {
      await pour(page, "Negroni");
      await page.waitForSelector(".modal--receipt");
    },
  },
];

/**
 * Close every open modal, in order, until none is left.
 *
 * The game queues them deliberately (any unseen notices, then an auto-opened
 * check), so "close the dialog" is not a single action. Bounded
 * rather than a while(true): if a modal ever fails to close, a hung scan is a
 * worse failure than a loud one.
 */
async function closeAllModals(page) {
  for (let i = 0; i < 6; i++) {
    const open = await page.locator('[role="dialog"]').count();
    if (open === 0) return;
    await page.click(".modal__close");
    await page.waitForTimeout(400); // the exit animation, plus the next one's entrance
  }
  throw new Error("modals kept reopening — something is queueing them without end");
}

/** Type a dish name, take the first autocomplete option, submit. */
async function guess(page, name) {
  await page.fill(INPUT, name);
  await page.waitForSelector(".guess-input__option");
  await page.click(".guess-input__option >> nth=0");
}

/** Four misses against the pinned ramen, each row filled in, then the Kids' Menu pill. */
async function missFourTimes(page) {
  for (const [i, name] of KIDS_MISSES.entries()) {
    await guess(page, name);
    await page.waitForSelector(`.guess-row:nth-child(${i + 1}) .attr-tile--revealed`);
  }
  await page.waitForSelector(".guess-input .kids-pill");
}

/** The same at the bar. Different pool, same input. */
async function pour(page, name) {
  await page.fill(BAR_INPUT, name);
  await page.waitForSelector(".guess-input__option");
  await page.click(".guess-input__option >> nth=0");
}

function describe(violation) {
  const where = violation.nodes
    .slice(0, 4)
    .map((n) => `      ${n.target.join(" ")}\n        ${n.failureSummary?.split("\n").join("\n        ")}`)
    .join("\n");
  const more = violation.nodes.length > 4 ? `\n      …and ${violation.nodes.length - 4} more\n` : "";
  return `  [${violation.impact}] ${violation.id} — ${violation.help}\n    ${violation.helpUrl}\n${where}${more}`;
}

async function main() {
  const browser = await chromium.launch();
  // The game's main surface is a phone, and the narrow layout is where the
  // toolbar wraps and the tiles are tightest — so that's what gets measured.
  // An explicit context (rather than browser.newPage) is what axe needs to
  // inject itself into frames.
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();

  const failures = [];
  let advisory = 0;

  try {
    for (const scan of SCANS) {
      await scan.setup(page);
      // Anything still moving after that is a JS-driven delay (the check waits
      // a beat before it prints), not a CSS animation.
      await page.waitForTimeout(150);
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();

      const fatal = violations.filter((v) => FATAL.has(v.impact));
      const rest = violations.filter((v) => !FATAL.has(v.impact));
      advisory += rest.length;

      const mark = fatal.length === 0 ? "ok  " : "FAIL";
      console.log(`${mark} ${scan.name}${fatal.length ? ` — ${fatal.length} serious/critical` : ""}`);
      for (const v of fatal) {
        console.log(describe(v));
        failures.push(`${scan.name}: ${v.id}`);
      }
      // Printed, never fatal. A check that fails on everything gets muted, and
      // a muted check is worth less than no check.
      for (const v of rest) console.log(`  (advisory, ${v.impact}) ${v.id} — ${v.help}`);
    }
  } finally {
    await browser.close();
  }

  console.log("");
  if (failures.length > 0) {
    console.log(`${failures.length} serious/critical violation(s):`);
    for (const f of failures) console.log(`  - ${f}`);
    process.exitCode = 1;
    return;
  }
  console.log(`No serious or critical violations across ${SCANS.length} states.`);
  if (advisory > 0) console.log(`${advisory} advisory finding(s) above — worth a look, not a failure.`);
}

await main();
