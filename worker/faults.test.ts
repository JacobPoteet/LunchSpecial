import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { beforeEach, describe, expect, it } from "vitest";
import { cameBack, faultBody, faultTable, faultTitle, fingerprintOf, MAX_NEW_ISSUES, MAX_NEW_ROWS, recordFault, syncFault, withTable, type Fault } from "./faults";
import type { GithubConfig } from "./github";

// The real SQL on the real schema, behind the sliver of D1's interface it uses.
let sqlite: Database.Database;
let db: D1Database;
beforeEach(() => {
  sqlite = new Database(":memory:");
  const dir = join(__dirname, "..", "migrations");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) sqlite.exec(readFileSync(join(dir, file), "utf8"));
  const prepare = (sql: string, args: unknown[] = []) => {
    const named = Object.fromEntries(args.map((a, i) => [i + 1, a]));
    return {
      bind: (...next: unknown[]) => prepare(sql, next),
      first: async () => sqlite.prepare(sql).get(named) ?? null,
      run: async () => ({ meta: { changes: sqlite.prepare(sql).run(named).changes } }),
    };
  };
  db = { prepare } as unknown as D1Database;
});

const T0 = new Date("2027-01-02T12:00:00Z");
const later = (hours: number) => new Date(T0.getTime() + hours * 3_600_000);
const github: GithubConfig = { repo: { owner: "o", name: "r" }, slug: "o/r", token: "t" };
const fault = (over: Partial<Fault> = {}): Fault => ({
  origin: "browser", kind: "crash", name: "TypeError", place: "diner", message: "t is undefined SECRET", stack: "at Kt (x.js:1:2)",
  browser: "Safari on iOS", version: "v1.19.0", commit: "24213b0", builtAt: "2027-01-01T10:00Z", ...over,
});

/** A GitHub that remembers its one issue and what it was asked. */
function fakeGithub(issue: Record<string, unknown> = {}) {
  const calls: { method: string; url: string; body: Record<string, unknown> | undefined }[] = [];
  const state: Record<string, unknown> = { number: 7, state: "open", body: "", ...issue };
  const send = (async (url: string, init: RequestInit) => {
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    calls.push({ method: init.method!, url, body });
    if (init.method !== "GET" && !url.endsWith("/comments")) Object.assign(state, body);
    return new Response(JSON.stringify(state), { status: 200 });
  }) as unknown as typeof fetch;
  return { calls, state, send };
}

const words = (n: number) => `broke on ${String.fromCharCode(97 + (n % 26)).repeat(3)}${String.fromCharCode(97 + Math.floor(n / 26)).repeat(3)}`;

describe("recordFault", () => {
  it("counts one bug on one row across builds and browsers", async () => {
    await recordFault(db, fault(), T0);
    await recordFault(db, fault({ message: "e is undefined SECRET", version: "v1.20.0", browser: "Chrome on Windows" }), later(1));
    const row = await recordFault(db, fault(), later(2));
    expect(row).toMatchObject({ count: 3, first_version: "v1.19.0", last_seen: later(2).toISOString(), issue_number: null });
    expect(JSON.parse(row!.browsers)).toEqual({ "Safari on iOS": 2, "Chrome on Windows": 1 });
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM faults").get()).toEqual({ n: 1 });
  });

  it("keeps the Worker's routes apart and gives it no browser", async () => {
    const server = fault({ origin: "worker", kind: "server", browser: null, place: "POST /api/guess" });
    expect(fingerprintOf(server)).not.toBe(fingerprintOf({ ...server, place: "GET /api/daily" }));
    expect((await recordFault(db, server, T0))!.browsers).toBe("{}");
  });

  it("stops adding rows at the day's ceiling, and still counts the known ones", async () => {
    for (let i = 0; i < MAX_NEW_ROWS; i++) await recordFault(db, fault({ message: words(i) }), T0);
    expect(await recordFault(db, fault({ message: "one too many" }), T0)).toBeNull();
    expect((await recordFault(db, fault({ message: words(0) }), T0))!.count).toBe(2);
    expect(await recordFault(db, fault({ message: "one too many" }), later(24))).not.toBeNull();
  });
});

