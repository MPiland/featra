/**
 * STORY-81 review S1: the shared tooltip (`data-tip`) stays inside the window and the scroll container it is drawn in.
 * The card pane's ladder at the pane's left edge had its tooltip centred on it, cut off by the pane. The placement is
 * real product code over jsdom; only the layout (each element's box, which jsdom doesn't lay out) is given.
 */
import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { placeTips, TIP_MAX_W, TIP_ROOM_H, tipBounds, tipPlace, type Box } from "../src/tip-placement.ts";
import { PROJECT, renderApp } from "./harness.tsx";
import { declarations, readSheets } from "./styles-lint.ts";

const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });
const PANE = box(600, 40, 1000, 800);

describe("tipPlace: where a tooltip goes inside its bounds", () => {
  it("centres it under a control with room on both sides", () => {
    expect(tipPlace(box(780, 100, 820, 120), PANE)).toEqual({ x: "center", y: "below" });
  });

  it("lines it up with the control's start edge at the container's left, so nothing is cut off there", () => {
    expect(tipPlace(box(612, 100, 680, 120), PANE)).toEqual({ x: "start", y: "below" });
    // Start-aligned and at most TIP_MAX_W wide, it ends inside the pane.
    expect(612 + TIP_MAX_W).toBeLessThanOrEqual(PANE.right);
  });

  it("lines it up with the control's end edge at the container's right", () => {
    expect(tipPlace(box(940, 100, 990, 120), PANE)).toEqual({ x: "end", y: "below" });
    expect(990 - TIP_MAX_W).toBeGreaterThanOrEqual(PANE.left);
  });

  it("puts it above a control with no room below and more above", () => {
    expect(tipPlace(box(780, PANE.bottom - 30, 820, PANE.bottom - 10), PANE).y).toBe("above");
    expect(tipPlace(box(780, PANE.bottom - TIP_ROOM_H - 30, 820, PANE.bottom - TIP_ROOM_H), PANE).y).toBe("below");
    // A short container with no more room above keeps it below.
    expect(tipPlace(box(780, 45, 820, 60), box(600, 40, 1000, 80)).y).toBe("below");
  });
});

/** Gives `el` a laid-out box. */
const layout = (el: Element, b: Box) => {
  el.getBoundingClientRect = () => ({
    ...b,
    x: b.left,
    y: b.top,
    width: b.right - b.left,
    height: b.bottom - b.top,
    toJSON: () => b,
  });
};

const noop = (): void => {};

function pane() {
  document.body.innerHTML = `<aside style="overflow: auto"><ol><li data-tip="Claimed by the agent.">Reported</li></ol><button class="tip-end" data-tip="Close">x</button></aside>`;
  const aside = document.querySelector("aside")!;
  layout(aside, PANE);
  return { aside, step: document.querySelector("li")!, close: document.querySelector("button")! };
}

describe("placeTips: a tooltip is placed as it shows", () => {
  let undo = noop;
  afterEach(() => {
    undo();
    document.body.innerHTML = "";
  });

  it("bounds a control by its scroll container inside the window", () => {
    const { step } = pane();
    expect(tipBounds(step)).toEqual(box(600, 40, Math.min(1000, window.innerWidth), Math.min(800, window.innerHeight)));
  });

  it("marks a ladder step at the pane's left edge to line its tooltip up with its start, on hover and on focus", () => {
    const { step } = pane();
    layout(step, box(612, 100, 680, 120));
    undo = placeTips(document);
    step.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(step.getAttribute("data-tip-x")).toBe("start");
    expect(step.getAttribute("data-tip-y")).toBeNull();
    layout(step, box(780, 100, 820, 120));
    step.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(step.getAttribute("data-tip-x")).toBeNull();
  });

  it("leaves a tooltip its author placed by hand where it is, and stops once undone", () => {
    const { close, step } = pane();
    layout(close, box(612, 100, 630, 120));
    layout(step, box(612, 100, 680, 120));
    undo = placeTips(document);
    close.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(close.hasAttribute("data-tip-x")).toBe(false);
    undo();
    step.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(step.hasAttribute("data-tip-x")).toBe(false);
  });
});

describe("the app places its tooltips", () => {
  afterEach(cleanup);

  it("places a tooltip in the running app as the pointer comes over its control", async () => {
    const app = renderApp();
    await screen.findByText(PROJECT.name);
    const control = document.querySelector("[data-tip]:not(.tip-above):not(.tip-end)") as HTMLElement;
    // jsdom lays nothing out: every box is empty, so the tooltip has no room to centre and lines up with the start.
    expect(control.hasAttribute("data-tip-x")).toBe(false);
    await app.user.hover(control);
    expect(control.getAttribute("data-tip-x")).toBe("start");
  });
});

describe("tooltip.css draws each place, no wider than TIP_MAX_W", () => {
  const all = readSheets()
    .filter((s) => s.file === "tooltip.css")
    .flatMap(declarations);
  const value = (selector: string, prop: string) =>
    all.findLast((d) => d.prop === prop && d.selector.split(",").some((s) => s.trim() === selector))?.value;

  it("caps the tooltip at TIP_MAX_W and wraps it past that", () => {
    expect(value("[data-tip]:hover::after", "max-width")).toBe(`${TIP_MAX_W / 16}rem`);
    expect(value("[data-tip]:hover::after", "width")).toBe("max-content");
    expect(value("[data-tip]:hover::after", "white-space")).toBe("pre-wrap");
  });

  it("lines it up with the start or end edge, or puts it above, as placed", () => {
    for (const state of ["hover", "focus-visible"]) {
      const start = `[data-tip-x="start"][data-tip]:${state}::after`;
      expect([value(start, "left"), value(start, "transform")]).toEqual(["0", "none"]);
      const end = `[data-tip-x="end"][data-tip]:${state}::after`;
      expect([value(end, "right"), value(end, "left"), value(end, "transform")]).toEqual(["0", "auto", "none"]);
      const above = `[data-tip-y="above"][data-tip]:${state}::after`;
      expect([value(above, "top"), value(above, "bottom")]).toEqual(["auto", "calc(100% + var(--space-1))"]);
    }
  });
});
