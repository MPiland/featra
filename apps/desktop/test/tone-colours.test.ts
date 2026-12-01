import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { STATUS_TONES, TONE_COLOURS } from "@featra/work-format/status-tones";
import { contrast, type Rgba } from "../e2e/contrast.ts";
import { STYLES, THEMES } from "./token-colours.ts";

/**
 * STORY-79 AC5 over the shipped CSS: each status tone means one thing across the app. tones.css sets each tone's colour
 * to the token work-format's tone map names, no two tones resolve to one colour in either theme, active work isn't the
 * warning colour, and every tone's text meets 4.5:1 on the surfaces a row or the card pane can have.
 */
const tones = readFileSync(join(STYLES, "tones.css"), "utf8");
const sheets = ["work.css", "work-story.css", "card-proof.css", "card-pane.css", "card-evidence.css"].map((f) =>
  readFileSync(join(STYLES, f), "utf8"),
);
const toneRule = (tone: string) => new RegExp(`\\.tone-${tone}\\s*\\{\\s*--tone:\\s*var\\((--[a-z0-9-]+)\\);\\s*\\}`);
const tokenOf = (tone: string) => toneRule(tone).exec(tones)?.[1];

describe("the tone map in the stylesheets", () => {
  it.each(STATUS_TONES)("draws %s in the token the map names", (tone) => {
    expect(tokenOf(tone)).toBe(TONE_COLOURS[tone]);
  });

  it("sets a tone's colour in tones.css only", () => {
    for (const css of sheets) expect(css).not.toMatch(/\.tone-[a-z]+\s*\{[^}]*--tone:/);
  });

  it("no longer draws a stage's label, a merged PR or a check in a colour of its own", () => {
    for (const css of sheets) {
      expect(css).not.toMatch(/\.st\.tone-review/);
      expect(css).not.toMatch(/\.pr-merged/);
      expect(css).not.toMatch(/\.checks-(passing|failing|pending)/);
    }
  });

  it.each(Object.entries(THEMES))("gives no two tones one colour in the %s theme", (_theme, t) => {
    const hex = STATUS_TONES.map((tone) => t[TONE_COLOURS[tone].slice(2)]?.join(","));
    expect(hex.every(Boolean)).toBe(true);
    expect(new Set(hex).size).toBe(hex.length);
    expect(t[TONE_COLOURS.active.slice(2)]).not.toEqual(t["warn"]);
  });

  it.each(Object.entries(THEMES))(
    "meets 4.5:1 for every tone on every row and pane surface in the %s theme",
    (_t, t) => {
      for (const tone of STATUS_TONES) {
        const colour = t[TONE_COLOURS[tone].slice(2)] as Rgba;
        for (const surface of ["bg", "side", "row"])
          expect(contrast(colour, t[surface] as Rgba), `${tone} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    },
  );
});
