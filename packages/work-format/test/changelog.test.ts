import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CHANGELOG_PREAMBLE,
  changelogProblems,
  cutRelease,
  entryProblem,
  formatChangelog,
  formatChanges,
  NO_ENTRIES,
  noChanges,
  parseChangelog,
  unreleasedChanges,
} from "../src/changelog.ts";

const REPO_CHANGELOG = join(import.meta.dirname, "..", "..", "..", "CHANGELOG.md");

const changelog = (...lines: string[]) => [CHANGELOG_PREAMBLE, "", ...lines, ""].join("\n");

const SAMPLE = changelog(
  "## [Unreleased]",
  "",
  "### Fixed",
  "",
  "- Featra no longer freezes when a project is renamed.",
  "",
  "### Added",
  "",
  "- Dictate a message with your voice.",
  "- Attach files to a message, with a long line wrapped",
  "  onto the next one.",
  "",
  "## [0.1.0] - 2026-11-20",
  "",
  "### Changed",
  "",
  "- A cleaner look.",
);

describe("the changelog's format (STORY-87)", () => {
  it("reads each section and its groups, joining an entry's wrapped lines", () => {
    const parsed = parseChangelog(SAMPLE);
    expect(parsed.preamble).toBe(CHANGELOG_PREAMBLE);
    expect(parsed.sections).toEqual([
      {
        version: null,
        date: null,
        changes: {
          ...noChanges(),
          Added: [
            "Dictate a message with your voice.",
            "Attach files to a message, with a long line wrapped onto the next one.",
          ],
          Fixed: ["Featra no longer freezes when a project is renamed."],
        },
      },
      { version: "0.1.0", date: "2026-11-20", changes: { ...noChanges(), Changed: ["A cleaner look."] } },
    ]);
  });

  it("writes groups as Added, Changed, Fixed, Removed, leaving empty groups out", () => {
    const changes = { ...noChanges(), Removed: ["The old menu."], Added: ["A new menu."] };
    expect(formatChanges(changes)).toEqual([
      "### Added",
      "",
      "- A new menu.",
      "",
      "### Removed",
      "",
      "- The old menu.",
      "",
    ]);
    expect(formatChanges(noChanges())).toEqual([]);
    const text = formatChangelog({
      preamble: CHANGELOG_PREAMBLE,
      sections: [{ version: null, date: null, changes: noChanges() }],
    });
    expect(text).toBe(changelog("## [Unreleased]"));
  });

  it("writes back what it read, in the format's order", () => {
    const again = formatChangelog(parseChangelog(SAMPLE));
    expect(again).toContain("## [Unreleased]\n\n### Added\n\n- Dictate a message with your voice.\n");
    expect(again.indexOf("### Added")).toBeLessThan(again.indexOf("### Fixed"));
    expect(formatChangelog(parseChangelog(again))).toBe(again);
  });
});

describe("the repo's own CHANGELOG.md (STORY-87)", () => {
  const text = readFileSync(REPO_CHANGELOG, "utf8");

  it("has an Unreleased section, then v0.1.0-rc.2's published plain-language changes, grouped", () => {
    const parsed = parseChangelog(text);
    expect(parsed.sections[0]?.version).toBeNull();
    const rc2 = parsed.sections.find((s) => s.version === "0.1.0-rc.2");
    expect(rc2?.date).toBe("2026-12-03");
    expect(rc2?.changes.Added).toContain("Download Featra as an installer for Windows, macOS or Linux.");
    expect(rc2?.changes.Changed).toContain("Plainer wording throughout.");
    expect(rc2?.changes.Fixed).toEqual([
      "Featra no longer hangs waiting on your system's proxy settings before it connects.",
    ]);
    expect(rc2?.changes.Removed).toEqual([]);
  });

  it("passes the changelog check: the gate fails on an entry with a card id or a PR number", () => {
    expect(changelogProblems(text)).toEqual([]);
    expect(formatChangelog(parseChangelog(text))).toBe(text.replaceAll("\r\n", "\n"));
  });
});

