// Every dashboard payload: the day's service, growth, players, countries,
// sources, the dish report, the funnel, the rhythm, the activity feed, the
// public stats, and the menu mix. Folded in the worker module beside each.

import type { Course, Temperature, Protein, Region, RoundKind, StartedByKind, Surface } from "./game";
import type { NightEntry } from "./night";
import type { AnnouncementAudience } from "./announcements";

/** One day of the board: the date and whatever is booked on it (null = fallback pick). */
export interface DashboardSpecial {
  date: string;
  dishId: number | null;
  dishName: string | null;
}

/** A running notice, trimmed to what the Overview tab needs to say it's live. */
export interface DashboardAnnouncement {
  id: number;
  header: string;
  audience: AnnouncementAudience;
  /** Last ET day it shows (inclusive). */
  endDate: string;
}

export interface AdminDashboard {
  today: DashboardSpecial;
  /**
   * Tonight's pour, beside today's Special.
   *
   * `night` is an ET day here, not a local night key. The admin is one person in
   * one timezone asking "what is on tonight", and answering it in ET is the
   * honest approximation — a player in Auckland is already on the next night,
   * which the After Dark tab says out loud rather than pretending otherwise.
   */
  tonight: NightEntry;
  /** Tomorrow's booking — a null dishName means players would get the fallback pick. */
  tomorrow: DashboardSpecial;
  scheduledAhead: number;
  firstGap: string | null;
  /** Notices players are seeing right now, in the order the game queues them. */
  liveAnnouncements: DashboardAnnouncement[];
  /** Switched-on notices whose window hasn't opened yet. */
  upcomingAnnouncements: number;
  warnings: { kind: "missing-clues" | "few-ingredients"; dishId: number; dishName: string; detail: string }[];
}

export interface AnalyticsDay {
  /** ET calendar day the rounds were started on (YYYY-MM-DD). */
  date: string;
  started: number;
  /** `started` split by kind (daily + leftover + random === started). */
  startedByKind: StartedByKind;
  completed: number;
  solved: number;
  shared: number;
  /**
   * Distinct players whose first-ever play landed on this ET day, or **null when
   * the day predates player tracking** (see AnalyticsSummary.playerTrackingStart).
   * Null is "not measured", which is not the same claim as 0 — render it as a gap.
   */
  newPlayers: number | null;
  /** Distinct players active this ET day who had first played earlier; null as above. */
  returningPlayers: number | null;
}

/**
 * One ET day on the all-time growth series: the running total of games played
 * through the end of that day, every kind counted together, plus what that day
 * itself added.
 *
 * `cumulative` is the series that's plotted — it only ever goes up, so its
 * *shape* is the reading: steepening means the game is gaining, flattening means
 * it's stalling. `started` rides along because a point on a curve that only
 * rises can't tell you whether today was busy or dead.
 *
 * Unlike {@link AnalyticsDay}, days with no rounds are **present**. The beacon
 * has existed for every day this series covers, so a quiet day is a measured
 * flat step, not a gap — and dropping it would close up a dead week and let the
 * curve claim a steepness it never had.
 */
export interface GrowthDay {
  date: string;
  /** Games played on this ET day alone. */
  started: number;
  /** Games played from the first recorded round through the end of this day. */
  cumulative: number;
}

/**
 * The straight least-squares line through the **cumulative** curve — the
 * constant-pace reference the curve is read against (GitHub #90).
 *
 * A cumulative series always rises, so "is it going up" isn't the question;
 * whether it is *bending* is. Against a straight line at the average pace, a
 * curve pulling above it at the right is a game gaining, one sagging below is a
 * game stalling. That comparison is what `recentPerDay` states in numbers.
 *
 * `first`/`last` are *fitted* totals at the ends of the window, not real ones —
 * `first` in particular is routinely **negative** (a run that starts slow and
 * accelerates has its best-fit line crossing zero before day one). Anything
 * drawing it must clip rather than clamp, or it flattens the very slope it
 * exists to show.
 */
export interface GrowthTrend {
  /** Average games/day across the whole window — the fitted line's slope. */
  slope: number;
  /** Fitted running total on the first day of the window. Often negative; see above. */
  first: number;
  /** Fitted running total on the last day. */
  last: number;
  /** Days the fit covers — the same length as the series it was fitted to. */
  days: number;
  /** Games/day over the last {@link recentDays} — the pace "lately", against `slope`'s average. */
  recentPerDay: number;
  /** How many days `recentPerDay` averages over. */
  recentDays: number;
}

/**
 * The running total of games played per ET day since the first round ever
 * recorded, plus the constant-pace line through it (GitHub #90). All-time on
 * purpose: the 30-day `daily` series answers "what happened lately", this one
 * answers "is the game gaining or stagnating", and that question can't be asked
 * inside a window that keeps moving.
 */
export interface GameGrowth {
  /** Every ET day from the first recorded round through today, oldest first, no gaps. */
  days: GrowthDay[];
  /** Null until the window is long enough for a fit to mean anything. */
  trend: GrowthTrend | null;
}

/**
 * New vs returning player counts. A "player" is an anonymous device (a random id
 * kept in localStorage). For a day slice: `new` = devices whose first-ever play
 * was that day, `returning` = devices active that day that first played earlier.
 * For the all-time slice: `new` = total distinct players ever, `returning` = those
 * who have come back on at least one later day.
 */
export interface PlayerSplit {
  new: number;
  returning: number;
}

/**
 * One rung of the repeat-visit ladder: of the players who have made `visits`
 * visits, how many made another? A "visit" is an ET day the device played on,
 * not a round — see worker/players.ts, where all of this is folded.
 *
 * The four counts do not all sum to the same thing on purpose. `atRisk` is the
 * denominator (players whose `visits`-th visit is old enough to have been
 * answered); `returned` + `lateReturned` ≤ `atRisk`, and the remainder is the
 * players who haven't come back at all. `pending` sits **outside** `atRisk`
 * entirely — those players are still inside the return window, so counting them
 * either way would be a guess.
 */
export interface RetentionStep {
  /** Visits already made. This step asks who went on to make visit `visits + 1`. */
  visits: number;
  /** Players with at least `visits` visits whose window has closed — the denominator. */
  atRisk: number;
  /** Of `atRisk`, those who came back within the window. */
  returned: number;
  /** Of `atRisk`, those who came back but only after the window had closed. */
  lateReturned: number;
  /** Players at this many visits still inside their window — not yet counted either way. */
  pending: number;
}

/**
 * The repeat-visit curve, oldest rung first (`visits: 1` = first-timers). Null
 * when player tracking has never recorded anything, the same "unmeasured, not
 * zero" rule {@link PlayerSplit} follows.
 */
export interface PlayerRetention {
  /** Days a player gets to come back before the visit counts as their last. */
  windowDays: number;
  steps: RetentionStep[];
}

/**
 * One country in the all-time player mix (GitHub #92). `code` is ISO 3166-1
 * alpha-2 as Cloudflare's edge resolved it, plus the two non-country answers it
 * can give: `T1` (Tor exit node) and `XX` (couldn't be determined).
 */
