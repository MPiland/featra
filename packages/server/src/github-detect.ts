/**
 * What a project folder says about GitHub (STORY-56, for STORY-11 to reuse): a GitHub remote, workflow files, and
 * whether the repo is public. Visibility is asked of `gh` (a fixed command, no input from a card or the page) and only
 * when it can be: with no `gh`, a signed-out `gh` or any failure it is unknown, and unknown counts as not public.
 *
 * Whether GitHub is usable has a third answer besides yes and no: Featra couldn't tell (BUG-92, ADR 0074). Only a `gh`
 * that isn't there, or says it isn't logged in, is a no.
 */
import { lstat, readdir } from "node:fs/promises";
import { delimiter, join, resolve } from "node:path";
import { githubRepoOf, githubUse, type GithubDetection, type GithubUse } from "@featra/work-format";
import { isRecord } from "@featra/work-format/guards";
import { GH_TIMEOUT_MS, ghJson, ghRead, noteTrouble, type GhOptions } from "./gh-run.ts";
import { runGit } from "./git-run.ts";

export interface GithubDeps {
  /** The git to run; the one on the PATH by default. */
  gitCommand?: string;
  /** The GitHub CLI to run; the one on the PATH by default. */
  ghCommand?: string;
  /** How long `gh` has to answer. */
  ghTimeoutMs?: number;
  /** Told why `gh` gave no clear answer, when that changes. */
  log?: GhOptions["log"];
  /** Whether Featra is closing: then `gh` is asked nothing more, and what it would say is unknown (BUG-137). */
  ended?: GhOptions["ended"];
}

/** A remote of the project on GitHub: its name, and the repository it is as `owner/name`. */
export interface GithubRemote {
  name: string;
  repo: string;
}

/** The project's GitHub remote: `origin` when it is on GitHub, else the first that is; null when none is or git fails. */
export const githubRemote = async (dir: string, git = "git"): Promise<GithubRemote | null> =>
  (await readGithubRemote(dir, git)) ?? null;

/**
 * As `githubRemote`, but undefined, and logged, when git couldn't say what the remotes are. A folder with no repository
 * has none.
 */
export async function readGithubRemote(
  dir: string,
  git = "git",
  log?: GhOptions["log"],
): Promise<GithubRemote | null | undefined> {
  const answer = await runGit(git, dir, ["remote", "-v"]).catch(() => null);
  const none = answer !== null && answer.code !== 0 && /not a git repository/i.test(answer.stderr);
  const read = answer?.code === 0 || none;
  noteTrouble(log, [dir, "git remote"].join("\0"), "git remote", read ? null : `exited ${answer?.code ?? "early"}`);
  if (!answer || !read) return undefined;
  if (none) return null;
  const { stdout } = answer;
  const found: GithubRemote[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const [, name, url] = /^([\w.-]+)\s+(.+?)\s+\(fetch\)$/.exec(line.trim()) ?? [];
    const repo = url ? githubRepoOf(url) : null;
    if (name && repo && !name.startsWith("-")) found.push({ name, repo });
  }
  return found.find((r) => r.name === "origin") ?? found[0] ?? null;
}

const hasWorkflows = async (dir: string) => {
  try {
    return (await readdir(join(dir, ".github", "workflows"))).some((name) => /\.ya?ml$/i.test(name));
  } catch {
    return false;
  }
};

/** Whether `gh` says the repo in `dir` is public; null when it couldn't say. */
export const repoIsPublic = (
  dir: string,
  gh = "gh",
  timeoutMs = GH_TIMEOUT_MS,
  log?: GhOptions["log"],
  ended?: GhOptions["ended"],
): Promise<boolean | null> =>
  ghJson(dir, ["repo", "view", "--json", "visibility"], { gh, timeoutMs, log, ended }, (answer) => {
    const visibility = isRecord(answer) ? answer.visibility : undefined;
    return typeof visibility === "string" ? visibility.toUpperCase() === "PUBLIC" : null;
  });

/** Whether `gh` is a file on this computer, where the shell would look: at its path, else in the PATH's folders. */
async function isInstalled(dir: string, gh: string): Promise<boolean> {
  const folders = /[\\/]/.test(gh) ? [""] : (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  const endings =
    process.platform === "win32" ? ["", ...(process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";")] : [""];
  for (const folder of folders)
    for (const ending of endings) {
      const file = resolve(dir, folder.replaceAll('"', ""), `${gh}${ending}`);
      // Only that no such file is there says it isn't installed: any other failure leaves it unknown.
      const there = await lstat(file).then(
        (s) => !s.isDirectory(),
        (err: unknown) => !(isRecord(err) && (err.code === "ENOENT" || err.code === "ENOTDIR")),
      );
      if (there) return true;
    }
  return false;
}

export async function detectGithub(
  dir: string,
  { gitCommand = "git", ghCommand, ghTimeoutMs, log, ended }: GithubDeps = {},
): Promise<GithubDetection> {
  const [remote, workflows] = await Promise.all([readGithubRemote(dir, gitCommand, log), hasWorkflows(dir)]);
  if (remote === undefined) return { remote: false, workflows, public: null, unknown: true };
  const isPublic = remote ? await repoIsPublic(dir, ghCommand, ghTimeoutMs, log, ended) : null;
  return { remote: remote !== null, workflows, public: isPublic };
}

/**
 * Whether GitHub is usable for the project in `dir` (STORY-11): a GitHub remote and a `gh` that runs and is signed in
 * to github.com. What `gh auth status` prints is never kept or logged. It exits 1 and says the token is invalid both
 * for a refused token and when it can't reach GitHub, so only its own words for no account at all are a clear no.
 * Only the account `gh` uses is asked about: another stored one that GitHub refuses would fail it too.
 */
export async function detectGithubUse(
  dir: string,
  { gitCommand = "git", ghCommand = "gh", ghTimeoutMs, log, ended }: GithubDeps = {},
): Promise<GithubUse> {
  const options = { gh: ghCommand, timeoutMs: ghTimeoutMs, ended };
  const found = await readGithubRemote(dir, gitCommand, log);
  const remote = found === undefined ? null : found !== null;
  if (!remote) return githubUse({ remote, gh: null, signedIn: null });
  // One that isn't there fails too, in the shell's own words: that is an answer, not a trouble to log.
  const installed = await isInstalled(dir, ghCommand);
  const ran = await ghRead(dir, ["--version"], { ...options, log: installed ? log : undefined }, ({ code }) =>
    code === 0 ? true : null,
  );
  const gh = ran ?? (installed ? null : false);
  if (!gh) return githubUse({ remote, gh, signedIn: null });
  const status = (...flags: string[]) =>
    ghRead(dir, ["auth", "status", ...flags, "--hostname", "github.com"], { ...options, log }, (r) => {
      if (r.code === 0) return true;
      if (/^unknown flag: --active\b/m.test(r.stderr)) return "no flag";
      return /\bnot logged in/i.test(`${r.stdout}\n${r.stderr}`) ? false : null;
    });
  // An older `gh` has no `--active`: it is asked as it can be.
  const active = await status("--active");
  const signedIn = active === "no flag" ? await status() : active;
  return githubUse({ remote, gh, signedIn: signedIn === "no flag" ? null : signedIn });
}
