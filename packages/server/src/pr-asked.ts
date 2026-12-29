/**
 * That Create PR was clicked in the place of a story's closed PR (BUG-117), kept in git's config beside the branch's
 * other settings, so it outlives a restart when GitHub refused the new PR (BUG-130), and goes with the branch. It names
 * the closed PR: the story's next one was never asked for.
 */
import { safeBranch, type Card } from "@featra/work-format";
import type { GithubPrDeps } from "./github-prs.ts";
import { runGit } from "./git-run.ts";
import { withoutSignIns } from "./without-sign-ins.ts";

type Asked = Pick<Card, "id" | "branch" | "pr">;

const config = ({ gitCommand = "git" }: GithubPrDeps, dir: string, ...args: string[]) =>
  runGit(gitCommand, dir, ["config", ...args]);
const keyFor = ({ branch }: Asked) => (safeBranch(branch) ? `branch.${branch}.featraAsked` : null);

/** Notes it for `story`'s PR, and says so. One that can't be written is logged: it then lasts until Featra closes. */
export async function noteAsked(dir: string, story: Asked, deps: GithubPrDeps): Promise<true> {
  const key = keyFor(story);
  if (!key || !story.pr) return true;
  const kept = await config(deps, dir, "--replace-all", key, story.pr);
  if (kept.code !== 0) deps.log?.(`${story.id}: Create PR couldn't be noted: ${withoutSignIns(kept.stderr.trim())}`);
  return true;
}

/** Whether it was noted for the PR `story` has. */
export async function wasAsked(dir: string, story: Asked, deps: GithubPrDeps): Promise<boolean> {
  const key = keyFor(story);
  const noted = key && (await config(deps, dir, "--get", key));
  return !!noted && noted.code === 0 && noted.stdout.trim() === story.pr;
}

/** `story`'s PR is open again, so no other is wanted in its place. */
export async function forgetAsked(dir: string, story: Asked, deps: GithubPrDeps): Promise<void> {
  const key = keyFor(story);
  if (key && (await wasAsked(dir, story, deps))) await config(deps, dir, "--unset-all", key);
}