export interface CountryUsage {
  code: string;
  /**
   * Anonymous devices attributed here. A device that played from more than one
   * country lands in exactly one — the one it played most from — so the counts
   * partition the audience and can be drawn as slices of a whole.
   */
  players: number;
  /** Rounds started from here. Exact, unlike `players`: a round has one country. */
  rounds: number;
  /**
   * Devices that started a round here but are counted in another country, the
   * one they played more from. Not part of the partition; it exists so a row
   * reading "0 players · 1 round" can say where its player went (#211).
   */
  homedElsewhere: number;
  /**
   * Rounds from here that carry no device: the start beacon, the only one that
   * binds `player_id`, never arrived. Included in `rounds`, attributed to no one.
   */
  unattributed: number;
}

/**
 * Where the game is actually being played, all time — the Trends tab's country
 * pie.
 *
 * It measures **rounds started**, not requests: the beacon only fires from a
 * browser that ran the game's JS, so a country busy in Cloudflare's request
 * analytics but quiet here is traffic that never played. That gap is the point
 * of the metric, not a shortfall in it.
 */
export interface CountryMix {
  /** Every country that started a round, most players first. */
  entries: CountryUsage[];
  /** Rounds counted across `entries` — the denominator for round shares. */
  rounds: number;
  /** Devices counted across `entries`. Each lands in exactly one country. */
  players: number;
  /**
   * Rounds carrying no country: everything recorded before migrations/0018, plus
   * any the edge couldn't resolve. Reported beside the pie rather than folded
   * into a slice — "not measured" is not a place.
   */
  untracked: number;
}

/** One language in the all-time mix (migrations/0064). */
export interface LocaleUsage {
  /** A shipped locale tag ("en", "es"), as the client resolved it. */
  locale: string;
  /** Rounds started in it. */
  rounds: number;
  /** Devices whose rounds were mostly in it. Each lands in exactly one language. */
  players: number;
}

/**
 * Which language rounds were played in, all time and surface-filtered.
 * Same shape of honesty as {@link CountryMix}: NULL is "not measured" (every
 * round before migrations/0064, and the pseudo-locale), never English.
 */
export interface LocaleMix {
  /** Every language a round was started in, most rounds first. */
  entries: LocaleUsage[];
  /** Rounds counted across `entries`. */
  rounds: number;
  /** Devices counted across `entries`. */
  players: number;
  /** Rounds with no language recorded. Beside the table, never a row. */
  untracked: number;
}

/**
 * One arrival source in the all-time mix (migrations/0024) — a `utm_source` off
 * the landing URL, or `direct` for an arrival that carried no tag.
 *
 * Every count here is **devices, not visits**: a source is credited with the
 * people it brought, once each, on the day it brought them.
 */
export interface SourceUsage {
  /** Normalised `utm_source`, or `direct`. See shared/attribution.ts. */
  source: string;
  /** Devices whose earliest recorded visit carried this source. */
  arrivals: number;
  /**
   * Of those, how many have had a full return window to come back in. The
   * denominator for the return rate — `arrivals` is not, because a device that
   * arrived this morning cannot yet have returned.
   */
  atRisk: number;
  /** Devices that came back within the window. The numerator. */
  returned: number;
  /** Came back, but after the window closed. Reported, never silently discarded. */
  lateReturned: number;
  /** Arrived too recently to judge. Held out of `atRisk` rather than scored as gone. */
  pending: number;
  /** ET day this source first brought anyone, and most recently did. */
  firstDay: string;
  lastDay: string;
}

/**
 * Where the audience came from, all time — the Players tab's arrival table.
 *
 * The question it exists for is not "how many clicks did the ad get" (the ad
 * platform says that, and says it better) but "did the people it sent come
 * back", which nothing outside this app can answer.
 */
export interface SourceMix {
  /** Every source that brought someone, most arrivals first. */
  entries: SourceUsage[];
  /** Devices with any recorded visit — the denominator for a source's share. */
  devices: number;
  /**
   * Devices whose earliest visit predates migrations/0024, so there is no
   * knowing how they arrived. Reported beside the table, never folded into
   * `direct` — "not measured" and "arrived untagged" are different facts, and
   * merging them would claim the game's whole history as organic traffic.
   */
  untracked: number;
  /** Days a device is given to come back before it counts as gone. */
  windowDays: number;
}

/**
 * How one dish actually played, folded from the rounds that were played on it.
 *
 * The catalogue half of the dashboard (menu mix) says what the kitchen served;
 * this says how it went. `dish_id` has been stamped on every round since
 * migrations/0012 and until now nothing read it, so the two halves had no way to
 * meet — you could see that the menu was Europe-heavy and separately that the win
 * rate dipped, and never that they were the same fact.
 */
export interface DishReportRow {
  dishId: number;
  name: string;
  country: string;
  region: Region;
  course: Course;
  protein: Protein;
  /** Rounds started on this dish, every kind. */
  started: number;
  /** Of those, the ones that reached game over. */
  completed: number;
  /** Of `completed`, the ones won. */
  solved: number;
  /** Of `completed`, the ones that ran out of guesses. */
  fails: number;
  /** Rounds whose result was shared. */
  shared: number;
  /** `started` split by mode, so a dish carried by replays can't pose as a hit Special. */
  byKind: StartedByKind;
  /** dist[i] = rounds solved in i+1 guesses. MAX_GUESSES wide. */
  guessDistribution: number[];
  /** Times this dish has been the scheduled Special, EPOCH through today. */
  timesServed: number;
  /** The most recent date it was the Special, or null if it never has been. */
  lastServed: string | null;
}

/**
 * Every dish players have actually played, hardest first — the Menu tab's
 * performance half.
 *
 * Counts **all three kinds**, not just the daily. A leftover or a Chef's Choice
 * is still a genuine first attempt at that dish for that device (the archive
 * shows a finished day's result rather than replaying it), and at this game's
 * volume folding them in is the difference between a dish having 30 attempts and
 * having 9. `byKind` rides along so a dish whose numbers are mostly replays is
 * visible as such.
 */
export interface DishReport {
  rows: DishReportRow[];
  /**
   * Rounds carrying no dish: everything recorded before migrations/0012, plus any
   * the beacon couldn't resolve. Reported rather than distributed — the same
   * "unmeasured is not a place" rule the country pie follows.
   */
  untracked: number;
  /** Rounds counted across `rows`. */
  rounds: number;
}

/** A dish (or, on the bar, a drink) players ordered, and how many times. */
export interface GuessPick {
  id: number;
  name: string;
  count: number;
}

/** What players ordered against one Special: the wrong dishes it draws. */
export interface GuessReportRow {
  id: number;
  name: string;
  country: string;
  /** Guesses recorded against this dish as the answer, right and wrong. */
  guesses: number;
  /** Rounds those guesses came from. */
  rounds: number;
  /** The most-ordered wrong dishes, biggest first. Counts, never rates. */
  topWrong: GuessPick[];
}

/**
 * What players actually guess (analytics_guesses, migrations/0053), for one menu:
 * the kitchen's on Menu, the bar's on After Dark. Counts throughout: a rate off a handful of
 * guesses is the thing the dashboard refuses to print.
 */
export interface GuessReport {
  /** Guesses recorded, and the rounds they came from. */
  guesses: number;
  rounds: number;
  /** Day of the first recorded guess. Earlier days are unmeasured, not empty. */
  since: string | null;
  /** Answers with at least one wrong guess, most-guessed first. */
  rows: GuessReportRow[];
  /** The wrong dishes ordered most across every Special. */
  decoys: GuessPick[];
  /** What players open with (guess one), across every Special. */
  openers: GuessPick[];
}

