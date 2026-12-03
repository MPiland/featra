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
  mergeChanges,
  NO_ENTRIES,
  noChanges,
  parseChangelog,
  problemsMessage,
  unreleasedChanges,
} from "../src/changelog.ts";
import { changelog } from "./changelog-text.ts";

const REPO_CHANGELOG = join(import.meta.dirname, "..", "..", "..", "CHANGELOG.md");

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
  "- Attach files to a message.",
  "",
  "## [0.1.0] - 2026-11-20",
  "",
  "### Changed",
  "",
  "- A cleaner look.",
);

describe("the changelog's format (STORY-87)", () => {
  it("reads each section and its groups, from text with LF or CRLF line ends", () => {
    const parsed = parseChangelog(SAMPLE);
    expect(parsed.preamble).toBe(CHANGELOG_PREAMBLE);
    expect(parsed.sections).toEqual([
      {
        version: null,
        date: null,
        changes: {
          ...noChanges(),
          Added: ["Dictate a message with your voice.", "Attach files to a message."],
          Fixed: ["Featra no longer freezes when a project is renamed."],
        },
      },
      { version: "0.1.0", date: "2026-11-20", changes: { ...noChanges(), Changed: ["A cleaner look."] } },
    ]);
    const crlf = SAMPLE.replaceAll("\n", "\r\n");
    expect(parseChangelog(crlf)).toEqual(parsed);
    expect(changelogProblems(crlf)).toEqual([]);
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

  it("combines several sections' entries under each group, in order", () => {
    const a = { ...noChanges(), Added: ["A."], Fixed: ["F1."] };
    const b = { ...noChanges(), Fixed: ["F2."], Removed: ["R."] };
    expect(mergeChanges([a, b])).toEqual({ Added: ["A."], Changed: [], Fixed: ["F1.", "F2."], Removed: ["R."] });
    expect(mergeChanges([])).toEqual(noChanges());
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
        "- Attach files to a message.",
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

  it("refuses a changelog with lines it can't read, naming them, rather than drop them", () => {
    const text = changelog(
      "## [Unreleased]",
      "",
      "### Added",
      "",
      "- A new menu.",
      "* A starred bullet.",
      "",
      "### Security",
      "",
      "- A safer login.",
      "",
      "[0.1.0]: https://example.com/0.1.0",
      "",
      "## [0.1.0](https://example.com) - 2026-11-20",
    );
    const problems = changelogProblems(text);
    expect(problems.map((p) => p.line)).toEqual([10, 12, 14, 16, 18]);
    expect(() => cutRelease(text, "0.2.0", "2026-12-04")).toThrow(
      `Fix CHANGELOG.md before cutting a release, so no line is lost:\n${problemsMessage(problems)}`,
    );
  });
});

describe("the changelog check (STORY-87)", () => {
  it("fails an entry naming a card id, of any card type and spelling", () => {
    for (const id of ["EPIC-4", "FEAT-23", "STORY-87", "BUG-52", "story-9", "STORY 87", "STORY_87", "bug_3"]) {
      expect(entryProblem(`Release notes in plain words (${id}).`)).toBe(
        `"Release notes in plain words (${id})." names a card (${id}). Say what changed in plain words instead.`,
      );
    }
  });

  it("fails an entry naming a pull request or issue number", () => {
    for (const [entry, named] of [
      ["Faster startup (#114).", "#114"],
      ["#12 made startup faster.", "#12"],
      ["Faster startup, from PR 114.", "PR 114"],
      ["Faster startup, from PR #115.", "PR #115"],
      ["Faster startup, from PR-115.", "PR-115"],
      ["Faster startup, from GH-115.", "GH-115"],
      ["Faster startup, see github.com/o/r/pull/115.", "/pull/115"],
      ["Faster startup, see pull request #9.", "pull request #9"],
      ["Fixes issue #3.", "#3"],
    ]) {
      expect(entryProblem(entry ?? "")).toBe(
        `"${entry}" names a pull request or issue number (${named}). Say what changed in plain words instead.`,
      );
    }
  });

  it("passes plain words, including numbers that aren't cards or pull requests", () => {
    for (const entry of [
      "Startup is 2 times faster.",
      "Works on Windows 11.",
      "Featra uses C# fonts &#39;less&#39;.",
      "Fixed a bug 2 people hit.",
      "The story 3 cards tell is clearer.",
      "Dark text is #000000 again.",
      "Approved PRs merge faster.",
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
      { line: 11, message: 'Each entry is one line: join "and then names #114." to the entry above.' },
      { line: 13, message: '"Security" isn\'t a group: use Added, Changed, Fixed or Removed.' },
      { line: 15, message: '"Loose words." isn\'t an entry: start it with "- ", under a group.' },
      { line: 17, message: '"## [0.1.0]" needs a date: ## [0.1.0] - YYYY-MM-DD.' },
    ]);
  });

  it("flags empty entries, nested lists and indented headings instead of reading them", () => {
    const text = changelog(
      "## [Unreleased]",
      "",
      "### Added",
      "",
      "- ",
      "-",
      "- A new menu.",
      "  - With a submenu.",
      "  ### Fixed",
    );
    expect(changelogProblems(text)).toEqual([
      { line: 9, message: "This entry is empty: say what changed, or remove the line." },
      { line: 10, message: "This entry is empty: say what changed, or remove the line." },
      { line: 12, message: '"- With a submenu." is a nested list: make each change its own entry.' },
      { line: 13, message: '"### Fixed" is indented: start headings at the beginning of the line.' },
    ]);
    expect(parseChangelog(text).sections[0]?.changes.Added).toEqual(["A new menu."]);
  });

  it("needs one Unreleased section and each version once, naming the repeated heading's line", () => {
    expect(changelogProblems(changelog("## [0.1.0] - 2026-11-20"))).toEqual([
      { line: 1, message: "CHANGELOG.md has no ## [Unreleased] section." },
    ]);
    const twice = changelog("## [Unreleased]", "", "## [0.1.0] - 2026-11-20", "", "## [0.1.0] - 2026-11-21");
    expect(changelogProblems(twice)).toEqual([{ line: 9, message: "CHANGELOG.md has more than one 0.1.0 section." }]);
  });

  it("words each problem as CHANGELOG.md and its line", () => {
    expect(
      problemsMessage([
        { line: 3, message: "A." },
        { line: 9, message: "B." },
      ]),
    ).toBe("CHANGELOG.md line 3: A.\nCHANGELOG.md line 9: B.");
  });
});
