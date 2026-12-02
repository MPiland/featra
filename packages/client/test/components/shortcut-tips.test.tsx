/**
 * STORY-78 AC5: a button with an app shortcut shows it in its tooltip and names it in `aria-keyshortcuts`: New
 * Project… and Open Folder… where no project is open, and the sidebar's Settings. Through the real App; only the
 * host is faked. The keys come from the app's own table, on each platform.
 */
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PROJECT_LABELS } from "../../src/projects.ts";
import { shortcutOf, type ShortcutId } from "../../src/shortcuts.ts";
import { renderApp, sidebar } from "../harness.tsx";

afterEach(cleanup);

const tipOf = (button: HTMLElement) => [button.getAttribute("data-tip"), button.getAttribute("aria-keyshortcuts")];
const expected = (id: ShortcutId, platform: string) => {
  const s = shortcutOf(id, platform);
  return [s?.label, s?.keys];
};

describe.each(["win32", "darwin"])("on %s", (platform) => {
  it("New Project… and Open Folder… show their shortcuts", () => {
    renderApp({ project: null, platform });
    const main = screen.getByRole("main");
    expect(tipOf(within(main).getByRole("button", { name: PROJECT_LABELS.newProject }))).toEqual(
      expected("newProject", platform),
    );
    expect(tipOf(within(main).getByRole("button", { name: PROJECT_LABELS.openFolder }))).toEqual(
      expected("openFolder", platform),
    );
  });

  it("the sidebar's Settings shows its shortcut, above it at the window's foot", () => {
    renderApp({ platform });
    const settings = within(sidebar()).getByRole("button", { name: "Settings" });
    expect(tipOf(settings)).toEqual(expected("settings", platform));
    expect(settings.classList.contains("tip-above")).toBe(true);
  });
});

it("shows the Windows keys as the menu does", () => {
  renderApp({ platform: "win32" });
  expect(within(sidebar()).getByRole("button", { name: "Settings" }).getAttribute("data-tip")).toBe("Ctrl+,");
});