/**
 * How long a round takes, as a distribution rather than a mean.
 *
 * Derived from `completed_at - started_at`, which has been recorded since
 * migrations/0011 and never read. It's the difficulty signal guess count can't
 * give: solving in four guesses after twenty seconds and after six minutes are
 * different puzzles, and only one of them is a player thinking.
 *
 * Median and p90, never a mean — a round left open in a background tab and
 * finished after lunch is a real row, and one of those drags an average by
 * minutes.
 */
export interface SolveTimes {
  /** Rounds this was measured over (solved, with both timestamps). */
  count: number;
  /** Median minutes to solve, or null when nothing qualifies. */
  medianMinutes: number | null;
  /** 90th-percentile minutes — the slow tail, not the outlier. */
  p90Minutes: number | null;
}

/**
 * The longest a single round is allowed to contribute to total play time.
 *
 * A round is a browser tab. `completed_at - started_at` measures how long the tab
 * was open, not how long anyone was thinking about the dish, and the tail of that
 * distribution is people who wandered off mid-round and came back — the longest
 * round in prod is nearly two hours. Nobody spent two hours on a six-guess game,
 * so a round is counted at whatever it measured or fifteen minutes, whichever is
 * less. The cap only ever *reduces* the number, which is the direction a total
 * assembled from browser tabs should be wrong in.
 */
export const PLAYTIME_CAP_MINUTES = 15;

/**
 * How much time the game has taken up, all time — the one figure that answers
 * "how much of people's day is this" rather than "how many people".
 *
 * A sum, unlike {@link SolveTimes}, and therefore only defensible with the cap:
 * an average survives one four-hour tab because it divides it away, a total
 * doesn't. `capped` travels with it so the trim is stated rather than hidden.
 */
export interface PlayTime {
  /** Total seconds played, every round clamped to {@link PLAYTIME_CAP_MINUTES}. */
  seconds: number;
  /** Rounds counted — finished, with both timestamps. */
  rounds: number;
  /** How many of those ran past the cap and were counted at it. */
  capped: number;
}

/**
 * Devices that opened a playable board, and what became of them — the top of the
 * funnel (migrations/0020).
 *
 * "Started" means the first submitted guess, so before the visit beacon existed
 * the widest number on the dashboard was games started and there was nothing
 * above it. A change that doubled interest while halving conversion looked
 * exactly like no change at all.
 *
 * `visited` is **null for any day before the beacon shipped** — those days
 * recorded rounds but nobody was counting arrivals, and reporting them as 0 would
 * claim a 100% bounce rate for the whole of the game's history.
 */
export interface VisitCounts {
  /** Distinct devices that opened a board, or null when it wasn't measured. */
  visited: number | null;
  /** The ET day the visit beacon first recorded anything, or null if never. */
  since: string | null;
}

/**
 * What the funnel's last stage measures. Sharing is the end of the loop
 * *outward* (the game reaching someone else); playing again is the end of it
 * *inward* (the game holding the person it already has). They're different
 * retention questions and the panel switches between them rather than picking.
 */
export const FUNNEL_ENDINGS = ["shared", "playedAgain"] as const;
export type FunnelEnding = (typeof FUNNEL_ENDINGS)[number];

/**
 * Devices that started a game and never reached game over, split the same way
 * {@link OpenRounds} splits rounds — but counted in **people**, because that's
 * the funnel's unit throughout. A device is "still playing" when its most recent
 * start is inside {@link DNF_GRACE_MINUTES}; older than that and it left.
 */
export interface OpenPlayers {
  inProgress: number;
  abandoned: number;
}

/**
 * One player funnel: how many **devices** reached each stage of a single day.
 *
 * Every stage counts devices, not rounds, and that is the whole reason this can
 * be drawn as a funnel at all. A visit is one device per ET day while a "start"
 * is a round, so a player who does the Special and three Leftovers is one
 * arrival and four starts — stacking those as stages would report a 400% play
 * rate and a shape that grows as it descends. Counted in devices each stage is a
 * genuine subset of the one above it, so the width of a bar means what a funnel's
 * width is supposed to mean.
 *
 * The two endings are both computed server-side, so switching between them costs
 * no request — the same reason the Experiments tab ships raw series and windows
 * them on the client.
 */
export interface FunnelCounts {
  /** Devices that opened a board. Null before the visit beacon (migrations/0020). */
  visited: number | null;
  /** Devices that submitted a first guess — i.e. started at least one round. */
  played: number;
  /** Devices that reached game over on at least one round. */
  finished: number;
  /** Devices that shared a result. */
  shared: number;
  /**
   * Devices that started another round *after* finishing one, the same ET day.
   * Strictly ordered against the earlier round's completion, so "opened four
   * tabs at once" isn't counted as coming back for seconds.
   */
  playedAgain: number;
  /** Of the devices that played and never finished, who's still at the table. */
  open: OpenPlayers;
}

/** A funnel pooled over several days, with how many it covers. */
export interface FunnelWindow extends FunnelCounts {
  /** ET days pooled — device-days, so one device on three days counts three times. */
  days: number;
  /** Earliest ET day pooled, or null when nothing is. */
  since: string | null;
}

/**
 * The player funnel at two scopes: the selected day, and every day since the
 * visit beacon switched on.
 *
 * Both are offered because at this game's volume one day is tens of people —
 * enough to spot a catastrophe, not enough to tune anything. The pooled window
 * is deliberately clipped to days where arrivals were actually measured; pooling
 * in earlier days would keep their plays while dropping their (unmeasured)
 * visitors, which would flatter the top of the funnel exactly as much as it
 * understated the bounce.
 */
export interface PlayerFunnel {
  day: FunnelCounts;
  allTime: FunnelWindow;
}

/**
 * Rounds that started and never reported finishing, split by whether they still
 * could.
 *
 * `FinishRate` used to report the whole gap as "DNF" and clamp it at zero,
 * because start and complete are independent beacons. But a round begun four
 * minutes ago and one begun on Tuesday are not the same event, and on a live day
 * the first is most of the gap. Splitting them is the difference between "nine
 * people walked out" and "nine people are eating".
 */
export interface OpenRounds {
  /** Started recently enough to plausibly still be playing. */
  inProgress: number;
  /** Started long enough ago (see DNF_GRACE_MINUTES) that they aren't coming back. */
  abandoned: number;
}

/**
 * How long a round can stay open before the dashboard stops calling it "still
 * playing". Two hours: comfortably longer than any real game (the median is
 * minutes), short enough that a day's abandonment is legible before the day ends.
 */
export const DNF_GRACE_MINUTES = 120;

/**
 * One day of the week in the play rhythm. `perDay` — not `started` — is what the
 * chart draws: a run that began on a Friday has had more Fridays in it than
 * Thursdays, and at a few weeks of history that head start alone can invent a
 * "big day" that doesn't exist.
 */
export interface WeekdayPlay {
  /** 0 = Sunday, matching Date#getUTCDay. */
  weekday: number;
  /** Rounds started on this weekday, all time. */
  started: number;
  /**
   * How many times this weekday has come around since the first recorded round.
   * Counted over the calendar, not over active days — once the beacon is live a
   * quiet Monday is a measured zero, and dropping it would flatter every weekday
   * that happened to be busy.
   */
  days: number;
  /** `started / days` — the average this weekday actually runs at. */
  perDay: number;
}

/**
 * When people play, all time: the weekly cycle and the daily one, and the
 * interaction between them.
 *
 * Replaces the flat 24-hour bar chart, which — beside the 30-day spark — was one
 * of two one-dimensional shadows of this same two-dimensional thing. For a game
 * that resets at midnight ET, the weekly cycle is the dominant seasonality; the
 * growth curve exists partly to average it out, and this is where it gets looked
 * at instead.
 */
