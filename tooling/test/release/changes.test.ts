import { describe, expect, it } from "vitest";
import { CHANGELOG_PREAMBLE, NO_ENTRIES, noChanges } from "../../../packages/work-format/src/changelog.ts";
import { checkChangelog, releaseChanges } from "../../release/changes.ts";

const changelog = (...lines: string[]) => [CHANGELOG_PREAMBLE, "", ...lines, ""].join("\n");
const CUT = changelog(
  "## [Unreleased]",
  "",
  "### Fixed",
  "",
  "- Not released yet.",
  "",
  "## [0.2.0-alpha.1] - 2026-12-04",
  "",
  "### Added",
  "",
  "- A new menu.",
);

describe("the entries a release lists (STORY-87)", () => {
  it("are the version's own section once it was cut, for a release and a dry run alike", () => {
    const changes = { ...noChanges(), Added: ["A new menu."] };
    expect(releaseChanges(CUT, "0.2.0-alpha.1", true)).toEqual(changes);
    expect(releaseChanges(CUT, "0.2.0-alpha.1", false)).toEqual(changes);
  });

  it("are the Unreleased entries for a dry run before the cut", () => {
    expect(releaseChanges(CUT, "0.2.0-alpha.2", false)).toEqual({ ...noChanges(), Fixed: ["Not released yet."] });
  });

  it("fail a release whose version wasn't cut, saying how to cut it", () => {
    expect(() => releaseChanges(CUT, "0.2.0-alpha.2", true)).toThrow(
      "CHANGELOG.md has no section for 0.2.0-alpha.2. Move the Unreleased entries under it in the version-bump pull " +
        "request: pnpm release:cut 0.2.0-alpha.2",
    );
  });

  it("fail with a short message saying the changelog needs entries when Unreleased is empty", () => {
    const empty = changelog("## [Unreleased]", "", "### Added", "");
    expect(() => releaseChanges(empty, "0.2.0", false)).toThrow(NO_ENTRIES);
    expect(() => releaseChanges(empty, "0.2.0", true)).toThrow(NO_ENTRIES);
  });

  it("fail when an entry names a card or a pull request, naming the line", () => {
    const bad = changelog("## [Unreleased]", "", "### Added", "", "- BUG-3: Fixed it (#12)");
    const message =
      'CHANGELOG.md line 9: "BUG-3: Fixed it (#12)" names a card (BUG-3). Say what changed in plain words instead.';
    expect(() => checkChangelog(bad)).toThrow(message);
    expect(() => releaseChanges(bad, "0.2.0", false)).toThrow(message);
    expect(() => checkChangelog(CUT)).not.toThrow();
  });
});
