/**
 * What follows a story's merge (STORY-12, ADR 0034), whether Featra merged it or its PR was merged on GitHub: its
 * session ends and stays as its transcript, the card records `merged` by `system` on the feature branch, which owns it
 * from then on, and the story's worktree and its local and remote branches go. Featra deletes the remote branch with
 * `git push --delete`, not `gh pr merge --delete-branch`, which also changes local checkouts.
 *
 * Nothing is lost. The worktree is checked again once its session has ended, so a PR merged outside Featra, or a turn
 * that ran meanwhile, never has its uncommitted work removed: the worktree stays, and the user is told. When the
 * feature branch can't take the card (after a merge on GitHub), nothing changes, so merging again (or the PR poller)
 * settles it later. A project that can't be read then is as such: the merge stands, and what is still there is said
 * (BUG-115).
 *
 * What a merge does to this computer's branches and folders is never cut off by Featra closing (BUG-153): closing waits
 * for it (`idle`), and none begins once Featra closes. What asks GitHub is neither waited for nor begun then.
 */
import { mergedStory, parseCard, serializeCard, toIso, type Card } from "@featra/work-format";
import { ProjectUnread } from "./api-error.ts";
import { busyAs } from "./branch-place.ts";
import { fileIn, ownedIn, writeAtomic } from "./card-actions.ts";
import type { CardLane } from "./card-lane.ts";
import type { ChatManager } from "./chat-manager.ts";
import { githubRemote, type GithubRemote } from "./github-detect.ts";
import { FolderMissing } from "./folder-missing.ts";
import { REMOVE_NOTES, type MergeGit } from "./merge-git.ts";
import { checkedAsMerged, type MergedNow } from "./merged-work.ts";
import type { OutsideLeft } from "./outside-merges.ts";
import { logIfSlow, timed } from "./slow-log.ts";
import type { Scan } from "./work-scan.ts";
import { refuseClosing } from "./work-watch.ts";

export interface MergeSettleDeps {
  scan: (dir: string) => Promise<Scan | null>;
  /** The scan the settling goes by, which throws why the project can't be read (BUG-115). */
  read: (dir: string) => Promise<Scan | null>;
  now: () => Date;
  lane: CardLane;
  chats: Pick<ChatManager, "storySession" | "retire">;
  git: MergeGit;
  write?: (file: string, text: string) => Promise<void>;
  /** Where a slow step is logged (BUG-62); nowhere by default. */
  log?: (message: string) => void;
  /** Whether Featra is closing: then GitHub is asked nothing more (BUG-137). */
  ended?: () => boolean;
}

/** What a merge left behind, as the user is told it (empty when it all went), and an agent where that isn't the same. */
export interface MergeResult {
  remains: string[];
  agent?: string[];
  /** The branch it merged into couldn't be fetched from GitHub: it is to be looked at again soon (BUG-160). */
  unread?: true;
}

/** What a merge left behind, as an agent is told it: never the command that has git forget a folder (BUG-125). */
export const toldAgent = ({ remains, agent }: MergeResult): string[] => agent ?? remains;

/** How a story settled: `left` is what couldn't be removed of it, apart from what else `remains` says; null when nothing was tried. */
export interface Settled extends MergeResult {
  left: OutsideLeft | null;
}

export const SETTLE_NOTES = {
  feature: (branch: string) => `${branch} couldn't take the card. Bring it up to date with GitHub, then merge again.`,
  /** The same of a feature's base, which Featra settles by itself once it can (BUG-113). */
  apart: (branch: string) =>
    `${branch} couldn't take the card. Bring it up to date with GitHub; Featra then marks the feature Done.`,
  /** Merged, but the project can't be read, so nothing was cleaned up; before why (BUG-115). On this computer: */
  unreadHere: (id: string) =>
    `${id} is merged, but its folder and branch are still there. Merge again once the project can be read.`,
  /** The same after a merge on GitHub, which Featra settles by itself. */
  unreadGithub: (id: string) =>
    `${id} is merged, but its folder and branch are still there. Featra removes them once the project can be read.`,
  ahead: (branch: string, commits: number) =>
    `${branch} has ${commits === 1 ? "one commit" : `${commits} commits`} GitHub doesn't have yet; send ${commits === 1 ? "it" : "them"} to GitHub.`,
} as const;

/**
 * How far `branch` is ahead of its copy on project `dir`'s GitHub remote, as SETTLE_NOTES.ahead says it; null when it
 * isn't, there is no such remote, or git can't tell. Fetches that branch's copy first.
 */
export async function aheadNote(
  git: MergeGit,
  dir: string,
  top: string,
  branch: string,
  gitCommand?: string,
): Promise<string | null> {
  const remote = await githubRemote(dir, gitCommand);
  const there = remote ? await git.fetchTip(top, remote.name, branch) : null;
  if (!there) return null;
  const r = await git.git(top, ["rev-list", "--count", `${there}..refs/heads/${branch}`]);
  const commits = Number(r.stdout.trim());
  return r.code === 0 && commits > 0 ? SETTLE_NOTES.ahead(branch, commits) : null;
}

