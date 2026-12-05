import { describe, expect, it } from "vitest";
import { noChanges } from "../../../packages/work-format/src/changelog.ts";
import { checksumsText, previousTag, releaseLinks, releaseNotes } from "../../release/notes.ts";

const SUMS = [
  { file: "Featra-0.2.0-x64.AppImage", sha256: "b".repeat(64) },
  { file: "Featra-0.2.0-universal.dmg", sha256: "a".repeat(64) },
];

describe("the last release before a tag (STORY-65)", () => {
  it("for a pre-release, is the highest release tag below it, pre-releases included", () => {
    const tags = ["v0.1.0", "v0.2.0-rc.1", "v0.10.0", "v0.2.0", "v0.3.0", "not-a-release", "v0.2.1-rc.1"];
    expect(previousTag(tags, "v0.2.1-rc.2")).toBe("v0.2.1-rc.1");
    expect(previousTag(tags, "v0.2.0-rc.2")).toBe("v0.2.0-rc.1");
    expect(previousTag(tags, "v0.3.0-rc.1")).toBe("v0.2.1-rc.1");
    expect(previousTag(["v1.0.0-rc.1"], "v1.0.0-rc.2")).toBe("v1.0.0-rc.1");
  });

  it("for a full release, is the highest full release below it, skipping release candidates (the user's call)", () => {
    expect(previousTag(["v0.9.0", "v1.0.0-rc.1"], "v1.0.0")).toBe("v0.9.0");
    const tags = ["v0.1.0", "v0.2.0-rc.1", "v0.10.0", "v0.2.0", "v0.3.0", "not-a-release", "v0.2.1-rc.1"];
    expect(previousTag(tags, "v0.2.1")).toBe("v0.2.0");
    expect(previousTag(tags, "v0.2.0")).toBe("v0.1.0");
    expect(previousTag(tags, "v0.11.0")).toBe("v0.10.0");
    expect(previousTag(tags, "v0.3.0")).toBe("v0.2.0");
    expect(previousTag(["v1.0.0-rc.1"], "v1.0.0")).toBeNull();
  });

  it("is none for the first release", () => {
    expect(previousTag([], "v0.1.0")).toBeNull();
    expect(previousTag(["v0.1.0", "v0.2.0"], "v0.1.0")).toBeNull();
  });
});

describe("a release's notes and checksums (STORY-65, STORY-87)", () => {
  it("writes one sha256sum line per installer, by file name", () => {
    expect(checksumsText(SUMS)).toBe(
      `${"a".repeat(64)}  Featra-0.2.0-universal.dmg\n${"b".repeat(64)}  Featra-0.2.0-x64.AppImage\n`,
    );
  });

  it("point testers to the guide, say the build is unsigned, list what changed in plain words, and give each checksum", () => {
    const notes = releaseNotes({
      version: "0.2.0",
      previous: "v0.1.0",
      changes: { ...noChanges(), Fixed: ["Featra no longer hangs at startup."], Added: ["Dictate a message."] },
      checksums: SUMS,
      links: releaseLinks("https://github.com", "o/r", "v0.2.0"),
    });
    expect(notes).toBe(
      [
        "Featra 0.2.0 for Windows, macOS and Linux.",
        "",
        "## For testers",
        "",
        "Start with the [tester guide](https://github.com/o/r/blob/v0.2.0/docs/testers.md): what to install, what " +
          "to try, known issues, and how to send feedback through [GitHub Issues](https://github.com/o/r/issues).",
        "",
        "## Unsigned build",
        "",
        "These installers aren't signed yet, so Windows and macOS warn the first time Featra opens. The " +
          "[install guide](https://github.com/o/r/blob/v0.2.0/docs/install.md) shows how to open it anyway, and what " +
          "Featra needs: `git`, `gh` and `claude`.",
        "",
        "## What's new since v0.1.0",
        "",
        "### Added",
        "",
        "- Dictate a message.",
        "",
        "### Fixed",
        "",
        "- Featra no longer hangs at startup.",
        "",
        "## SHA-256 checksums",
        "",
        "Also in `SHA256SUMS.txt`, for `sha256sum -c`.",
        "",
        "```",
        `${"a".repeat(64)}  Featra-0.2.0-universal.dmg`,
        `${"b".repeat(64)}  Featra-0.2.0-x64.AppImage`,
        "```",
        "",
      ].join("\n"),
    );
  });

  it("say what's new, without a since, for the first release", () => {
    const changes = { ...noChanges(), Removed: ["The old menu."] };
    const notes = releaseNotes({
      version: "0.1.0",
      previous: null,
      changes,
      checksums: SUMS,
      links: releaseLinks("s", "r", "v"),
    });
    expect(notes).toContain("\n## What's new\n\n### Removed\n\n- The old menu.\n\n## SHA-256 checksums\n");
    expect(notes).not.toContain("### Added");
  });
});
