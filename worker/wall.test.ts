import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { beforeEach, describe, expect, it } from "vitest";
import { foldAudience, type AudienceRoundRow } from "./audience";
import { foldWall, wallBound, wallFrom, WALL_EARLIER_SQL, WALL_ROUNDS_SQL, type WallRoundRow } from "./wall";

// Noon ET on a Friday. The window opens five weeks back, on 2026-11-13.
const NOW = new Date("2026-12-18T17:00:00Z");
const TODAY = "2026-12-18";

// Runs the route's own SQL on the real schema, so the fold is fed what D1 feeds it.
let db: Database.Database;
beforeEach(() => {
  db = new Database(":memory:");
  const dir = join(__dirname, "..", "migrations");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) db.exec(readFileSync(join(dir, file), "utf8"));
});

let id = 0;
function play(player: string | null, startedAt: string, over: { kind?: string; completed?: number; solved?: number } = {}) {
  const { kind = "daily", completed = 1, solved = 1 } = over;
  db.prepare(
    "INSERT INTO analytics_rounds (round_id, puzzle_number, play_date, started_at, player_id, kind, completed, solved) VALUES (?, 1, ?, ?, ?, ?, ?, ?)",
  ).run(`r${id++}`, startedAt.slice(0, 10), startedAt, player, kind, completed, solved);
}

function report(booked: string[] = []) {
  const bound = wallBound(wallFrom(TODAY));
  const rows = db.prepare(WALL_ROUNDS_SQL).all({ 1: bound }) as WallRoundRow[];
  const earlier = (db.prepare(WALL_EARLIER_SQL).all({ 1: bound }) as { player_id: string }[]).map((r) => r.player_id);
  return foldWall(rows, earlier, new Set(booked), NOW);
}

describe("the wall report", () => {
  it("frames five whole weeks ending yesterday, with nothing on file", () => {
    const r = report();
    expect(r.days).toHaveLength(35);
    expect([r.days[0].date, r.days[34].date]).toEqual(["2026-11-13", "2026-12-17"]);
    expect(r.weeks.map((w) => w.from)).toEqual(["2026-11-13", "2026-11-20", "2026-11-27", "2026-12-04", "2026-12-11"]);
    expect(r.now).toEqual({ players: { new: 0, returning: 0 }, started: 0, pace: null, lastStartedAt: null });
    expect(r).toMatchObject({ change: { delta: 0, clear: false }, won: { n: 0, of: 0 }, bookedAhead: 0 });
  });

  it("splits today into first-timers and returners, from long ago or last week", () => {
    play("old", "2026-08-01 16:00:00");
    play("old", "2026-12-18 15:00:00");
    play("recent", "2026-12-10 16:00:00");
    play("recent", "2026-12-18 15:10:00");
    play("fresh", "2026-12-18 15:20:00");
    play("fresh", "2026-12-18 16:40:00", { kind: "random" });
    const { now } = report();
    expect(now.players).toEqual({ new: 1, returning: 2 });
    expect(now.started).toBe(4);
    expect(now.lastStartedAt).toBe("2026-12-18T16:40:00Z");
  });

  it("counts a late evening on the ET day it happened", () => {
    play("a", "2026-12-18 03:30:00"); // 10:30 PM ET on the 17th
    const r = report();
    expect(r.now.started).toBe(0);
    expect(r.days[34]).toEqual({ date: "2026-12-17", players: 1, started: 1 });
  });

  it("drops the evening before the window, but remembers who played it", () => {
    play("a", "2026-11-13 02:00:00"); // still the 12th in ET
    play("a", "2026-12-18 15:00:00");
    const r = report();
    expect(r.days.every((d) => d.started === 0)).toBe(true);
    expect(r.now.players).toEqual({ new: 0, returning: 1 });
  });

  it("counts a device once a week however often it plays, and a game with no device as a game", () => {
    for (const d of ["11", "12", "13"]) play("a", `2026-12-${d} 16:00:00`);
    play(null, "2026-12-13 16:00:00");
    const last = report().weeks[4];
    expect(last).toMatchObject({ active: 1, new: 1, returning: 0, started: 4 });
  });

  it("wins only count finished Specials in the last seven days", () => {
    play("a", "2026-12-11 16:00:00");
    play("b", "2026-12-12 16:00:00", { solved: 0 });
    play("c", "2026-12-12 16:00:00", { completed: 0, solved: 0 });
    play("d", "2026-12-12 16:00:00", { kind: "nightcap" });
    play("e", "2026-12-10 16:00:00");
    play("f", "2026-12-18 15:00:00");
    expect(report().won).toEqual({ n: 1, of: 2 });
  });

  it("measures pace by this hour against active days only", () => {
    play("a", "2026-12-16 15:00:00");
    play("b", "2026-12-16 23:00:00"); // after noon ET, so not due yet
    play("c", "2026-12-17 14:00:00");
    play("d", "2026-12-17 15:00:00");
    expect(report().now.pace).toEqual({ typical: 1.5, days: 2 });
  });

  it("agrees with the dashboard's weekly read", () => {
    // A scatter of devices over eleven weeks, at every hour of the day.
    for (let i = 0; i < 600; i++) {
      const at = new Date(NOW.getTime() - ((i * 7919) % (77 * 24 * 60)) * 60_000).toISOString().slice(0, 19).replace("T", " ");
      play(`p${(i * 31) % 90}`, at);
    }
    const rows = db
      .prepare(
        "SELECT player_id, surface, strftime('%Y-%m-%d %H', started_at) AS bucket, COUNT(*) AS started, SUM(completed) AS completed, SUM(shared) AS shared FROM analytics_rounds GROUP BY player_id, surface, bucket",
      )
      .all() as AudienceRoundRow[];
    const { lastWeek, priorWeek } = foldAudience(rows, [], TODAY, "2026-10-02").bySurface.all;
    const r = report();
    expect(lastWeek.active).toBeGreaterThan(0);
    expect(r.weeks[4]).toMatchObject(lastWeek);
    expect(r.weeks[3]).toMatchObject(priorWeek);
    expect(r.change.delta).toBe(lastWeek.active - priorWeek.active);
  });

  it("counts booked days from today", () => {
    expect(report(["2026-12-18", "2026-12-19", "2026-12-21"]).bookedAhead).toBe(2);
  });

  it("never scans the round history", () => {
    for (const sql of [WALL_ROUNDS_SQL, WALL_EARLIER_SQL]) {
      const plan = (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all({ 1: wallBound(TODAY) }) as { detail: string }[]).map((s) => s.detail);
      expect(plan.join("\n")).not.toMatch(/SCAN (analytics_rounds|r)\b/);
    }
    const plan = (db.prepare(`EXPLAIN QUERY PLAN ${WALL_EARLIER_SQL}`).all({ 1: wallBound(TODAY) }) as { detail: string }[]).map((s) => s.detail).join("\n");
    expect(plan).toMatch(/SEARCH r .*idx_analytics_rounds_player_id/);
  });
});