/** The branch story `card` merges into: its feature's, while that isn't merged itself; null when there is none. */
export function featureBranchOf(scan: Scan | null, card: Card | undefined): string | null {
  const feature = card?.parent ? scan?.collected.state.features[card.parent] : undefined;
  return feature && !feature.merged ? feature.branch : null;
}

/** The card at `path` as `branch` has it on this computer; null when it has none that can be read. */
export const cardOn = (git: MergeGit, top: string, branch: string, path: string) =>
  cardAt(git, top, `refs/heads/${branch}`, path);

/** The same as `ref` has it. */
export async function cardAt(git: MergeGit, top: string, ref: string, path: string): Promise<Card | null> {
  const shown = await git.git(top, ["show", `${ref}:${path}`]);
  if (shown.code !== 0) return null;
  try {
    return parseCard(shown.stdout);
  } catch {
    return null;
  }
}

/** The card commit's message on the branch a card merged into, after a merge on GitHub. */
export const cardMessage = (id: string, into: string) => `${id}: merged into ${into}`;

/**
 * Why a branch didn't take a merged card: it and GitHub's copy conflict (`apart`), its folder is `missing`, as `note`
 * says (`agent` to an agent), it isn't to take it any more (`moved`), or `later`, as when GitHub is out of reach or a local change is in the
 * way of `commit`, its new one.
 */
export type NotTaken =
  | { why: "apart" }
  | { why: "moved" }
  | { why: "missing"; note: string; agent: string }
  | { why: "later"; commit?: string };

/**
 * Commits a merged card onto the local branch `into`, on top of `into` as GitHub has it now (which has the PR's merge
 * commit): a story's card on its feature branch (STORY-12), a feature's on main (STORY-14). How far ahead of GitHub that
 * leaves it (null when git couldn't count), else why not; nothing changes then. `also` is a commit of the feature's
 * branch to have in its history too, its card's last, when `into` got all of its work but that (BUG-113). None of its
 * files are merged in: a squash merge has them in other commits, and what was reverted since must stay so. `still` is
 * asked last, right before the command that moves `into` to `made`: whether what the card says is still so (BUG-122). Without a
 * `remote`, `into` here is all there is. `theirs` is the commit the `remote` has it at, when the caller fetched it.
 */
export async function cardOnBranch(
  git: MergeGit,
  top: string,
  remote: string | null,
  into: string,
  card: { path: string; text: string; id: string },
  { also, still, theirs }: { also?: string; still?: (made: string) => Promise<boolean>; theirs?: string | null } = {},
): Promise<NotTaken | { ahead: number | null }> {
  const fetched = remote === null ? null : theirs === undefined ? await git.fetchTip(top, remote, into) : theirs;
  const local = await git.commitOf(top, `refs/heads/${into}`);
  const remoteTip = remote === null ? local : fetched;
  if (!remoteTip || !local) return { why: "later" };
  const message = cardMessage(card.id, into);
  const commit = (parents: string[], historyOnly = false) =>
    git.mergeCommit(top, { parents, historyOnly, path: card.path, text: card.text, message });
  const parents = (await git.isAncestor(top, local, remoteTip))
    ? [remoteTip]
    : (await git.isAncestor(top, remoteTip, local))
      ? [local]
      : [local, remoteTip];
  // `into` alone needs no merge of its own before `also`.
  const [only, other] = parents;
  let made = also !== undefined && only && !other ? { commit: only } : await commit(parents);
  if (also !== undefined && !("conflicts" in made)) made = await commit([made.commit, also], true);
  if ("conflicts" in made) return { why: "apart" };
  const { commit: tip } = made;
  let moved = false;
  const asked = still && (async () => !(moved = !(await still(tip))));
  // A held lock that outlasted the wait is one more reason to settle later, as local changes in the way are (BUG-34);
  // so is a missing folder, which is named (BUG-102).
  const why = await busyAs(git.publish(top, into, tip, local, asked), false).catch((err: unknown) => {
    if (err instanceof FolderMissing) return err;
    throw err;
  });
  if (moved) return { why: "moved" };
  if (why instanceof FolderMissing) return { why: "missing", note: why.message, agent: why.forAgent };
  if (!why) return { why: "later", commit: tip };
  if (remote === null) return { ahead: null };
  const ahead = await git.git(top, ["rev-list", "--count", `${remoteTip}..${tip}`]);
  const commits = Number(ahead.stdout.trim());
  return { ahead: ahead.code === 0 && commits > 0 ? commits : null };
}

/** The platform clock, read at each step rather than bound once, so a test can stand in for it. */
const clock = () => performance.now();

/** What merges do to this computer's branches and folders, which closing waits for (BUG-153). */
export function createLocally(ended: () => boolean) {
  const going = new Set<Promise<unknown>>();
  /** Runs `work`, which changes this computer's branches or folders and asks GitHub nothing; refused once closing. */
  const locally = async <T>(work: () => Promise<T>): Promise<T> => {
    if (ended()) refuseClosing();
    const running = work();
    going.add(running);
    try {
      return await running;
    } finally {
      going.delete(running);
    }
  };
  /** Once Featra closes: waits for what runs `locally`. */
  const idle = async () => void (await Promise.allSettled(going));
  return { locally, idle };
}

