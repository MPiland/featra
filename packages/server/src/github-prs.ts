/**
 * What Featra asks of git and GitHub for a story's PR (STORY-11): push the branch, find the open PR for it, open one,
 * and read one again. Pushes never force. The PR's title and body come from the card, so they go to `gh` on standard
 * input as JSON, never on the command line (ADR 0031).
 */
import {
  bucketsVerdict,
  CHECK_FIELDS,
  githubPrUrl,
  isRecord,
  PR_FIELDS,
  readPr,
  safeBranch,
  type PrChecks,
  type ReadPr,
} from "@featra/work-format";
import { ghJson, ghRead, runGh, type GhOptions } from "./gh-run.ts";
import { githubRemote, type GithubRemote } from "./github-detect.ts";
import { runGit, type Run } from "./git-run.ts";
import { plainError } from "./plain-error.ts";
import { refusedNote, REFUSED_COPY, why } from "./remote-refusal.ts";
import { withoutSignIns } from "./without-sign-ins.ts";

export interface GithubPrDeps {
  gitCommand?: string;
  ghCommand?: string;
  ghTimeoutMs?: number;
  /** Told what is wrong with a `gh` command, when that changes (BUG-88). */
  log?: (message: string) => void;
  /** Whether Featra has closed: then `gh` is asked nothing more (BUG-137). */
  ended?: () => boolean;
}

export type FoundPr = ReadPr;

/** What the card says when a step fails. Why git or `gh` refused follows in plain words (remote-refusal.ts). */
export const PR_NOTES = {
  branch: "The story's branch name isn't safe to send to GitHub.",
  push: "Couldn't send the story's branch to GitHub",
  open: "Couldn't open the PR",
  /** GitHub has it, but the story's card file couldn't be written: the next try finds it there. */
  unrecorded: "The PR is open on GitHub, but it couldn't be put on the story's card",
  remotes: "Couldn't read the project's git remotes. Try again.",
  /** Featra opens none by itself while it can't tell whether there is one (BUG-97). */
  unread: "Couldn't read the story's PRs on GitHub. Trying again.",
  closed: "Its PR was closed or merged on GitHub, so Featra didn't open another.",
  /** Its branch has an open PR the user opened into another branch: whether to open a second is theirs to say. */
  elsewhere: (number: number, base: string) =>
    `Its branch has PR #${number} into ${base}, so Featra didn't open another.`,
  behind: "The PR has commits the story's branch doesn't. Bring them into the branch to send it again.",
  /** It was there, and someone deleted it: whether it goes back is theirs to say (BUG-109). */
  gone: (branch: string) =>
    `${branch} isn't on GitHub any more, so Featra didn't send it again. Create PR sends it and opens the PR.`,
  /** The same of the branch of a story that has a PR, until that PR is read again (BUG-117). */
  goneWithPr: (branch: string) => `${branch} isn't on GitHub any more, so Featra didn't send it again.`,
  /** The PR closed with its branch: what Create PR does then. */
  goneAndClosed: (branch: string) =>
    `${branch} isn't on GitHub any more. Create PR sends it again and opens a new PR in place of the closed one.`,
  /** Create PR was clicked for that and opened none, and Featra started again since (BUG-130). */
  stillClosed: "Its PR is still closed on GitHub. Create PR opens a new one in its place.",
} as const;

/** `what` and the tool's own line, for what isn't a PR's note (closing one). */
export const because = (what: string, said: string) => (why(said) ? `${what}: ${why(said)}` : `${what}.`);
/** `what` for the card and why `err` was thrown, in plain words. The system's own words go to the log, with `id`. */
export function thrownNote(what: string, err: unknown, id: string, log?: (message: string) => void): string {
  const { message, detail = message } = plainError(err);
  log?.(`${id}: ${what}: ${detail}`);
  return `${what}. ${message}`;
}
export const ghOptions = (deps: GithubPrDeps): GhOptions => ({
  gh: deps.ghCommand,
  timeoutMs: deps.ghTimeoutMs,
  log: deps.log,
  ended: deps.ended,
});

