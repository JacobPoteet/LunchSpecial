// Errors, grouped in D1 and filed to GitHub as one issue each.
//
// POST /api/faults brings the browser's (worker/routes/faults.ts) and
// app.onError the Worker's own. What may be said in public is shared/faults.ts's
// rule: the repo is public and so is the route, so an issue holds closed sets
// and numbers, never the message.
//
// A row talks to GitHub at most once an hour, when someone hits the error
// again. That one turn either files the issue, or brings its table up to date
// and reopens it if the bug came back in a build made after it was closed.

import { FAULT_EFFECT, messageShape, type FaultKind } from "../shared/faults";
import { fnv1a } from "./game";
import { GITHUB_API, githubHeaders, type GithubConfig } from "./github";

export interface Fault {
  origin: "browser" | "worker";
  kind: FaultKind;
  name: string;
  /** The screen, or the route's pattern. Never a path someone typed. */
  place: string;
  message: string;
  stack: string;
  /** `Safari on iOS`, or null for the Worker's own. */
  browser: string | null;
  version: string;
  commit: string;
  /** ISO time the failing build was made, "" when unknown. */
  builtAt: string;
}

export interface FaultRow {
  fingerprint: string;
  origin: "browser" | "worker";
  kind: FaultKind;
  name: string;
  place: string;
  browsers: string;
  count: number;
  first_version: string;
  last_version: string;
  commit_sha: string;
  first_seen: string;
  last_seen: string;
  filed_at: string | null;
  issue_number: number | null;
}

/** The public route's ceilings: rows a day it may add, and issues a day they may open. */
export const MAX_NEW_ROWS = 200;
export const MAX_NEW_ISSUES = 5;
const SYNC_MS = 60 * 60_000;

/** One id per bug. The Worker's include the route; a browser's stack moves with each build, so it is left out. */
export function fingerprintOf(fault: Pick<Fault, "origin" | "name" | "place" | "message">): string {
  const where = fault.origin === "worker" ? fault.place : "";
  return fnv1a([fault.origin, where, fault.name, messageShape(fault.message)].join("|")).toString(16).padStart(8, "0");
}

/** Count one sighting. Null when today's ceiling on new errors is spent. */
export async function recordFault(db: D1Database, fault: Fault, now: Date): Promise<FaultRow | null> {
  const at = now.toISOString();
  return db
    .prepare(
      `INSERT INTO faults (fingerprint, origin, kind, name, place, message, stack, browsers, first_version, last_version, commit_sha, first_seen, last_seen)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, CASE WHEN ?8 IS NULL THEN '{}' ELSE json_object(?8, 1) END, ?9, ?9, ?10, ?11, ?11
       WHERE EXISTS (SELECT 1 FROM faults WHERE fingerprint = ?1)
          OR (SELECT COUNT(*) FROM faults WHERE first_seen >= ?12) < ?13
       ON CONFLICT (fingerprint) DO UPDATE SET
         kind = excluded.kind, place = excluded.place, message = excluded.message, stack = excluded.stack,
         browsers = CASE WHEN ?8 IS NULL THEN browsers
           ELSE json_set(browsers, '$."' || ?8 || '"', COALESCE(json_extract(browsers, '$."' || ?8 || '"'), 0) + 1) END,
         count = count + 1, last_version = excluded.last_version, commit_sha = excluded.commit_sha, last_seen = excluded.last_seen
       RETURNING fingerprint, origin, kind, name, place, browsers, count, first_version, last_version, commit_sha, first_seen, last_seen, filed_at, issue_number`,
    )
    .bind(
      fingerprintOf(fault), fault.origin, fault.kind, fault.name, fault.place, fault.message, fault.stack,
      fault.browser, fault.version, fault.commit, at, at.slice(0, 10), MAX_NEW_ROWS,
    )
    .first<FaultRow>();
}

const START = "<!-- fault:start -->";
const END = "<!-- fault:end -->";
const build = (version: string) => version || "a build with no version";
const day = (iso: string) => iso.slice(0, 10);