export interface PlayRhythm {
  /** `heat[weekday][hour]` = rounds started, raw counts. 7 × 24, ET throughout. */
  heat: number[][];
  /** Column marginal: rounds started per ET hour of day, index 0..23. */
  byHour: number[];
  /** Row marginal, as per-occurrence averages — see {@link WeekdayPlay}. */
  byWeekday: WeekdayPlay[];
  /** Calendar days covered, first recorded round through today. */
  days: number;
  /** Rounds counted across the whole grid. */
  started: number;
  /** The ET day of the first recorded round, or null if nothing has been recorded. */
  since: string | null;
}

/**
 * How the room did on one day's Special (GitHub #186): completed daily rounds
 * only, folded in shared/tally.ts. Public and aggregate-only, like PublicStats.
 * The check prints it only once `finished` clears SMALL_SAMPLE_MIN.
 */
export interface DailyTally {
  /** Completed daily rounds on that date, solved or not. */
  finished: number;
  solved: number;
  /** distribution[i] = rounds solved in i+1 guesses. MAX_GUESSES wide. */
  distribution: number[];
}

/** Public engagement totals for the README badges. Aggregate-only, no guess content. */
export interface PublicStats {
  /** Rounds started. */
  rounds: number;
  /** Rounds that reached game over (win or loss). */
  completed: number;
  /** Rounds solved. */
  solved: number;
  /** Rounds whose result was shared. */
  shared: number;
  /** Dishes in the catalogue. */
  dishes: number;
  /** Mean guesses over solved rounds (0 when nothing has been solved yet). */
  avgGuesses: number;
}

/**
 * One consolidated, aggregate-only payload for the public project-breakdown page
 * (GitHub Pages). Everything the page's live charts need in a single response, so
 * the page makes one cross-origin fetch. Served edge-cached from
 * `GET /api/stats/breakdown` — no per-player or guess content, same trust model
 * as {@link PublicStats}.
 */
export interface PublicBreakdown {
  /** The four headline totals + catalogue size + mean guesses. */
  headline: PublicStats;
  /** Distinct anonymous devices all-time (rows predating the player id are excluded). */
  devices: number;
  /** dist[i] = rounds solved in i+1 guesses (length {@link MAX_GUESSES}). */
  guessDistribution: number[];
  /** Completed rounds that ran out of guesses (completed and not solved). */
  fails: number;
  /** Rounds started and completed, split by mode — drives the "rounds by mode" chart. */
  modes: Record<RoundKind, { started: number; completed: number }>;
  /** Rounds and distinct devices per surface — drives the surface table. */
  surfaces: Record<Surface, { rounds: number; devices: number }>;
  /**
   * The device-based player funnel, pooled over every ET day arrivals have been
   * measured on. Null before the visit beacon (migrations/0020) recorded
   * anything — an unmeasured top of the funnel is reported as absent rather than
   * as a zero, exactly as the admin dashboard does, because "nobody arrived" and
   * "nobody counted" render identically and mean opposite things.
   */
  funnel: PublicFunnel | null;
  /**
   * `daysPlayed[i]` = devices that have played on **at least** i+1 distinct ET
   * days, so index 0 is every tracked device and the curve only falls.
   *
   * Deliberately a survival curve and not the dashboard's retention *rate*:
   * that one censors players whose window hasn't closed yet, which is the right
   * answer to "did they come back" and needs an explanation beside it. This
   * answers the smaller question "how many days does a device play", which needs
   * none and can't be misread as a rate.
   */
  daysPlayed: number[];
  /** Running total of rounds per ET day + the constant-pace reference line. */
  growth: GameGrowth;
  /**
   * Where the audience is, all time: one country per device, most players first.
   *
   * The same {@link CountryMix} the admin dashboard's pie reads, from the same
   * `foldCountries`, so the public map and the private pie cannot drift into
   * disagreeing about how many countries have played. Aggregate-only, like every
   * other field here: a country code and two counts, never a round, a device id
   * or anything that could be tied back to a person.
   */
  countries: CountryMix;
}

/**
 * The public funnel: the admin's pooled {@link FunnelWindow} minus the in-progress
 * / abandoned split, which is a live-service read for whoever is on shift and
 * means nothing on a page someone opens three weeks later.
 */
export type PublicFunnel = Omit<FunnelWindow, "open">;

// ---- Menu mix (what has actually been on the menu) ----

/** The three menu slices the mix panel can chart, in display order. */
export const MENU_SLICES = ["served", "upcoming", "pool"] as const;
export type MenuSliceKey = (typeof MENU_SLICES)[number];

/** The dish attributes the mix panel breaks down, in display order. */
export const MENU_MIX_KEYS = ["region", "course", "protein", "temperature"] as const;
export type MenuMixKey = (typeof MENU_MIX_KEYS)[number];

/**
 * One slice of the menu, counted by dish attribute. Every enum member is present
 * (zeros included) so the charts keep a stable order and never grow a row when
 * an obscure category finally shows up.
 */
export interface MenuMixSlice {
  /**
   * Servings counted: scheduled days for `served`/`upcoming`, dishes for `pool`.
   * The per-attribute counts sum to this unless a dish carries a value outside
   * the enum (only possible for `region`, which has no DB CHECK).
   */
  servings: number;
  /** Distinct dishes behind those servings. */
  dishes: number;
  region: Record<Region, number>;
  course: Record<Course, number>;
  protein: Record<Protein, number>;
  temperature: Record<Temperature, number>;
}

/** One Special that was (or will be) served, for the cadence strip. */
export interface MenuServing {
  date: string;
  dishId: number;
  name: string;
  country: string;
  region: Region;
  course: Course;
  protein: Protein;
  temperature: Temperature;
}

/**
 * What the kitchen has actually been serving — the admin dashboard's menu-mix
 * panel. Pure catalogue/schedule data (no player analytics): the ratios of
 * regions, courses, proteins and temperatures across past Specials, the booked
 * days ahead, and the active pool they're drawn from as a baseline.
 */
export interface MenuMix {
  /** Specials already served — schedule rows from EPOCH_DATE through today. */
  served: MenuMixSlice;
  /** Specials booked for future dates. */
  upcoming: MenuMixSlice;
  /** The active dish pool — everything that *could* be served. */
  pool: MenuMixSlice;
  /** Countries served, most-served first. */
  countries: { country: string; region: Region; servings: number; lastServed: string }[];
  /** Most common ingredients across served Specials, most-common first (capped). */
  ingredients: { name: string; servings: number }[];
  /** Dishes served more than once, most-served first. */
  repeats: { dishId: number; name: string; servings: number; lastServed: string }[];
  /** Active pool dishes that have never been the Special. */
  neverServed: number;
  /**
   * Days since EPOCH_DATE with no schedule row. Those ran on the deterministic
   * fallback pick, which isn't recoverable after the fact (the pool moves), so
   * they're counted but not folded into `served`.
   */
  unscheduledDays: number;
  /** The most recent Specials served, oldest first (capped) — the cadence strip. */
  timeline: MenuServing[];
  /** The ET day the served/upcoming split was made on. */
  today: string;
}