/** What git at `dir` answers to `args`; null when it says no. */
async function says(gitCommand: string, dir: string, ...args: string[]): Promise<string | null> {
  const r = await runGit(gitCommand, dir, args);
  return r.code === 0 ? r.stdout.trim() : null;
}

/**
 * Featra's own word in git's config that it sent `branch`, or saw it, and to which repository. It outlives a
 * `fetch --prune`, a restart and another name for the remote, and leaves the upstream to the user. Git moves a branch's
 * settings along when it's renamed, so the value names the branch too: the new name was never sent.
 */
const sentKey = (branch: string) => `branch.${branch}.featraSent`;
const sentTo = (repo: string, branch: string) => `${repo.toLowerCase()}:refs/heads/${branch}`;

/** Notes that `branch` is on `remote`, over any other note there, even several. One that can't be written is logged. */
async function noteSent(
  dir: string,
  { repo }: GithubRemote,
  branch: string,
  gitCommand: string,
  log: GithubPrDeps["log"],
) {
  const [key, value] = [sentKey(branch), sentTo(repo, branch)];
  if ((await says(gitCommand, dir, "config", "--get-all", key)) === value) return;
  const kept = await runGit(gitCommand, dir, ["config", "--replace-all", key, value]);
  if (kept.code !== 0) log?.(`Couldn't note that ${branch} is on GitHub: ${withoutSignIns(kept.stderr.trim())}`);
}

/**
 * Whether git here knows that `branch` was on the remote: Featra sent it, or git read it there or follows it there. The
 * last two don't say which repository that was, so they don't count for a branch Featra last knew on another one:
 * `origin` points elsewhere since.
 */
async function wasThere(dir: string, { name, repo }: GithubRemote, branch: string, gitCommand: string) {
  const setting = (key: string) => says(gitCommand, dir, "config", "--get", key);
  const sent = await setting(sentKey(branch));
  if (sent === sentTo(repo, branch)) return true;
  if (sent?.endsWith(sentTo("", branch))) return false;
  if ((await says(gitCommand, dir, "rev-parse", "--verify", "--quiet", `refs/remotes/${name}/${branch}`)) !== null)
    return true;
  return (
    (await setting(`branch.${branch}.remote`)) === name &&
    (await setting(`branch.${branch}.merge`)) === `refs/heads/${branch}`
  );
}

/** Whether `branch` was on the project's GitHub remote and isn't now (BUG-117); undefined when GitHub can't say. */
export async function branchGone(
  dir: string,
  branch: string,
  { gitCommand = "git" }: GithubPrDeps,
  remotely: NonNullable<PushOptions["remotely"]>,
): Promise<boolean | undefined> {
  const remote = safeBranch(branch) ? await githubRemote(dir, gitCommand) : null;
  if (!remote) return undefined;
  const listed = await remotely(dir, ["ls-remote", remote.name, `refs/heads/${branch}`]);
  if (listed.code !== 0) return undefined;
  return !listed.stdout.trim() && (await wasThere(dir, remote, branch, gitCommand));
}

export interface PushOptions {
  /** How git reaches the remote; as any other git by default. */
  remotely?: (dir: string, args: string[]) => Promise<Run>;
  /** The branches not to send again when they were there and aren't now (BUG-109, BUG-117): none, on the user's click. */
  keepGone?: readonly string[];
  /** `branch` is a feature's: it gets no upstream, which is the user's to set. */
  feature?: boolean;
}

/**
 * Pushes the story's branch from its worktree to the project's GitHub remote, and first `base`, the feature branch, when
 * the remote doesn't have it yet (the PR needs its base there); null for a PR that is open already. Never forced, and
 * nothing is sent when the remote has the branch at the same commit already. Null once it is there, else why not.
 */
