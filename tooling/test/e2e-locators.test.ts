import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO } from "./run.ts";

/**
 * BUG-54: a role name without `exact: true` matches any name that contains it, ignoring case. The composer's Stop
 * locator found the project switcher, "Switch project: featra-draft-e2e-HisTOP", whose random folder suffix held
 * "sTOP". Every e2e locator for the Stop button names it exactly.
 */
const E2E = join(REPO, "apps", "desktop", "e2e");

/** Each `{ name: "Stop" ... }` locator option that leaves out `exact: true`, as `file:line`. */
function looseStops(file: string, text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(/\{\s*name:\s*"Stop"([^}]*)\}/g)) {
    if (/\bexact:\s*true\b/.test(match[1] ?? "")) continue;
    found.push(`${file}:${text.slice(0, match.index).split("\n").length}`);
  }
  return found;
}

const sources = (): string[] =>
  readdirSync(E2E, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));

describe("the e2e Stop locators (BUG-54)", () => {
  it("finds a Stop locator that a name containing 'stop' would satisfy, and passes an exact one", () => {
    const sample = [
      'page.getByRole("button", { name: "Stop" });',
      'box(page).getByRole("button", { name: "Stop", exact: true });',
      'page.getByRole("button", {',
      '  name: "Stop",',
      "});",
    ].join("\n");
    expect(looseStops("sample.ts", sample)).toEqual(["sample.ts:1", "sample.ts:3"]);
  });

  it("name the Stop button exactly in every e2e file", () => {
    const loose = sources().flatMap((f) => looseStops(f.replaceAll("\\", "/"), readFileSync(join(E2E, f), "utf8")));
    expect(loose).toEqual([]);
  });
});
