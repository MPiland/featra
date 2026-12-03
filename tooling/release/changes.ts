/**
 * Which of CHANGELOG.md's entries a release lists (STORY-87, ADR 0060). Cutting a release in its version-bump pull
 * request moves the Unreleased entries under the version's own section; the release lists that section. A dry run
 * before the cut lists what is under Unreleased, so its notes show what the next release would say.
 */
import { join } from "node:path";
import {
  changelogProblems,
  hasChanges,
  NO_ENTRIES,
  parseChangelog,
  unreleasedChanges,
  type Changes,
} from "../../packages/work-format/src/changelog.ts";

export const CHANGELOG_FILE = "CHANGELOG.md";
/** The repository's root, where CHANGELOG.md and the workspace's manifests are. */
export const REPO_ROOT = join(import.meta.dirname, "..", "..");

/** Fails with each of the changelog's problems, by line, when it has any. */
export function checkChangelog(text: string): void {
  const problems = changelogProblems(text);
  if (problems.length === 0) return;
  const lines = problems.map((p) => `${CHANGELOG_FILE} line ${p.line}: ${p.message}`);
  throw new Error(lines.join("\n"));
}

/**
 * The entries a release of `version` lists: its own section once cut, otherwise Unreleased, which only a dry run may
 * use. Fails, rather than publish empty notes, when there are none, and when a release (`publish`) wasn't cut.
 */
export function releaseChanges(text: string, version: string, publish: boolean): Changes {
  checkChangelog(text);
  const changelog = parseChangelog(text);
  const cut = changelog.sections.find((s) => s.version === version);
  const changes = cut?.changes ?? unreleasedChanges(changelog);
  if (!hasChanges(changes)) throw new Error(NO_ENTRIES);
  if (!cut && publish) {
    throw new Error(
      `${CHANGELOG_FILE} has no section for ${version}. Move the Unreleased entries under it in the version-bump ` +
        `pull request: pnpm release:cut ${version}`,
    );
  }
  return changes;
}
