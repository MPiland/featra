/**
 * STORY-80: Setup, Settings, Review and the Inbox are pages: one centred column and one header, from the shared Page
 * (ADR 0055), in the real App over a fake host. Work stays full width. jsdom lays nothing out, so the column's width is
 * checked by its rules (page.css) and its sameness by every page using the one component; the e2e measures it.
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { INBOX_COPY } from "../../src/inbox.ts";
import { NAV_VIEWS, VIEWS, viewDef } from "../../src/views.ts";
import { CHECKS_PAGE_COPY } from "../../src/checks-bridge.ts";
import { ViewPlaceholder } from "../../src/components/ViewPlaceholder.tsx";
import { NO_CHECKS } from "../checks-server.ts";
import { PROJECT, renderApp, sidebar } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";
import { navButton, openSettings, WORK } from "./settings/helpers.tsx";
import { shown } from "./setup-helpers.tsx";

afterEach(cleanup);

/** The one page around an element: its column and its headers. */
function pageOf(inside: HTMLElement) {
  const page = inside.closest<HTMLElement>(".page");
  expect(page, "inside a page").not.toBeNull();
  expect(page!.querySelector(":scope > .page-column"), "a page's column").not.toBeNull();
  return {
    page: page!,
    headers: page!.querySelectorAll(".page-header"),
    titles: page!.querySelectorAll(".page-title"),
  };
}

const FEATURE = cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Delegation" });
const STORY = cardOf({ id: "STORY-5", type: "story", parent: "FEAT-2", status: "In Progress", title: "Spawn five" });

