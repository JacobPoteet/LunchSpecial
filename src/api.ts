// Thin fetch wrappers around the public game API.

import type { OccasionBooking, OccasionSighting } from "../shared/occasions";
import type {
  Announcement,
  AnnouncementSeenInput,
  DailyInfo,
  DailyTally,
  DishPoolEntry,
  DishRequestInput,
  DishRequestResponse,
  DrinkGuessFeedback,
  DrinkPoolEntry,
  GuessFeedback,
  KidsMenuInfo,
  NightcapInfo,
  NightcapReveal,
  PastRound,
  RevealInfo,
  RoundKind,
  Surface,
} from "../shared/types";
import { gameToday } from "../shared/time";
import { errorCopy, isPlayerErrorCode, type PlayerErrorCode } from "../shared/errors";
import type { Messages } from "../shared/i18n/messages";
import { currentClient } from "./discord/bootstrap";
import { reportFault } from "./faults";
import { playerIdSource } from "./game/storage";
import { speakingLocale } from "./i18n/store";

/**
 * A request that failed in a way a player may see. `message` is the Worker's
 * English (for logs and the console); `code` is what the screen says, in the
 * player's language, through {@link errorText}. Null when the Worker answered
 * an error without one (an admin-shaped route), which prints as the English.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: PlayerErrorCode | null,
    readonly status?: number,
  ) {
    super(message);
  }
}

/** A failure as the player reads it (shared/errors.ts, `errorCopy`). */
export function errorText(error: unknown, t: Messages): string {
  return error instanceof Error ? errorCopy(error, t) : String(error);
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    // A rejected fetch never reaches the server: offline, DNS, or a content
    // blocker cancelling the request in-browser. The raw TypeError reads as
    // "Failed to fetch", which tells a player nothing — name the likely causes
    // instead, the same way the admin client does.
    throw new ApiError("Couldn't reach the kitchen — check your connection or any ad/content blocker.", "offline");
  }
  const body = (await res.json().catch(() => null)) as (T & { error?: string; code?: unknown }) | null;
  if (!res.ok || body === null) {
    if (body?.error) throw new ApiError(body.error, isPlayerErrorCode(body.code) ? body.code : null, res.status);
    // The Worker reports its own 500s, which come with words. One without them
    // died before it could.
    if (res.status >= 500) reportFault("reply", new Error(`${path.split("?")[0]} answered ${res.status} with no JSON`));
    throw new ApiError(`Request failed (${res.status})`, "failed", res.status);
  }
  return body;
}

function withParams(path: string, params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const qs = search.toString();
  return qs ? `${path}?${qs}` : path;
}

export function fetchDishes(): Promise<DishPoolEntry[]> {
  return request("/api/dishes");
}

export function fetchDaily(date: string, preview?: string, random?: string, special?: string): Promise<DailyInfo> {
  return request(withParams("/api/daily", { date, preview, random, special }));
}

