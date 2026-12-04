/**
 * STORY-88: agents keep a plain-language changelog. The built-in Developer and Dev Lead presets carry the rule, and a
 * new project's CHANGELOG.md is STORY-87's format with an empty Unreleased section.
 */
import { describe, expect, it } from "vitest";
import {
  CHANGE_GROUPS,
  CHANGELOG_FILE,
  CHANGELOG_PREAMBLE,
  changelogProblems,
  entryProblem,
  formatChangelog,
  hasChanges,
  newChangelog,
  parseChangelog,
  unreleasedChanges,
} from "../src/changelog.ts";
import {
  BUILT_IN_ROLES,
  DEV_LEAD_CHANGELOG_RULE,
  DEV_LEAD_ROLE,
  DEVELOPER_CHANGELOG_RULE,
  FEATRA_SCAFFOLD,
  SETUP_ITEMS,
} from "../src/index.ts";

const prompt = (id: string) => BUILT_IN_ROLES.find((r) => r.id === id)?.prompt ?? "";

describe("AC1: the Developer preset", () => {
  it("tells the agent to add a line per change someone using the product would notice, in plain words", () => {
    expect(prompt("developer")).toContain(DEVELOPER_CHANGELOG_RULE);
    expect(DEVELOPER_CHANGELOG_RULE).toContain(
      "add one line to it for each change someone using the product would notice",
    );
    expect(DEVELOPER_CHANGELOG_RULE).toContain("plain words a non-developer understands");
    expect(DEVELOPER_CHANGELOG_RULE).toContain("no card titles, card ids or pull request numbers");
  });

  it("only when the project has a CHANGELOG.md, which it never creates (the user's call)", () => {
    expect(DEVELOPER_CHANGELOG_RULE).toMatch(/^If the project has a CHANGELOG\.md, add one line to it/);
    expect(DEVELOPER_CHANGELOG_RULE).toMatch(/Never create CHANGELOG\.md\.$/);
  });

  it("keeps to the file's own format, else Unreleased under Added, Changed, Fixed or Removed", () => {
    expect(DEVELOPER_CHANGELOG_RULE).toContain(
      "in the file's own format, or, if it has none, under Unreleased and one of Added, Changed, Fixed or Removed",
    );
    for (const group of CHANGE_GROUPS) expect(DEVELOPER_CHANGELOG_RULE).toContain(group);
  });

  it("leaves out work no one using the product would notice", () => {
    expect(DEVELOPER_CHANGELOG_RULE).toContain(
      "Work they wouldn't notice, such as shaping, releases or test fixes, gets no line.",
    );
    expect(DEVELOPER_CHANGELOG_RULE).not.toMatch(/\ba user\b/);
  });
});

describe("AC2: the Dev Lead preset", () => {
  it("checks the line at review and writes release notes from the changelog in the same style", () => {
    expect(prompt(DEV_LEAD_ROLE)).toContain(DEV_LEAD_CHANGELOG_RULE);
    expect(DEV_LEAD_CHANGELOG_RULE).toMatch(
      /^At review, if the project has a CHANGELOG\.md, check the story's line in it/,
    );
    expect(DEV_LEAD_CHANGELOG_RULE).toContain(
      "in the file's own format, or, if it has none, under Unreleased and one of Added, Changed, Fixed or Removed",
    );
    for (const group of CHANGE_GROUPS) expect(DEV_LEAD_CHANGELOG_RULE).toContain(group);
    expect(DEV_LEAD_CHANGELOG_RULE).toContain("no card titles, card ids or pull request numbers");
    expect(DEV_LEAD_CHANGELOG_RULE).toContain("Write release notes from the changelog, in the same style.");
  });

  it("accepts a story with no line when someone using the product won't notice the change", () => {
    expect(DEV_LEAD_CHANGELOG_RULE).toContain(
      "or check that the story adds none because someone using the product won't notice the change.",
    );
  });

  it("never creates CHANGELOG.md either", () => {
    expect(DEV_LEAD_CHANGELOG_RULE).toMatch(/Never create CHANGELOG\.md\.$/);
  });

  it("only the Developer and the Dev Lead carry a changelog rule", () => {
    const carriers = BUILT_IN_ROLES.filter((r) => r.prompt.includes(CHANGELOG_FILE)).map((r) => r.id);
    expect(carriers).toEqual([DEV_LEAD_ROLE, "developer"]);
  });
});

describe("AC3: the changelog a new project starts with", () => {
  const entry = FEATRA_SCAFFOLD.find((e) => e.path === CHANGELOG_FILE);
  const text = entry?.kind === "file" ? entry.content : "";

  it("is in the scaffold and offered by setup", () => {
    expect(entry).toEqual({ kind: "file", path: "CHANGELOG.md", content: newChangelog(), anyCase: true });
    expect(SETUP_ITEMS.find((i) => i.id === "changelog")).toMatchObject({ entry, required: false });
  });

  it("is STORY-87's format: the title and note, then an empty Unreleased section, and passes the check", () => {
    expect(text.startsWith(`${CHANGELOG_PREAMBLE}\n`)).toBe(true);
    const changelog = parseChangelog(text);
    expect(changelog.sections).toHaveLength(1);
    expect(changelog.sections[0]).toMatchObject({ version: null, date: null });
    expect(hasChanges(unreleasedChanges(changelog))).toBe(false);
    expect(text).toContain("## [Unreleased]\n");
    expect(changelogProblems(text)).toEqual([]);
    expect(formatChangelog(changelog)).toBe(text);
  });
});

describe("the rules themselves", () => {
  it("name no card or pull request, so they read as the lines they ask for", () => {
    expect(entryProblem(DEVELOPER_CHANGELOG_RULE)).toBeNull();
    expect(entryProblem(DEV_LEAD_CHANGELOG_RULE)).toBeNull();
  });
});