export type Locally = ReturnType<typeof createLocally>["locally"];

export function createMergeSettle(deps: MergeSettleDeps) {
  const { scan: scanDir, read, now, lane, chats, git, write = writeAtomic, log = () => {}, ended = () => false } = deps;

  const { locally, idle } = createLocally(ended);

  /**
   * Settles story `id`, merged into `into`: on GitHub through `remote`, or locally (null), where the merge commit has
   * the card already. Does nothing for a story whose worktree is gone. Each step that is slow is logged by name, so a
   * merge that answers late says where it waited (BUG-62). `landed` is what was merged, when Featra didn't see its checks
   * pass itself just before: the Verified the card has must be of that (BUG-152).
   */
  const settle = (...[dir, id, into, remote, landed]: Parameters<typeof settled>): Promise<Settled> =>
    settled(dir, id, into, remote, landed).catch((err: unknown) => {
      if (!(err instanceof ProjectUnread)) throw err;
      log(`${id} merged, but the project couldn't be read: ${err.detail ?? err.message}`);
      const still = remote ? SETTLE_NOTES.unreadGithub(id) : SETTLE_NOTES.unreadHere(id);
      return { remains: [still, err.message], left: null };
    });

  async function settled(
    dir: string,
    id: string,
    into: string,
    remote: GithubRemote | null,
    landed?: MergedNow,
  ): Promise<Settled> {
    const step = <T>(what: string, work: () => Promise<T>) => timed(log, `Settling ${id}: ${what}`, work, clock);
    const session = chats.storySession(dir, id);
    if (session !== null) await step("ending its session", () => chats.retire(session));
    const queued = clock();
    return lane.exclusive(async () => {
      logIfSlow(log, `Settling ${id}: waiting for the card lane`, clock() - queued);
      const scan = await step("reading the cards", () => read(dir));
      const found = ownedIn(scan, id);
      if (!scan || !found?.root || found.owned.owner.kind !== "worktree") return { remains: [], left: null };
      const { root } = found;
      const { card, path, owner } = found.owned;
      const top = scan.collected.paths.top;
      const at = toIso(now());
      const { config } = scan.collected;
      const feature = {
        tip: async () => (!remote ? `refs/heads/${into}` : ended() ? null : git.fetchTip(top, remote.name, into)),
        remote: async () => (ended() ? null : (remote?.name ?? null)),
      };
      const checked = landed ? await checkedAsMerged(git, top, { card, config, at }, landed, feature) : card;
      // What wasn't asked because Featra closes says nothing of those checks: it settles when Featra starts again.
      if (ended()) refuseClosing();
      const text = serializeCard(mergedStory(checked, into, "system", at));
      const theirs = remote && (await step("fetching its feature", () => git.fetchTip(top, remote.name, into)));
      const ahead: string[] = [];
      const removed = await locally(async () => {
        if (remote) {
          // The card is written only once the feature branch has it: until then the story reads as not merged yet.
          const merged = { path, text, id };
          const made = await step("committing its card", () =>
            cardOnBranch(git, top, remote.name, into, merged, { theirs }),
          );
          if ("why" in made) return made;
          if (made.ahead !== null) ahead.push(SETTLE_NOTES.ahead(into, made.ahead));
        }
        await step("writing its card", () => write(fileIn(root, path), text));
        return step("removing its worktree and branch", () => git.removeStory(top, root, path, owner.branch, into));
      });
      if ("why" in removed) {
        if (removed.why === "missing") return { remains: [removed.note], agent: [removed.agent], left: null };
        return { remains: [SETTLE_NOTES.feature(into)], left: null };
      }
      const notes = [...removed.remains];
      if (ended()) {
        log(`${id} settled as Featra closed. Its branch ${owner.branch} wasn't looked for on a remote.`);
        if (remote) notes.push(REMOVE_NOTES.unasked(owner.branch));
        return { remains: [...ahead, ...notes], left: { folder: root, branch: owner.branch, notes } };
      }
      if (!removed.removed) {
        const branch = owner.branch;
        notes.push(...(await step("looking for its remote branch", () => git.stillOnRemotes(top, branch))));
      } else if (remote) {
        const safe = git.mergedInto(top, owner.branch, into);
        const note = await step("deleting its remote branch", () =>
          git.deleteRemote(top, remote.name, owner.branch, safe),
        );
        if (note !== null) notes.push(note);
      } else {
        notes.push(
          ...(await step("deleting its remote branches", () => git.deleteFromRemotes(top, owner.branch, into))),
        );
      }
      await step("reading the cards again", () => scanDir(dir));
      return { remains: [...ahead, ...notes], left: { folder: root, branch: owner.branch, notes } };
    });
  }

  return { settle, locally, idle };
}

export type MergeSettle = ReturnType<typeof createMergeSettle>;
