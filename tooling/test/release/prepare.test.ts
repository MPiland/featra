/**
 * STORY-65, STORY-87: the notes job's work on real files and a real git history. Only the data is made up: a temporary
 * repository with a CHANGELOG.md and merges that look like GitHub's, and small files standing in for the installers.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NO_ENTRIES } from "../../../packages/work-format/src/changelog.ts";
import { changelog } from "../../../packages/work-format/test/changelog-text.ts";
import { cutVersion } from "../../release/cut.ts";
import { releaseLinks } from "../../release/notes.ts";
import { gitIn, prepareRelease, REPO_OVERRIDES, repoEnv, sha256, type PrepareInput } from "../../release/prepare.ts";
import { REPO } from "../run.ts";

// Known SHA-256s: of "hello\n" and of an empty file.
const HELLO = "5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03";
const EMPTY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const PREPARE = join(REPO, "tooling", "release", "prepare.ts");
/** A changelog whose Unreleased section has one entry. */
const ONE_CHANGE = changelog("## [Unreleased]", "", "### Added", "", "- A change since the last release.");

let root: string;
let repo: string;
/**
 * git in the temp repo, without the variables git sets for hooks. Inherited from the pre-commit hook, GIT_DIR made
 * `git init` re-initialise the real repository as bare (STORY-65's first commit).
 */
const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8", env: repoEnv() });
const restore = (key: string, value: string | undefined) => {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
};

/** Commits every change in the temp repo. */
function commitAll(message: string) {
  git("add", ".");
  git("commit", "-q", "-m", message);
}

/** A pull request merged as GitHub merges it: a branch with one commit, merged with GitHub's message. */
async function mergePr(number: number, title: string) {
  const branch = `pr-${number}`;
  git("checkout", "-q", "-b", branch);
  await writeFile(join(repo, `${branch}.txt`), title);
  commitAll(title);
  git("checkout", "-q", "main");
  git("merge", "-q", "--no-ff", branch, "-m", `Merge pull request #${number} from someone/${branch}`, "-m", title);
}

beforeEach(async () => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "featra-release-")));
  repo = join(root, "repo");
  await mkdir(repo);
  git("init", "-q", "-b", "main");
  // Never touch any other repository: stop unless git resolves to the one just made.
  if (realpathSync.native(git("rev-parse", "--show-toplevel").trim()) !== repo) {
    throw new Error("git does not resolve to the temp repository; refusing to continue");
  }
  git("config", "core.autocrlf", "false");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("config", "tag.gpgsign", "false");
  await writeFile(join(repo, "README.md"), "Featra\n");
  await writeFile(join(repo, "CHANGELOG.md"), ONE_CHANGE);
  commitAll("First commit");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function installers(files: Record<string, string>) {
  const dir = join(root, "installers");
  await mkdir(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) await writeFile(join(dir, name), text);
  return dir;
}

/** prepareRelease on the temp repo, for a dry run of `version` unless told otherwise. */
async function prepare(version: string, input: Partial<PrepareInput> = {}) {
  return prepareRelease({
    installers: input.installers ?? (await installers({ [`Featra-${version}-x64.AppImage`]: "hello\n" })),
    out: join(root, "release"),
    repo,
    tag: `v${version}`,
    version,
    publish: false,
    links: releaseLinks("https://github.com", "o/r", `v${version}`),
    git: gitIn(repo),
    ...input,
  });
}

