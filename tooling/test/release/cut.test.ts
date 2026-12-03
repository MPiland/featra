/**
 * STORY-87: `pnpm release:cut <version>` on real files. Only the repository is made up: a temp folder holding a
 * CHANGELOG.md and apps/desktop/package.json, and a fixed clock.
 */
import { mkdtempSync, realpathSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CHANGELOG_PREAMBLE, NO_ENTRIES } from "../../../packages/work-format/src/changelog.ts";
import { cutVersion } from "../../release/cut.ts";

const NOW = new Date("2026-12-04T23:30:00Z");
const MANIFEST = '{\n  "name": "@featra/desktop",\n  "version": "0.1.0-rc.2",\n  "private": true\n}\n';
const changelog = (...lines: string[]) => [CHANGELOG_PREAMBLE, "", ...lines, ""].join("\n");
const RC2 = ["## [0.1.0-rc.2] - 2026-12-03", "", "### Fixed", "", "- A fix."];
const UNRELEASED = changelog(
  "## [Unreleased]",
  "",
  "### Changed",
  "",
  "- Release notes say what changed in plain words.",
  "",
  ...RC2,
);

let repo: string;
const read = (...path: string[]) => readFile(join(repo, ...path), "utf8");

beforeEach(async () => {
  repo = realpathSync.native(mkdtempSync(join(tmpdir(), "featra-cut-")));
  await mkdir(join(repo, "apps", "desktop"), { recursive: true });
  await writeFile(join(repo, "apps", "desktop", "package.json"), MANIFEST);
});

afterEach(async () => {
  await rm(repo, { recursive: true, force: true });
});

describe("cutting a release in its version-bump pull request (STORY-87)", () => {
  it("sets the app's version and moves the Unreleased entries under that version and today's date", async () => {
    await writeFile(join(repo, "CHANGELOG.md"), UNRELEASED);
    // Named alpha after rc.2, though SemVer sorts alpha first (the user's call, 2026-12-03).
    await cutVersion({ repo, version: "0.1.0-alpha.1", now: NOW });
    expect(await read("apps", "desktop", "package.json")).toBe(MANIFEST.replace("0.1.0-rc.2", "0.1.0-alpha.1"));
    expect(await read("CHANGELOG.md")).toBe(
      changelog(
        "## [Unreleased]",
        "",
        "## [0.1.0-alpha.1] - 2026-12-04",
        "",
        "### Changed",
        "",
        "- Release notes say what changed in plain words.",
        "",
        ...RC2,
      ),
    );
  });

  it("fails, changing nothing, when Unreleased has no entries", async () => {
    const empty = changelog("## [Unreleased]", "", ...RC2);
    await writeFile(join(repo, "CHANGELOG.md"), empty);
    await expect(cutVersion({ repo, version: "0.1.0-alpha.1", now: NOW })).rejects.toThrow(NO_ENTRIES);
    expect(await read("CHANGELOG.md")).toBe(empty);
    expect(await read("apps", "desktop", "package.json")).toBe(MANIFEST);
  });

  it("fails, changing nothing, for something that isn't a version", async () => {
    await writeFile(join(repo, "CHANGELOG.md"), UNRELEASED);
    await expect(cutVersion({ repo, version: "next", now: NOW })).rejects.toThrow(
      "next isn't a version, like 0.1.0-alpha.1.",
    );
    expect(await read("CHANGELOG.md")).toBe(UNRELEASED);
    expect(await read("apps", "desktop", "package.json")).toBe(MANIFEST);
  });
});