/** Totals + guess distribution for one slice of rounds (today, or all time). */
export interface AnalyticsPeriod {
  totals: { started: number; completed: number; solved: number; shared: number };
  /**
   * Games started split by kind. `started` counts all kinds; this breaks it into
   * Today's Special (daily) / Leftovers (leftover) / Chef's Choice (random).
   * The three sum to `totals.started`.
   */
  startedByKind: StartedByKind;
  /** dist[i] = rounds solved in i+1 guesses. */
  guessDistribution: number[];
  /** Completed rounds that ran out of guesses. */
  fails: number;
  /**
   * New vs returning player counts for this slice (see PlayerSplit), or null when
   * the slice predates player tracking — a day before instrumentation has no
   * player split, and reporting it as zeros would be a measurement it never made.
   */
  players: PlayerSplit | null;
}

/**
 * One ET hour of a day's service — games started in it, split by kind. The
 * overview's hourly chart is an array of 24 of these, index === `hour`.
 */
export interface AnalyticsHour {
  /** Hour of day in ET (the daily-rollover zone), 0..23. */
  hour: number;
  startedByKind: StartedByKind;
}

/**
 * A day's whole service across every kind, not just its Special. {@link
 * AnalyticsPeriod.totals} for a day slice deliberately narrows to `kind='daily'`
 * so replays can't dilute the puzzle's win rate — but "how busy was the diner"
 * and "how many rounds are still open" need every kind, so they come from here.
 *
 * All four count the rounds *started* that ET day, so a round begun at 11:58pm
 * and finished after midnight still lands on the day it started (the same cohort
 * rule the daily-breakdown table uses).
 */
export interface DayServiceTotals {
  started: number;
  completed: number;
  solved: number;
  shared: number;
}

/**
 * How a day's pace compares to the days before it, so a raw count part-way
 * through a service means something. Null when there aren't enough earlier days
 * to average.
 */
export interface AnalyticsPace {
  /** How many earlier active ET days were averaged (at most {@link PACE_LOOKBACK_DAYS}). */
  days: number;
  /**
   * `typical[h]` = mean games started from midnight ET *through the end of* hour
   * `h`, across those days. Cumulative, so comparing today's running total at
   * the current hour to `typical[currentHour]` is apples to apples.
   */
  typical: number[];
}

/** How many earlier active days the pace baseline averages over. */
export const PACE_LOOKBACK_DAYS = 7;

/**
 * The three beacons a round can fire, in the order they happen. They are no
 * longer the feed's rows — a round is (see {@link ActivityRound}) — but they
 * remain the names of the three pips its arc lights up.
 */
export const ANALYTICS_EVENT_TYPES = ["start", "complete", "share"] as const;
export type AnalyticsEventType = (typeof ANALYTICS_EVENT_TYPES)[number];

/**
 * One round in the admin's activity feed — the whole arc of a single game, not
 * one beacon of it.
 *
 * The feed used to send events: `analytics_rounds` is one row per round, and the
 * route un-flattened each into up to three rows with a UNION so the UI could be
 * a chronological log. That made the reader re-assemble every game by eye, and
 * cost three real things — the page boundary cut a round's trio in half (you
 * could get a share whose start had fallen off the bottom), "started 40 seconds
 * ago" and "started on Tuesday and never came back" rendered identically, and
 * the two timestamps that give a round its duration were never in the same row.
 * A round is the unit every question about this feed is actually asked in, so
 * it's the unit that ships; the beacons are still there, one expand away.
 *
 * Still anonymous: `playerId` is a random per-device id. What the round guessed
 * is not in the feed; opening a round fetches it ({@link RoundGuesses}).
 */
export interface ActivityRound {
  /** The client-generated round id — unique per puzzle per device. */
  roundId: string;
  puzzleNumber: number;
  /** The **puzzle's** date (YYYY-MM-DD) — not necessarily the day it was played. */
  date: string;
  /**
   * The ET day the round was *played* on, stamped server-side. This is what it
   * groups by, and it differs from `date` for every Leftover: replaying July's
   * puzzle in August is August's visit.
   */
  playedDay: string;
  kind: RoundKind;
  surface: Surface;
  /**
   * Anonymous per-device id, or null. Null is commoner than it looks: only the
   * `/start` beacon binds it, so a round whose start was blocked or lost has no
   * device and can never be grouped into a visit.
   */
  playerId: string | null;
  /** ISO 3166-1 alpha-2 from the edge (migrations/0018); null on pre-0018 rounds. */
  country: string | null;
  dishId: number | null;
  /**
   * The dish played, from `dish_id`, falling back to the schedule for pre-0012
   * rows. **Always null on a `nightcap`**, which played a drink: `play_date`
   * holds a local night key there, and the schedule fallback joins on that
   * column, so a Nightcap would otherwise be named after the lunch Special that
   * happened to be booked for the same date.
   */
  dishName: string | null;
  /**
   * The drink poured, from `drink_id` — the only place a Nightcap's target has
   * ever been recorded. Null on every other kind, and null on a Nightcap whose
   * drink has since left the catalogue, which reads as unnamed rather than
   * being assigned to something else.
   */
  drinkName: string | null;
  /** When the first guess landed, as an ISO-8601 UTC instant ("2026-07-20T14:32:07Z"). */
  startedAt: string;
  /** Reached game over. True even when `completedAt` is null (pre-0011 rows). */
  completed: boolean;
  /**
   * When it reached game over — **null when it never did, and also null on rows
   * written before migrations/0011**, which recorded the fact and not the time.
   * Never back-filled from `updatedAt`: a fabricated stamp would silently invent
   * a duration, and this feed's whole new read is how long a round took.
   */
  completedAt: string | null;
  shared: boolean;
  /** Same rule as `completedAt` — the fact can be true while the time is unknown. */
  sharedAt: string | null;
  /** Guesses used, when it finished. */
  guesses: number | null;
  /** Whether it was won, when it finished. */
  solved: boolean | null;
  /**
   * Guesses on the board when the Kids' Menu was first opened (migrations/0062),
   * or null when it never was. Null is also every round from before the menu
   * shipped, and any round whose /start was blocked: the feed marks a round
   * that used it, and never reads null as "didn't".
   */
  kidsMenuAt: number | null;
  /**
   * Dishes the card printed at that first open (migrations/0077), or null when
   * its size isn't on file: never opened, or opened before sizes were stamped.
   */
  kidsMenuDishes: number | null;
  /**
   * The most recent thing that happened to this round, falling back through
   * `shared_at` → `completed_at` → `updated_at` → `started_at`. The feed sorts on
   * it, so a round that gets shared an hour later comes back to the top with its
   * share pip newly lit — which is what keeps a feed of rounds a live log.
   */
  lastAt: string;
}

/**
 * One arrival: a device that opened a board on an ET day, whether or not it ever
 * guessed (migrations/0020).
 *
 * These have never appeared in the feed, which is the gap that made a bounce
 * invisible everywhere except as a funnel percentage — a morning of opening the
 * game and never playing writes one of these and nothing else. In the feed a
 * visit is the *group header*, so the two tables meet instead of running as two
 * logs side by side.
 */
export interface ActivityVisit {
  /** ET day, stamped server-side — the same day the rounds group by. */
  day: string;
  playerId: string;
  surface: Surface;
  country: string | null;
  /** Normalised `utm_source`, or null on visits recorded before migrations/0024. */
  source: string | null;
  /** ISO-8601 UTC instant the device first showed up that day. */
  firstSeenAt: string;
}

/**
 * What one device actually did on one ET day, across the *whole* day rather than
 * the page in front of you.
 *
 * A group header that counted only what it could see would say "3 rounds" of a
 * device that played nine, which is the same class of lie as reporting an
 * unmeasured visit count as zero. With these the header can say "3 of 9", and
 * the two numbers mean different things on purpose.
 */
