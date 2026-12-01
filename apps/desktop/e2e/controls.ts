/**
 * STORY-78's checks on what the window shows: every button is a Featra Button with a variant and a size it is drawn at,
 * or a control of its own kind; no native select; one primary per action group; every icon-only button named and
 * with a tooltip, and every shortcut shown in one. Read from the real layout in Electron, as readable lines; none is
 * the goal.
 */
import { BUTTON_SIZES, BUTTON_VARIANTS, CONTROL_KINDS } from "@featra/client/controls";
import type { Page } from "@playwright/test";
import { expect } from "./fixtures.ts";

/** A Button's height at each size, in px (button.css). */
const HEIGHTS = { sm: 28, md: 32 } as const;

export function controlProblems(page: Page): Promise<string[]> {
  return page.evaluate(
    ({ variants, sizes, kinds, heights }) => {
      const problems: string[] = [];
      // It runs in the page: page.evaluate sends this function alone, so nothing outside it is there.
      // oxlint-disable-next-line unicorn/consistent-function-scoping
      const shown = (el: Element) => el.getClientRects().length > 0;
      // It runs in the page: page.evaluate sends this function alone, so nothing outside it is there.
      // oxlint-disable-next-line unicorn/consistent-function-scoping
      const nameOf = (el: Element) =>
        `${el.className || el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}"`;
      for (const button of document.querySelectorAll("button")) {
        if (!shown(button)) continue;
        // A shortcut shows in the tooltip (New chat's in its own hint).
        if (button.hasAttribute("aria-keyshortcuts") && !button.getAttribute("data-tip") && !button.dataset.shortcut)
          problems.push(`a shortcut with no tooltip: ${nameOf(button)}`);
        if (!button.classList.contains("button")) {
          const kind = button.getAttribute("data-control");
          if (!kind || !kinds.includes(kind)) problems.push(`not a Button: ${nameOf(button)}`);
          continue;
        }
        const variant = button.getAttribute("data-variant") ?? "";
        const size = button.getAttribute("data-size") ?? "";
        if (!variants.includes(variant)) problems.push(`no variant: ${nameOf(button)}`);
        if (!sizes.includes(size)) problems.push(`no size: ${nameOf(button)}`);
        const height = Math.round(button.getBoundingClientRect().height);
        if (height !== heights[size as keyof typeof heights])
          problems.push(`${height}px at ${size}: ${nameOf(button)}`);
        if (button.classList.contains("icon")) {
          if (!button.getAttribute("aria-label")) problems.push(`an icon button with no name: ${nameOf(button)}`);
          if (!button.getAttribute("data-tip")) problems.push(`an icon button with no tooltip: ${nameOf(button)}`);
        }
      }
      for (const select of document.querySelectorAll("select")) problems.push(`a native select: ${nameOf(select)}`);
      const groups = new Map<Element, number>();
      for (const primary of document.querySelectorAll('.button[data-variant="primary"]')) {
        if (!shown(primary)) continue;
        const group = primary.closest("[data-actions]");
        if (!group) problems.push(`a primary in no group: ${nameOf(primary)}`);
        else groups.set(group, (groups.get(group) ?? 0) + 1);
      }
      for (const [group, n] of groups)
        if (n > 1) problems.push(`${n} primaries in ${group.getAttribute("data-actions")}`);
      return problems;
    },
    {
      variants: [...BUTTON_VARIANTS] as string[],
      sizes: [...BUTTON_SIZES] as string[],
      kinds: [...CONTROL_KINDS] as string[],
      heights: HEIGHTS,
    },
  );
}

/** How many Buttons the window shows: a guard against a check that passed because it found nothing. */
export const buttonsShown = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll(".button")].filter((b) => b.getClientRects().length > 0).length);

/** The window's controls pass, and there are Buttons on it to check. */
export async function oneSet(page: Page) {
  expect(await buttonsShown(page)).toBeGreaterThan(0);
  expect(await controlProblems(page)).toEqual([]);
}
