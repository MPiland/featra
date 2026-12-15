import type { Locator, Page } from "@playwright/test";
import { INBOX_COPY, PROJECT_LABELS } from "@featra/client/bridge";

/** The window's sidebar: the project switcher, New chat, the views and the project's chats. */
export const sidebar = (page: Page): Locator => page.getByRole("navigation", { name: "Featra" });

const literal = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

/**
 * A sidebar view's whole accessible name: its title alone, or followed by its count, which the browser reads as
 * "Inbox , 2 waiting" (the count's screen-reader text is a block of its own). Anchored at both ends, because a plain
 * string matches any name that contains it, ignoring case: "Work" found the project switcher, "Switch project:
 * featra-draft-e2e-lwoRkQ" (BUG-71), and a chat named "Work on the login" would too.
 */
export function viewName(title: string): RegExp {
  return new RegExp(String.raw`^${literal(title)}(?: ?, \d+ ${literal(INBOX_COPY.waiting)})?$`);
}

/** The sidebar's button for a view, by its title ("Work", "Inbox", "Settings", UAT_COPY.view). */
export const viewButton = (page: Page, title: string): Locator =>
  sidebar(page).getByRole("button", { name: viewName(title) });

/** Opens a view from the sidebar. */
export const openView = (page: Page, title: string): Promise<void> => viewButton(page, title).click();

/** The project switcher's accessible name, whatever the project and whatever it says other projects need. */
export const switcherName = new RegExp(`^${literal(PROJECT_LABELS.switcher)}: `);

/** The project switcher at the top of the sidebar. */
export const switcher = (page: Page): Locator => sidebar(page).getByRole("button", { name: switcherName });
