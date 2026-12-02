// Occasions: the days the diner dresses up — PURE.
//
// An occasion is a costume the game wears for a stretch of the calendar
// (Halloween is the first). Every costume is handcrafted in
// src/occasions/<id>/. The admin's Events page books it, exactly the way a
// notice is booked on Announcements: one row per run (`occasion_bookings`),
// dates both ends inclusive, a Live switch that outranks the dates. No booking,
// no costume. The code only SUGGESTS dates (`OCCASIONS[id].suggested`) to
// prefill the form and to flag a season nobody has booked yet.
//
// Bookings may not overlap while live (`findOverlap`): one costume at a time,
// and one row per run, so every event on the Events page is exactly one run.
//
// The day is the round's own day, fixed at entry: the puzzle date for lunch
// (so a Leftover from Oct 31 replays in costume) and the night key for the bar.
// Nothing here reads a clock.
//
// Nothing here reaches a URL either. "event" is on the ad blockers' list (see
// shared/conventions.test.ts), which is why the concept is called an occasion.

import { rate, separated } from "./sample";
import type { Surface } from "./types";

/** Every occasion the code knows how to dress for. A closed set, like ROUND_KINDS. */
export const OCCASION_IDS = ["halloween", "thanksgiving", "christmas", "lunar"] as const;
export type OccasionId = (typeof OCCASION_IDS)[number];

export interface OccasionMeta {
  id: OccasionId;
  /** What the back office calls it. */
  name: string;
  /** What the diner calls it, in its own voice: the marquee and the share line. */
  billing: string;
  /**
   * The dates it usually runs, MM-DD, both ends inclusive. Only a suggestion:
   * it prefills the booking form and flags an unbooked season. Nothing runs
   * off it. `byYear` overrides it for a holiday that moves (Lunar New Year).
   */
  suggested: { from: string; to: string; byYear?: Record<number, { from: string; to: string }> };
  /**
   * The cloche's secret: the moment a device sends when it finds it, and what
   * the Events page calls the devices that did.
   */
  secret: { moment: Exclude<OccasionMoment, "seen">; label: string };
}

/** The twelve animals of the zodiac, in order from the Rat. */
export const ZODIAC = ["rat", "ox", "tiger", "rabbit", "dragon", "snake", "horse", "goat", "monkey", "rooster", "dog", "pig"] as const;
export type ZodiacAnimal = (typeof ZODIAC)[number];

/**
 * Lunar New Year's Day, by year (Hong Kong Observatory calendars; China,
 * Korea and Vietnam share it in these years). The animal follows from the
 * year: 2027 is the Goat, and the cycle repeats every 12 (2020 was the Rat).
 * Vietnam's Tết names the Ox a buffalo and the Rabbit a cat; the costume uses
 * the shared names. Add a row when the table runs short; a test says when.
 */
export const LUNAR_NEW_YEAR: Record<number, string> = {
  2026: "02-17",
  2027: "02-06",
  2028: "01-26",
  2029: "02-13",
  2030: "02-03",
  2031: "01-23",
  2032: "02-11",
  2033: "01-31",
  2034: "02-19",
  2035: "02-08",
  2036: "01-28",
};

export function zodiacOf(year: number): ZodiacAnimal {
  return ZODIAC[(((year - 2020) % 12) + 12) % 12];
}

/** The eve through the third day, as MM-DD, for every year in the table. */
function lunarRuns(): Record<number, { from: string; to: string }> {
  const out: Record<number, { from: string; to: string }> = {};
  for (const [year, md] of Object.entries(LUNAR_NEW_YEAR)) {
    const day = `${year}-${md}`;
    out[Number(year)] = { from: shiftDay(day, -1).slice(5), to: shiftDay(day, 2).slice(5) };
  }
  return out;
}

/**
 * The animal of the new year nearest `day`: on the eve and the days around it,
 * the year being welcomed. Null off the end of the table.
 */
export function lunarAnimalNear(day: string): ZodiacAnimal | null {
  let best: { year: number; gap: number } | null = null;
  for (const [year, md] of Object.entries(LUNAR_NEW_YEAR)) {
    const gap = Math.abs(Date.parse(`${year}-${md}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`));
    if (!best || gap < best.gap) best = { year: Number(year), gap };
  }
  // A day more than half a year from every row is past the table's reach.
  return best && best.gap <= 183 * 86_400_000 ? zodiacOf(best.year) : null;
}

// The player's words for an occasion (its share line, the costume's copy) live
// in the catalog under `t.occasions[id]`; these are the back office's.

