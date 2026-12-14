import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO } from "./run.ts";

/**
 * BUG-54: a role name without `exact: true` matches any name that contains it, ignoring case. The composer's Stop
 * locator found the project switcher, "Switch project: featra-draft-e2e-HisTOP", whose random folder suffix held
 * "sTOP". Every e2e locator for the Stop button names it exactly.
 */
const E2E = join(REPO, "apps", "desktop", "e2e");

/** Each `{ name: "Stop" ... }` locator option that leaves out `exact: true`, as `file:line`. */
function looseStops(file: string, text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(/\{\s*name:\s*"Stop"([^}]*)\}/g)) {
    if (/\bexact:\s*true\b/.test(match[1] ?? "")) continue;
    found.push(`${file}:${text.slice(0, match.index).split("\n").length}`);
  }
  return found;
}

const sources = (): string[] =>
  readdirSync(E2E, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));

const read = (f: string) => readFileSync(join(E2E, f), "utf8");

describe("the e2e Stop locators (BUG-54)", () => {
  it("finds a Stop locator that a name containing 'stop' would satisfy, and passes an exact one", () => {
    const sample = [
      'page.getByRole("button", { name: "Stop" });',
      'box(page).getByRole("button", { name: "Stop", exact: true });',
      'page.getByRole("button", {',
      '  name: "Stop",',
      "});",
    ].join("\n");
    expect(looseStops("sample.ts", sample)).toEqual(["sample.ts:1", "sample.ts:3"]);
  });

  it("name the Stop button exactly in every e2e file", () => {
    const loose = sources().flatMap((f) => looseStops(f.replaceAll("\\", "/"), read(f)));
    expect(loose).toEqual([]);
  });
});

/**
 * BUG-71: the same, for any name. "Work" found the project switcher, "Switch project: featra-draft-e2e-lwoRkQ". The
 * switcher is a button at the top of the sidebar, so a button or text locator on the whole page or the sidebar can find
 * it whenever its name could be part of the switcher's: a piece of "Switch project: " and a temp folder prefix, or up to
 * the 6 random letters and digits `mkdtemp` adds. Those locators name it exactly, or with an anchored pattern (the
 * sidebar's views go through `e2e/nav.ts`).
 */
/** The switcher's name before the random suffix, for each temp folder prefix the e2e files make, in lower case. */
function switcherStems(texts: readonly string[]): string[] {
  const prefixes = texts.flatMap((t) => [...t.matchAll(/tmpdir\(\),\s*"([^"]+)"/g)].map((m) => m[1] ?? ""));
  return [...new Set(prefixes)].map((p) => `switch project: ${p}`.toLowerCase());
}

/** Whether a switcher for a temp folder could contain `name`, ignoring case, as Playwright's loose match does. */
function switcherCouldHold(name: string, stems: readonly string[]): boolean {
  const n = name.toLowerCase();
  return stems.some((stem) => {
    if (stem.includes(n)) return true;
    for (let i = 0; i <= n.length; i++) {
      if (stem.endsWith(n.slice(0, i)) && /^[a-z0-9]{0,6}$/.test(n.slice(i))) return true;
    }
    return false;
  });
}

/** A scope that holds the switcher: the page, or the sidebar (`nav`, `sidebar`, `nav(page)` or the Featra nav). */
const WIDE = String.raw`(?:\bpage|\bnav|\bsidebar\d*|\b(?:nav|sidebar)\([^()]*\)|\{\s*name:\s*"Featra"[^}]*\}\))\s*`;
const BUTTON = new RegExp(String.raw`${WIDE}\.getByRole\(\s*"button",\s*\{([^}]*)\}`, "g");
const TEXT = new RegExp(String.raw`${WIDE}\.getByText\(\s*"([^"]+)"\s*(?:,\s*\{([^}]*)\})?`, "g");

/** Each button or text locator on a wide scope whose literal name the switcher could hold, not exactly, as `file:line`. */
function looseOnSwitcher(file: string, text: string, stems: readonly string[]): string[] {
  const found: { at: number; name: string }[] = [];
  for (const m of text.matchAll(BUTTON)) {
    const options = m[1] ?? "";
    const name = /\bname:\s*"([^"]+)"/.exec(options)?.[1];
    if (name && !/\bexact:\s*true\b/.test(options)) found.push({ at: m.index, name });
  }
  for (const m of text.matchAll(TEXT)) {
    if (!/\bexact:\s*true\b/.test(m[2] ?? "")) found.push({ at: m.index, name: m[1] ?? "" });
  }
  return found
    .filter((f) => switcherCouldHold(f.name, stems))
    .map((f) => `${file}:${text.slice(0, f.at).split("\n").length} "${f.name}"`)
    .toSorted();
}

describe("e2e locators the project switcher could satisfy (BUG-71)", () => {
  const stems = switcherStems(sources().map(read));

  it("knows the temp folder prefixes, and what a switcher for one could hold", () => {
    expect(stems).toContain("switch project: featra-draft-e2e-");
    // CI run 49399080439: the suffix "lwoRkQ" holds "woRk".
    expect(switcherCouldHold("Work", stems)).toBe(true);
    expect(switcherCouldHold("Send", stems)).toBe(true);
    expect(switcherCouldHold("e2e-wo", stems)).toBe(true);
    expect(switcherCouldHold("Settings", stems)).toBe(false);
    expect(switcherCouldHold("New chat", stems)).toBe(false);
  });

  it("finds a loose name on the page or the sidebar, and passes an exact one or a narrower scope", () => {
    const sample = [
      'page.getByRole("navigation", { name: "Featra" }).getByRole("button", { name: "Work" });',
      'nav.getByRole("button", { name: "Work", exact: true });',
      "page",
      '  .getByRole("button", {',
      '    name: "Menu",',
      "  });",
      'box(page).getByRole("button", { name: "Send" });',
      'nav(page).getByRole("button", { name: "Inbox" });',
      'page.getByText("Saved");',
      'page.getByText("Saved", { exact: true });',
      'page.getByRole("button", { name: "New chat" });',
      'page.getByRole("button", { name: /^Work/ });',
    ].join("\n");
    expect(looseOnSwitcher("s.ts", sample, stems)).toEqual([
      's.ts:1 "Work"',
      's.ts:3 "Menu"',
      's.ts:8 "Inbox"',
      's.ts:9 "Saved"',
    ]);
  });

  it("names them exactly in every e2e file", () => {
    const loose = sources().flatMap((f) => looseOnSwitcher(f.replaceAll("\\", "/"), read(f), stems));
    expect(loose).toEqual([]);
  });
});
