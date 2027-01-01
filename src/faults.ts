// Tell the kitchen about an error a player hit. Which ones count is
// shared/faults.ts; the Worker groups them and files a GitHub issue
// (worker/faults.ts).
//
// Nothing here may throw, or slow the game down: a report is one request with
// no answer read. Nothing in it says who was playing.

import { buildVersionName, shortCommit } from "../shared/build";
import { cleanMessage, cleanStack, worthReporting, type BrowserFaultKind, type FaultReport } from "../shared/faults";

/** A page stuck in a loop says so a few times, never a thousand. */
const MAX_PER_PAGE = 5;
const told = new Set<string>();

function screen(): FaultReport["screen"] {
  if (window.location.pathname.startsWith("/admin")) return "admin";
  return new URLSearchParams(window.location.search).has("bar") ? "bar" : "diner";
}

/**
 * Report an error, once per page load. `caught` is false for what reaches
 * `window`, where other people's scripts raise theirs too.
 */
export function reportFault(kind: BrowserFaultKind, error: unknown, caught = true): void {
  try {
    if (!(error instanceof Error)) return;
    const facts = { name: error.name, message: error.message, stack: error.stack ?? "" };
    if (!worthReporting(facts, caught)) return;
    const key = `${facts.name}: ${facts.message}`;
    if (told.has(key) || told.size >= MAX_PER_PAGE) return;
    told.add(key);
    const report: FaultReport = {
      kind,
      name: facts.name,
      message: cleanMessage(facts.message),
      stack: cleanStack(facts.stack),
      screen: screen(),
      version: buildVersionName(__BUILD__.version),
      commit: shortCommit(__BUILD__.commit),
      builtAt: __BUILD__.time,
    };
    void fetch("/api/faults", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(report),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // A report that fails is lost. The game carries on.
  }
}

/** Listen for what nothing else caught. Takes over from the inline script in index.html. */
export function watchForFaults(): void {
  (window as { faultsWatched?: boolean }).faultsWatched = true;
  window.addEventListener("error", (e) => reportFault("uncaught", e.error, false));
  window.addEventListener("unhandledrejection", (e) => reportFault("uncaught", e.reason, false));
}
