/**
 * STORY-85 AC1, AC3: how the mic and its hint are laid out, read from the app's real stylesheets (jsdom does no
 * layout). The hint is one short line beside the mic, cut with an ellipsis in a narrow box; the mic and Send keep their
 * size and their place in the box's foot.
 */
import { describe, expect, it } from "vitest";
import { declarations, readSheets } from "./styles-lint.ts";

const all = readSheets().flatMap(declarations);

/** What the rule for exactly `selector` in `file` declares, by property. */
function rule(file: string, selector: string): Record<string, string> {
  const found = all.filter((d) => d.file === file && d.selector === selector);
  if (!found.length) throw new Error(`${file} has no rule for ${selector}`);
  return Object.fromEntries(found.map((d) => [d.prop, d.value]));
}

describe("AC3: the hint is one short line beside the mic", () => {
  it("never wraps: a narrow box cuts it with an ellipsis", () => {
    expect(rule("composer.css", ".composer-hint")).toMatchObject({
      "min-width": "0",
      overflow: "hidden",
      "text-overflow": "ellipsis",
      "white-space": "nowrap",
    });
  });

  it("is small secondary text, from the tokens", () => {
    expect(rule("composer.css", ".composer-hint")).toMatchObject({
      color: "var(--tx2)",
      "font-size": "var(--text-sm)",
    });
  });
});

describe("AC1: the mic sits in the foot's end slot with Send, each keeping its size", () => {
  it("lets only the hint give way: the slot may shrink, its buttons may not", () => {
    expect(rule("composer.css", ".composer-slot")).toMatchObject({ display: "flex", "min-width": "0" });
    expect(rule("composer.css", ".composer-slot > .button")).toMatchObject({ flex: "none" });
  });
});
