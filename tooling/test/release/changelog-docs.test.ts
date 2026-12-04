/** STORY-87: the guidance for developers and maintainers says how the changelog is kept and cut. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO } from "../run.ts";

/** A doc's text with its line wrapping undone, so a phrase is found wherever the lines break. */
const doc = (...path: string[]) => readFileSync(join(REPO, ...path), "utf8").replaceAll(/\s+/g, " ");

describe("the changelog's guidance (STORY-87)", () => {
  it("docs/releasing.md and the coding standards say each story adds its line to Unreleased, and what adds none", () => {
    for (const text of [doc("docs", "releasing.md"), doc("docs", "coding-standards.md")]) {
      expect(text).toMatch(/A story adds one plain-language line|Each story adds its line/);
      expect(text).toContain("Unreleased");
      expect(text).toContain("Shaping, release and test-only work adds no line");
      expect(text).toContain("one line per entry");
    }
  });

  it("docs/releasing.md cuts the version in the version-bump pull request with the script the repo has", () => {
    const text = doc("docs", "releasing.md");
    // The builds after 0.1.0-rc.2 are 0.2.0-alpha.N, so SemVer tag order stays valid (the user's call, 2026-12-03).
    expect(text).toContain("pnpm release:cut 0.2.0-alpha.1");
    expect(text).toContain("today's date in UTC");
    expect(text).toContain("the workflow never pushes to it");
    const scripts = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")).scripts;
    expect(scripts["release:cut"]).toBe("node tooling/release/cut.ts");
  });
});
