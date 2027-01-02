/**
 * What the Changes pane reads for a chat (STORY-26, ADR 0078): the folder it works in and what that is compared with,
 * or the merges a finished story came in with. From the project's scan, so finding it runs no git; only a folder that is
 * off its story's branch is told by git's own files, where the story's chat works, and what git says of its commit.
 */
import { realpath } from "node:fs/promises";
import { FOLDER_CHANGES_MESSAGES, isMerged, itemIdOfBranch, safeBranch, type ChatSummary } from "@featra/work-format";
import type { ChangesGit } from "./changes-git.ts";
import { cardBranchesOf, locationKey } from "./collect.ts";
import { awayFor } from "./owned-card.ts";
import { folderOffBranch } from "./story-unfinished.ts";
import type { Scan } from "./work-scan.ts";

export type ChangesTarget =
  /** A folder: a story's, compared with where it left the branch `from`, or the project's own, with its last commit. */
  | { kind: "folder"; dir: string; from: string | null }
  | {
      kind: "merged";
      /** A checkout of the repository. */
      dir: string;
      /** The branch that has the story's merge. */
      into: string;
      /** The feature's own branch, whose first-parent history is its stories' merges; else the base, reached through the feature's. */
      feature: boolean;
      /** The branch's tip, so a new merge is read. */
      tip: string;
      story: { id: string; pr: string | null; branch: string | null };
    }
  | { kind: "waiting" }
  | { kind: "unreadable"; reason: string };

/** The story chat `id` works on, and the chat that has it: itself, or its session when it is a subagent. */
export function storyChatOf(chats: readonly ChatSummary[], id: string): { story: string; session: string } | null {
  const chat = chats.find((c) => c.id === id);
  const parent = chat?.subagent?.parent;
  const session = parent === undefined ? chat : chats.find((c) => c.id === parent);
  return session?.story ? { story: session.story.id, session: session.id } : null;
}

const unreadable = (reason: string): ChangesTarget => ({ kind: "unreadable", reason });

/** The branch a story of the feature `parent` is cut from, and whether it is that feature's own. */
function branchFor(scan: Scan, parent: string | null) {
  const { state, git } = scan.collected;
  const own = parent === null ? undefined : state.features[parent]?.branch;
  const feature = own !== undefined && safeBranch(own);
  return { from: feature ? own : git.baseBranch, feature };
}

/** What to read for story `id`, as `scan` has it, which has a folder as the story's only while it is on its branch. */
export function storyTarget(scan: Scan | null, id: string): ChangesTarget {
  const card = scan?.resolution.cards.find((c) => c.card.id === id)?.card;
  const away = awayFor(scan, id);
  if (!scan || !card) return unreadable(away ?? FOLDER_CHANGES_MESSAGES.noStory);
  const { state, paths, heads } = scan.collected;
  const { from, feature } = branchFor(scan, card.parent);
  if (isMerged(card)) {
    const tip = heads.get(locationKey(feature ? { kind: "feature", branch: from } : { kind: "main" })) ?? "";
    const story = { id, pr: card.pr, branch: card.branch };
    return { kind: "merged", dir: paths.top, into: from, feature, tip, story };
  }
  if (away !== null) return unreadable(away);
  const tree = state.worktrees[id];
  if (tree) return { kind: "folder", dir: tree.path, from };
  return card.branch === null ? { kind: "waiting" } : unreadable(FOLDER_CHANGES_MESSAGES.folderGone);
}

/** Whether `target` says that the story has no folder, as far as the scan can tell. */
const hasNoFolder = (target: ChangesTarget) =>
  target.kind === "waiting" || (target.kind === "unreadable" && target.reason === FOLDER_CHANGES_MESSAGES.folderGone);

/**
 * What differs whenever `resolveTarget` may answer otherwise: the target, and the checkouts and branches there are when
 * no checkout has the story's branch.
 */
export function targetSign(scan: Scan | null, id: string) {
  const target = storyTarget(scan, id);
  return { target, git: hasNoFolder(target) ? scan?.collected.git : undefined };
}

const samePlace = async (a: string, b: string) => {
  const [one, other] = await Promise.all([a, b].map((path) => realpath(path).catch(() => null)));
  return one !== null && one === other;
};

/** The branches of story `id`: those its cards name, or else those with its ID in their name. */
function branchesOf({ collected }: Scan, id: string) {
  const named = cardBranchesOf(collected.copies).get(id) ?? [];
  const own = collected.git.branches.filter((b) => named.includes(b.name));
  return own.length > 0 ? own : collected.git.branches.filter((b) => itemIdOfBranch(b.name) === id);
}

/**
 * `storyTarget`, also for a folder that isn't on the story's branch now. Git takes it off during a rebase or a search,
 * and keeps the branch's name (`folderOffBranch`); one on a bare commit is the story's when its chat works there, in
 * `cwd`, and the commit is its branch's work (`isWorkOf`). Git is asked where the folder is now, as a rebase can have
 * ended since the scan, and no later scan is needed to put the answer right. What any other folder holds isn't the story's, which is said
 * instead of that it is gone.
 */
export async function resolveTarget(
  scan: Scan | null,
  id: string,
  cwd: string | undefined,
  asks: Pick<ChangesGit, "isWorkOf" | "placeOf">,
  signal?: AbortSignal,
): Promise<ChangesTarget> {
  const target = storyTarget(scan, id);
  if (!scan || !hasNoFolder(target)) return target;
  const parent = scan.resolution.cards.find((c) => c.card.id === id)?.card.parent ?? null;
  const { from } = branchFor(scan, parent);
  const off = await folderOffBranch(scan, id);
  if (off) return { kind: "folder", dir: off.path, from };
  const { git, paths } = scan.collected;
  const own = branchesOf(scan, id);
  let bare = false;
  for (const tree of git.trees) {
    if (await samePlace(tree.path, paths.top)) continue;
    const works = cwd !== undefined && (await samePlace(tree.path, cwd));
    if (!works && tree.branch !== null) continue;
    const { head, branch } = await asks.placeOf(tree.path, signal).catch(() => tree);
    signal?.throwIfAborted();
    const folder = { kind: "folder", dir: tree.path, from } as const;
    if (own.some((b) => b.name === branch)) return folder;
    if (works) {
      if (branch === null && head !== null)
        for (const b of own) if (await asks.isWorkOf(tree.path, head, b.name, b.head, from, signal)) return folder;
      return unreadable(FOLDER_CHANGES_MESSAGES.offBranch);
    }
    bare = true;
  } // One of these may be the story's: nobody can say that it is gone.
  return bare && target.kind === "unreadable" ? unreadable(FOLDER_CHANGES_MESSAGES.offBranch) : target;
}
