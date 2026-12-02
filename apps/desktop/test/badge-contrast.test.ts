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
const tones = readFileSync(join(STYLES, "tones.css"), "utf8");
/** The --tone tones.css gives the badge (STORY-79 routes each status colour through the tone map). */
const badgeTone = /((?:[^{}]*,\s*)?\.badge-review\s*(?:,[^{}]*)?)\{\s*--tone:\s*var\((--[a-z0-9-]+)\)/.exec(tones)?.[2];

describe("the Review badge colour", () => {
  // Spec change (STORY-79 review): the badge draws its text and border with var(--tone), and tones.css sets its tone
  // to --warn; the colour is the same token as before.
  it("is the --warn token, for the text and its border", () => {
    expect(badge).toContain("color: var(--tone)");
    expect(badge).toContain("border: 1px solid var(--tone)");
    expect(badgeTone).toBe("--warn");
  });

  it.each(Object.entries(THEMES))("meets 4.5:1 on every row surface in the %s theme", (_theme, t) => {
    const warn = t["warn"] as Rgba;
    for (const surface of ["bg", "side", "row"]) {
      expect(contrast(warn, t[surface] as Rgba), surface).toBeGreaterThanOrEqual(4.5);
    }
  });
});