describe("the issue", () => {
  it("never carries the message or the stack", async () => {
    const row = (await recordFault(db, fault(), T0))!;
    const all = faultTitle(row) + faultBody(row);
    expect(all).not.toMatch(/SECRET|x\.js/);
    expect(all).toContain(row.fingerprint);
  });

  it("replaces its own table and leaves your notes", async () => {
    const row = (await recordFault(db, fault(), T0))!;
    const body = `My note\n${faultBody(row)}after`;
    const next = withTable(body, faultTable({ ...row, count: 9 }));
    expect(next).toContain("9 times");
    expect(next.startsWith("My note\n") && next.endsWith("after")).toBe(true);
    expect(withTable("no markers", "x")).toBe("no markers");
  });
});

describe("syncFault", () => {
  it("files once, then waits an hour and updates the same issue", async () => {
    const gh = fakeGithub();
    const see = async (at: Date) => syncFault(db, (await recordFault(db, fault(), at))!, fault().builtAt, github, at, gh.send);
    await see(T0);
    await see(later(0.5));
    expect(gh.calls.map((c) => c.method)).toEqual(["POST"]);
    expect(gh.calls[0].body!.labels).toEqual(["bug", "auto-report"]);
    await see(later(2));
    expect(gh.calls.map((c) => c.method)).toEqual(["POST", "GET", "PATCH"]);
    expect(gh.calls[2].url).toMatch(/\/issues\/7$/);
    expect(gh.calls[2].body!.body).toContain("3 times");
  });

  it("files one issue when two sightings land together", async () => {
    const gh = fakeGithub();
    const row = (await recordFault(db, fault(), T0))!;
    await Promise.all([1, 2].map(() => syncFault(db, row, "", github, T0, gh.send)));
    expect(gh.calls).toHaveLength(1);
  });

  it("tries again an hour after GitHub refuses", async () => {
    const row = (await recordFault(db, fault(), T0))!;
    const down = (async () => new Response("{}", { status: 503 })) as unknown as typeof fetch;
    await expect(syncFault(db, row, "", github, T0, down)).rejects.toThrow("503");
    const gh = fakeGithub();
    await syncFault(db, row, "", github, later(2), gh.send);
    expect(gh.calls).toHaveLength(1);
  });

  it("opens no more than the day's ceiling, and files the rest the next day", async () => {
    const gh = fakeGithub();
    for (let i = 0; i <= MAX_NEW_ISSUES; i++) await syncFault(db, (await recordFault(db, fault({ message: words(i) }), T0))!, "", github, T0, gh.send);
    expect(gh.calls).toHaveLength(MAX_NEW_ISSUES);
    const left = (await recordFault(db, fault({ message: words(MAX_NEW_ISSUES) }), later(24)))!;
    await syncFault(db, left, "", github, later(24), gh.send);
    expect(gh.calls).toHaveLength(MAX_NEW_ISSUES + 1);
  });

  it("reopens a fixed bug only for a build made after the close", async () => {
    const closed = { state: "closed", state_reason: "completed", closed_at: "2027-01-02T13:00:00Z" };
    for (const [builtAt, methods] of [["2027-01-01T10:00Z", ["GET"]], ["2027-01-02T14:00Z", ["GET", "PATCH", "POST"]]] as const) {
      sqlite.exec("DELETE FROM faults");
      const row = (await recordFault(db, fault(), T0))!;
      const gh = fakeGithub(closed);
      await syncFault(db, { ...row, issue_number: 7 }, builtAt, github, later(3), gh.send);
      expect(gh.calls.map((c) => c.method)).toEqual(methods);
    }
    expect(cameBack({ ...closed, state_reason: "not_planned" }, "2027-01-02T14:00Z")).toBe(false);
    expect(cameBack(closed, "")).toBe(false);
  });
});