export function postGuess(body: {
  date: string;
  dishId: number;
  guessNumber: number;
  preview?: string;
  random?: string;
  /** Playtest only: the slug of the dish this round was pinned to. */
  special?: string;
  /**
   * The round's analytics id, on tracked rounds only. The Worker records the
   * guess against it (migrations/0053); absent, nothing is recorded.
   */
  roundId?: string;
  /** The anonymous device id, sent beside `roundId` so a device wipe reaches the guess. */
  playerId?: string;
  /** Ordered off the Kids' Menu card rather than the order bar (migrations/0062). */
  fromKidsMenu?: boolean;
}): Promise<GuessFeedback> {
  return request("/api/guess", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** What a Kids' Menu request carries: the round's target and its board. */
export interface KidsMenuBoard {
  date: string;
  preview?: string;
  random?: string;
  special?: string;
  /** The dish ids on the board; the Worker works the facts out from these. */
  guessed: number[];
  /** Tracked rounds only, as on /api/guess. */
  roundId?: string;
  playerId?: string;
}

export function fetchKidsMenu(body: KidsMenuBoard): Promise<KidsMenuInfo> {
  return request("/api/kids-menu", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function fetchReveal(date: string, preview?: string, random?: string, special?: string): Promise<RevealInfo> {
  return request(withParams("/api/reveal", { date, preview, random, special }));
}

/** How the room did on one day's Special. Aggregate-only; see shared/tally.ts. */
export function fetchTally(date: string): Promise<DailyTally> {
  return request(withParams("/api/stats/tally", { date }));
}

// ---- After Dark ----
//
// A separate pool endpoint, not a filter on /api/dishes. You cannot order a
// hamburger at the bar and the autocomplete must not offer you one.

export function fetchDrinks(): Promise<DrinkPoolEntry[]> {
  return request("/api/night/drinks");
}

export function fetchNightcap(night: string, preview?: string, pinned?: string): Promise<NightcapInfo> {
  return request(withParams("/api/night/info", { night, preview, nightcap: pinned }));
}

export function postDrinkGuess(body: {
  night: string;
  drinkId: number;
  guessNumber: number;
  preview?: string;
  /** Playtest only: the slug this round was pinned to. */
  nightcap?: string;
  /** As on postGuess: tracked rounds only. */
  roundId?: string;
  playerId?: string;
}): Promise<DrinkGuessFeedback> {
  return request("/api/night/guess", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function fetchNightcapReveal(
  night: string,
  preview?: string,
  pinned?: string,
): Promise<NightcapReveal> {
  return request(withParams("/api/night/reveal", { night, preview, nightcap: pinned }));
}

/**
 * The days this device finished a daily Special on, as the server recorded
 * them. Read once, to fill in the Leftovers calendar for the days played before
 * a finished Special was kept on the device (#216).
 */
export function fetchPastRounds(playerId: string): Promise<PastRound[]> {
  return request("/api/rounds/past", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId }),
  });
}

/** Submit a player's dish suggestion for the menu (lands in the admin inbox). */
export function submitDishRequest(body: DishRequestInput): Promise<DishRequestResponse> {
  return request("/api/requests", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, locale: speakingLocale() }),
  });
}

/**
 * Notices the diner has posted for this player. `returning` is this device's own
 * answer to "have I ever finished a game here" — the server uses it to withhold
 * returning-only notices from first-timers. `playerId` is how a note the diner
 * aimed at this one device finds it.
 */
export function fetchAnnouncements(returning: boolean, playerId: string): Promise<Announcement[]> {
  return request(withParams("/api/announcements", { returning: returning ? "1" : undefined, player: playerId }));
}

/**
 * The occasion bookings (shared/occasions.ts folds them). Usually an empty list:
 * the code's own windows cover every season nobody has re-booked.
 */
export function fetchOccasions(): Promise<OccasionBooking[]> {
  return request("/api/occasions");
}

/**
 * A costume reached this device (the admin's Events page counts these).
 * "seen", never "view": see the conventions test. Fire-and-forget.
 */
export function markOccasionSeen(body: OccasionSighting): void {
  beacon("/api/occasions/seen", body);
}

/**
 * Record that a notice reached this device. Fire-and-forget (`beacon` below) for
 * the same reason the round beacons are: a player reading a note from the
 * kitchen should never wait on, or be shown, a failed write. Deduped
 * server-side per device, so calling it twice costs nothing.
 */
export function markAnnouncementSeen(body: AnnouncementSeenInput): void {
  beacon("/api/announcements/seen", body);
}

/**
 * The current puzzle date as YYYY-MM-DD. Rolls over at midnight ET for every
 * player, regardless of their own timezone (GitHub #33), so everyone plays the
 * same Special at the same wall-clock moment.
 */
export function localToday(): string {
  return gameToday();
}

