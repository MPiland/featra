import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { STYLES } from "./token-colours.ts";

/**
 * STORY-79 AC1 and AC4 over the shipped CSS: the card pane's title is at the large type size, the ladder is a stepper
 * on one line that marks its current step, More opens its menu under itself at the bar's right edge, the agent's line
 * under the title gives way in a narrow pane, and a long check command wraps in its own line.
 */
const sheet = (f: string) => readFileSync(join(STYLES, f), "utf8");
const allSheets = () =>
  readdirSync(STYLES)
    .filter((f) => f.endsWith(".css"))
    .map(sheet)
    .join("\n");
/** The classes of the card's action bar (`data-actions="card"` with `role="group"`), as CardStageActions draws it. */
function actionBarClasses(): string[] {
  const source = readFileSync(join(STYLES, "../components/work/CardStageActions.tsx"), "utf8");
  const bar = /className="([^"]+)"\s+role="group"/.exec(source);
  return bar?.[1]?.split(/\s+/) ?? [];
}
const rule = (css: string, selector: string) => {
  const at = css.indexOf(`${selector} {`);
  return at < 0 ? "" : css.slice(at, css.indexOf("}", at));
};
/** A compound selector's specificity as [ids, classes and attributes, elements]. */
const specificity = (selector: string): [number, number, number] => [
  (selector.match(/#/g) ?? []).length,
  (selector.match(/\.|\[|:(?!:)/g) ?? []).length,
  (selector.match(/(^|[\s>+~])[a-z]/g) ?? []).length,
];
const outranks = (a: string, b: string) => {
  const [x, y] = [specificity(a), specificity(b)];
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && (x[i] ?? 0) > (y[i] ?? 0);
};

describe("the card pane's header", () => {
  it("draws the title at the large type size", () => {
    expect(rule(sheet("card-pane.css"), ".card-title")).toMatch(/font-size:\s*var\(--text-lg\)/);
  });

  // Regression (review of STORY-79): the title is in-place text, a button or a div, whose `font: inherit` reset
  // outranked `.card-title`, so it rendered at body size.
  it("sets the title's size with a rule that outranks the in-place text's font reset", () => {
    const css = sheet("card-pane.css");
    const title = ".inline-text.card-title";
    expect(rule(css, title)).toMatch(/font-size:\s*var\(--text-lg\)/);
    expect(rule(css, title)).toMatch(/font-weight:\s*var\(--weight-semibold\)/);
    expect(rule(css, "div.inline-text")).toMatch(/font:\s*inherit/);
    for (const reset of ["button.inline-text", "div.inline-text"]) expect(outranks(title, reset), reset).toBe(true);
  });

  it("draws the ladder as one row of steps joined by a line, the current one in bold", () => {
    const css = sheet("card-evidence.css");
    expect(rule(css, ".ladder")).toMatch(/display:\s*flex/);
    // Regression (review of STORY-79): it wrapped to two lines in the 400px pane. It keeps to one.
    expect(rule(css, ".ladder")).toMatch(/flex-wrap:\s*nowrap/);
    expect(rule(css, ".ladder-step")).toMatch(/white-space:\s*nowrap/);
    expect(rule(css, ".ladder-step + .ladder-step::before")).toMatch(/background:\s*var\(--line\)/);
    expect(rule(css, '.ladder-step[aria-current="step"]')).toMatch(/font-weight:\s*var\(--weight-semibold\)/);
  });

  // Regression (CI on the review of STORY-79): at the app's minimum size the one-line ladder was wider than the pane,
  // so the card scrolled sideways (e2e/card-pane). Each step shrinks, its label giving way with an ellipsis.
  it("lets the one-line ladder shrink to a narrow pane: each step's label gives way, its icon doesn't", () => {
    const css = sheet("card-evidence.css");
    expect(rule(css, ".ladder")).toMatch(/min-width:\s*0/);
    const step = rule(css, ".ladder-step");
    expect(step).toMatch(/min-width:\s*0/);
    expect(step).toMatch(/flex:\s*0 1 auto/);
    const label = rule(css, ".ladder-label");
    expect(label).toMatch(/overflow:\s*hidden/);
    expect(label).toMatch(/text-overflow:\s*ellipsis/);
    expect(label).toMatch(/min-width:\s*0/);
    expect(rule(css, ".ladder-step > svg")).toMatch(/flex:\s*none/);
    expect(rule(css, ".ladder-step + .ladder-step::before")).toMatch(/flex:\s*none/);
    const ladder = readFileSync(join(STYLES, "../components/work/EvidenceLadder.tsx"), "utf8");
    expect(ladder).toContain('<span className="ladder-label">');
  });
  it("opens More's menu below it, on its right edge", () => {
    const more = rule(sheet("card-evidence.css"), ".card-more .menu.card-more-menu");
    expect(more).toMatch(/right:\s*0/);
    expect(more).toMatch(/top:\s*calc\(100% \+ var\(--space-1\)\)/);
  });

  // Regression: the bar wore the pane's top-bar class, so it took that bar's padding, sticky place and spread-out
  // controls, and More wrapped to a second line at 1280×800 (work-layout.spec.ts).
  it("gives the action bar no class of the pane's top bar", () => {
    const classes = actionBarClasses();
    expect(classes).toContain("card-action-bar");
    const css = allSheets();
    for (const c of classes) {
      expect(rule(css, `.${c}`), c).not.toMatch(/position:\s*sticky/);
      expect(rule(css, `.${c}`), c).not.toMatch(/justify-content:\s*space-between/);
    }
  });

  // Spec change (review of STORY-79): the agent and model left the action bar for a line under the title; that line,
  // not the bar, now gives way in a narrow pane.
  it("keeps the agent's line under the title to one line: the agent and model's name gives way first", () => {
    const css = sheet("card-evidence.css");
    expect(rule(css, ".card-action-bar > .story-agent")).toBe("");
    const agent = rule(css, ".card-head > .story-agent");
    expect(agent).toMatch(/display:\s*flex/);
    expect(agent).toMatch(/min-width:\s*0/);
    expect(rule(css, ".card-head > .story-agent > *")).toMatch(/flex:\s*none/);
    const name = rule(css, ".card-head > .story-agent > .story-agent-name");
    expect(name).toMatch(/flex:\s*0 1 auto/);
    expect(name).toMatch(/text-overflow:\s*ellipsis/);
  });

  // Regression (review of STORY-79): a long check command widened the pane, which scrolled sideways.
  it("wraps a long check command inside its own line, so the pane never scrolls sideways", () => {
    const code = rule(sheet("card-proof.css"), ".checks-status code");
    expect(code).toMatch(/overflow-wrap:\s*anywhere/);
    expect(code).toMatch(/min-width:\s*0/);
  });

  it("draws a row's Reported pip square, so a claim isn't told by colour alone", () => {
    const css = sheet("card-evidence.css");
    expect(rule(css, ".ladder-pips i")).toMatch(/border-radius:\s*var\(--radius-round\)/);
    expect(rule(css, ".ladder-pips i.tone-attention")).toMatch(/border-radius:\s*0/);
  });
});
