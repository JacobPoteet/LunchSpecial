// What an error report may say, and which errors earn one. PURE.
//
// The browser half is src/faults.ts, the Worker half worker/faults.ts. The
// route that takes a report is public, so everything that reaches the public
// GitHub issue comes from a closed set or is a number. The raw message and
// stack stay in D1.

/** How the browser came by an error. `server` is the Worker's own. */
export const BROWSER_FAULT_KINDS = ["crash", "boot", "uncaught", "guess", "load", "reply"] as const;
export type BrowserFaultKind = (typeof BROWSER_FAULT_KINDS)[number];
export type FaultKind = BrowserFaultKind | "server";

export const FAULT_SCREENS = ["diner", "bar", "admin"] as const;
export type FaultScreen = (typeof FAULT_SCREENS)[number];

/** What each kind meant for the person playing, as the issue puts it. */
export const FAULT_EFFECT: Record<FaultKind, string> = {
  crash: "The page crashed and showed the reload sign",
  boot: "The game failed while starting",
  uncaught: "An error nothing handled; the page stayed up",
  guess: "A guess failed",
  load: "The round failed to load",
  reply: "The server answered with something unreadable",
  server: "The API answered 500",
};

export const FAULT_LIMITS = { message: 500, stack: 2400, body: 8000 } as const;

/** What the browser posts. */
export interface FaultReport {
  kind: BrowserFaultKind;
  name: string;
  message: string;
  stack: string;
  screen: FaultScreen;
  version: string;
  commit: string;
  /** When the bundle was built, so a fixed bug seen in an old tab isn't a regression. */
  builtAt: string;
}

/** Names worth printing. Anything else a browser sends reads as `Error`. */
const KNOWN_NAMES = new Set([
  "Error", "TypeError", "RangeError", "ReferenceError", "SyntaxError", "URIError", "EvalError", "AggregateError",
  "InvalidStateError", "QuotaExceededError", "SecurityError", "NotSupportedError", "DataCloneError", "NotFoundError",
  "HierarchyRequestError", "InvalidCharacterError", "OperationError", "UnknownError",
]);

export const knownName = (name: string): string => (KNOWN_NAMES.has(name) ? name : "Error");

/** The network, a closed tab, or the browser's own rules: nothing a fix in this repo would change. */
const NOT_OURS_NAMES = new Set(["AbortError", "NotAllowedError", "TimeoutError", "NetworkError"]);
const NOT_OURS = /^script error\.?$|resizeobserver loop|failed to fetch|load failed|networkerror|dynamically imported module|importing a module script/i;

/** A frame inside one of our own files: a built chunk, or a source file under the dev server. */
const OUR_FRAME = /\/(?:assets\/[\w.-]+\.js|(?:src|shared)\/[\w./-]+\.tsx?)/;
const EXTENSION = /\b(?:chrome|moz|safari-web|safari|ms-browser)-extension:/;

/**
 * Whether an error is worth a report. `caught` is one our own code was handed
 * (a boundary, a catch block). One from `window` has to name a file of ours in
 * its stack, since extensions and injected scripts raise theirs there too.
 */
export function worthReporting(error: { name: string; message: string; stack: string }, caught: boolean): boolean {
  if (NOT_OURS_NAMES.has(error.name) || NOT_OURS.test(error.message.trim())) return false;
  if (EXTENSION.test(error.stack)) return false;
  return caught || OUR_FRAME.test(error.stack);
}

/** JSON.parse quotes the text it choked on, which may be anything. Keep the complaint alone. */
export function cleanMessage(message: string): string {
  return message
    .replace(/"[\s\S]*" is not valid JSON/, "(text) is not valid JSON")
    .replace(/\bhttps?:\/\/[^\s)]+/g, (url) => url.split(/[?#]/)[0])
    .slice(0, FAULT_LIMITS.message);
}

/** Frames without the query a dev server or a share link puts on a URL, and without the message on top. */
export function cleanStack(stack: string): string {
  return stack
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /:\d+:\d+\)?$/.test(line))
    .slice(0, 15)
    .map((line) => line.replace(/\?[^:\s)]*/g, ""))
    .join("\n")
    .slice(0, FAULT_LIMITS.stack);
}

/** Two-letter words English needs; any other name this short is the minifier's, and changes per build. */
const SHORT_WORDS = new Set(["a", "an", "as", "at", "be", "by", "if", "in", "is", "it", "no", "of", "on", "or", "to"]);

/**
 * The part of a message that holds still between two builds and two players:
 * no addresses, counts or minified names. React's numbered errors keep their
 * number, which is all that tells them apart.
 */
export function messageShape(message: string): string {
  return message
    .replace(/\bhttps?:\/\/\S+/g, "URL")
    .replace(/(?<![#\w])\d+/g, "N")
    .replace(/(?<![\w$])[A-Za-z_$][\w$]?(?![\w$])/g, (word) => (word === "N" || SHORT_WORDS.has(word) ? word : "_"))
    .replace(/\s+/g, " ")
    .trim();
}

/** `Safari on iOS`, out of a closed set. Order matters: every browser claims to be the ones before it. */
export function browserOf(userAgent: string): string {
  const family =
    /\bdiscord\//i.test(userAgent) ? "Discord app"
    : /\bEdg(?:A|iOS)?\//.test(userAgent) ? "Edge"
    : /\bOPR\//.test(userAgent) ? "Opera"
    : /SamsungBrowser\//.test(userAgent) ? "Samsung Internet"
    : /\b(?:Firefox|FxiOS)\//.test(userAgent) ? "Firefox"
    : /\b(?:Chrome|CriOS)\//.test(userAgent) ? "Chrome"
    : /\bSafari\/|AppleWebKit\//.test(userAgent) ? "Safari"
    : "Unknown browser";
  const system =
    /\b(?:iPhone|iPad|iPod)\b/.test(userAgent) ? "iOS"
    : /\bAndroid\b/.test(userAgent) ? "Android"
    : /\bWindows\b/.test(userAgent) ? "Windows"
    : /\bMac OS X\b/.test(userAgent) ? "macOS"
    : /\bCrOS\b/.test(userAgent) ? "ChromeOS"
    : /\bLinux\b/.test(userAgent) ? "Linux"
    : "an unknown system";
  return `${family} on ${system}`;
}

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.slice(0, max) : "");

/** A posted report, or null when it isn't one. */
export function parseFaultReport(raw: unknown, now: Date): FaultReport | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const kind = BROWSER_FAULT_KINDS.find((k) => k === r.kind);
  const screen = FAULT_SCREENS.find((s) => s === r.screen);
  const message = cleanMessage(text(r.message, 4000)).trim();
  if (!kind || !screen || !message) return null;
  const version = text(r.version, 20);
  const commit = text(r.commit, 40).toLowerCase();
  const builtAt = text(r.builtAt, 20);
  const built = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/.test(builtAt) ? Date.parse(builtAt) : NaN;
  return {
    kind,
    screen,
    message,
    name: knownName(text(r.name, 60)),
    stack: cleanStack(text(r.stack, FAULT_LIMITS.body)),
    version: /^v\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(version) ? version : "",
    commit: /^[0-9a-f]{7,40}$/.test(commit) ? commit : "",
    // A build from the future would count every sighting as a regression.
    builtAt: built <= now.getTime() ? builtAt : "",
  };
}
