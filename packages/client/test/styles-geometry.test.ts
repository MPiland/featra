/**
 * STORY-77: moving to tokens keeps every measure it replaced. The values are worked out from tokens.css, calc() and
 * all, so a token change that shifts the Work list, the card pane or the chat's column fails here.
 */
import { describe, expect, it } from "vitest";
import { WORK_GRID } from "../src/work-columns.ts";
import { declarations, readSheets, TOKENS_FILE } from "./styles-lint.ts";

const all = readSheets().flatMap(declarations);
const tokens = new Map(
  all.filter((d) => d.file === TOKENS_FILE && d.prop.startsWith("--")).map((d) => [d.prop, d.value]),
);

/** The value `file` gives `prop` in the rule for `selector` (the last, if several). */
function value(file: string, selector: string, prop: string): string {
  const found = all.findLast(
    (d) => d.file === file && d.prop === prop && d.selector.split(",").some((s) => s.trim() === selector),
  );
  if (!found) throw new Error(`${file} sets no ${prop} on ${selector}`);
  return found.value;
}

/** A px expression's number: var() from tokens.css, then + - * / and brackets. */
function evaluate(expr: string): number {
  const parts = expr.match(/\d*\.?\d+(?:px)?|[-+*/()]/g) ?? [];
  let i = 0;
  const atom = (): number => {
    const t = parts[i++];
    if (t === "(") {
      const v = sum();
      i++;
      return v;
    }
    if (t === "-") return -atom();
    return Number.parseFloat(t!);
  };
  const product = (): number => {
    let v = atom();
    while (parts[i] === "*" || parts[i] === "/") v = parts[i++] === "*" ? v * atom() : v / atom();
    return v;
  };
  const sum = (): number => {
    let v = product();
    while (parts[i] === "+" || parts[i] === "-") v = parts[i++] === "+" ? v + product() : v - product();
    return v;
  };
  return sum();
}

const substitute = (v: string): string =>
  v.replace(/var\((--[\w-]+)\)/g, (_, name: string) => {
    const t = tokens.get(name);
    if (t === undefined) throw new Error(`${name} isn't a token`);
    return substitute(t);
  });

/** Each space-separated length in a value, in px. */
function px(v: string): number[] {
  const plain = substitute(v).replace(
    /calc(\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))/g,
    (_, e: string) => `${evaluate(e)}px`,
  );
  return plain.split(" ").map((p) => evaluate(p));
}

describe("the token measures", () => {
  it("start a feature's toggle in the caret column, and indent a story title 18 px", () => {
    expect(px(value("work.css", ".frow .fn .row-toggle", "margin-left"))).toEqual([-(WORK_GRID.caret + WORK_GRID.gap)]);
    expect(px(value("work.css", ".prow .pn", "padding-left"))).toEqual([18]);
  });

  it("keep the card pane's handle and a read-only value where they were", () => {
    expect(px(value("card-pane.css", ".pane-handle", "margin"))).toEqual([0, -4, 0, -3]);
    expect(px(value("card-pane.css", ".card-prop-value", "padding"))).toEqual([0, 9]);
  });

  it("set the segment control's ring 1 px off its label", () => {
    expect(value("controls.css", ".segment input:focus-visible + span", "outline")).toBe("var(--focus-ring)");
    expect(px(value("controls.css", ".segment input:focus-visible + span", "outline-offset"))).toEqual([1]);
  });

  it("line the composer up with the transcript's column, scrollbar and all", () => {
    const log = px(value("chat-list.css", ".chat-log", "padding"))[0]!;
    const bar = px(value("chat-list.css", ".chat-log::-webkit-scrollbar", "width"))[0]!;
    expect(bar).toBeGreaterThan(0);
    expect(px(value("composer.css", ".chat-composer", "padding"))[1]).toBe(log + bar);
    const readW = px("var(--read-w)")[0]!;
    expect(px(value("composer.css", ".chat-composer", "max-width"))).toEqual([readW + 2 * (log + bar)]);
  });

  it("let a wide table in a reply scroll, not break its words", () => {
    expect(value("chat-reply.css", ".md th", "overflow-wrap")).toBe("normal");
    expect(value("chat-reply.css", ".md td", "overflow-wrap")).toBe("normal");
    expect(value("chat-reply.css", ".md .md-table", "overflow-x")).toBe("auto");
  });
});

/** STORY-82: the composer's box and the row under it, as the shipped stylesheets set them. */
describe("the standard composer", () => {
  it("frames the box, not the text, and rings the box while the text has focus", () => {
    expect(value("composer.css", ".composer-box", "border")).toBe("1px solid var(--field-line)");
    expect(value("composer.css", ".composer-box textarea", "border")).toBe("0");
    expect(value("composer.css", ".composer-box textarea", "width")).toBe("100%");
    expect(value("composer.css", ".composer-box:has(textarea:focus-visible)", "outline")).toBe("var(--focus-ring)");
    expect(value("composer.css", ".composer-box textarea:focus-visible", "outline")).toBe("none");
  });

  it("grows the text with what is typed, up to 40% of the window, then scrolls it", () => {
    expect(value("composer.css", ".composer-box textarea", "field-sizing")).toBe("content");
    expect(value("composer.css", ".composer-box textarea", "max-height")).toBe("40vh");
    expect(value("composer.css", ".composer-box textarea", "resize")).toBe("none");
  });

  it("shows a control's tooltip on hover and on keyboard focus, above the composer's controls, never over an open menu", () => {
    expect(value("tooltip.css", "[data-tip]:hover::after", "content")).toBe("attr(data-tip)");
    expect(value("tooltip.css", "[data-tip]:focus-visible::after", "content")).toBe("attr(data-tip)");
    expect(value("tooltip.css", ".tip-above[data-tip]:focus-visible::after", "bottom")).toBe(
      "calc(100% + var(--space-1))",
    );
    expect(value("tooltip.css", '[aria-expanded="true"][data-tip]::after', "content")).toBe("none");
  });

  it("puts the foot's slots at its two ends, and makes Send a circle", () => {
    expect(value("composer.css", ".composer-foot", "justify-content")).toBe("space-between");
    expect(value("composer.css", ".composer-send", "border-radius")).toBe("var(--radius-round)");
    expect(px(value("composer.css", ".composer-send", "width"))).toEqual(
      px(value("composer.css", ".composer-send", "height")),
    );
  });

  it("stacks the box and the row in the composer's column, and keeps the row on one line", () => {
    expect(value("composer.css", ".chat-composer", "flex-direction")).toBe("column");
    expect(value("composer.css", ".composer-row", "white-space")).toBe("nowrap");
    expect(all.some((d) => d.selector.includes(".composer-row") && d.prop === "flex-wrap")).toBe(false);
    expect(value("composer.css", ".composer-menu-text", "text-overflow")).toBe("ellipsis");
    expect(value("chat.css", ".context-meter", "flex")).toBe("none");
    expect(value("chat.css", ".context-meter", "margin-left")).toBe("auto");
  });

  it("opens the row's menus upward, over their buttons", () => {
    expect(value("menus.css", ".menu.up", "top")).toBe("auto");
    expect(value("menus.css", ".menu.up", "bottom")).toBe("calc(100% + var(--space-1))");
  });
});
