import { expect, test, type Page } from "./fixtures.ts";
import { oneSet } from "./controls.ts";
import { dropdown, listOf } from "./dropdown.ts";
import { githubApp, provenStory } from "./proven-story.ts";
import { uxShot } from "./ux-shot.ts";

/**
 * STORY-78: one set of buttons, fields and menus, as the user meets them across Work, a story's card, its chat,
 * Settings and Inbox. The world of proven-story.ts (the real app, its real local server and real git; the platform,
 * the agent and GitHub faked), with the busiest story there is: in review, proven, its automatic merge refused, so its
 * row and card carry every action. On each surface every button is a Featra Button with a variant, drawn at its size,
 * or a control of its own kind; no native select is left; each action group has one primary at most; every icon-only
 * button has a name and a tooltip (controls.ts). A dropdown is worked by keyboard alone. The Browser pane, its Device
 * and Send to dropdowns, an annotation's Delete and the Close browser dialog are checked the same way on their own
 * journeys (browser-pane.spec.ts, annotate.spec.ts, send-annotations.spec.ts), which have its dev server.
 */
const REFUSED = "X Pull request acme/app#1 is not mergeable: the base branch policy prohibits the merge.";

/** A screen of the surface in each theme, for the design review. */
async function shots(page: Page, surface: string) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await uxShot(page, `feat21-controls-${surface}-${scheme}`);
  }
  await page.emulateMedia({ colorScheme: null });
}

test("STORY-78: Work, the card, chat, Settings and Inbox use one set of buttons, fields and menus", async () => {
  const world = await githubApp({ mergeFails: REFUSED });
  try {
    const { page } = world;
    const nav = page.getByRole("navigation", { name: "Featra" });
    const { row, card, id } = await provenStory(world);
    await expect(card.getByRole("status").filter({ hasText: /Didn't merge on its own/ })).toBeVisible({
      timeout: 30_000,
    });

    // Work, with the story's card open: Merge is its row's one primary.
    await expect(row.getByRole("button", { name: `Merge ${id}` })).toHaveAttribute("data-variant", "primary");
    await oneSet(page);
    await shots(page, "work");

    // New bug's fields, and its cause chosen by keyboard alone: the arrows open the list and move, Enter chooses, and
    // focus is back on the dropdown, which shows the choice.
    const work = page.getByRole("region", { name: "Work list" });
    await work.getByRole("button", { name: "New bug" }).click();
    const form = work.getByRole("form", { name: "New bug" });
    const cause = dropdown(form, "Suspected cause");
    await expect(cause).toHaveAttribute("data-value", "");
    await cause.focus();
    await page.keyboard.press("ArrowDown");
    await expect(listOf(cause)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(listOf(cause)).toHaveCount(0);
    await expect(cause).toBeFocused();
    await expect(cause).toHaveAttribute("data-value", /^(FEAT|STORY)-\d+$/);
    await expect(dropdown(form, "Place it")).toBeVisible();
    await oneSet(page);
    await shots(page, "new-bug");
    await form.getByRole("button", { name: "Cancel" }).click();

    // The story's chat.
    await row.getByRole("button", { name: `Open the session of ${id}` }).click();
    await expect(page.getByRole("region", { name: "Developer" })).toBeVisible();
    await oneSet(page);
    await shots(page, "chat");

    // Every Settings page.
    await nav.getByRole("button", { name: "Settings" }).click();
    const pages = page.getByRole("navigation", { name: "Settings pages" }).locator('button[data-control="nav"]');
    await expect(pages.first()).toBeVisible();
    for (let i = 0; i < (await pages.count()); i++) {
      await pages.nth(i).click();
      await expect(pages.nth(i)).toHaveAttribute("aria-current", "page");
      await oneSet(page);
    }
    await pages.first().click();
    await shots(page, "settings");

    // Inbox.
    await nav.getByRole("button", { name: "Inbox" }).click();
    await expect(page.locator(".inbox")).toBeVisible();
    await oneSet(page);
    await shots(page, "inbox");
  } finally {
    await world.dispose();
  }
});