describe("the notes job, end to end (STORY-87)", () => {
  it("cut in the version-bump PR, a release's notes say what changed in plain words, with no PR titles", async () => {
    await mergePr(1, "STORY-1: Before the last release");
    git("tag", "v0.1.0-rc.2");
    // Each story adds its line to Unreleased; its pull request's title names the card.
    await mergePr(2, "STORY-2: Download from a release");
    await writeFile(
      join(repo, "CHANGELOG.md"),
      changelog(
        "## [Unreleased]",
        "",
        "### Fixed",
        "",
        "- Featra no longer hangs waiting on your proxy settings.",
        "",
        "### Added",
        "",
        "- Download Featra as an installer.",
      ),
    );
    await mkdir(join(repo, "apps", "desktop"), { recursive: true });
    await writeFile(join(repo, "apps", "desktop", "package.json"), '{ "version": "0.1.0-rc.2" }\n');
    commitAll("STORY-2: Unreleased lines");
    // The version-bump pull request: `pnpm release:cut`, merged to main, then tagged.
    await cutVersion({ repo, version: "0.2.0-alpha.1", now: new Date("2026-12-04T10:00:00Z") });
    commitAll("Release 0.2.0-alpha.1");
    git("tag", "v0.2.0-alpha.1");
    const out = join(root, "release");
    // The job's own entry point, as release.yml runs it at the checkout's root.
    const run = spawnSync(process.execPath, [PREPARE], {
      cwd: repo,
      encoding: "utf8",
      env: {
        ...repoEnv(),
        // With the update files installed Featras read (STORY-89), which the job requires.
        INSTALLERS: await installers({
          "Featra-0.2.0-alpha.1-x64-setup.exe": "hello\n",
          "Featra-0.2.0-alpha.1-x64-setup.exe.blockmap": "",
          "Featra.dmg": "",
          "latest-linux.yml": "",
          "latest.yml": "",
        }),
        OUT: out,
        TAG: "v0.2.0-alpha.1",
        VERSION: "0.2.0-alpha.1",
        PUBLISH: "true",
        GITHUB_SERVER_URL: "https://github.com",
        GITHUB_REPOSITORY: "o/r",
      },
    });
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    const notes = await readFile(join(out, "notes.md"), "utf8");
    expect(run.stdout).toBe(`${notes}\n`);
    expect(notes).toContain(
      "\n## What's new since v0.1.0-rc.2\n\n### Added\n\n- Download Featra as an installer.\n\n### Fixed\n\n" +
        "- Featra no longer hangs waiting on your proxy settings.\n\n## SHA-256 checksums\n",
    );
    expect(notes).not.toMatch(/STORY-|\(#\d+\)|Download from a release|Changes since/);
    expect(notes).toContain(
      "## For testers\n\nStart with the [tester guide](https://github.com/o/r/blob/v0.2.0-alpha.1/",
    );
    expect(notes).toContain("[GitHub Issues](https://github.com/o/r/issues)");
    expect(notes).toContain("## Unsigned build\n\nThese installers aren't signed yet");
    expect(notes).toContain("[install guide](https://github.com/o/r/blob/v0.2.0-alpha.1/docs/install.md)");
    const sums =
      `${HELLO}  Featra-0.2.0-alpha.1-x64-setup.exe\n${EMPTY}  Featra-0.2.0-alpha.1-x64-setup.exe.blockmap\n` +
      `${EMPTY}  Featra.dmg\n${EMPTY}  latest-linux.yml\n${EMPTY}  latest.yml\n`;
    expect(await readFile(join(out, "SHA256SUMS.txt"), "utf8")).toBe(sums);
    expect(notes).toContain(
      `## SHA-256 checksums\n\nAlso in \`SHA256SUMS.txt\`, for \`sha256sum -c\`.\n\n\`\`\`\n${sums}\`\`\`\n`,
    );
  });

  it("fails a release whose Unreleased section is empty, saying the changelog needs entries, and writes no notes", async () => {
    await writeFile(join(repo, "CHANGELOG.md"), changelog("## [Unreleased]"));
    commitAll("Nothing to say");
    await expect(prepare("0.2.0")).rejects.toThrow(NO_ENTRIES);
    expect(existsSync(join(root, "release"))).toBe(false);
  });

  it("fails a pushed tag whose version wasn't cut in the changelog", async () => {
    await expect(prepare("0.2.0", { publish: true })).rejects.toThrow(
      "CHANGELOG.md has no section for 0.2.0. Move the Unreleased entries under it in the version-bump pull request",
    );
  });

  it("lists the Unreleased entries in a dry run before the cut", async () => {
    const prepared = await prepare("0.2.0");
    expect(prepared.notes).toContain("\n## What's new\n\n### Added\n\n- A change since the last release.\n\n");
  });
});

describe("the notes job (STORY-65)", () => {
  it("hashes a file as SHA-256", async () => {
    const dir = await installers({ "a.txt": "hello\n", "b.txt": "" });
    expect(await sha256(join(dir, "a.txt"))).toBe(HELLO);
    expect(await sha256(join(dir, "b.txt"))).toBe(EMPTY);
  });

  it("says what's new since the last release tag this commit came from, not a higher tag never merged", async () => {
    await mergePr(1, "STORY-1: Before the last release");
    git("tag", "v0.1.0");
    git("checkout", "-q", "-b", "abandoned");
    await writeFile(join(repo, "abandoned.txt"), "never merged");
    commitAll("Never merged");
    git("tag", "v0.1.5");
    git("checkout", "-q", "main");
    await mergePr(2, "STORY-2: The change since");
    const prepared = await prepare("0.2.0");
    expect(prepared.previous).toBe("v0.1.0");
    expect(prepared.notes).toContain("\n## What's new since v0.1.0\n\n### Added\n\n");
  });

  it("reads its own repo's tags when git's hook variables point at another repo", async () => {
    // The pre-commit hook runs the tests with GIT_DIR and GIT_INDEX_FILE set. Point them at a second temp repo.
    git("tag", "v0.1.0");
    const other = join(root, "other");
    await mkdir(other);
    execFileSync("git", ["init", "-q", "-b", "main", other], { env: repoEnv() });
    const saved = { dir: process.env.GIT_DIR, index: process.env.GIT_INDEX_FILE };
    process.env.GIT_DIR = join(other, ".git");
    process.env.GIT_INDEX_FILE = join(other, ".git", "index");
    try {
      const prepared = await prepare("0.2.0");
      expect(prepared.previous).toBe("v0.1.0");
    } finally {
      restore("GIT_DIR", saved.dir);
      restore("GIT_INDEX_FILE", saved.index);
    }
  });

  it("drops the same git variables as the server does", () => {
    // The server's list (packages/server/src/git-run.ts) isn't importable here, so it is read from the source.
    const source = readFileSync(join(REPO, "packages", "server", "src", "git-run.ts"), "utf8");
    const list = /const REPO_OVERRIDES = \[([^\]]*)\]/.exec(source)?.[1] ?? "";
    expect([...list.matchAll(/"(GIT_\w+)"/g)].map((m) => m[1])).toEqual(REPO_OVERRIDES);
  });

  it("fails when there are no installers", async () => {
    const dir = await installers({});
    await expect(prepare("0.1.0", { installers: dir })).rejects.toThrow(`There are no installers in ${dir}.`);
  });
});
