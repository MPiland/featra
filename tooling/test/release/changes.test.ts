import { describe, expect, it } from "vitest";
import { NO_ENTRIES, noChanges } from "../../../packages/work-format/src/changelog.ts";
import { changelog } from "../../../packages/work-format/test/changelog-text.ts";
import { checkChangelog, releaseChanges } from "../../release/changes.ts";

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

/** Cut 0.2.0-rc.1, then rc.2, then 0.2.0, after the full release 0.1.0 and its candidate. */
const FULL = changelog(
  "## [Unreleased]",
  "",
  "## [0.2.0] - 2026-12-20",
  "",
  "### Fixed",
  "",
  "- Fixed after rc.2.",
  "",
  "## [0.2.0-rc.2] - 2026-12-15",
  "",
  "### Added",
  "",
  "- Added in rc.2.",
  "",
  "### Fixed",
  "",
  "- Fixed in rc.2.",
  "",
  "## [0.2.0-rc.1] - 2026-12-10",
  "",
  "### Added",
  "",
  "- Added in rc.1.",
  "",
  "## [0.1.0] - 2026-11-20",
  "",
  "### Added",
  "",
  "- In the last full release.",
  "",
  "## [0.1.0-rc.2] - 2026-11-10",
  "",
  "### Added",
  "",
  "- Before the last full release.",
);

describe("the entries a release lists (STORY-87)", () => {
  it("are the version's own section once it was cut", () => {
    expect(releaseChanges(CUT, "0.2.0-alpha.1", true)).toEqual({ ...noChanges(), Added: ["A new menu."] });
  });

  it("are the Unreleased entries for a dry run, before the cut and after it while Unreleased has entries", () => {
    const unreleased = { ...noChanges(), Fixed: ["Not released yet."] };
    expect(releaseChanges(CUT, "0.2.0-alpha.2", false)).toEqual(unreleased);
    expect(releaseChanges(CUT, "0.2.0-alpha.1", false)).toEqual(unreleased);
  });

  it("are the version's own section for a dry run once the cut left Unreleased empty", () => {
    const cutOnly = changelog("## [Unreleased]", "", "## [0.2.0-alpha.1] - 2026-12-04", "", "### Added", "", "- A.");
    expect(releaseChanges(cutOnly, "0.2.0-alpha.1", false)).toEqual({ ...noChanges(), Added: ["A."] });
  });

  it("for a full release, are every section since the last full release, combined under each group", () => {
    expect(releaseChanges(FULL, "0.2.0", true)).toEqual({
      ...noChanges(),
      Added: ["Added in rc.2.", "Added in rc.1."],
      Fixed: ["Fixed after rc.2.", "Fixed in rc.2."],
    });
    // A pre-release lists only its own section.
    expect(releaseChanges(FULL, "0.2.0-rc.2", true)).toEqual({
      ...noChanges(),
      Added: ["Added in rc.2."],
      Fixed: ["Fixed in rc.2."],
    });
    // The first full release lists everything before it.
    expect(releaseChanges(FULL, "0.1.0", true).Added).toEqual([
      "In the last full release.",
      "Before the last full release.",
    ]);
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
