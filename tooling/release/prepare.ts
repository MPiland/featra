/**
 * The release workflow's notes job (STORY-65, STORY-87): `node tooling/release/prepare.ts` takes the installers every
 * package job built and tested, and writes the release's notes, from CHANGELOG.md, and checksums file beside them. A
 * dry run does it too, so the notes and checksums are checked on every run, not only when publishing.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CHANGELOG_FILE, releaseChanges } from "./changes.ts";
import {
  CHECKSUMS_FILE,
  checksumsText,
  NOTES_FILE,
  previousTag,
  releaseLinks,
  releaseNotes,
  type Checksum,
  type ReleaseLinks,
} from "./notes.ts";
import { installerFolderFiles } from "./update-files.ts";

/** A file's SHA-256, in hex, read as a stream: installers run to hundreds of megabytes. */
export function sha256(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(file)
      .on("error", reject)
      .on("data", (chunk) => hash.update(chunk))
      .on("end", () => resolve(hash.digest("hex")));
  });
}

/** Runs git with these arguments in the repo and returns what it prints. */
export type Git = (args: string[]) => string;

export interface PrepareInput {
  /** The folder holding every platform's installers. */
  installers: string;
  /** Where the notes and checksums file are written. */
  out: string;
  /** The repository: its CHANGELOG.md and its git history. */
  repo: string;
  tag: string;
  version: string;
  /** A pushed tag that publishes, rather than a dry run: its version must have been cut in CHANGELOG.md. */
  publish: boolean;
  links: ReleaseLinks;
  git: Git;
}

export interface Prepared {
  notes: string;
  checksums: string;
  previous: string | null;
}

export async function prepareRelease({
  installers,
  out,
  repo,
  tag,
  version,
  publish,
  links,
  git,
}: PrepareInput): Promise<Prepared> {
  // First, so a release with nothing to say fails before any work.
  const changes = releaseChanges(await readFile(join(repo, CHANGELOG_FILE), "utf8"), version, publish);
  const files = (await readdir(installers, { withFileTypes: true })).filter((f) => f.isFile()).map((f) => f.name);
  if (files.length === 0) throw new Error(`There are no installers in ${installers}.`);
  const checksums: Checksum[] = await Promise.all(
    files.map(async (file) => ({ file, sha256: await sha256(join(installers, file)) })),
  );
  // Only tags this commit came from: a tag on a branch that was never merged wasn't released from this line.
  const tags = git(["tag", "--list", "v*", "--merged", "HEAD"]).split("\n").filter(Boolean);
  const previous = previousTag(tags, tag);
  const notes = releaseNotes({ version, previous, changes, checksums, links });
  await mkdir(out, { recursive: true });
  await writeFile(join(out, NOTES_FILE), notes);
  await writeFile(join(out, CHECKSUMS_FILE), checksumsText(checksums));
  return { notes, checksums: checksumsText(checksums), previous };
}

/**
 * Variables git sets for hooks that point it at another repository: the same list as the server's `gitEnv` drops
 * (packages/server/src/git-run.ts). A test keeps the two equal.
 */
export const REPO_OVERRIDES = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_COMMON_DIR",
  "GIT_PREFIX",
  "GIT_CONFIG",
];

/** The environment without git's repository overrides, so git works on the folder it runs in. */
export function repoEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of REPO_OVERRIDES) delete env[key];
  return env;
}

/** git in `cwd`, and only that repo, failing with git's own message. */
export const gitIn =
  (cwd: string): Git =>
  (args) =>
    execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env: repoEnv() });

async function main(): Promise<void> {
  const env = process.env;
  const need = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`${name} isn't set.`);
    return value;
  };
  const tag = need("TAG");
  const publish = env.PUBLISH === "true";
  const installers = need("INSTALLERS");
  const version = need("VERSION");
  // Fails a run, a dry run too, whose installers came without the update files installed Featras read (STORY-89).
  installerFolderFiles(installers, version);
  const prepared = await prepareRelease({
    installers,
    out: need("OUT"),
    // The job runs at the checkout's root.
    repo: process.cwd(),
    tag,
    version,
    publish,
    links: releaseLinks(need("GITHUB_SERVER_URL"), need("GITHUB_REPOSITORY"), publish ? tag : need("GITHUB_SHA")),
    git: gitIn(process.cwd()),
  });
  process.stdout.write(`${prepared.notes}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
