import { describe, expect, it } from "vitest";
import { browserOf, cleanMessage, cleanStack, messageShape, parseFaultReport, worthReporting } from "./faults";

const NOW = new Date("2027-01-02T12:00:00Z");
const ours = "TypeError: x\n    at Kt (https://lunchspecial.app/assets/index-BTrzcan_.js:9:1234)";
const sent = {
  kind: "crash", name: "TypeError", message: "t is undefined", stack: ours, screen: "diner",
  version: "v1.19.0", commit: "24213b0", builtAt: "2027-01-01T10:00Z",
};

describe("worthReporting", () => {
  const err = (over: object) => ({ name: "TypeError", message: "t is undefined", stack: ours, ...over });

  it("keeps an error from our own files", () => {
    expect(worthReporting(err({}), false)).toBe(true);
    expect(worthReporting(err({ stack: "at App (http://localhost:5173/src/App.tsx?t=1:3:4)" }), false)).toBe(true);
  });

  it("drops a stranger's script off window, but trusts our own catch", () => {
    const stack = "at inject (https://cdn.example/x.js:1:1)";
    expect(worthReporting(err({ stack }), false)).toBe(false);
    expect(worthReporting(err({ stack }), true)).toBe(true);
  });

  it("drops extensions even when our code is further down", () => {
    expect(worthReporting(err({ stack: `at a (chrome-extension://abc/x.js:1:1)\n${ours}` }), true)).toBe(false);
  });

  it.each([
    { name: "AbortError" }, { message: "Failed to fetch" }, { message: "Load failed" }, { message: "Script error." },
    { message: "ResizeObserver loop completed with undelivered notifications." },
    { message: "Failed to fetch dynamically imported module: https://lunchspecial.app/assets/es-1.js" },
  ])("drops the network and the browser's own noise: %o", (over) => {
    expect(worthReporting(err(over), true)).toBe(false);
  });
});

describe("messageShape", () => {
  it("is the same across two builds and two counts", () => {
    expect(messageShape("t is not a function")).toBe(messageShape("e is not a function"));
    expect(messageShape("undefined is not an object (evaluating 'Kt.map')")).toBe(messageShape("undefined is not an object (evaluating 'n.map')"));
    expect(messageShape("row 12 of 90")).toBe(messageShape("row 3 of 4"));
  });

  it("still tells two bugs apart", () => {
    expect(messageShape("Cannot read properties of undefined (reading 'map')")).not.toBe(messageShape("Cannot read properties of undefined (reading 'slug')"));
    expect(messageShape("Minified React error #185; visit https://react.dev/errors/185")).not.toBe(messageShape("Minified React error #310; visit https://react.dev/errors/310"));
  });
});

describe("cleaning", () => {
  it("drops the text JSON.parse choked on, and query strings", () => {
    expect(cleanMessage(`Unexpected token 'h', "hello there" is not valid JSON`)).toBe("Unexpected token 'h', (text) is not valid JSON");
    expect(cleanMessage("bad https://lunchspecial.app/?preview=secret")).toBe("bad https://lunchspecial.app/");
  });

  it("keeps frames from every engine, without the message or queries", () => {
    expect(cleanStack(`${ours}\nKt@https://lunchspecial.app/assets/index-B.js:9:12\n  at App (http://localhost:5173/src/App.tsx?t=99:3:4)`)).toBe(
      "at Kt (https://lunchspecial.app/assets/index-BTrzcan_.js:9:1234)\nKt@https://lunchspecial.app/assets/index-B.js:9:12\nat App (http://localhost:5173/src/App.tsx:3:4)",
    );
  });
});

describe("browserOf", () => {
  it.each([
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", "Safari on iOS"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0", "Edge on Windows"],
    ["Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36", "Chrome on Android"],
    ["Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) discord/1.0.9 Chrome/130 Electron/33 Safari/537.36", "Discord app on Windows"],
    ["<b>hello</b>", "Unknown browser on an unknown system"],
  ])("%s", (ua, name) => expect(browserOf(ua)).toBe(name));
});

describe("parseFaultReport", () => {
  it("takes a real report", () => {
    expect(parseFaultReport(sent, NOW)).toMatchObject({ kind: "crash", name: "TypeError", version: "v1.19.0", commit: "24213b0", builtAt: "2027-01-01T10:00Z" });
  });

  it("refuses an unknown kind or screen, and an empty message", () => {
    for (const over of [{ kind: "server" }, { screen: "kitchen" }, { message: " " }, { message: 4 }]) expect(parseFaultReport({ ...sent, ...over }, NOW)).toBeNull();
    for (const raw of [null, "x", 4, []]) expect(parseFaultReport(raw, NOW)).toBeNull();
  });

  it("blanks anything that isn't what it says, so none of it reaches the issue", () => {
    expect(parseFaultReport({ ...sent, name: "Buy@now", version: "v1 [x](http://e)", commit: "zzzzzzz", builtAt: "2031-01-01T10:00Z" }, NOW)).toMatchObject({
      name: "Error", version: "", commit: "", builtAt: "",
    });
  });
});