export interface ActivityDayTotal {
  day: string;
  playerId: string;
  rounds: number;
  solved: number;
  shared: number;
}

/**
 * One page of the activity feed: rounds, the arrivals they sit under, and the
 * day totals that keep a group header honest about what it can't see.
 *
 * The visits are those from `since` onward, where `since` is the oldest round on
 * the page — so the window is coherent and stateable rather than two unrelated
 * "most recent N" lists that happen to be rendered together.
 */
export interface ActivityFeed {
  rounds: ActivityRound[];
  visits: ActivityVisit[];
  dayTotals: ActivityDayTotal[];
  /** ISO-8601 UTC instant of the oldest round on this page, or null when empty. */
  since: string | null;
  /** More rounds exist below this page. */
  hasMore: boolean;
  /** ET days with any recorded activity — rounds *or* arrivals — oldest first. */
  activeDays: string[];
  /** Today in game time, so the day picker knows where "today" is. */
  today: string;
}

/**
 * How many **rounds** the feed asks for at a time, and its server-side cap.
 *
 * The unit changed with the payload and the names went with it: the old
 * ANALYTICS_EVENTS_PAGE counted beacons, so "50" was somewhere between 17 and 50
 * games depending on how many got finished and shared, and the UNION's LIMIT
 * could cut a round's own trio across the boundary. 50 rounds is 50 rounds.
 */
export const ACTIVITY_PAGE = 50;
export const ACTIVITY_MAX = 200;

/** One guess in one round, in the order it was made. */
export interface RoundGuess {
  /** 1-based, as the player saw it. */
  number: number;
  /** Null when the dish or drink has left the catalogue since. */
  name: string | null;
  country: string | null;
  /** The guess was the answer (guessed id = target id; never stored). */
  correct: boolean;
  /** Ordered off the Kids' Menu card. Null on rows from before 0062 and on every drink. */
  fromKidsMenu: boolean | null;
  /**
   * When the Worker wrote it, as an ISO-8601 UTC instant. A retried number
   * rewrites the row, so this is the last write, not the first try.
   */
  at: string;
}

/**
 * What one round guessed (analytics_guesses, migrations/0053), for the Activity
 * feed's expanded row.
 *
 * An empty list means the ledger holds nothing for this round, which is
 * **unmeasured, not "no guesses"**: rounds before the ledger shipped, and rounds
 * whose guesses were never tagged with a round id, have no rows. The UI compares
 * the list against the round's own `guesses` count to say so.
 */
export interface RoundGuesses {
  roundId: string;
  guesses: RoundGuess[];
  /**
   * Each Kids' Menu card this round was handed (migrations/0077), by board.
   * Empty before sizes were stamped, even on a round that opened it.
   */
  menuOpens: RoundMenuOpen[];
}

/** One Kids' Menu card: the board it was built for and how many dishes it printed. */
export interface RoundMenuOpen {
  /** Guesses on the board, 4 or 5. */
  atGuess: number;
  dishes: number;
  /** ISO-8601 UTC instant. */
  at: string;
}

/** A count and the count it is out of. Rates are computed at the edge with `rate()`. */
export interface Tally {
  n: number;
  of: number;
}

/**
 * The share of devices called regulars: the top tenth by days played. Ties at the
 * line are kept in, so the group can run a little over a tenth, and the report
 * says so.
 */
export const REGULARS_SHARE = 0.1;
/** A device must have played on at least this many days to be a regular at all. */
export const REGULARS_MIN_DAYS = 2;
/** Fewer regulars than this and the comparison is stated but never headlined. */
export const REGULARS_MIN_GROUP = 10;
/** A device not seen for this many days has lapsed. */
export const LAPSED_DAYS = 7;

/** What one group of devices (the regulars, or everyone else) did. Raw counts throughout. */
export interface RegularsGroup {
  devices: number;
  rounds: number;
  /** Median distinct ET days played, per device. */
  medianDays: number | null;
  /** Median of days played / days since the first visit (inclusive), as 0..100. */
  medianAttendance: number | null;
  /** Median of each device's median wait between play days. Null when nobody came twice. */
  medianGap: number | null;
  /** Median of each device's longest run of consecutive days. */
  medianStreak: number | null;
  /** Rounds per day played, pooled across the group. */
  roundsPerDay: number | null;
  /** Devices that played in the last {@link LAPSED_DAYS} days. */
  active: Tally;
  /** Today's Special rounds that reached game over, and how they went. */
  special: {
    finished: number;
    solved: Tally;
    shared: Tally;
    /** solvedIn[i] = Specials solved in i+1 guesses, every finished Special. */
    solvedIn: number[];
    /** Same, but only each device's first finished Special: skill before practice. */
    firstSolvedIn: number[];
    /**
     * Devices whose first finished Special was solved, of devices that finished
     * one. `firstSolvedIn` alone counts only the solves, so it can't say how
     * many first Specials were lost.
     */
    firstSolved: Tally;
  };
  /** Devices that have ever played each kind of round. */
  reach: Record<RoundKind, Tally>;
  /** Devices that have ever shared a result. */
  sharedEver: Tally;
  /** Devices that play inside Discord. */
  discord: Tally;
  /** What a device did on its first day: the thing that may predict the rest. */
  dayOne: { finished: Tally; solved: Tally; shared: Tally; extra: Tally };
  /** First-touch source, most devices first. Devices from before source tracking are left out. */
  sources: { source: string; devices: number }[];
  /** Devices with a known first-touch source: the denominator for `sources`. */
  sourced: number;
}

/**
 * The most engaged tenth of devices against the other nine (GET /regulars).
 *
 * Ranked by distinct ET days played. The regulars' numbers carry a built-in
 * lean: a device that has played the most days has also had the most practice,
 * so `firstSolvedIn` is the fair read of whether they were simply better to
 * begin with.
 */
export interface RegularsReport {
  /** Devices with at least one round. */
  devices: number;
  /** Regulars played on at least this many days; null when nobody qualifies. */
  cutoffDays: number | null;
  /** Null when no device has come back, so there is no top tenth to speak of. */
  regulars: RegularsGroup | null;
  /**
   * Devices below the line whose first day is at least a retention window old.
   * A device first seen this week has not had the time to become a regular, so
   * it would drag every "ever" and "lately" rate on this side down.
   */
  rest: RegularsGroup;
  /** Devices below the line still inside their first window: counted apart, never dropped. */
  pending: number;
  /** That window, in days (the retention window), so the panel can name it. */
  windowDays: number;
  /** The regulars' rounds out of every round. */
  roundsShare: Tally;
  /** First ET day with a tracked device, for the "since" line. */
  since: string | null;
  today: string;
}

/**
 * Where one device sits among the house on one measure. `rank` is 1 for the
 * best, on the measure's own sense of best: more days, a shorter gap, fewer
 * guesses. Ties share a rank. A count over a known group, not an estimate, so it
 * carries no interval.
 */
export interface DeviceStanding {
  /** This device's value; null when it has none (one day played has no gap). */
  value: number | null;
  /** The house median. */
  house: number | null;
  /**
   * 1 = best among the house plus this device. Null when this device has no
   * value, or is inside its own first week: a two-day-old device that came both
   * days would rank first on attendance against devices that had a month.
   */
  rank: number | null;
  /** Devices ranked: the house devices with a value, plus this one when it has one. */
  of: number;
  /**
   * House devices with exactly this value. A shared rank reads as a placing
   * otherwise: "4th of 23" for a value twenty devices share at the bottom.
   */
  tied: number;
}