describe("AC1: Setup, Settings, Review and the Inbox share one page container and header", () => {
  it("the Inbox is a page with one header", async () => {
    const { user } = renderApp();
    await user.click(within(sidebar()).getByRole("button", { name: "Inbox" }));
    const { headers, titles } = pageOf(screen.getByRole("region", { name: INBOX_COPY.title }));
    expect(headers).toHaveLength(1);
    expect(titles[0]!.textContent).toBe("Inbox");
  });

  it("Settings is a page with one header on every page, its list of pages in the column", async () => {
    const { user } = renderApp();
    await openSettings(user);
    for (const name of ["General", "Appearance", WORK, "Keyboard shortcuts"]) {
      await user.click(navButton(name, "App"));
      const nav = screen.getByRole("navigation", { name: "Settings pages" });
      const { page, headers, titles } = pageOf(nav);
      expect(nav.closest(".page-nav")!.parentElement!.classList.contains("page-column")).toBe(true);
      expect(headers, name).toHaveLength(1);
      expect(titles[0]!.textContent, name).toBe(name);
      expect(page.querySelector(".page-main")!.getAttribute("aria-labelledby")).toBe(titles[0]!.id);
    }
    await user.click(navButton(WORK, "Project"));
    const { headers } = pageOf(screen.getByRole("navigation", { name: "Settings pages" }));
    expect(headers).toHaveLength(1);
    // The project page's line on where it saves is the header's description, not a second intro.
    expect(headers[0]!.querySelector(".page-description")!.textContent).toBe(
      "Saved in the project, shared through git.",
    );
  });

  it("the setup page is a page with one header", async () => {
    renderApp({ setup: { [PROJECT.dir]: { state: "no-git" } } });
    const { headers, titles } = pageOf(await shown());
    expect(headers).toHaveLength(1);
    expect(titles[0]!.textContent).toBe("Set up project");
  });

  it("a feature's review is a page with one header, Back leading it on the title's row, and its title takes focus", async () => {
    const { user } = renderApp({ cards: { [PROJECT.dir]: [FEATURE, STORY] } });
    await user.click(within(sidebar()).getByRole("button", { name: "Work" }));
    await user.click(await screen.findByRole("button", { name: "Review FEAT-2" }));
    const region = await screen.findByRole("region", { name: "Review FEAT-2" });
    const { page, headers, titles } = pageOf(region);
    expect(headers).toHaveLength(1);
    expect(document.activeElement).toBe(titles[0]);
    expect(page.dataset.view).toBe("review");
    // The screenshot review: Back sat on a row of its own above the title. It leads the header, before the title.
    const back = within(region).getByRole("button", { name: "Back" });
    expect(back.closest(".page-header")).toBe(headers[0]);
    expect(back.compareDocumentPosition(titles[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(region.querySelector(".rv-top")).toBeNull();
  });

  it("Work stays full width: its list is no page", async () => {
    renderApp();
    const list = await screen.findByRole("region", { name: "Work list" });
    expect(list.closest(".page")).toBeNull();
  });
});

/** A shipped stylesheet's rules, comments dropped. */
const STYLES = join(import.meta.dirname, "../../src/styles");
const sheet = (file: string) => readFileSync(join(STYLES, file), "utf8").replaceAll(/\/\*[\s\S]*?\*\//g, "");

describe("AC1: the column's width is one token, set in one place", () => {
  it("only page.css sets a page's max width, from --page-w, and no area keeps its own centred column", () => {
    const sheets = readdirSync(STYLES).filter((f) => f.endsWith(".css"));
    const users = sheets.filter((f) => /max-width:\s*var\(--page-w\)/.test(sheet(f)));
    expect(users).toEqual(["page.css"]);
    expect(sheet("tokens.css")).toMatch(/--page-w:\s*\d+px;/);
    for (const file of ["settings.css", "setup.css", "review.css", "inbox.css"]) {
      expect(sheet(file), file).not.toMatch(/max-width:\s*720px|margin:\s*0 auto/);
    }
  });

  it("keeps the column's left edge whether the page scrolls or not: the scrollbar's gutter is always kept", () => {
    // Found by the e2e on Ubuntu: a long Settings page's scrollbar moved its centred column 7px left of the Inbox's.
    expect(sheet("page.css")).toMatch(/\.page\s*\{[^}]*scrollbar-gutter:\s*stable both-edges;/);
  });

  it("gives a page header one control's height, from the token buttons and fields take theirs from", () => {
    expect(sheet("tokens.css")).toMatch(/--control-h:\s*32px;/);
    expect(sheet("page.css")).toMatch(/\.page-header\s*\{[^}]*min-height:\s*var\(--control-h\);/);
    expect(sheet("button.css")).toMatch(/\.button\s*\{[^}]*height:\s*var\(--control-h\);/);
    expect(sheet("fields.css")).toMatch(/\.dropdown-button\s*\{[^}]*height:\s*var\(--control-h\);/);
  });
});

describe("AC3: Artifacts and Plugins are hidden from the navigation until they're built", () => {
  it("the sidebar doesn't offer them, and their views and placeholders stay", () => {
    expect(NAV_VIEWS.map((v) => v.id)).toEqual(["work", "inbox", "settings"]);
    expect(VIEWS.filter((v) => !v.inNav).map((v) => [v.id, Boolean(v.placeholder)])).toEqual([
      ["artifacts", true],
      ["plugins", true],
    ]);
    renderApp();
    for (const name of ["Artifacts", "Plugins"]) {
      expect(within(sidebar()).queryByRole("button", { name }), name).toBeNull();
    }
  });

  it("keeps their views' code: each still renders its placeholder", () => {
    for (const id of ["artifacts", "plugins"] as const) {
      const view = viewDef(id);
      const { container, unmount } = render(<ViewPlaceholder view={view} />);
      expect(container.querySelector(`[data-view="${id}"]`)?.textContent).toBe(view.placeholder);
      unmount();
    }
  });
});

/** A button that commits a form: Settings has none, every field saving itself. */
const COMMIT = /^(Save|Apply|Update|Confirm|Submit|OK|Done)\b/i;
/** The one kept: Confirm on a command git changed, which runs nothing until the user confirms it (STORY-56). */
const confirmsChange = (b: HTMLElement) =>
  b.textContent === CHECKS_PAGE_COPY.confirm &&
  Boolean(b.closest(".setting-help")?.textContent?.startsWith(CHECKS_PAGE_COPY.changed));

describe("AC4: Settings saves the same way on every field", () => {
  it("no Settings page has a button that commits a form, but Confirm on a changed command", async () => {
    const { user } = renderApp({
      checks: { [PROJECT.dir]: { ...NO_CHECKS, command: "pnpm run evil", unconfirmed: ["command"] } },
    });
    await openSettings(user);
    const buttons = within(screen.getByRole("navigation", { name: "Settings pages" })).getAllByRole("button");
    expect(buttons).toHaveLength(6);
    const kept: string[] = [];
    for (const [i, button] of buttons.entries()) {
      await user.click(button);
      await screen.findAllByRole("heading", { level: 2, name: button.textContent });
      const main = screen.getByRole("main");
      // The project's Workflow page loads its sections after it: Proof is the last.
      if (i === 4) await within(main).findByRole("region", { name: "Proof" });
      const commits = within(main)
        .queryAllByRole("button")
        .filter((b) => COMMIT.test(b.textContent ?? "") || COMMIT.test(b.getAttribute("aria-label") ?? ""));
      expect(
        commits.filter((b) => !confirmsChange(b)).map((b) => b.textContent),
        button.textContent,
      ).toEqual([]);
      kept.push(...commits.map((b) => `${button.textContent}: ${b.textContent}`));
    }
    expect(kept).toEqual([`${WORK}: Confirm`]);
  });
});
