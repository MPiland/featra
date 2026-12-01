import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { STYLES } from "./token-colours.ts";

/**
 * STORY-79 AC1 and AC4 over the shipped CSS: the card pane's title is at the large type size, the ladder is a stepper
 * that marks its current step, More opens its menu under itself at the bar's right edge, and the action bar keeps one
 * line in a narrow pane.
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

  it("keeps the action bar to one line: the agent and model's name gives way first", () => {
    const css = sheet("card-evidence.css");
    const agent = rule(css, ".card-action-bar > .story-agent");
    expect(agent).toMatch(/flex:\s*1 1 0/);
    expect(agent).toMatch(/min-width:\s*0/);
    expect(rule(css, ".card-action-bar > .story-agent > *")).toMatch(/flex:\s*none/);
    const name = rule(css, ".card-action-bar > .story-agent > .story-agent-name");
    expect(name).toMatch(/flex:\s*0 1 auto/);
    expect(name).toMatch(/text-overflow:\s*ellipsis/);
  });
});
