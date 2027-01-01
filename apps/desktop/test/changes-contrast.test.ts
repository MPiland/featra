import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contrast, type Rgba } from "../e2e/contrast.ts";
import { STYLES, THEMES } from "./token-colours.ts";

/**
 * STORY-26: the words of the Changes pane meet 4.5:1 (WCAG AA) in both themes: an added and a removed line on its own
 * colour, and the letter and counts of a file's row, at rest and under the pointer or chosen. Reads the shipped tokens.
 */
describe("the Changes pane's colours", () => {
  it.each(Object.entries(THEMES))("meet 4.5:1 in the %s theme", (_, t) => {
    const pairs = [
      ["add-tx", "add-bg"],
      ["del-tx", "del-bg"],
      ...["add-tx", "del-tx", "tx2", "tx3"].flatMap((text) => ["bg", "side", "row"].map((bg) => [text, bg])),
    ];
    for (const [text = "", bg = ""] of pairs) {
      expect(contrast(t[text] as Rgba, t[bg] as Rgba), `${text} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(["add-bg", "add-tx", "del-bg", "del-tx"])("the dark theme's two blocks agree on --%s", (token) => {
    const tokens = readFileSync(join(STYLES, "tokens.css"), "utf8");
    const values = [...tokens.matchAll(new RegExp(`--${token}:\\s*(#[0-9a-f]{6})`, "gi"))].map((m) => m[1]);
    expect(values).toHaveLength(3);
    expect(values[1]).toBe(values[2]);
  });
});