/** One ET day on the device check's calendar. */
export type DeviceDayState = "special" | "other" | "off" | "before";

/**
 * One device's whole history, set against the house (GET /device-check). The
 * house is shown on screen as "Others". Opened
 * from a device id in the Activity feed.
 *
 * The house is every other device past its first week (RETENTION_WINDOW_DAYS
 * in worker/players.ts), the same "everyone else" the regulars table compares
 * against: a device seen for three days would drag every median toward one day.
 * Every surface, always; a device is one device wherever it plays.
 *
 * Counts and ranks only. Which dishes it guessed stays one round at a time
 * (`/round-guesses`), so this never becomes a per-device guess trail.
 */
export interface DeviceCheck {
  playerId: string;
  today: string;
  /** First ET day with a round; null for a device that only ever arrived. */
  firstDay: string | null;
  /** First ET day it arrived, from the arrivals ledger; null before 0020 or never. */
  firstVisit: string | null;
  /** The newest thing it did, as an ISO-8601 UTC instant. */
  lastAt: string | null;
  daysPlayed: number;
  /** Days from the first round to today, inclusive. */
  span: number | null;
  /** Countries it played from, most rounds first. Pre-0018 rounds carry none. */
  countries: string[];
  surfaces: Surface[];
  /** First-touch source; null when unmeasured. */
  source: string | null;
  /**
   * "regular" is the regulars table's own line; "settled" is everyone else past
   * the first week; "new" is inside it; "none" never started a round.
   */
  standing: "regular" | "settled" | "new" | "none";
  /** Regulars played on at least this many days. */
  cutoffDays: number;
  /** House size. Shown on screen as "Others". */
  house: number;
  kinds: Record<RoundKind, { rounds: number; finished: number; solved: number }>;
  /** Today's Special only, like every guess count on the dashboard. */
  special: { finished: number; solved: number; shared: number; solvedIn: number[] };
  /** The house's Specials, pooled. */
  houseSpecial: { finished: number; solved: number; shared: number; solvedIn: number[] };
  /** Activity and skill, each against the house. */
  standings: {
    daysPlayed: DeviceStanding;
    attendance: DeviceStanding;
    gap: DeviceStanding;
    roundsPerDay: DeviceStanding;
    longestRun: DeviceStanding;
    medianGuesses: DeviceStanding;
  };
  /** The last {@link DEVICE_CHECK_WEEKS} weeks, Monday-first, oldest first, ending on today's week. */
  calendar: { day: string; state: DeviceDayState }[];
}

/** How many weeks the device check's calendar draws. */
export const DEVICE_CHECK_WEEKS = 8;

/**
 * Everything one anonymous device has written into the analytics tables — the
 * *review* half of "delete my own play-testing out of the numbers".
 *
 * It exists because the admin is also a player: every dev round, every `/admin`
 * visit that started a board, every "does the modal still open" reload lands in
 * the same tables the dashboard reads, and at tens of rounds a day one person
 * testing is a visible fraction of every rate on it. The device is identified
 * exactly the way the Activity feed's "mine" filter identifies it — the
 * localStorage player id — so what this summarises is precisely what that
 * filter shows.
 *
 * Counts, never rows: the rows themselves are the Activity feed set to "Only
 * mine", which is a better review surface than a second table would be. This is
 * the part the feed can't answer — *how much* of the dashboard is you.
 */
export interface DeviceDataSummary {
  /** Echoed back so the client can be sure it reviewed what it's about to delete. */
  playerId: string;
  rounds: {
    total: number;
    completed: number;
    shared: number;
    /** Zero-filled, so a kind this device never played reads 0 rather than absent. */
    byKind: StartedByKind;
    bySurface: Record<Surface, number>;
    /** ISO-8601 UTC instants, or null when there are no rounds at all. */
    firstAt: string | null;
    lastAt: string | null;
  };
  /**
   * Arrival rows — one per ET day this device opened the game (migrations/0020).
   * The reason this feature exists: opening the game without guessing writes
   * *only* this, so a testing habit of "load it and look" is invisible in the
   * round counts and inflates nothing but the bounce rate.
   */
  visits: { total: number; firstDay: string | null; lastDay: string | null };
  /** Notice-reach rows this device counts toward (announcement_views). */
  noticeViews: number;
  /** Guesses recorded against this device's rounds (analytics_guesses, migrations/0053). */
  guesses: number;
  /** Costume sightings and knocks (occasion_views, migrations/0055). */
  occasionViews: number;
}

/** What a device wipe actually removed, per table — reported back, never assumed. */
export interface DeviceDataDeleted {
  rounds: number;
  visits: number;
  noticeViews: number;
  guesses: number;
  occasionViews: number;
}

/** Anonymous engagement aggregates for the admin dashboard. */
export interface AnalyticsSummary extends AnalyticsPeriod {
  /**
   * One ET day's slice — today unless `?date=` asked for an earlier one.
   * `totals`/`guessDistribution`/`fails` cover that day's Special only
   * (play_date = the day AND kind = daily) — that's the puzzle's difficulty, so
   * replays/random never dilute it. `startedByKind` instead counts every game
   * *started* that ET day split by kind, so the dashboard can headline "Today's
   * Special started" alongside leftovers + chef's specials.
   */
  day: AnalyticsPeriod & {
    date: string;
    dishName: string | null;
    /** The day's whole service, every kind — see {@link DayServiceTotals}. */
    allKinds: DayServiceTotals;
    /** Games started per ET hour, split by kind. Always length 24, index === hour. */
    hourly: AnalyticsHour[];
    /**
     * The most recent round start on this day, as an ISO-8601 UTC instant, or
     * null if nothing was started. Drives the "last order N minutes ago"
     * liveness read — a quiet dashboard and a broken beacon look identical
     * without it.
     */
    lastStartedAt: string | null;
    /** This day's pace against the days before it, or null with too little history. */
    pace: AnalyticsPace | null;
    /**
     * The started-but-unfinished gap, split into people who might still be
     * playing and people who left. See {@link OpenRounds} — reporting the whole
     * gap as walkouts made every live afternoon look like a disaster.
     */
    open: OpenRounds;
    /**
     * Devices that opened a board this day. Null before the visit beacon shipped
     * — see {@link VisitCounts}; "not counted" is not a 100% bounce rate.
     */
    visited: number | null;
  };
  /** The server's current ET day. `day.date` equals it unless a past day was asked for. */
  today: string;
  /**
   * Every ET day that recorded any activity, oldest first — the set the admin's
   * day picker offers. Surface-filtered like everything else, so switching to
   * Discord narrows it to days Discord players actually showed up.
   */
  activeDates: string[];
  /** Last 30 days with activity, oldest first. */
  daily: AnalyticsDay[];
  /** Games played per day since the first round ever, with a trend line. See {@link GameGrowth}. */
  growth: GameGrowth;
  /**
   * The earliest ET day any round carried a `player_id` — i.e. when new-vs-returning
   * tracking actually started (migrations/0008, shipped after launch). Derived from
   * the data, not hardcoded, and deliberately **not** surface-filtered: it marks when
   * the instrument was switched on, not when a given surface first had players.
   * Null when nothing has ever been tracked. Days before it have null player counts.
   */
  playerTrackingStart: string | null;
  /**
   * The repeat-visit curve — how often a player who has visited N times comes
   * back for an N+1th. All-time and surface-filtered like `players`; null before
   * player tracking existed. See {@link PlayerRetention}.
   */
  retention: PlayerRetention | null;
  /**
   * Where rounds were started from, all time and surface-filtered like `players`.
   * Empty entries with a non-zero `untracked` is the expected state right after
   * country tracking ships. See {@link CountryMix}.
   */
  countries: CountryMix;
  /**
   * How the audience arrived, all time and surface-filtered — and whether each
   * source's arrivals came back. Every entry `untracked` with none in `entries`
   * is the expected state right after source tracking ships, the same as
   * `countries` above. See {@link SourceMix}.
   */
  sources: SourceMix;
  /**
   * Which language rounds were played in (migrations/0064), all time and
   * surface-filtered like `countries`. See {@link LocaleMix}.
   */
  locales: LocaleMix;
  /**
   * When people play, all time and surface-filtered: the weekday × hour grid and
   * both its marginals. Replaces the bare `hourly: number[]` this used to carry —
   * that array is now `rhythm.byHour`, and the weekday axis it was missing is the
   * dominant cycle in a game that resets every midnight. See {@link PlayRhythm}.
   */
  rhythm: PlayRhythm;
  /**
   * How long a solved round takes, all time and surface-filtered. Derived from
   * timestamps recorded since migrations/0011 that nothing has read until now —
   * the difficulty signal guess count can't give. See {@link SolveTimes}.
   */
  solveTimes: SolveTimes;
  /**
   * Total time spent playing, all time and surface-filtered, off the same rows
   * as `solveTimes` — no extra query. Deliberately all-time only: a day's total
   * is just its round count wearing a different unit, where the accumulated
   * figure is the one nothing else on the dashboard says. See {@link PlayTime}.
   */
  playTime: PlayTime;
  /**
   * All-time devices that opened a board, and when that started being counted.
   * The funnel's top — see {@link VisitCounts}.
   */
  visits: VisitCounts;
  /**
   * Where players fall out between opening the game and coming back for
   * seconds, counted in devices at every stage. Surface-filtered, and its `day`
   * slice follows the day picker like the rest of the day reads.
   * See {@link PlayerFunnel}.
   */
  funnel: PlayerFunnel;
}

