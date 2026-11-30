import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contrast, type Rgba } from "../e2e/contrast.ts";
import { STYLES, THEMES } from "./token-colours.ts";

/**
 * STORY-8 review ruling 9: the Review badge's text colour is a token that meets 4.5:1 (11px is small text) on every
 * surface a Work row can have, in both themes. Reads the shipped CSS, so a changed token or rule fails here.
 */
const work = readFileSync(join(STYLES, "work.css"), "utf8");
const badge = /\.badge-review\s*\{[^}]*\}/.exec(work)?.[0] ?? "";

describe("the Review badge colour", () => {
  it("is the --warn token, for the text and its border", () => {
    expect(badge).toContain("color: var(--warn)");
    expect(badge).toContain("border: 1px solid var(--warn)");
  });

  it.each(Object.entries(THEMES))("meets 4.5:1 on every row surface in the %s theme", (_theme, t) => {
    const warn = t["warn"] as Rgba;
    for (const surface of ["bg", "side", "row"]) {
      expect(contrast(warn, t[surface] as Rgba), surface).toBeGreaterThanOrEqual(4.5);
    }
  });
});
