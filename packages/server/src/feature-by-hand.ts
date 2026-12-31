/**
 * A finished feature whose base has all of its branch while its card there is still in progress: someone brought it
 * there by hand, without a PR (BUG-139, ADR 0037). All there is to do is the Done card, once nothing it `waits` on is
 * left: GitHub, a Done card that GitHub's base has already, or commits of the branch that only GitHub has.
 */
import type { FeatureMergeFacts } from "@featra/work-format";
import type { FeatureLook } from "./feature-look.ts";
import { githubRemote, type GithubRemote } from "./github-detect.ts";
import type { MergeGit } from "./merge-git.ts";
import type { MergeRoutes } from "./merge-route.ts";
import { cardAt } from "./merge-settle.ts";

export interface ByHand {
  /** The remote the base is on too, while GitHub is usable. */
  remote: GithubRemote | null;
  /** The base on GitHub has it too: a PR would have nothing in it (BUG-151). */
  onRemote?: true;
  waits: Partial<Pick<FeatureMergeFacts, "github" | "doneOnGithub" | "remoteAhead">>;
}

/** Whether `remote` has commits of feature `look`'s branch that this computer doesn't, as it is there now. */
export async function aheadOn(git: MergeGit, { top, branch, tip }: FeatureLook, remote: GithubRemote) {
  const there = await git.fetchTip(top, remote.name, branch);
  return there !== null && !(await git.isAncestor(top, there, tip));
}

/**
 * How feature `look`'s base, here or on GitHub, got it by hand; null when it didn't, or its card there was settled. Then
 * nothing else counts, unless its PR is open: the PR's own rules hold until GitHub's base has the work.
 */
export async function byHandOf(
  git: MergeGit,
  dir: string,
  look: FeatureLook,
  routes: MergeRoutes,
  gitCommand?: string,
): Promise<ByHand | null> {
  const { top, base, tip, path, card } = look;
  const remote = routes.usable ? await githubRemote(dir, gitCommand) : null;
  const has = async (ref: string) => (await git.commitOf(top, ref)) !== null && git.isAncestor(top, tip, ref);
  const statusIn = async (ref: string) => (await cardAt(git, top, ref, path))?.status;
  const here = `refs/heads/${base}`;
  const onHere = await has(here);
  if (!onHere && !(remote && (await has(`refs/remotes/${remote.name}/${base}`)))) return null;
  if (onHere && (await statusIn(here)) !== "active") return null;
  const route = routes.of(look.config, card.pr);
  if (route.via === "none") return { remote: null, waits: { github: route.need } };
  if (!remote) return { remote, waits: routes.usable ? { github: "unchecked" } : {} };
  // GitHub's can have been set back since it was last fetched.
  const fetched = await git.fetchTip(top, remote.name, base);
  if (!fetched || !(await has(fetched))) return onHere && !card.pr ? { remote, waits: await ahead() } : null;
  const status = await statusIn(fetched);
  if (status === "done") return { remote, onRemote: true, waits: { doneOnGithub: true } };
  return status === "active" ? { remote, onRemote: true, waits: await ahead() } : null;

  async function ahead(): Promise<ByHand["waits"]> {
    return remote && (await aheadOn(git, look, remote)) ? { remoteAhead: true } : {};
  }
}

/** Whether GitHub's base is known not to have feature `look`'s work: Create PR is how it gets there (BUG-151). */
export async function onlyHereOf(git: MergeGit, dir: string, look: FeatureLook, gitCommand?: string): Promise<boolean> {
  const { top, base, tip } = look;
  const remote = await githubRemote(dir, gitCommand);
  if (!remote) return false;
  const there =
    (await git.fetchTip(top, remote.name, base)) ?? (await git.commitOf(top, `refs/remotes/${remote.name}/${base}`));
  return there !== null && !(await git.isAncestor(top, tip, there));
}
