import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contrast, type Rgba } from "../e2e/contrast.ts";
import { STYLES, THEMES } from "./token-colours.ts";

/**
 * STORY-78: a primary button's fill (--accbg) meets 3:1 (WCAG 1.4.11) on every surface a button sits on, in both
 * themes and under the pointer, and its text (--on-acc) meets 4.5:1 on the fill at rest and under the pointer. The STORY-82 review found the
 * dark fill at 2.99:1 on the window; the STORY-78 review found the dark hover fill at 2.69:1 on a dialog. Reads the shipped tokens; e2e/one-set-of-controls.spec.ts measures the rendered button.
 */
const SURFACES = ["bg", "side", "row", "menu"] as const;

describe("a primary button's colours", () => {
  it.each(Object.entries(THEMES))(
    "the fill meets 3:1 on the window, sidebar, rows and dialogs, at rest and under the pointer, in the %s theme",
    (_, t) => {
      for (const fill of ["accbg", "accbg-hover"]) {
        for (const surface of SURFACES) {
          expect(contrast(t[fill] as Rgba, t[surface] as Rgba), `${fill} on ${surface}`).toBeGreaterThanOrEqual(3);
        }
      }
    },
  );

  it.each(Object.entries(THEMES))("its text meets 4.5:1 at rest and under the pointer in the %s theme", (_, t) => {
    for (const fill of ["accbg", "accbg-hover"]) {
      expect(contrast(t["on-acc"] ?? (THEMES.light["on-acc"] as Rgba), t[fill] as Rgba), fill).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });

  it.each(["accbg", "accbg-hover"])("the dark theme's two blocks (System and a pinned Dark) agree on --%s", (token) => {
    const tokens = readFileSync(join(STYLES, "tokens.css"), "utf8");
    const fills = [...tokens.matchAll(new RegExp(`--${token}:\\s*(#[0-9a-f]{6})`, "gi"))].map((m) => m[1]);
    expect(fills).toHaveLength(3);
    expect(fills[1]).toBe(fills[2]);
  });
});