export const OCCASIONS: Record<OccasionId, OccasionMeta> = {
  halloween: {
    id: "halloween",
    name: "Halloween",
    billing: "Graveyard shift",
    suggested: { from: "10-24", to: "10-31" },
    secret: { moment: "knock", label: "Found the ghost" },
  },
  thanksgiving: {
    id: "thanksgiving",
    name: "Thanksgiving",
    billing: "Turkey Day",
    // Thanksgiving is the fourth Thursday, so it lands between Nov 22 and 28.
    // This window holds every one of them and the leftovers weekend after
    // (a Nov 28 Thanksgiving's Sunday is Dec 1).
    suggested: { from: "11-20", to: "12-01" },
    secret: { moment: "wish", label: "Pulled the wishbone" },
  },
  lunar: {
    id: "lunar",
    name: "Lunar New Year",
    billing: "Red envelopes",
    // The date moves with the moon, so each year's run comes from
    // LUNAR_NEW_YEAR: the eve and the first three days. The fixed pair only
    // covers a year past the table, and holds every eve-to-third-day the
    // holiday can have (New Year's Day falls Jan 21 to Feb 20).
    suggested: { from: "01-20", to: "02-22", byYear: lunarRuns() },
    secret: { moment: "envelope", label: "Opened the envelope" },
  },
  christmas: {
    id: "christmas",
    name: "Christmas",
    billing: "Christmas party",
    // A short run on purpose: the staff party takes the last days before the
    // holiday, Christmas Day itself, and the day after to clear up.
    suggested: { from: "12-22", to: "12-26" },
    secret: { moment: "gift", label: "Unwrapped the gift" },
  },
};

export function isOccasionId(value: unknown): value is OccasionId {
  return typeof value === "string" && (OCCASION_IDS as readonly string[]).includes(value);
}

/** A row of `occasion_bookings`, as the fold needs it. */
export interface OccasionBooking {
  occasionId: OccasionId;
  /** First day, YYYY-MM-DD, inclusive. */
  startDate: string;
  /** Last day, YYYY-MM-DD, inclusive. */
  endDate: string;
  /** Live. Off outranks the dates: a pulled booking covers its days with nothing. */
  isActive: boolean;
}

/** Where a booking sits relative to today, in the Announcements page's terms. */
export type OccasionStatus = "active" | "upcoming" | "past" | "retired";

export function occasionStatus(b: OccasionBooking, today: string): OccasionStatus {
  if (!b.isActive) return "retired";
  if (today < b.startDate) return "upcoming";
  if (today > b.endDate) return "past";
  return "active";
}

/** A stretch of consecutive days, both ends inclusive. */
export interface Span {
  start: string;
  end: string;
}

const overlaps = (a: Span, b: Span) => a.start <= b.end && b.start <= a.end;

/** The suggested dates as they fall in `year`. A wrap past Dec 31 ends the year after. */
export function suggestedDates(id: OccasionId, year: number): Span {
  const { from, to } = OCCASIONS[id].suggested.byYear?.[year] ?? OCCASIONS[id].suggested;
  return { start: `${year}-${from}`, end: `${from <= to ? year : year + 1}-${to}` };
}

/**
 * The next suggested season that hasn't ended by `today`: this year's, or
 * next year's once this one is over.
 */
export function nextSuggested(id: OccasionId, today: string): Span {
  const year = Number(today.slice(0, 4));
  const now = suggestedDates(id, year);
  return today > now.end ? suggestedDates(id, year + 1) : now;
}

/** Which occasion, if any, the diner wears on `day`: the live booking that covers it. */
export function occasionOn(day: string, bookings: readonly OccasionBooking[]): OccasionId | null {
  return bookings.find((b) => b.isActive && b.startDate <= day && day <= b.endDate)?.occasionId ?? null;
}

/**
 * The live booking a new or edited one would collide with, if any. Only live
 * bookings collide: a pulled one keeps its numbers and covers nothing.
 */
export function findOverlap<T extends OccasionBooking & { id: number }>(
  input: OccasionBooking,
  others: readonly T[],
  selfId: number | null = null,
): T | null {
  if (!input.isActive) return null;
  return (
    others.find(
      (o) => o.id !== selfId && o.isActive && overlaps({ start: o.startDate, end: o.endDate }, { start: input.startDate, end: input.endDate }),
    ) ?? null
  );
}

/** One unbroken run of an occasion, as the dashboard draws and counts it. */
export interface OccasionRun extends Span {
  occasionId: OccasionId;
}

/**
 * Every run of consecutive costumed days between `from` and `to` (inclusive),
 * oldest first. A run is clipped to the range, so a window still in progress
 * ends at `to`.
 */