/** The table, between markers so a later sighting can replace it and leave your notes alone. */
export function faultTable(row: FaultRow): string {
  const browsers = Object.entries(JSON.parse(row.browsers) as Record<string, number>).sort((a, b) => b[1] - a[1]);
  const rows: [string, string][] = [
    ["Effect", FAULT_EFFECT[row.kind]],
    ["Error", `\`${row.name}\``],
    ["Where", row.origin === "worker" ? `Worker, \`${row.place}\`` : `Browser, ${row.place} screen`],
    ["Seen", row.count === 1 ? "Once" : `${row.count} times`],
    ["First seen", `${day(row.first_seen)} in ${build(row.first_version)}`],
    ["Last seen", `${day(row.last_seen)} in ${build(row.last_version)}`],
  ];
  if (browsers.length) rows.push(["Browsers", browsers.map(([name, n]) => `${name} (${n})`).join(", ")]);
  return [START, "| | |", "| --- | --- |", ...rows.map(([k, v]) => `| ${k} | ${v.replace(/\|/g, "\\|")} |`), END].join("\n");
}

export function faultTitle(row: FaultRow): string {
  const where = row.origin === "worker" ? `in ${row.place}` : `on the ${row.place} screen`;
  return `[Auto] ${row.name} ${where} (${row.fingerprint})`;
}

export function faultBody(row: FaultRow): string {
  return `${faultTable(row)}

The Worker filed this. The message and stack are private; read them with \`npm run fault -- ${row.fingerprint}\`.
`;
}

/** The body with its table brought up to date. Unchanged when someone took the markers out. */
export function withTable(body: string, table: string): string {
  const from = body.indexOf(START);
  const to = body.indexOf(END);
  return from === -1 || to < from ? body : body.slice(0, from) + table + body.slice(to + END.length);
}

/**
 * Whether a sighting means the fix didn't hold: the issue was closed as done
 * and the failing build was made after that. An old tab still running the old
 * build doesn't count, nor does an issue closed as not planned.
 */
export function cameBack(issue: { state?: unknown; state_reason?: unknown; closed_at?: unknown }, builtAt: string): boolean {
  if (issue.state !== "closed" || issue.state_reason === "not_planned" || issue.state_reason === "duplicate") return false;
  return typeof issue.closed_at === "string" && Date.parse(builtAt) > Date.parse(issue.closed_at);
}

/** File the row's issue, or bring it up to date. One turn an hour for each row. */
export async function syncFault(db: D1Database, row: FaultRow, builtAt: string, github: GithubConfig, now: Date, send: typeof fetch = fetch): Promise<void> {
  const at = now.toISOString();
  // The claim: of two sightings in the same instant, one talks to GitHub.
  const claim = await db
    .prepare("UPDATE faults SET synced_at = ?1 WHERE fingerprint = ?2 AND (synced_at IS NULL OR synced_at < ?3)")
    .bind(at, row.fingerprint, new Date(now.getTime() - SYNC_MS).toISOString())
    .run();
  if (claim.meta.changes !== 1) return;

  const issues = `${GITHUB_API}/repos/${github.slug}/issues`;
  const call = async (url: string, method: string, body?: unknown) => {
    const res = await send(url, {
      method,
      headers: { ...githubHeaders(github.token), "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    return (await res.json()) as Record<string, unknown>;
  };

  if (row.issue_number === null) {
    const today = await db.prepare("SELECT COUNT(*) AS n FROM faults WHERE filed_at >= ?1").bind(day(at)).first<{ n: number }>();
    if ((today?.n ?? 0) >= MAX_NEW_ISSUES) return;
    const made = await call(issues, "POST", { title: faultTitle(row), body: faultBody(row), labels: ["bug", "auto-report"] });
    if (typeof made.number !== "number") throw new Error("GitHub answered without an issue number");
    await db.prepare("UPDATE faults SET issue_number = ?1, filed_at = ?2 WHERE fingerprint = ?3").bind(made.number, at, row.fingerprint).run();
    return;
  }

  const url = `${issues}/${row.issue_number}`;
  const issue = await call(url, "GET");
  const back = cameBack(issue, builtAt);
  if (issue.state !== "open" && !back) return;
  const body = withTable(typeof issue.body === "string" ? issue.body : "", faultTable(row));
  await call(url, "PATCH", back ? { body, state: "open" } : { body });
  if (back) await call(`${url}/comments`, "POST", { body: `This came back in ${build(row.last_version)}, a build made after the issue was closed.` });
}
