import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { devVarNames } from "./devvars";

const text = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");

describe("local secrets", () => {
  it("names what the file sets, and nothing it comments out", () => {
    expect(devVarNames("A_KEY=one\r\n# B_KEY=two\n\nC_KEY=\n D2 = x=y\n")).toEqual(["A_KEY", "C_KEY", "D2"]);
  });

  it("finds the two that /admin needs in the example file", () => {
    expect(devVarNames(text(".dev.vars.example"))).toEqual(expect.arrayContaining(["ADMIN_PASSWORD", "SESSION_SECRET"]));
  });

  // Undeclared, every one of them is undefined in `npm run dev` and nobody can sign in.
  it("reach the dev Worker through vite.config.ts", () => {
    expect(text("vite.config.ts")).toMatch(/devVarNames\(readFileSync\("\.dev\.vars"/);
    expect(text("vite.config.ts")).toContain("...localSecrets()");
  });
});