export function occasionRuns(from: string, to: string, bookings: readonly OccasionBooking[]): OccasionRun[] {
  const runs: OccasionRun[] = [];
  for (let day = from; day <= to; day = nextDay(day)) {
    const id = occasionOn(day, bookings);
    const last = runs.at(-1);
    if (id && last && last.occasionId === id && last.end === prevDay(day)) last.end = day;
    else if (id) runs.push({ occasionId: id, start: day, end: day });
  }
  return runs;
}

function shiftDay(day: string, by: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);
}
const nextDay = (day: string) => shiftDay(day, 1);
const prevDay = (day: string) => shiftDay(day, -1);

/**
 * The comparison window for a run: the same number of days, ending the day
 * before it starts, moved back to whole weeks so every weekday appears as
 * often in both. A Saturday Halloween compared against a run of Tuesdays would
 * be measuring the weekend.
 */
export function baselineFor(run: Span): Span {
  const length = Math.round((Date.parse(`${run.end}T00:00:00Z`) - Date.parse(`${run.start}T00:00:00Z`)) / 86_400_000) + 1;
  const weeks = Math.ceil(length / 7);
  const start = shiftDay(run.start, -7 * weeks);
  return { start, end: shiftDay(start, length - 1) };
}

/** Checks the admin form makes before a booking is written. */
export function parseBookingInput(raw: unknown): { input: OccasionBooking } | { error: string } {
  const b = (raw ?? {}) as Record<string, unknown>;
  if (!isOccasionId(b.occasionId)) return { error: "Unknown occasion" };
  const startDate = typeof b.startDate === "string" ? b.startDate.trim() : "";
  const endDate = typeof b.endDate === "string" ? b.endDate.trim() : "";
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  if (!DATE.test(startDate) || Number.isNaN(Date.parse(startDate))) return { error: "Start date must be YYYY-MM-DD" };
  if (!DATE.test(endDate) || Number.isNaN(Date.parse(endDate))) return { error: "End date must be YYYY-MM-DD" };
  if (endDate < startDate) return { error: "The end date can't be before the start date" };
  // A costume is a few days to a few weeks. Anything longer is a typo in the year.
  if (Date.parse(endDate) - Date.parse(startDate) > 62 * 86_400_000) return { error: "An occasion runs 63 days at most" };
  // Absent means on, like a notice: a booking you just made is one you meant.
  const isActive = b.isActive === undefined ? true : b.isActive === true;
  return { input: { occasionId: b.occasionId, startDate, endDate, isActive } };
}

// ---- What the back office reads ----

/** One room's rounds over a stretch of days. Counts only; the panel makes the rates. */
export interface OccasionTally {
  /** Rounds begun with a play date in the span. */
  started: number;
  completed: number;
  shared: number;
}

// ---- Reach: who saw a costume (occasion_views, migrations/0055) ----

/** Where the costume was on screen. */
export const OCCASION_ROOMS = ["diner", "bar"] as const;
export type OccasionRoom = (typeof OCCASION_ROOMS)[number];

/**
 * What a device did with it. `seen` is the costume on screen; the rest are
 * each costume's cloche secret (`OCCASIONS[id].secret`): `knock` is
 * Halloween's ghost (three knocks), `wish` is Thanksgiving's wishbone,
 * `gift` is the present under Christmas's, `envelope` is Lunar New Year's red
 * envelope. A new moment is a code change here.
 */
export const OCCASION_MOMENTS = ["seen", "knock", "wish", "gift", "envelope"] as const;
export type OccasionMoment = (typeof OCCASION_MOMENTS)[number];

/** What POST /api/occasions/seen carries. */
export interface OccasionSighting {
  occasionId: OccasionId;
  playerId: string;
  /** The round's own day that put the costume on: puzzle date or night key. */
  playDay: string;
  room: OccasionRoom;
  moment: OccasionMoment;
  surface: Surface;
}

/** One deduped row of occasion_views, as the reach fold reads it. */
export interface SightingRow {
  player_id: string;
  seen_day: string;
  play_day: string;
  room: string;
  moment: string;
  surface: string;
}

/**
 * How far a run's costume reached. Every count is distinct devices; nothing
 * here is a rate, so the panel makes the rates and carries their intervals.
 */