export async function pushStory(
  worktree: string,
  remote: GithubRemote,
  base: string | null,
  branch: string,
  { gitCommand = "git", log }: GithubPrDeps = {},
  { remotely = (dir, args) => runGit(gitCommand, dir, args), keepGone = [], feature = false }: PushOptions = {},
): Promise<string | null> {
  if ((base !== null && !safeBranch(base)) || !safeBranch(branch)) return PR_NOTES.branch;
  const [baseRef, ref] = [base && `refs/heads/${base}`, `refs/heads/${branch}`];
  const listed = await remotely(worktree, ["ls-remote", remote.name, ...(baseRef ? [baseRef] : []), ref]);
  if (listed.code !== 0) return refusedNote(PR_NOTES.push, listed.stderr, branch, log);
  // Each line is a commit, a tab and the ref at it.
  const there = new Map<string | undefined, string | undefined>();
  for (const [oid, name] of listed.stdout.split(/\r?\n/).map((l) => l.split("\t"))) there.set(name, oid);
  // Seen there now: the note is for a later look, also for a branch Featra didn't send itself.
  for (const name of [base, branch])
    if (name && there.has(`refs/heads/${name}`)) await noteSent(worktree, remote, name, gitCommand, log);
  for (const name of keepGone) {
    if (!there.has(`refs/heads/${name}`) && (await wasThere(worktree, remote, name, gitCommand)))
      return PR_NOTES.gone(name);
  }
  /** Null once sent, else why not. Only a story's branch gets an upstream, and only when it has none. */
  const send = async (name: string, own: boolean) => {
    const follow = own && (await says(gitCommand, worktree, "config", "--get", `branch.${name}.merge`)) === null;
    const spec = `refs/heads/${name}:refs/heads/${name}`;
    const pushed = await remotely(worktree, ["push", ...(follow ? ["-u"] : []), remote.name, spec]);
    if (pushed.code !== 0) return refusedNote(PR_NOTES.push, pushed.stderr, name, log, pushed.stdout);
    await noteSent(worktree, remote, name, gitCommand, log);
    return null;
  };
  if (base && !there.has(`refs/heads/${base}`)) {
    const refused = await send(base, false);
    if (refused !== null) return refused;
  }
  const tip = await branchTip(worktree, branch, { gitCommand });
  if (tip !== null && there.get(ref) === tip) return null;
  return send(branch, !feature);
}

/** The commit `branch` is at in the repository at `dir`; null when there is no such branch. */
export async function branchTip(dir: string, branch: string | null, { gitCommand = "git" }: GithubPrDeps = {}) {
  if (!safeBranch(branch)) return null;
  const r = await runGit(gitCommand, dir, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]);
  const oid = r.stdout.trim().toLowerCase();
  return r.code === 0 && /^[0-9a-f]{7,64}$/.test(oid) ? oid : null;
}

const listOf = (value: unknown): unknown[] | null => (Array.isArray(value) ? value : null);

/**
 * The open PR from `branch` into `base` in the project's own repository (a fork's branch of the same name isn't it),
 * when there is one; undefined when `gh` couldn't tell.
 */
export async function openPrFor(
  dir: string,
  pr: { head: string; base: string; repo: string },
  deps: GithubPrDeps = {},
): Promise<FoundPr | null | undefined> {
  if (!safeBranch(pr.head) || !safeBranch(pr.base)) return undefined;
  const args = ["pr", "list", "--head", pr.head, "--base", pr.base, "--state", "open", "--json", PR_FIELDS];
  const answer = await ghJson(dir, args, ghOptions(deps), listOf);
  if (answer === null) return undefined;
  return answer.map(readPr).find((found) => found?.repo === pr.repo) ?? null;
}

/** The open PRs from `head` in the project's own repository; undefined when `gh` couldn't tell. */
export async function openPrsFrom(
  dir: string,
  { head, repo }: { head: string; repo: string },
  deps: GithubPrDeps = {},
): Promise<FoundPr[] | undefined> {
  if (!safeBranch(head)) return undefined;
  const args = ["pr", "list", "--head", head, "--state", "open", "--json", PR_FIELDS];
  const answer = await ghJson(dir, args, ghOptions(deps), listOf);
  return answer?.flatMap((raw) => {
    const found = readPr(raw);
    return found?.repo === repo ? [found] : [];
  });
}

