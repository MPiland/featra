/**
 * Cutting a release (STORY-87, ADR 0060): `pnpm release:cut <version>`, run on the branch of the version-bump pull
 * request. It sets the app's version in apps/desktop/package.json and moves CHANGELOG.md's Unreleased entries under a
 * section for that version and today's date. Both land on main through the pull request, so the release workflow never
 * pushes to main. Fails, changing nothing, when Unreleased has no entries or CHANGELOG.md fails the check.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cutRelease } from "../../packages/work-format/src/changelog.ts";
import { CHANGELOG_FILE, REPO_ROOT } from "./changes.ts";
import { parseVersion } from "./version.ts";

const MANIFEST_VERSION = /("version"\s*:\s*")[^"]*(")/;

export interface CutInput {
  /** The repository: its CHANGELOG.md and apps/desktop/package.json. */
  repo: string;
  version: string;
  /** Now, for the section's date (UTC). */
  now: Date;
}

/**
 * Sets the app's version and moves the Unreleased entries under it. Refuses a changelog with any problem, so no line it
 * can't read is lost. Writes nothing unless both files can be written: a failed second write puts the first one back.
 */
export async function cutVersion({ repo, version, now }: CutInput): Promise<void> {
  const manifest = join(repo, "apps", "desktop", "package.json");
  const changelogFile = join(repo, CHANGELOG_FILE);
  if (!parseVersion(version)) throw new Error(`${version} isn't a version, like 0.2.0-alpha.1.`);
  // The date is UTC's, as the release workflow's clock is.
  const changelog = cutRelease(await readFile(changelogFile, "utf8"), version, now.toISOString().slice(0, 10));
  const text = await readFile(manifest, "utf8");
  if (!MANIFEST_VERSION.test(text)) throw new Error(`${manifest} has no version.`);
  await writeFile(manifest, text.replace(MANIFEST_VERSION, `$1${version}$2`));
  try {
    await writeFile(changelogFile, changelog);
  } catch (error) {
    await writeFile(manifest, text);
    throw error;
  }
}

async function main(): Promise<void> {
  const version = process.argv[2];
  try {
    if (!version) throw new Error("Say which version to cut: pnpm release:cut 0.2.0-alpha.1");
    await cutVersion({ repo: REPO_ROOT, version, now: new Date() });
    process.stdout.write(`Cut ${version}: apps/desktop/package.json and ${CHANGELOG_FILE} are ready to commit.\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