export interface OccasionReach {
  /**
   * The first day this run was measured from, or null when sightings began
   * after it ended. Null means unmeasured, never zero (the run predates the
   * ledger).
   */
  measuredFrom: string | null;
  /** Devices that saw the costume on a day of the run. */
  devices: number;
  byRoom: Record<OccasionRoom, number>;
  bySurface: Record<Surface, number>;
  /** Every day of the run up to today, in order, zero-filled. */
  daily: { date: string; devices: number }[];
  /** Devices that saw it on two or more days of the run. */
  returned: number;
  /** Devices that found the cloche's secret (the ghost, the wishbone, the gift). */
  found: number;
  /**
   * Devices that saw this run's costume AFTER it ended: a Leftover from one of
   * its days, replayed in costume. Attributed by play_day, counted by device.
   */
  after: number;
}

/**
 * Fold a run's sighting rows into its reach. `rows` are every row whose
 * play_day falls in the run; this decides which of them count where.
 * `trackingStart` is the first seen_day in the whole ledger.
 */
export function foldReach(run: Span, today: string, rows: readonly SightingRow[], trackingStart: string | null): OccasionReach {
  const last = run.end < today ? run.end : today;
  const measuredFrom = trackingStart === null || trackingStart > run.end ? null : trackingStart > run.start ? trackingStart : run.start;
  const during = rows.filter((r) => r.moment === "seen" && r.seen_day >= run.start && r.seen_day <= run.end);
  const distinct = (list: readonly SightingRow[]) => new Set(list.map((r) => r.player_id)).size;

  const daysPerDevice = new Map<string, Set<string>>();
  for (const r of during) {
    const days = daysPerDevice.get(r.player_id) ?? new Set<string>();
    days.add(r.seen_day);
    daysPerDevice.set(r.player_id, days);
  }

  const daily: { date: string; devices: number }[] = [];
  for (let d = run.start; d <= last; d = shiftDay(d, 1)) {
    daily.push({ date: d, devices: distinct(during.filter((r) => r.seen_day === d)) });
  }

  return {
    measuredFrom,
    devices: distinct(during),
    byRoom: {
      diner: distinct(during.filter((r) => r.room === "diner")),
      bar: distinct(during.filter((r) => r.room === "bar")),
    },
    bySurface: {
      web: distinct(during.filter((r) => r.surface === "web")),
      discord: distinct(during.filter((r) => r.surface === "discord")),
    },
    daily,
    returned: [...daysPerDevice.values()].filter((days) => days.size >= 2).length,
    found: distinct(rows.filter((r) => r.moment !== "seen")),
    after: distinct(rows.filter((r) => r.moment === "seen" && r.seen_day > run.end)),
  };
}

/** What a run did, against the same weekdays just before it. */
export interface OccasionImpact {
  /** Same length, same weekdays, just before the run. See {@link baselineFor}. */
  baseline: Span;
  /** The run reaches today or later: its numbers are still coming in. */
  pending: boolean;
  /**
   * A Special and a Nightcap are counted apart, never pooled: their finish and
   * share rates are different games' rates.
   */
  lunch: { run: OccasionTally; baseline: OccasionTally };
  night: { run: OccasionTally; baseline: OccasionTally };
  /** Devices whose first-ever round started on a day of the run, and of the baseline. */
  firstTimers: { run: number; baseline: number };
}

/** One booking on the Events page, with its numbers once it has started. */
export interface AdminOccasion extends OccasionBooking {
  id: number;
  status: OccasionStatus;
  /** Null until its first day. */
  reach: OccasionReach | null;
  impact: OccasionImpact | null;
}

/** GET /api/admin/occasions. */
export interface AdminOccasions {
  today: string;
  occasions: OccasionMeta[];
  /** Every booking, latest start first. */
  events: AdminOccasion[];
}

/**
 * The one sentence a costumed run supports: did people share more?
 *
 * Share rate is shared / finished, pooled over the whole run and over its
 * baseline (never averaged across days), and only called a difference when the
 * two 95% intervals don't overlap (shared/sample.ts). It is the honest metric
 * for a decoration: a costume can't make the Special easier, but it can make a
 * result worth posting. A run still in progress says so instead of a verdict.
 */
export function shareVerdict(during: OccasionTally, before: OccasionTally, pending: boolean): string {
  if (pending) return "Still running. Read it once the costume comes off.";
  const a = rate(during.shared, during.completed);
  const b = rate(before.shared, before.completed);
  if (!a || !b) return "Not enough finished rounds on one side to compare.";
  if (separated(a, b)) {
    return `Shares ran ${a.pct > b.pct ? "higher" : "lower"} in costume: ${a.pct}% of finished rounds against ${b.pct}% on the same weekdays before.`;
  }
  return `No clear difference in sharing: ${a.pct}% of finished rounds in costume against ${b.pct}% before.`;
}
