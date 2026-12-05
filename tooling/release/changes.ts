/**
 * Which of CHANGELOG.md's entries a release lists (STORY-87, ADR 0060). Cutting a release in its version-bump pull
 * request moves the Unreleased entries under the version's own section; the release lists that section. A dry run lists
 * what is under Unreleased, so its notes show what the next release would say, or the version's section once Unreleased
 * is empty after the cut. A full release also lists its pre-releases' sections since the last full release, as its notes
 * say what's new since that release (decisions.md, 2026-11-19).
 */
import { join } from "node:path";
import {
  changelogProblems,
  hasChanges,
  mergeChanges,
  NO_ENTRIES,
  parseChangelog,
  problemsMessage,
  unreleasedChanges,
  type Changelog,
  type ChangelogSection,
  type Changes,
} from "../../packages/work-format/src/changelog.ts";
import { compareVersions, parseVersion, type Version } from "./version.ts";

export const CHANGELOG_FILE = "CHANGELOG.md";
/** The repository's root, where CHANGELOG.md and the workspace's manifests are. */
export const REPO_ROOT = join(import.meta.dirname, "..", "..");

/** Fails with each of the changelog's problems, by line, when it has any. */
export function checkChangelog(text: string): void {
  const problems = changelogProblems(text);
  if (problems.length > 0) throw new Error(problemsMessage(problems));
}

/**
 * The released sections a full release of `version` also lists: its pre-releases since the last full release (the
 * highest version without a pre-release part below it), in the changelog's order. None for a pre-release.
 */
function sinceLastFullRelease(changelog: Changelog, version: string): ChangelogSection[] {
  const current = parseVersion(version);
  if (!current || current.pre.length > 0) return [];
  const released = changelog.sections.flatMap((section) => {
    const v = section.version === null ? null : parseVersion(section.version);
    return v && compareVersions(v, current) < 0 ? [{ section, version: v }] : [];
  });
  let last: Version | null = null;
  for (const { version: v } of released) {
    if (v.pre.length === 0 && (!last || compareVersions(v, last) > 0)) last = v;
  }
  return released.filter(({ version: v }) => !last || compareVersions(v, last) > 0).map(({ section }) => section);
}

/**
 * The entries a release of `version` lists: its own section once cut (a dry run prefers Unreleased while it has
 * entries), and for a full release, its pre-releases' sections since the last full release. Fails, rather than publish
 * empty notes, when there are none, and when a release (`publish`) wasn't cut.
 */
export function releaseChanges(text: string, version: string, publish: boolean): Changes {
  checkChangelog(text);
  const changelog = parseChangelog(text);
  const cut = changelog.sections.find((s) => s.version === version);
  const unreleased = unreleasedChanges(changelog);
  const own = (!publish && hasChanges(unreleased)) || !cut ? unreleased : cut.changes;
  const changes = mergeChanges([own, ...sinceLastFullRelease(changelog, version).map((s) => s.changes)]);
  if (!hasChanges(changes)) throw new Error(NO_ENTRIES);
  if (!cut && publish) {
    throw new Error(
      `${CHANGELOG_FILE} has no section for ${version}. Move the Unreleased entries under it in the version-bump ` +
        `pull request: pnpm release:cut ${version}`,
    );
  }
  return changes;
}
