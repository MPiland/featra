/**
 * Abandoning a story (STORY-58, ADR 0035): always the user's click. `check` warns what would be lost; `abandon` goes
 * ahead only while the story still matches that warning (its token).
 *
 * In order (review ruling): the story's turn stops and the story is read again; its open PR is closed; then, in the card
 * lane, the story is read once more, its session is retired (the chat stays, as its transcript), and the card is kept
 * as Cancelled or deleted: committed on the feature branch for a story in its own worktree (which owns it from then on)
 * or owned by that branch, else written where its owner has it. Only then do the worktree and the branches go. A
 * failure before the card step leaves the story and its session as they were (its PR closed, if it got that far); one
 * after leaves notes of what stayed, and the card already says it was abandoned.
 *
 * In the middle of a rebase the story's folder is off its branch, and the feature's copy owns the card. The folder is
 * found all the same, and what it has is warned of and goes as any other story's does (BUG-98).
 */
import { createHash } from "node:crypto";
import { rm } from "node:fs/promises";
import {
  ABANDON_COPY,
  ABANDON_MESSAGES,
  abandonCommitMessage,
  abandonedStory,
  abandonRefusal,
  sameLocation,
  serializeCard,
  toIso,
  type AbandonWarning,
} from "@featra/work-format";
import { createAbandonGit, type RemoteCopy } from "./abandon-git.ts";
import { ApiError, havingDone } from "./api-error.ts";
import { awayFor, fileIn, ownedIn, writeAtomic } from "./card-actions.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import { locationKey } from "./collect.ts";
import type { ChatManager } from "./chat-manager.ts";
import type { CheckSettings } from "./check-settings.ts";
import { closePr } from "./github-merge.ts";
import { readPrAt, type GithubPrDeps } from "./github-prs.ts";
import type { RemoteLimits } from "./git-remote.ts";
import type { runGit } from "./git-run.ts";
import { createMergeGit, REMOVE_NOTES } from "./merge-git.ts";
import { aheadNote, featureBranchOf } from "./merge-settle.ts";
import { nestedLabel, type NestedWork } from "./nested-work.ts";
import type { OutsideMerges } from "./outside-merges.ts";
import { createStoryEnding, type StoryEnding } from "./story-ending.ts";
import { folderOffBranch } from "./story-unfinished.ts";
import type { Scan } from "./work-scan.ts";

export interface StoryAbandonDeps extends GithubPrDeps {
  scan: (dir: string) => Promise<Scan | null>;
  /** The scan Abandon decides on, which throws why the project can't be read (BUG-115); `scan` by default. */
  read?: (dir: string) => Promise<Scan | null>;
  now: () => Date;
  lane?: CardLane;
  settings: Pick<CheckSettings, "githubUse">;
  chats: Pick<ChatManager, "storySession" | "list" | "stop" | "retire">;
  /** The stories being merged or abandoned, which the server shares with Merge. */
  ending?: StoryEnding;
  /** What the Inbox says of the story's merge on GitHub, which goes with it. */
  outside?: Pick<OutsideMerges, "drop">;
  /** Stops the opening of story `id`'s PR; once it is over, Abandon sees one just opened (story-prs.ts, BUG-97). */
  stopOpening?: (dir: string, id: string) => Promise<void>;
  write?: (file: string, text: string) => Promise<void>;
  /** The platform's git, which a test may stand in for. */
  gitRun?: typeof runGit;
  /** The time limits of what Featra asks a remote by itself (git-remote.ts). */
  limits?: RemoteLimits;
}