describe("cutting a release (STORY-87)", () => {
  it("moves the Unreleased entries under a heading for the version and date, leaving Unreleased empty", () => {
    const cut = cutRelease(SAMPLE, "0.2.0-alpha.1", "2026-12-04");
    expect(cut).toBe(
      changelog(
        "## [Unreleased]",
        "",
        "## [0.2.0-alpha.1] - 2026-12-04",
        "",
        "### Added",
        "",
        "- Dictate a message with your voice.",
        "- Attach files to a message, with a long line wrapped onto the next one.",
        "",
        "### Fixed",
        "",
        "- Featra no longer freezes when a project is renamed.",
        "",
        "## [0.1.0] - 2026-11-20",
        "",
        "### Changed",
        "",
        "- A cleaner look.",
      ),
    );
    expect(unreleasedChanges(parseChangelog(cut))).toEqual(noChanges());
    expect(changelogProblems(cut)).toEqual([]);
  });

  it("fails, saying the changelog needs entries, when Unreleased is empty or missing", () => {
    expect(NO_ENTRIES).toBe(
      "The changelog needs entries: add a plain-language line for each change under Unreleased in CHANGELOG.md.",
    );
    const empty = changelog(
      "## [Unreleased]",
      "",
      "### Added",
      "",
      "## [0.1.0] - 2026-11-20",
      "",
      "### Changed",
      "",
      "- A.",
    );
    expect(() => cutRelease(empty, "0.2.0", "2026-12-04")).toThrow(NO_ENTRIES);
    expect(() => cutRelease(changelog("## [0.1.0] - 2026-11-20"), "0.2.0", "2026-12-04")).toThrow(NO_ENTRIES);
  });

  it("refuses a version the changelog already has", () => {
    expect(() => cutRelease(SAMPLE, "0.1.0", "2026-12-04")).toThrow("CHANGELOG.md already has a section for 0.1.0.");
  });
});

describe("the changelog check (STORY-87)", () => {
  it("fails an entry naming a card id, of any card type", () => {
    for (const id of ["EPIC-4", "FEAT-23", "STORY-87", "BUG-52", "story-9"]) {
      expect(entryProblem(`Release notes in plain words (${id}).`)).toBe(
        `"Release notes in plain words (${id})." names a card (${id}). Say what changed in plain words instead.`,
      );
    }
  });

  it("fails an entry naming a pull request number", () => {
    expect(entryProblem("Faster startup (#114).")).toContain("names a pull request (#114).");
    expect(entryProblem("#12 made startup faster.")).toContain("names a pull request (#12).");
    expect(entryProblem("Faster startup, from PR 114.")).toContain("names a pull request (PR 114).");
    expect(entryProblem("Faster startup, see pull request #9.")).toContain("names a pull request (pull request #9).");
  });

  it("passes plain words, including numbers that aren't cards or pull requests", () => {
    for (const entry of [
      "Startup is 2 times faster.",
      "Works on Windows 11.",
      "Featra uses C# fonts &#39;less&#39;.",
    ]) {
      expect(entryProblem(entry)).toBeNull();
    }
  });

  it("names each bad line of a changelog: ids, PR numbers and lines out of the format", () => {
    const text = changelog(
      "## [Unreleased]",
      "",
      "### Added",
      "",
      "- STORY-87: Release notes in plain language",
      "- A fine line that wraps",
      "  and then names #114.",
      "",
      "### Security",
      "",
      "Loose words.",
      "",
      "## [0.1.0]",
    );
    expect(changelogProblems(text)).toEqual([
      {
        line: 9,
        message:
          '"STORY-87: Release notes in plain language" names a card (STORY-87). Say what changed in plain words instead.',
      },
      {
        line: 10,
        message:
          '"A fine line that wraps and then names #114." names a pull request (#114). Say what changed in plain words instead.',
      },
      { line: 13, message: '"Security" isn\'t a group: use Added, Changed, Fixed or Removed.' },
      { line: 15, message: '"Loose words." isn\'t an entry: start it with "- ", under a group.' },
      { line: 17, message: '"## [0.1.0]" needs a date: ## [0.1.0] - YYYY-MM-DD.' },
    ]);
  });

  it("needs one Unreleased section and each version once", () => {
    expect(changelogProblems(changelog("## [0.1.0] - 2026-11-20"))).toEqual([
      { line: 1, message: "CHANGELOG.md has no ## [Unreleased] section." },
    ]);
    const twice = changelog("## [Unreleased]", "", "## [0.1.0] - 2026-11-20", "", "## [0.1.0] - 2026-11-21");
    expect(changelogProblems(twice)).toEqual([{ line: 1, message: "CHANGELOG.md has more than one 0.1.0 section." }]);
  });
});