// ---- Anonymous analytics beacons (fire-and-forget; never block gameplay) ----
//
// These POST to "/api/rounds/*", deliberately not "/api/analytics/*": ad
// blockers block the latter by pattern, and because a beacon is fire-and-forget
// a blocked one looks exactly like a delivered one — those players just never
// showed up in the numbers. Keep the paths boring. (See worker/index.ts.)

/** Opaque per-round id linking start → completion → share. */
export function newAnalyticsId(): string {
  return crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function beacon(path: string, body: unknown): void {
  try {
    void fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // analytics must never break the game
  }
}

/**
 * The device opened a real, playable round — the top of the funnel.
 *
 * Fired on the board being ready rather than on the first guess, because "games
 * started" means the first guess and everyone who loads and never plays was
 * otherwise invisible. Deliberately carries no date: a visit belongs to the ET
 * day it happened on, which the server stamps.
 *
 * `source` is the arrival's `utm_source` (migrations/0024) and is the one field
 * on any beacon that the client can't be trusted on — it starts in the URL — so
 * the Worker re-validates it and stores `direct` for anything absent or
 * malformed. Sent in the body rather than on the path: `?utm_source=` in a
 * request URL is a shape content blockers strip, and a stripped param here would
 * quietly re-label paid traffic as organic.
 */
export function beaconSeated(b: { playerId: string; surface: Surface; source?: string }): void {
  beacon("/api/rounds/seated", b);
}

export function beaconStart(b: {
  roundId: string;
  puzzleNumber: number;
  date: string;
  kind: RoundKind;
  surface: Surface;
  playerId: string;
  // A random (Chef's Choice) round's dish is picked from this seed; the server
  // resolves it so the admin feed can name the dish (it's never in the schedule).
  seed?: string;
  /**
   * The device's UTC offset in minutes, east-positive. Nightcaps only, and the
   * only beacon field that is a fact about the player's clock rather than about
   * the game — the bar's window is local, so without it the hour profile is
   * noise. Re-validated server-side; see migrations/0041.
   */
  tzOffset?: number;
}): void {
  // Stamped here rather than at the two call sites: which Discord client this
  // is, and which store the device id came out of (#251). Both closed sets,
  // re-checked by the Worker; neither says anything about who is playing.
  // And the language on screen, which the Worker keeps only if it's a shipped one.
  beacon("/api/rounds/start", {
    ...b,
    client: currentClient(),
    deviceFrom: playerIdSource(),
    locale: speakingLocale(),
  });
}

export function beaconComplete(b: {
  roundId: string;
  puzzleNumber: number;
  date: string;
  kind: RoundKind;
  surface: Surface;
  guesses: number;
  solved: boolean;
  seed?: string;
  /** See beaconStart. */
  tzOffset?: number;
}): void {
  beacon("/api/rounds/complete", b);
}

export function beaconShare(b: {
  roundId: string;
  puzzleNumber: number;
  date: string;
  kind: RoundKind;
  surface: Surface;
}): void {
  beacon("/api/rounds/share", b);
}

/**
 * The player reached for the mute button.
 *
 * The one beacon on this list that isn't about the game. It exists because it's
 * a fun thing to know and costs a single upsert — explicitly *not* a
 * measurement of anyone's audio experience, which is unknowable from here: a
 * player on a muted phone, a player with the tab volume down and a player who
 * never noticed there was sound are all indistinguishable from a device that
 * simply never toggled. It answers "does anyone touch this button", and the
 * repeat count answers "do they keep reaching for it". Nothing on the dashboard
 * quotes a rate off it.
 *
 * Only fired for a device that already has a player id — a mute click must not
 * be the thing that mints one, the same rule the admin feed's `peekPlayerId`
 * follows.
 */
export function beaconSound(b: {
  playerId: string;
  surface: Surface;
  muted: boolean;
  toggles: number;
}): void {
  beacon("/api/rounds/sound", b);
}