/** The story as `check` read it: the warning, and what `abandon` acts on. */
interface Look {
  warning: AbandonWarning;
  /** The token of the git part alone, which closing the PR doesn't change. */
  local: string;
  scan: Scan;
  /** Where the owner copy is checked out; null for a feature branch that isn't. */
  root: string | null;
  /** The story's own folder, which goes with it: its worktree, on its branch or off it for now; null when none. */
  folder: string | null;
  /** The story's branch, when it has one: its worktree's, else the one its card names. */
  branch: string | null;
  tip: string | null;
  copies: RemoteCopy[];
  kept: string[];
  feature: string | null;
  /** The branch its PR goes or went into, when that isn't the feature's (BUG-104); undefined when not known (BUG-114). */
  base: string | null | undefined;
  /** The commits in its folder on no branch, when git took the folder off the story's; null when it is on it. */
  made: string[] | null;
  /** The unsaved work in repositories and worktrees inside its folder, which goes with it. */
  nested: NestedWork[];
}

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export function createStoryAbandon(deps: StoryAbandonDeps) {
  const { scan: scanDir, read = scanDir, now, settings, chats, write = writeAtomic } = deps;
  const lane = deps.lane ?? createCardLane();
  const ending = deps.ending ?? createStoryEnding();
  const git = createMergeGit(deps.gitCommand, deps.gitRun);
  const branches = createAbandonGit(git, deps);

  /**
   * The open PR Abandon closes, or the one it leaves as it is, since GitHub is known not to be usable: the user is told
   * of that one (BUG-97). One merged into another branch than `feature` is over: that branch is left alone (BUG-104).
   * Throws when it was merged into the feature meanwhile, or can't be read, as when Featra can't tell whether
   * GitHub is usable (BUG-92).
   */
  async function prOf(
    dir: string,
    id: string,
    url: string | null,
    feature: string | null,
  ): Promise<Pick<AbandonWarning, "pr" | "prLeft"> & Pick<Look, "base">> {
    if (!url) return { pr: null, prLeft: null, base: null };
    const use = await settings.githubUse(dir);
    if (use.unknown) throw new ApiError(ABANDON_MESSAGES.noPr(id));
    if (!use.usable) return { pr: null, prLeft: url, base: undefined };
    const pr = await readPrAt(dir, url, deps);
    if (!pr) throw new ApiError(ABANDON_MESSAGES.noPr(id));
    const base = pr.base === feature ? null : pr.base;
    if (pr.status.state === "merged" && !base) throw new ApiError(ABANDON_MESSAGES.merged(id));
    return { pr: pr.status.state === "open" ? pr.url : null, prLeft: null, base };
  }

  /**
   * Story `id` read fresh, with what abandoning it would lose; throws why it can't be abandoned. Its PR isn't read again
   * after `before`, which read it.
   */
  async function look(dir: string, id: string, before?: Look): Promise<Look> {
    const scan = await read(dir);
    const found = ownedIn(scan, id);
    const config = scan?.collected.config;
    if (!scan || !config) throw new ApiError(ABANDON_MESSAGES.gone);
    const refusal = awayFor(scan, id) ?? abandonRefusal(found?.owned, id, config, found?.root != null);
    if (refusal !== null || !found) throw new ApiError(refusal ?? ABANDON_MESSAGES.gone);
    const { card, owner, path } = found.owned;
    const top = scan.collected.paths.top;
    const inWorktree = owner.kind === "worktree";
    const feature = owner.kind === "feature" ? owner.branch : featureBranchOf(scan, card);
    if (inWorktree && !feature) throw new ApiError(ABANDON_MESSAGES.noFeature(id));
    const off = inWorktree ? null : await folderOffBranch(scan, id);
    const folder = inWorktree ? found.root : (off?.path ?? null);
    const branch = inWorktree ? owner.branch : (off?.branch ?? card.branch);
    const tip = branch ? await git.commitOf(top, `refs/heads/${branch}`) : null;
    // Its card's own changes are kept from its worktree, but not from a folder off its branch: there they are lost.
    const files = folder ? await git.uncommitted(folder, off ? "" : path) : [];
    const nested = folder ? await git.nestedWork(folder) : [];
    const none = { shas: [], commits: [] };
    const made = off ? await branches.offBranch(off.path) : none;
    const { pr, prLeft, base } = before
      ? { pr: null, prLeft: null, base: before.base }
      : await prOf(dir, id, card.pr, feature);
    const lost =
      tip && branch ? await branches.unpushed(top, tip, branch, feature, base, scan.collected.git.baseBranch) : none;
    const remote = branch ? await branches.remoteCopies(top, branch, tip) : { deletable: [], kept: [] };
    const shown = branch !== null && (tip !== null || remote.deletable.length > 0 || folder) ? branch : null;
    const local = digest([folder, files, nested, made.shas, lost.shas, tip, remote.deletable, remote.kept]);
    const warning: AbandonWarning = {
      files,
      nested: nested.map(nestedLabel),
      unpushed: [...made.commits, ...lost.commits],
      pr,
      prLeft,
      branch: shown,
      remotes: remote.deletable.map((c) => c.remote),
      token: digest([local, pr, prLeft]),
    };
    const { deletable: copies, kept } = remote;
    const { root } = found;
    const offBranch = off && made.shas;
    return { warning, local, scan, root, folder, branch, tip, copies, kept, feature, base, made: offBranch, nested };
  }

  /** The turn of story `id`'s session stopped, when one runs or waits; the session itself stays for now. */
  async function stopTurn(dir: string, id: string) {
    const session = chats.storySession(dir, id);
    const row = session === null ? undefined : chats.list(dir).find((c) => c.id === session);
    const stopped = session !== null && !!(row?.running || row?.queued);
    if (stopped) await chats.stop(session);
    return { session, done: stopped ? [ABANDON_MESSAGES.stopped(id)] : [] };
  }

  /**
   * Keeps the card as Cancelled, or deletes it, on the feature branch, so a story in its own worktree leaves its card
   * there; nothing when the branch has it so already (an abandon tried again). Throws, with nothing changed, when the
   * branch can't take it.
   */
  async function onFeature(l: Look, id: string, text: string | null, keep: boolean) {
    const { scan } = l;
    const feature = l.feature ?? "";
    const top = scan.collected.paths.top;
    const owned = ownedIn(scan, id)?.owned;
    if (!owned) throw new ApiError(ABANDON_MESSAGES.gone);
    const there = scan.collected.copies.find(
      (c) => c.card?.id === id && sameLocation(c.location, { kind: "feature", branch: feature }),
    );
    const drop = there && there.path !== owned.path ? [there.path] : [];
    const message = abandonCommitMessage(id, keep);
    // Only onto the commit this scan read, so nothing committed there meanwhile is overwritten.
    const parent = scan.collected.heads.get(locationKey({ kind: "feature", branch: feature })) ?? null;
    const done = await git.commitCardOn(top, feature, { path: owned.path, text, message, drop }, { parent });
    if (done === "missing") throw new ApiError(ABANDON_MESSAGES.noFeature(id));
    if (done === "busy") throw new ApiError(ABANDON_MESSAGES.featureBusy(feature));
    if (done === "moved") throw new ApiError(ABANDON_MESSAGES.featureMoved(feature));
  }

  /**
   * The story's folder, then its local and remote branches, removed; what stayed, as notes. While git still has the
   * worktree the branches stay too; a folder that is only still in use doesn't keep them (BUG-90).
   */
  async function removeBranches(l: Look): Promise<string[]> {
    const { branch, folder, made } = l;
    const top = l.scan.collected.paths.top;
    const remains: string[] = [];
    // No branch has a commit made there since, so nothing else would keep it (BUG-98).
    const stays = folder && made ? () => branches.madeSince(folder, made) : undefined;
    const removal = folder ? await git.removeFolder(top, folder, { mayLose: l.nested, stays }) : null;
    if (removal?.note) remains.push(removal.note);
    if (!branch) return remains;
    if (removal && !removal.dropped) {
      const there = l.copies.length > 0 ? [REMOVE_NOTES.remote(branch)] : [];
      return [...new Set([...remains, REMOVE_NOTES.branch(branch), ...there, ...l.kept])];
    }
    if (l.tip !== null) {
      const note = await branches.deleteBranch(top, branch, l.tip);
      if (note !== null) remains.push(note);
    }
    remains.push(...(await branches.deleteCopies(top, branch, l.copies)), ...l.kept);
    return remains;
  }

  /** Abandons story `id`, as the user confirmed with the warning's `token`: its card kept as Cancelled, or deleted. */
  const abandon = (dir: string, id: string, { keep, token }: { keep: boolean; token: string }) =>
    ending.hold(dir, id, "abandon", async () => {
      await deps.stopOpening?.(dir, id);
      await look(dir, id);
      const { session, done } = await stopTurn(dir, id);
      const seen = await havingDone(done.join(" "), () => look(dir, id));
      if (seen.warning.token !== token) throw new ApiError(ABANDON_MESSAGES.changed(id));
      if (seen.warning.pr !== null) {
        const closed = await closePr(dir, seen.warning.pr, deps);
        if (closed) throw new ApiError(closed.error);
        done.push(ABANDON_MESSAGES.prClosed);
      }
      return lane.exclusive(async () => {
        // Read again in the lane, past the PR: its turn is stopped and no new one starts, so nothing new should be here.
        const l = await havingDone(done.join(" "), () => look(dir, id, seen));
        if (l.local !== seen.local) throw new ApiError(ABANDON_MESSAGES.changed(id));
        const owned = ownedIn(l.scan, id)?.owned;
        if (!owned) throw new ApiError(ABANDON_MESSAGES.gone);
        if (session !== null) await chats.retire(session);
        const kind = owned.owner.kind;
        const text = keep ? serializeCard(abandonedStory(owned.card, "user", toIso(now()))) : null;
        const remains: string[] = [];
        if (kind !== "main") await onFeature(l, id, text, keep);
        // The owner's copy says it too where it is checked out, so a worktree that stays reads as abandoned. A feature
        // branch's copy is the commit just made.
        if (kind !== "feature" && l.root) {
          const file = fileIn(l.root, owned.path);
          if (text === null) await rm(file, { force: true });
          else await write(file, text);
        }
        // Before what may still fail, as a deleted card can't be abandoned again (BUG-105).
        await deps.outside?.drop(dir, l.scan, id);
        const ahead =
          kind === "main"
            ? null
            : await aheadNote(git, dir, l.scan.collected.paths.top, l.feature ?? "", deps.gitCommand);
        if (ahead !== null) remains.push(ahead);
        remains.push(...(await removeBranches(l)));
        if (seen.warning.prLeft !== null) remains.push(ABANDON_COPY.leftOpen(seen.warning.prLeft));
        await scanDir(dir);
        return { remains };
      });
    });

  return {
    /** What abandoning story `id` would lose, as the user is warned before confirming it. */
    check: async (dir: string, id: string): Promise<AbandonWarning> => {
      const busy = ending.endingNow(dir, id);
      if (busy !== null) throw new ApiError(busy);
      return (await look(dir, id)).warning;
    },
    abandon,
  };
}

export type StoryAbandon = ReturnType<typeof createStoryAbandon>;
