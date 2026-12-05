import { formatChanges, type Changes } from "../../packages/work-format/src/changelog.ts";
import { compareVersions, parseVersion, tagVersion } from "./version.ts";

/**
 * A release's notes (STORY-65, STORY-87). They point testers to the tester guide, say the installers are unsigned and
 * link the install guide, say in plain words what was added, changed, fixed or removed (from CHANGELOG.md, ADR 0060),
 * and give each installer's SHA-256 checksum, as `SHA256SUMS.txt` does.
 */

/** The checksums file attached to a release, in `sha256sum`'s format so `sha256sum -c` checks a download. */
export const CHECKSUMS_FILE = "SHA256SUMS.txt";
/** The notes file the publish job hands to `gh release create`. */
export const NOTES_FILE = "notes.md";

/**
 * The last release before `tag`: the highest release tag that comes before it. Null for the first release. A full
 * release (no pre-release part) counts only full releases, so its notes list everything since the last one, not since
 * its own release candidate (the user's call); a pre-release counts every release tag.
 */
export function previousTag(tags: readonly string[], tag: string): string | null {
  const current = parseVersion(tagVersion(tag) ?? "");
  if (!current) throw new Error(`The tag ${tag} isn't a release tag, like v0.1.0.`);
  const full = current.pre.length === 0;
  let best: { tag: string; version: NonNullable<ReturnType<typeof parseVersion>> } | null = null;
  for (const t of tags) {
    const version = parseVersion(tagVersion(t) ?? "");
    if (!version || compareVersions(version, current) >= 0) continue;
    if (full && version.pre.length > 0) continue;
    if (!best || compareVersions(version, best.version) > 0) best = { tag: t, version };
  }
  return best?.tag ?? null;
}

export interface Checksum {
  file: string;
  sha256: string;
}

/** The checksums file's text: one `<sha256>  <file>` line per installer, by file name. */
export const checksumsText = (checksums: readonly Checksum[]): string =>
  checksums
    .toSorted((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
    .map((c) => `${c.sha256}  ${c.file}\n`)
    .join("");

/** The pages the notes link to. */
export interface ReleaseLinks {
  installGuide: string;
  testerGuide: string;
  issues: string;
}

/** The guides on GitHub at `ref` (the tag a release publishes, or the commit a dry run built), and the issues page. */
export const releaseLinks = (server: string, repo: string, ref: string): ReleaseLinks => ({
  installGuide: `${server}/${repo}/blob/${ref}/docs/install.md`,
  testerGuide: `${server}/${repo}/blob/${ref}/docs/testers.md`,
  issues: `${server}/${repo}/issues`,
});

export interface NotesInput {
  version: string;
  /** The last release's tag, or null for the first release. */
  previous: string | null;
  /** What changed, from CHANGELOG.md. */
  changes: Changes;
  checksums: readonly Checksum[];
  links: ReleaseLinks;
}

/** The release's notes, in Markdown. */
export function releaseNotes({ version, previous, changes, checksums, links }: NotesInput): string {
  return [
    `Featra ${version} for Windows, macOS and Linux.`,
    "",
    "## For testers",
    "",
    `Start with the [tester guide](${links.testerGuide}): what to install, what to try, known issues, ` +
      `and how to send feedback through [GitHub Issues](${links.issues}).`,
    "",
    "## Unsigned build",
    "",
    "These installers aren't signed yet, so Windows and macOS warn the first time Featra opens. " +
      `The [install guide](${links.installGuide}) shows how to open it anyway, ` +
      "and what Featra needs: `git`, `gh` and `claude`.",
    "",
    previous ? `## What's new since ${previous}` : "## What's new",
    "",
    ...formatChanges(changes),
    "## SHA-256 checksums",
    "",
    `Also in \`${CHECKSUMS_FILE}\`, for \`sha256sum -c\`.`,
    "",
    "```",
    checksumsText(checksums).trimEnd(),
    "```",
    "",
  ].join("\n");
}