/**
 * Whether the project's own repository has a closed or merged PR from `branch` at the commit `tip` (BUG-97); undefined
 * when `gh` couldn't tell.
 */
export async function closedPrAt(
  dir: string,
  { head, repo, tip }: { head: string; repo: string; tip: string },
  deps: GithubPrDeps = {},
): Promise<boolean | undefined> {
  if (!safeBranch(head)) return undefined;
  const args = ["pr", "list", "--head", head, "--state", "closed", "--json", PR_FIELDS];
  const answer = await ghJson(dir, args, ghOptions(deps), listOf);
  return answer?.map(readPr).some((found) => found?.repo === repo && found.head === tip);
}

/** `gh pr checks` on a PR with nothing to list: no checks at all (even asked for the required ones), or none required. */
const NONE_REPORTED = /^no (required )?checks reported on the '.+' branch\r?$/m;

/**
 * The verdict of the repo's required checks on the PR at `url`: `none` when it has no checks yet, `unrequired` when the
 * repo requires none of them, null when `gh` couldn't say. `gh pr checks` exits non-zero while checks fail or run, so
 * its JSON is read whatever the exit.
 */
export async function requiredChecks(
  dir: string,
  url: string,
  deps: GithubPrDeps = {},
): Promise<PrChecks | "unrequired" | null> {
  const safe = githubPrUrl(url);
  if (!safe) return null;
  const args = ["pr", "checks", safe, "--required", "--json", CHECK_FIELDS];
  return ghRead<PrChecks | "unrequired">(dir, args, ghOptions(deps), ({ code, stdout, stderr }) => {
    const none = code === 0 ? null : NONE_REPORTED.exec(stderr);
    if (none) return none[1] ? "unrequired" : "none";
    try {
      return bucketsVerdict(JSON.parse(stdout));
    } catch {
      return null;
    }
  });
}

/** What GitHub's answer `body` says is wrong, a line for each of its `errors`: `gh` itself prints only its message. */
function errorsIn(body: string): string {
  try {
    const answer: unknown = JSON.parse(body);
    const errors = (isRecord(answer) && listOf(answer.errors)) || [];
    const texts = errors.map((e) => (isRecord(e) ? (e.message ?? [e.field, e.code].filter(Boolean).join(" ")) : e));
    return texts.filter((text) => typeof text === "string").join("\n");
  } catch {
    return "";
  }
}

/**
 * Opens a PR from `head` into `base`; the PR, or why it couldn't. `empty` says why when `base` has every commit of
 * `head`: GitHub says that only in its answer, not in the line that `gh` prints (BUG-151).
 */
export async function createPr(
  dir: string,
  pr: { base: string; head: string; title: string; body: string },
  deps: GithubPrDeps = {},
  empty?: string,
): Promise<FoundPr | string> {
  const args = ["api", "repos/{owner}/{repo}/pulls", "--method", "POST", "--input", "-"];
  const r = await runGh(dir, args, { ...ghOptions(deps), input: JSON.stringify(pr) });
  if (!r) return `${PR_NOTES.open}. ${REFUSED_COPY.noAnswer}`;
  if (r.code !== 0) {
    const errors = errorsIn(r.stdout);
    const note = refusedNote(PR_NOTES.open, r.stderr || r.stdout, pr.head, deps.log, errors);
    return empty && /^No commits between /m.test(errors) ? `${PR_NOTES.open}. ${empty}` : note;
  }
  try {
    return readPr(JSON.parse(r.stdout)) ?? `${PR_NOTES.open}.`;
  } catch {
    return `${PR_NOTES.open}.`;
  }
}

/** The PR at `url` as GitHub has it now; null when it isn't a GitHub PR or `gh` couldn't read it. */
export async function readPrAt(dir: string, url: string, deps: GithubPrDeps = {}): Promise<FoundPr | null> {
  const safe = githubPrUrl(url);
  if (!safe) return null;
  return ghJson(dir, ["pr", "view", safe, "--json", PR_FIELDS], ghOptions(deps), readPr);
}
