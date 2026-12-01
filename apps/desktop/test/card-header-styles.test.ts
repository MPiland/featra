import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { STYLES } from "./token-colours.ts";

/**
 * STORY-79 AC1 and AC4 over the shipped CSS: the card pane's title is at the large type size, the ladder is a stepper
 * that marks its current step, and More opens its menu under itself at the bar's right edge.
 */
const sheet = (f: string) => readFileSync(join(STYLES, f), "utf8");
const rule = (css: string, selector: string) => {
  const at = css.indexOf(`${selector} {`);
  return at < 0 ? "" : css.slice(at, css.indexOf("}", at));
};

describe("the card pane's header", () => {
  it("draws the title at the large type size", () => {
    expect(rule(sheet("card-pane.css"), ".card-title")).toMatch(/font-size:\s*var\(--text-lg\)/);
  });

  it("draws the ladder as one row of steps joined by a line, the current one in bold", () => {
    const css = sheet("card-evidence.css");
    expect(rule(css, ".ladder")).toMatch(/display:\s*flex/);
    expect(rule(css, ".ladder-step + .ladder-step::before")).toMatch(/background:\s*var\(--line\)/);
    expect(rule(css, '.ladder-step[aria-current="step"]')).toMatch(/font-weight:\s*var\(--weight-semibold\)/);
  });

  it("opens More's menu below it, on its right edge", () => {
    const more = rule(sheet("card-evidence.css"), ".card-more .menu.card-more-menu");
    expect(more).toMatch(/right:\s*0/);
    expect(more).toMatch(/top:\s*calc\(100% \+ var\(--space-1\)\)/);
  });
});
