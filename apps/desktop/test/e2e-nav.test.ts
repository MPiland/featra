import { describe, expect, it } from "vitest";
import { INBOX_COPY, NEEDS_COPY, PROJECT_LABELS } from "@featra/client/bridge";
import { buttonTip } from "@featra/client/controls";
import { shortcutOf } from "@featra/client/shortcuts";
import { UAT_COPY } from "@featra/work-format/uat";
import { switcherName, viewName } from "../e2e/nav.ts";

/**
 * BUG-71: the e2e sidebar helper names a view so the project switcher can't satisfy it. CI run 49399080439 found two
 * buttons for "Work": the switcher, whose temp folder suffix "lwoRkQ" holds "woRk", and the view.
 */
const SWITCHER = `${PROJECT_LABELS.switcher}: featra-draft-e2e-lwoRkQ`;

describe("the e2e sidebar view names (BUG-71)", () => {
  it("tells the switcher from the views, whatever it says other projects need", () => {
    for (const label of [SWITCHER, `${SWITCHER}, ${NEEDS_COPY.others(1)}`, `${SWITCHER}, ${NEEDS_COPY.others(3)}`]) {
      expect(switcherName.test(label)).toBe(true);
      expect(viewName("Work").test(label)).toBe(false);
    }
    expect(switcherName.test("Work")).toBe(false);
    expect(switcherName.test(`${INBOX_COPY.title} , 1 ${INBOX_COPY.waiting}`)).toBe(false);
  });

  it("matches the view by its title alone, or with its count", () => {
    expect(viewName("Work").test("Work")).toBe(true);
    expect(viewName("Inbox").test("Inbox")).toBe(true);
    expect(viewName("Inbox").test("Inbox, 2 waiting")).toBe(true);
    expect(viewName(UAT_COPY.view).test(`${UAT_COPY.view}, 1 waiting`)).toBe(true);
    // As Chromium names it in CI run 49417031032: the count's screen-reader text is a block, so a space comes first.
    expect(viewName("Inbox").test("Inbox , 1 waiting")).toBe(true);
    expect(viewName(UAT_COPY.view).test(`${UAT_COPY.view} , 1 waiting`)).toBe(true);
  });

  it("matches a view while hovered or focused, when its tooltip is part of the name", () => {
    // tooltip.css shows `data-tip` as ::after content on :hover and :focus-visible; Playwright reads it into the name.
    for (const platform of ["win32", "linux", "darwin"]) {
      const tip = buttonTip({ shortcut: shortcutOf("settings", platform) });
      expect(viewName("Settings").test(`Settings ${tip}`)).toBe(true);
      expect(viewName("Inbox").test(`Inbox , 1 waiting ${tip}`)).toBe(true);
    }
    expect(viewName("Settings").test("Settings for the login")).toBe(false);
  });

  it("doesn't match the switcher, a chat or another view that holds the title", () => {
    expect(viewName("Work").test(SWITCHER)).toBe(false);
    expect(viewName("Work").test("Switch project: featra-work-e2e-AbC123")).toBe(false);
    expect(viewName("Work").test("Workshop notes")).toBe(false);
    expect(viewName("Work").test("Rework the login")).toBe(false);
    expect(viewName("Inbox").test("inbox")).toBe(false);
    // A chat named with the view's title as its first word.
    expect(viewName("Work").test("Work on the login")).toBe(false);
    expect(viewName("Inbox").test("Inbox triage")).toBe(false);
  });

  it("matches a title with pattern characters as itself", () => {
    expect(viewName("A.B").test("A.B")).toBe(true);
    expect(viewName("A.B").test("AxB")).toBe(false);
  });
});
