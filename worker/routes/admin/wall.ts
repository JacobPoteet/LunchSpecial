// /api/admin/wall: one small read for a wall dashboard that polls all day. The
// queries and the fold live in worker/wall.ts.

import { Hono } from "hono";
import { BOOKED_HORIZON_DAYS } from "../../../shared/schedule";
import { addDays, gameToday } from "../../../shared/time";
import { foldWall, wallBound, wallFrom, WALL_EARLIER_SQL, WALL_ROUNDS_SQL, type WallRoundRow } from "../../wall";

const app = new Hono<{ Bindings: Env }>();

app.get("/wall", async (c) => {
  // One clock for the queries and the fold, so midnight can't fall between them.
  const now = new Date();
  const today = gameToday(now);
  const bound = wallBound(wallFrom(today));
  const [rounds, earlier, booked] = await c.env.DB.batch([
    c.env.DB.prepare(WALL_ROUNDS_SQL).bind(bound),
    c.env.DB.prepare(WALL_EARLIER_SQL).bind(bound),
    c.env.DB.prepare("SELECT date FROM schedule WHERE date >= ? AND date <= ?").bind(today, addDays(today, BOOKED_HORIZON_DAYS - 1)),
  ]);
  return c.json(
    foldWall(
      rounds.results as unknown as WallRoundRow[],
      (earlier.results as { player_id: string }[]).map((r) => r.player_id),
      new Set((booked.results as { date: string }[]).map((r) => r.date)),
      now,
    ),
  );
});

export default app;
