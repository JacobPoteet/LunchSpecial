// The read behind /api/admin/wall: the figures a wall dashboard polls all day.
//
// /analytics and /audience answer the same questions from the whole history,
// several scans a call. That suits a page someone opens, not a screen that asks
// every few minutes, so these queries touch recent rows only. The definitions
// are the dashboard's: "active" is a device that started a round, pace is
// foldPace, a change is judged by countChange.
//
// Same timezone rule as worker/players.ts: rounds arrive as UTC hour buckets
// and are folded into ET days here.

import { bookedRun } from "../shared/schedule";
import { countChange } from "../shared/sample";
import { addDays, gameHour, gameToday } from "../shared/time";
import { WALL_WEEKS, type WallReport } from "../shared/types";
import { etDayOfHourBucket } from "./players";
import { foldPace } from "./service";

const WEEK = 7;

/** The first ET day the wall covers. */
export const wallFrom = (today: string) => addDays(today, -WALL_WEEKS * WEEK);

/**
 * A UTC stamp at or before midnight ET on `from`. ET runs behind UTC, so the
 * few rounds between the two fall on the day before and the fold drops them.
 */
export const wallBound = (from: string) => `${from} 00:00:00`;

// Both queries name their index. Left to choose, SQLite saves itself a sort by
// walking the player_id index end to end, which reads the whole history.

/** Rounds since the bound (?1), one row per device and UTC hour. */
export const WALL_ROUNDS_SQL = `SELECT player_id, strftime('%Y-%m-%d %H', started_at) AS bucket,
    COUNT(*) AS started,
    COALESCE(SUM(kind = 'daily' AND completed = 1), 0) AS finished,
    COALESCE(SUM(kind = 'daily' AND completed = 1 AND solved = 1), 0) AS won,
    MAX(started_at) AS last_started
  FROM analytics_rounds INDEXED BY idx_analytics_rounds_started_at
  WHERE started_at >= ?1
  GROUP BY player_id, bucket`;

/**
 * Which of those devices had played before the bound (?1). EXISTS stops at a
 * device's first old round.
 */
export const WALL_EARLIER_SQL = `SELECT p.player_id FROM (
    SELECT DISTINCT player_id FROM analytics_rounds INDEXED BY idx_analytics_rounds_started_at
    WHERE started_at >= ?1 AND player_id IS NOT NULL
  ) p WHERE EXISTS (
    SELECT 1 FROM analytics_rounds r INDEXED BY idx_analytics_rounds_player_id
    WHERE r.player_id = p.player_id AND r.started_at < ?1
  )`;

export interface WallRoundRow {
  /** Null on a round whose beacon carried no device id: a game, but nobody to count. */
  player_id: string | null;
  bucket: string;
  started: number;
  finished: number;
  won: number;
  last_started: string;
}

export function foldWall(rows: WallRoundRow[], earlier: Iterable<string>, booked: ReadonlySet<string>, now: Date): WallReport {
  const today = gameToday(now);
  const from = wallFrom(today);

  const started = new Map<string, number>();
  const playersOn = new Map<string, Set<string>>();
  const firstDay = new Map<string, string>();
  const before = new Set(earlier);
  const won = { n: 0, of: 0 };
  let last: string | null = null;

  for (const r of rows) {
    const day = etDayOfHourBucket(r.bucket);
    if (day === null) continue;
    if (day < from) {
      // Past the bound but still the evening before in ET: outside the window,
      // though it does make its device an old one.
      if (r.player_id !== null) before.add(r.player_id);
      continue;
    }
    started.set(day, (started.get(day) ?? 0) + r.started);
    if (last === null || r.last_started > last) last = r.last_started;
    if (day >= addDays(today, -WEEK) && day < today) {
      won.n += r.won;
      won.of += r.finished;
    }
    if (r.player_id === null) continue;
    const set = playersOn.get(day) ?? new Set<string>();
    playersOn.set(day, set.add(r.player_id));
    const first = firstDay.get(r.player_id);
    if (first === undefined || day < first) firstDay.set(r.player_id, day);
  }

  // Devices active from `start` to `end`, new when their first day ever is inside.
  const split = (start: string, end: string) => {
    const active = new Set<string>();
    for (let d = start; d <= end; d = addDays(d, 1)) for (const p of playersOn.get(d) ?? []) active.add(p);
    const fresh = [...active].filter((p) => !before.has(p) && firstDay.get(p)! >= start).length;
    return { active: active.size, new: fresh, returning: active.size - fresh };
  };

  const days = Array.from({ length: WALL_WEEKS * WEEK }, (_, i) => {
    const date = addDays(from, i);
    return { date, players: playersOn.get(date)?.size ?? 0, started: started.get(date) ?? 0 };
  });
  const weeks = Array.from({ length: WALL_WEEKS }, (_, i) => {
    const week = days.slice(i * WEEK, (i + 1) * WEEK);
    const start = week[0].date;
    const end = week[WEEK - 1].date;
    return { from: start, to: end, ...split(start, end), started: week.reduce((sum, d) => sum + d.started, 0) };
  });
  const { delta, clear } = countChange(weeks[WALL_WEEKS - 1].active, weeks[WALL_WEEKS - 2].active);

  // foldPace reaches back over *active* days, so it only sees the window's own.
  const pace = foldPace(rows.filter((r) => (etDayOfHourBucket(r.bucket) ?? "") >= from), today);
  const { new: fresh, returning } = split(today, today);
  return {
    today,
    now: {
      players: { new: fresh, returning },
      started: started.get(today) ?? 0,
      pace: pace && { typical: pace.typical[gameHour(now)], days: pace.days },
      lastStartedAt: last === null ? null : `${last.replace(" ", "T")}Z`,
    },
    days,
    weeks,
    change: { delta, clear },
    won,
    bookedAhead: bookedRun(booked, today).scheduledAhead,
  };
}
