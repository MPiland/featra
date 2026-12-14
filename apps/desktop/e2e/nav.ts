import type { Locator, Page } from "@playwright/test";

/** The window's sidebar: the project switcher, New chat, the views and the project's chats. */
export const sidebar = (page: Page): Locator => page.getByRole("navigation", { name: "Featra" });

/**
 * A sidebar view's accessible name: its title alone, or followed by its count, which the browser reads as "Inbox , 2 waiting"
 * (the count's screen-reader text is a block of its own). It starts with the title as a whole word. Anchored, because a
 * plain string matches any name that contains it, ignoring case: "Work" found the project switcher, "Switch project:
 * featra-draft-e2e-lwoRkQ" (BUG-71).
 */
export function viewName(title: string): RegExp {
  return new RegExp(String.raw`^${title.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)}(?![\p{L}\p{N}])`, "u");
}

/** The sidebar's button for a view, by its title ("Work", "Inbox", "Settings", UAT_COPY.view). */
export const viewButton = (page: Page, title: string): Locator =>
  sidebar(page).getByRole("button", { name: viewName(title) });

/** Opens a view from the sidebar. */
export const openView = (page: Page, title: string): Promise<void> => viewButton(page, title).click();
