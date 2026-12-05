/**
 * STORY-65, STORY-87: the release workflow's Plan job, run as the workflow runs it (`node tooling/release/plan.ts` at
 * the checkout's root), against the app's real version and changelog, or a made-up repository's. Only GitHub's
 * environment and those repositories are made up.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { NO_ENTRIES } from "../../../packages/work-format/src/changelog.ts";
import { changelog } from "../../../packages/work-format/test/changelog-text.ts";
import { APP_MANIFEST, appVersion } from "../../release/plan.ts";
import { isPrerelease } from "../../release/version.ts";
import { REPO } from "../run.ts";

const PLAN = join(REPO, "tooling", "release", "plan.ts");
const VERSION = appVersion();
let dir: string | undefined;

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

function plan(github: Record<string, string>, repo?: { version: string; changelog: string }) {
  dir = mkdtempSync(join(tmpdir(), "featra-plan-"));
  const output = join(dir, "output");
  const cwd = repo ? join(dir, "repo") : REPO;
  if (repo) {
    mkdirSync(join(cwd, "apps", "desktop"), { recursive: true });
    writeFileSync(join(cwd, "apps", "desktop", "package.json"), JSON.stringify({ version: repo.version }));
    writeFileSync(join(cwd, "CHANGELOG.md"), repo.changelog);
  }
  const { GITHUB_OUTPUT: _, ...env } = process.env;
  const result = spawnSync(process.execPath, [PLAN], {
    cwd,
    env: { ...env, ...github, GITHUB_OUTPUT: output },
    encoding: "utf8",
  });
  let outputs = "";
  try {
    outputs = readFileSync(output, "utf8");
  } catch {
    // No outputs written: the plan failed.
  }
  return { status: result.status, stdout: result.stdout, outputs };
}

describe("the release workflow's Plan job (STORY-65)", () => {
  it("reads the version from apps/desktop/package.json", () => {
    expect(APP_MANIFEST).toBe(join(REPO, "apps", "desktop", "package.json"));
    expect(VERSION).toBe(JSON.parse(readFileSync(APP_MANIFEST, "utf8")).version);
  });

  it("publishes a pushed tag that matches the app's version, as a pre-release while it is 0.x", () => {
    const { status, outputs } = plan({
      GITHUB_EVENT_NAME: "push",
      GITHUB_REF_TYPE: "tag",
      GITHUB_REF_NAME: `v${VERSION}`,
    });
    expect(status).toBe(0);
    // The rule itself is version.test.ts's; here, the job hands it on.
    expect(outputs).toBe(`version=${VERSION}\ntag=v${VERSION}\nprerelease=${isPrerelease(VERSION)}\npublish=true\n`);
  });

  it("fails, naming both versions, when the pushed tag doesn't match, and writes no plan", () => {
    const { status, stdout, outputs } = plan({
      GITHUB_EVENT_NAME: "push",
      GITHUB_REF_TYPE: "tag",
      GITHUB_REF_NAME: "v99.0.0",
    });
    expect(status).toBe(1);
    expect(stdout).toContain(
      `::error::The tag v99.0.0 is version 99.0.0, but the app's version is ${VERSION} (apps/desktop/package.json).`,
    );
    expect(outputs).toBe("");
  });

  it("plans a dry run that publishes nothing for a manual run", () => {
    const { status, stdout, outputs } = plan({
      GITHUB_EVENT_NAME: "workflow_dispatch",
      GITHUB_REF_TYPE: "branch",
      GITHUB_REF_NAME: "main",
    });
    expect(status).toBe(0);
    expect(outputs).toContain("publish=false\n");
    expect(stdout).toContain(`Dry run: builds and tests v${VERSION}'s installers, and publishes nothing.`);
  });
});

const tagPush = (version: string) => ({
  GITHUB_EVENT_NAME: "push",
  GITHUB_REF_TYPE: "tag",
  GITHUB_REF_NAME: `v${version}`,
});

describe("the Plan job's changelog check (STORY-87)", () => {
  const unreleased = changelog("## [Unreleased]", "", "### Added", "", "- A new menu.");

  it("fails a pushed tag whose version wasn't cut, saying how to cut it, and writes no plan", () => {
    const { status, stdout, outputs } = plan(tagPush("0.2.0-alpha.1"), {
      version: "0.2.0-alpha.1",
      changelog: unreleased,
    });
    expect(status).toBe(1);
    expect(stdout).toContain(
      "::error::CHANGELOG.md has no section for 0.2.0-alpha.1. Move the Unreleased entries under it in the " +
        "version-bump pull request: pnpm release:cut 0.2.0-alpha.1",
    );
    expect(outputs).toBe("");
  });

  it("fails a pushed tag whose section is empty, saying the changelog needs entries", () => {
    const empty = changelog("## [Unreleased]", "", "## [0.2.0-alpha.1] - 2026-12-04");
    const { status, stdout, outputs } = plan(tagPush("0.2.0-alpha.1"), { version: "0.2.0-alpha.1", changelog: empty });
    expect(status).toBe(1);
    expect(stdout).toContain(`::error::${NO_ENTRIES}`);
    expect(outputs).toBe("");
  });

  it("fails a changelog with a bad entry, one annotation line per problem", () => {
    const bad = changelog("## [Unreleased]", "", "### Added", "", "- STORY-87: A new menu.", "- Faster (#12).");
    const { status, stdout, outputs } = plan(
      { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF_TYPE: "branch", GITHUB_REF_NAME: "main" },
      { version: "0.2.0-alpha.1", changelog: bad },
    );
    expect(status).toBe(1);
    expect(stdout).toContain(
      '::error::CHANGELOG.md line 9: "STORY-87: A new menu." names a card (STORY-87). Say what changed in plain ' +
        'words instead.%0ACHANGELOG.md line 10: "Faster (#12)." names a pull request or issue number (#12).',
    );
    expect(outputs).toBe("");
  });
});
