// POST /api/faults: an error a player's browser hit. Public and anonymous,
// like the beacons, so worker/faults.ts caps what it can add.

import { Hono, type Context } from "hono";
import { routePath } from "hono/route";
import { browserOf, cleanMessage, cleanStack, FAULT_LIMITS, parseFaultReport } from "../../shared/faults";
import { recordFault, syncFault, type Fault } from "../faults";
import { githubConfig } from "../github";

type Ctx = Context<{ Bindings: Env }>;

/** Only the live site files issues. A dev server groups its errors in the local D1 and stops there. */
const LIVE_HOST = "lunchspecial.app";

/** Count the error and tell GitHub, after the response has gone. Never throws. */
function keep(c: Ctx, fault: Fault): void {
  const live = new URL(c.req.url).hostname === LIVE_HOST;
  const work = async () => {
    const now = new Date();
    const row = await recordFault(c.env.DB, fault, now);
    const github = githubConfig(c.env);
    if (row && live && github) await syncFault(c.env.DB, row, fault.builtAt, github, now);
  };
  c.executionCtx.waitUntil(
    work().catch((err: unknown) => console.error(JSON.stringify({ message: "fault not recorded", error: String(err) }))),
  );
}

/** The Worker's own, from app.onError. */
export function keepServerFault(c: Ctx, err: Error): void {
  const builtAt = c.env.CF_VERSION_METADATA?.timestamp ?? "";
  keep(c, {
    origin: "worker",
    kind: "server",
    name: /^[A-Za-z]{1,40}$/.test(err.name) ? err.name : "Error",
    place: `${c.req.method} ${routePath(c, -1)}`,
    message: cleanMessage(err.message || String(err)),
    stack: cleanStack(err.stack ?? ""),
    browser: null,
    version: c.env.BUILD_VERSION,
    commit: c.env.BUILD_COMMIT,
    builtAt,
  });
}

const app = new Hono<{ Bindings: Env }>();

app.post("/", async (c) => {
  const body = await c.req.text();
  if (body.length > FAULT_LIMITS.body * 2) return c.body(null, 413);
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return c.body(null, 400);
  }
  const report = parseFaultReport(raw, new Date());
  if (!report) return c.body(null, 400);
  const { screen, ...rest } = report;
  keep(c, { ...rest, origin: "browser", place: screen, browser: browserOf(c.req.header("User-Agent") ?? "") });
  return c.body(null, 204);
});

export default app;
