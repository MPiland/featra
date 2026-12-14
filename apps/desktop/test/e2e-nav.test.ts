import { describe, expect, it } from "vitest";
import { viewName } from "../e2e/nav.ts";

/**
 * BUG-71: the e2e sidebar helper names a view so the project switcher can't satisfy it. CI run 49399080439 found two
 * buttons for "Work": the switcher, whose temp folder suffix "lwoRkQ" holds "woRk", and the view.
 */
const SWITCHER = "Switch project: featra-draft-e2e-lwoRkQ";

describe("the e2e sidebar view names (BUG-71)", () => {
  it("a plain string name would have found the switcher, which holds 'work' ignoring case", () => {
    // Playwright's string name: a case-insensitive substring.
    expect(SWITCHER.toLowerCase().includes("Work".toLowerCase())).toBe(true);
  });

  it("matches the view by its title alone, or with its count", () => {
    expect(viewName("Work").test("Work")).toBe(true);
    expect(viewName("Inbox").test("Inbox")).toBe(true);
    expect(viewName("Inbox").test("Inbox, 2 waiting")).toBe(true);
    expect(viewName("UAT").test("UAT, 1 waiting")).toBe(true);
    // As Chromium names it in CI run 49417031032: the count's screen-reader text is a block, so a space comes first.
    expect(viewName("Inbox").test("Inbox , 1 waiting")).toBe(true);
  });

  it("doesn't match the switcher, a chat or another view that holds the title", () => {
    expect(viewName("Work").test(SWITCHER)).toBe(false);
    expect(viewName("Work").test("Switch project: featra-work-e2e-AbC123")).toBe(false);
    expect(viewName("Work").test("Workshop notes")).toBe(false);
    expect(viewName("Work").test("Rework the login")).toBe(false);
    expect(viewName("Inbox").test("inbox")).toBe(false);
  });

  it("matches a title with pattern characters as itself", () => {
    expect(viewName("A.B").test("A.B")).toBe(true);
    expect(viewName("A.B").test("AxB")).toBe(false);
  });
});