/**
 * One past daily round this device finished, as the server recorded it. What
 * `POST /api/rounds/past` answers with, so the Leftovers calendar can mark the
 * days played before a finished Special was kept on the device (#216). There
 * is no board: the beacons never carried guess content.
 */
export interface PastRound {
  date: string;
  solved: boolean;
  guesses: number;
}

/**
 * The audience reads behind the weekly-active KPI, the Trends lead chart, the
 * cohort grid and the first-visit funnel. One payload, folded in
 * worker/audience.ts, and deliberately **not** surface-filtered on the wire:
 * every slice comes back for all three surfaces at once, because the KPI row
 * and the first-visit funnel print web and Discord side by side, and the gap
 * between them is the read. The panels that follow the toggle pick a slice.
 *
 * "Active" means **played**: a device that started at least one round that ET
 * day. Not "opened a board", because the visit beacon is weeks younger than
 * `player_id` and an arrival-based count would step up the day it shipped.
 */
export interface AudienceReport {
  /** The server's ET today. */
  today: string;
  /** Earliest ET day any round carried a player id — same instrument mark as `playerTrackingStart`. */
  trackingStart: string | null;
  /** Earliest ET day with an arrival row, or null before the visit beacon. */
  visitsSince: string | null;
  bySurface: Record<"all" | Surface, AudienceSlice>;
}

export interface AudienceSlice {
  /** Last 7 complete ET days against the 7 before them. Today is excluded: it's a part-day. */
  lastWeek: ActiveWindow;
  priorWeek: ActiveWindow;
  /** Monday-start ET weeks from the first tracked week through the current one, oldest first. */
  weeks: WeeklyActive[];
  /** One row per week-of-first-play, oldest first. */
  cohorts: WeeklyCohort[];
  /** Arrivals split by whether that day was the device's first. Pooled since `visitsSince`. */
  firstVisit: ArrivalFunnel;
  returning: ArrivalFunnel;
}

/** Devices that played inside a window of ET days, split by whether it was their first. */
export interface ActiveWindow {
  /** Inclusive ET days. */
  from: string;
  to: string;
  active: number;
  /** First played day falls inside the window. */
  new: number;
  /** Active in the window, first played before it. */
  returning: number;
}

export interface WeeklyActive {
  /** The Monday that opens the week, as an ET day. */
  weekStart: string;
  new: number;
  returning: number;
  /** How many of the week's seven days have happened. Under 7 = the current, partial week. */
  daysElapsed: number;
  /**
   * The first tracked week. Its "new" takes in every device that played before
   * `player_id` existed, so it's overstated by however many that was.
   */
  firstTracked: boolean;
}

/**
 * Devices whose first played day fell in one week, and how many played again in
 * each later week. `back[k-1]` is week +k. **null means that week isn't over
 * yet**: a cohort's +1 while +1 is still running is a question with no answer,
 * and a zero there would read as everybody leaving.
 */
export interface WeeklyCohort {
  weekStart: string;
  size: number;
  back: (number | null)[];
  /** The first tracked week: it also holds devices that played before tracking began. */
  firstTracked: boolean;
}

/**
 * Device-days since the visit beacon, as a funnel. Every stage is a subset of
 * the one above: `played` counts arrivals where that device started a round on
 * the same ET day.
 */
export interface ArrivalFunnel {
  arrived: number;
  played: number;
  finished: number;
  shared: number;
  /**
   * First visits only (zeros on `returning`): came back — played or opened —
   * within `RETENTION_WINDOW_DAYS` (worker/players.ts), split by whether they guessed on that
   * first day. Censored like every return rate: an arrival younger than the
   * window is `pending`, never a no-show.
   */
  cameBack: { ifPlayed: CameBack; ifBounced: CameBack };
}

export interface CameBack {
  returned: number;
  atRisk: number;
  pending: number;
}

/**
 * What a wall dashboard (Marquee) polls: today against the usual pace, five
 * weeks of days, and how far ahead the Specials are booked. Every number means
 * what it means on /admin. Recent rows only, so a poll stays cheap as history
 * grows, and no dish name, so the wall can't spoil the puzzle.
 */
export interface WallReport {
  /** The server's ET today. */
  today: string;
  /** Today's part-day. Null `pace` means too little history for a baseline. */
  now: {
    players: PlayerSplit;
    started: number;
    /** Mean games started by this ET hour over the last `days` active days. */
    pace: { typical: number; days: number } | null;
    /** The most recent round start in the window, an ISO-8601 UTC instant. */
    lastStartedAt: string | null;
  };
  /** The last {@link WALL_WEEKS} weeks of complete ET days, oldest first, quiet days included. */
  days: { date: string; players: number; started: number }[];
  /** The same days in sevens, oldest first. `players` are distinct devices over the week. */
  weeks: (ActiveWindow & { started: number })[];
  /** Last week's players against the week before; `clear` is the dashboard's noise test. */
  change: { delta: number; clear: boolean };
  /** Today's Special rounds won, of those finished, over the last seven complete days. */
  won: Tally;
  /** Days in a row with a booked Special, today included. */
  bookedAhead: number;
}

/** How many complete weeks {@link WallReport} covers. */
export const WALL_WEEKS = 5;
