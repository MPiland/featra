/**
 * STORY-86: the chat list's answer card stays inside the window. `popoverPlace` is the real placement; only the boxes
 * (which jsdom doesn't lay out) are given. answer-card.css fixes the card to the window, on the menus' surface.
 */
import { describe, expect, it } from "vitest";
import { POPOVER_GAP, popoverPlace, type Box } from "../src/tip-placement.ts";
import { declarations, readSheets } from "./styles-lint.ts";

const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });
const WINDOW = box(0, 0, 1280, 800);
const SIDEBAR_ROW = box(0, 200, 272, 232);
const CARD = { width: 320, height: 180 };

describe("AC1: popoverPlace — the card beside the sidebar, inside the window", () => {
  it("sits after the sidebar, level with the row", () => {
    expect(popoverPlace(SIDEBAR_ROW, CARD, WINDOW)).toEqual({ left: 272 + POPOVER_GAP, top: 200 });
  });

  it("moves up so its foot stays inside the window, for a row near the window's foot", () => {
    const low = box(0, 760, 272, 792);
    expect(popoverPlace(low, CARD, WINDOW).top).toBe(800 - POPOVER_GAP - CARD.height);
  });

  it("never goes above the window's top, even when taller than the room", () => {
    expect(popoverPlace(box(0, 10, 272, 40), { width: 320, height: 900 }, WINDOW).top).toBe(POPOVER_GAP);
  });

  it("goes before the anchor when there is no room after it", () => {
    const right = box(1000, 100, 1270, 130);
    expect(popoverPlace(right, CARD, WINDOW).left).toBe(1000 - POPOVER_GAP - CARD.width);
  });

  it("stays inside a window too narrow for either side", () => {
    const narrow = box(0, 0, 500, 800);
    const { left } = popoverPlace(box(0, 100, 272, 130), CARD, narrow);
    expect(left).toBeGreaterThanOrEqual(POPOVER_GAP);
    expect(left + CARD.width).toBeLessThanOrEqual(500 - POPOVER_GAP);
  });
});

describe("answer-card.css: fixed to the window, on the menus' surface", () => {
  const all = readSheets()
    .filter((s) => s.file === "answer-card.css")
    .flatMap(declarations);
  const value = (prop: string) => all.findLast((d) => d.selector === ".answer-card" && d.prop === prop)?.value;

  it("is fixed, so the sidebar's scrolling list never clips it, and above the window's content", () => {
    expect(value("position")).toBe("fixed");
    expect(value("z-index")).toBe("20");
  });

  it("uses the menus' surface, frame and shadow tokens: no second popup look", () => {
    expect(value("background")).toBe("var(--menu)");
    expect(value("border")).toBe("1px solid var(--menu-line)");
    expect(value("box-shadow")).toBe("var(--shadow)");
    expect(value("border-radius")).toBe("var(--radius-xl)");
  });

  it("is never wider than the window", () => {
    expect(value("max-width")).toMatch(/^calc\(100vw - /);
  });

  // Review of PR #109: the chat's chip took --row, which on the dark menu surface is darker than the card itself.
  it("draws the question's label chip in the menus' hover fill, which stands out on their surface in both themes", () => {
    const chip = all.findLast((d) => d.selector === ".answer-card .chat-question-header" && d.prop === "background");
    expect(chip?.value).toBe("var(--menu-hover)");
    const tokens = readSheets()
      .filter((s) => s.file === "tokens.css")
      .flatMap(declarations);
    const themes = new Set(tokens.map((d) => d.selector));
    for (const theme of themes) {
      const of = (prop: string) => tokens.find((d) => d.selector === theme && d.prop === prop)?.value;
      if (of("--menu") === undefined) continue;
      expect(of("--menu-hover")).not.toBe(of("--menu"));
    }
  });
});
