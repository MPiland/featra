/**
 * Merging a story into its feature (STORY-12, ADR 0034). The user's Merge, the Dev Lead's `request_merge` once the
 * user approves it, or auto-merge when it is on (STORY-59, auto-merge.ts). Merge needs Verified for the commit the
 * story's branch is at, not Accept.
 *
 * With GitHub usable it merges the story's PR (`gh pr merge --merge --match-head-commit`). Only when merge-route.ts says
 * the merge is local does it make the merge commit into the feature branch with git (merge-git.ts). Either way it is a merge commit: never squash, rebase or
 * force. A conflict merges nothing, and the story goes back to its session (merge-conflict.ts). A merge settles as merge-settle.ts says, and a PR merged on
 * GitHub outside Featra settles the same way (`merged`, which the PR poller calls).
 */
import {
  ciVerdict,
  evidenceState,
  isHeld,
  isMerged,
  mergeCommitMessage,
  mergedStory,
  MERGE_FOR_AGENT,
  MERGE_MESSAGES,
  MERGE_RETRYING,
  prCiOutcome,
  serializeCard,
  toIso,
  type Card,
  type ProjectConfig,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { readyOf } from "./auto-merge-ready.ts";
import { ownedIn, writeAtomic } from "./card-actions.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import type { ChatManager } from "./chat-manager.ts";
import type { CheckSettings } from "./check-settings.ts";
import { featureFolderWait, folderWithoutCard } from "./feature-folder.ts";
import { githubRemote, type GithubRemote } from "./github-detect.ts";
import { mergePr, prMergeable } from "./github-merge.ts";
import { readPrAt, type FoundPr, type GithubPrDeps } from "./github-prs.ts";
import type { runGit } from "./git-run.ts";
import { createMergeConflict, type Conflict } from "./merge-conflict.ts";
import { whereWent } from "./merged-elsewhere.ts";
import { createMergedOutside } from "./merged-outside.ts";
import { mergedNow, passedElsewhere, type MergedNow } from "./merged-work.ts";
import { createMergeGit } from "./merge-git.ts";
import { FolderWait, githubNeeded, mergeRoutes, QueuedWait, type MergeRoutes } from "./merge-route.ts";
import { cardOn, createMergeSettle, featureBranchOf, type MergeResult } from "./merge-settle.ts";
import type { OutsideMerges } from "./outside-merges.ts";
import { checksUnread, ciRead, readChecks } from "./pr-ci.ts";
import { createStoryEnding, type StoryEnding } from "./story-ending.ts";
import { HeldRefusal, incomplete, prStops, StoryRefusal, waits } from "./story-refusal.ts";
import { storyMergeRefusal, unfinishedRefusal } from "./story-unfinished.ts";
import type { Scan } from "./work-scan.ts";

export interface StoryMergeDeps extends GithubPrDeps {
  scan: (dir: string) => Promise<Scan | null>;
  /** The scan a merge decides on, which throws why the project can't be read (BUG-111). */
  read: (dir: string) => Promise<Scan | null>;
  now: () => Date;
  lane?: CardLane;
  log: (message: string) => void;
  settings: Pick<CheckSettings, "github" | "githubUse">;
  chats: Pick<ChatManager, "storySession" | "list" | "open" | "send" | "retire">;
  /**
   * The commit story `id`'s local checks last settled on, else `stored`, the one its card recorded; null while they
   * run (story-checks' `settledHead`).
   */
  checkedHead: (dir: string, id: string, stored: string | null) => string | null;
  write?: (file: string, text: string) => Promise<void>;
  /** The platform's git, which a test may stand in for. */
  gitRun?: typeof runGit;
  /** The stories being merged or abandoned, which the server shares with Abandon (STORY-58). */
  ending?: StoryEnding;
  /** Whether Featra is opening story `id`'s PR, or will once it has asked GitHub again (story-prs.ts). */
  prComing?: (dir: string, id: string) => boolean;
  /** Whether story `id`'s PR is being opened now: no merge of it starts meanwhile, on GitHub or here (BUG-97). */
  prOpening?: (dir: string, id: string) => boolean;
  /** Featra merged story `id`'s PR on GitHub: its PR state is read again soon, not at the next poll (FEAT-8 review). */
  onGithubMerge?: (dir: string, id: string) => Promise<void>;
  /** Where what a merge outside Featra left is said (BUG-94): the Inbox. */
  outside?: Pick<OutsideMerges, "set">;
}

/**
 * How a merge is asked for: `auto` is auto-merge's own try (STORY-59), which a held story refuses (STORY-61). `landed`
 * only settles a story that is merged already, and merges none (BUG-137). `whole` is
 * called once the merge has seen that the story's folder has every file of its commit (BUG-127),
 * `before` when GitHub had merged the story's PR before this merge asked (BUG-126), and `asking` right before this merge
 * asks GitHub to, then with false when GitHub refused, so nothing merged by that (BUG-143).
 */
export interface MergeOptions {
  auto?: boolean;
  landed?: boolean;
  whole?: () => void;
  before?: () => void;
  asking?: (asked: boolean) => Promise<void>;
}

/**
 * How an attempt ended: merged into `into` (through `remote` on GitHub; `work` when someone else had merged it, so Featra
 * didn't see the checks of that pass), or stopped on the conflicting `files`.
 */
type Merged = { kind: "merged"; into: string; remote: GithubRemote | null; work?: MergedNow };
type Attempt = Merged | ({ kind: "conflict" } & Conflict);

/** Whether story `id`'s session is running or waiting to run a turn, which Merge refuses (`MERGE_MESSAGES.working`). */
export function sessionBusy(chats: Pick<ChatManager, "storySession" | "list">, dir: string, id: string): boolean {
  const session = chats.storySession(dir, id);
  const row = session === null ? undefined : chats.list(dir).find((c) => c.id === session);
  return !!(row?.running || row?.queued);
}

/** The story, read fresh, with everything a merge of it needs; throws why it can't merge. */
interface Ready {
  card: Card;
  config: ProjectConfig;
  top: string;
  path: string;
  /** The folder its card, and its work, are in. */
  root: string;
  into: string;
  tip: string;
  /** Why it doesn't merge unless it is merged already: its feature's folder is away (BUG-126), or it is only to settle. */
  stop: ApiError | null;
}

export function createStoryMerge(deps: StoryMergeDeps) {
  const { scan: scanDir, read: readDir, now, log, settings, chats, checkedHead, outside, write = writeAtomic } = deps;
  const lane = deps.lane ?? createCardLane();
  const git = createMergeGit(deps.gitCommand, deps.gitRun);
  const conflicted = createMergeConflict({ scan: scanDir, read: readDir, now, lane, log, chats, write });
  const settling = { scan: scanDir, read: readDir, now, lane, chats, git, write, log, ended: deps.ended };
  const { settle, locally, idle } = createMergeSettle(settling);
  const inLane = <T>(work: () => Promise<T>) => lane.exclusive(() => locally(work));
  const ending = deps.ending ?? createStoryEnding();

  async function ready(dir: string, id: string, { auto = false, whole, ...options }: MergeOptions): Promise<Ready> {
    const scan = await readDir(dir);
    const found = ownedIn(scan, id);
    const config = scan?.collected.config;
    if (!scan || !config) throw new ApiError(MERGE_MESSAGES.gone);
    const refusal = await storyMergeRefusal(scan, id);
    if (refusal !== null) throw refusal;
    if (!found?.root) throw new ApiError(MERGE_MESSAGES.readOnly);
    const { card, path } = found.owned;
    // Held while auto-merge's try waited (in the lane, locally): read from this scan, so it never merges.
    if (auto && isHeld(card)) throw new HeldRefusal(MERGE_MESSAGES.held(id));
    const into = featureBranchOf(scan, card);
    const top = scan.collected.paths.top;
    const tip = card.branch ? await git.commitOf(top, `refs/heads/${card.branch}`) : null;
    if (!into || !tip) throw new ApiError(MERGE_MESSAGES.noFeature(id));
    if (sessionBusy(chats, dir, id)) throw new ApiError(MERGE_MESSAGES.working(id));
    const stopping = ending.stoppingNow(dir, id);
    if (stopping !== null) throw new ApiError(stopping);
    // Before the changed files, which a merge that stopped has too: committing them isn't all there is to do.
    const unfinished = await unfinishedRefusal(id, found.root);
    if (unfinished !== null) throw new FolderWait(unfinished);
    const changes = await git.changes(found.root, path);
    const missing = changes.filter((c) => c.missing).map((c) => c.path);
    if (missing.length > 0) throw incomplete(id, missing);
    whole?.();
    const dirty = changes.map((c) => c.path);
    if (dirty.length > 0) throw new StoryRefusal(MERGE_MESSAGES.dirty(id, dirty), "dirty");
    // Tried as it was before its folder was away (BUG-123): it merges on its own only if it still would.
    if (auto && !readyOf(scan).stories.some((s) => s.id === id)) throw new ApiError(MERGE_MESSAGES.notOnItsOwn(id));
    const lost = auto ? folderWithoutCard(scan, into, card.parent) : null;
    const stop =
      (lost && featureFolderWait(lost)) ?? (options.landed ? new ApiError(MERGE_MESSAGES.notLanded(id)) : null);
    return { card, config, top, path, root: found.root, into, tip, stop };
  }

  /** Has the PR state of story `id` read again soon. */
  const readAgain = async (dir: string, id: string) =>
    deps.onGithubMerge?.(dir, id).catch((err: unknown) => log(`${id}'s PR couldn't be read again: ${String(err)}`));

  /** Whether the local checks settled on `r`'s tip, here or (before a restart) as its card recorded: CI's pass is no run here. */
  const checkedTip = (dir: string, id: string, { card, tip }: Ready) =>
    checkedHead(dir, id, ciVerdict(card) ? null : evidenceState(card).checkedHead) === tip;

  /**
   * The merge commit into the feature branch, made and published in the lane on the card as it is then: refused unless
   * the story, with the PR and the setting it has then, merges on this computer (BUG-92).
   */
  const mergeLocally = (dir: string, id: string, options: MergeOptions, routes: MergeRoutes): Promise<Attempt> =>
    inLane(async () => {
      const r = await ready(dir, id, options);
      const route = routes.of(r.config, r.card.pr);
      if (route.via !== "local") throw githubNeeded(route.via === "none" ? route.need : "unchecked");
      if (!checkedTip(dir, id, r)) throw new ApiError(MERGE_MESSAGES.stale(id));
      const old = await git.commitOf(r.top, `refs/heads/${r.into}`);
      if (!old) throw new ApiError(MERGE_MESSAGES.noFeature(id));
      // Merged already, and only not settled, as the project couldn't be read then (BUG-115): no second merge commit.
      const there = (await git.isAncestor(r.top, r.tip, old)) ? await cardOn(git, r.top, r.into, r.path) : null;
      if (there && isMerged(there)) return { kind: "merged", into: r.into, remote: null };
      if (r.stop) throw r.stop;
      const text = serializeCard(mergedStory(r.card, r.into, "system", toIso(now())));
      const message = mergeCommitMessage(r.card);
      const made = await git.mergeCommit(r.top, { parents: [old, r.tip], path: r.path, text, message });
      if ("conflicts" in made) return { kind: "conflict", into: r.into, files: made.conflicts, root: r.root };
      if (!(await git.publish(r.top, r.into, made.commit, old))) throw new ApiError(MERGE_MESSAGES.targetBusy(r.into));
      return { kind: "merged", into: r.into, remote: null };
    });

  /** The files that conflict merging `tip` into the feature branch as `remote` has it; none when it can't tell. */
  async function conflictsOnGithub(top: string, remote: string, into: string, tip: string): Promise<string[]> {
    const theirs = await git.fetchTip(top, remote, into);
    const tree = theirs ? await git.mergeTree(top, theirs, tip).catch(() => null) : null;
    return tree && "conflicts" in tree ? tree.conflicts : [];
  }

  /**
   * The story of `pr`, which GitHub merged or was just asked to, as merged into its feature. Throws unless the feature
   * has the work: the PR may have gone into another branch (BUG-104), or only wait in a merge queue (BUG-113). `pr` is
   * null when it couldn't be read.
   */
  async function landed(r: Ready, id: string, pr: FoundPr | null, remote: GithubRemote): Promise<Merged> {
    const merged = pr?.status.state === "merged";
    const went = await whereWent(git, r.top, remote.name, r.into, merged ? pr : null, r.tip);
    if (went === "arrived") return { kind: "merged", into: r.into, remote };
    if (pr && !merged)
      throw prStops(id, pr, r.into) ?? new QueuedWait(MERGE_MESSAGES.prQueued(id), MERGE_RETRYING.prQueued(id));
    if (went === "unknown") throw waits("prUnread", id);
    const why = MERGE_MESSAGES.prElsewhere(id, went.elsewhere);
    throw new StoryRefusal(why, "prElsewhere", why, MERGE_FOR_AGENT.prElsewhere(id, went.elsewhere));
  }

  /** The story's PR merged on GitHub, at the commit its branch is at and its CI checked, into its feature only. */
  async function mergeOnGithub(dir: string, id: string, options: MergeOptions, routes: MergeRoutes): Promise<Attempt> {
    const r = await ready(dir, id, options);
    if (!r.card.pr) {
      if (deps.prComing?.(dir, id)) throw waits("prComing", id);
      throw new StoryRefusal(MERGE_MESSAGES.noPr(id), "noPr");
    }
    const remote = await githubRemote(dir, deps.gitCommand);
    if (!remote) throw githubNeeded("unchecked");
    const pr = await readPrAt(dir, r.card.pr, deps);
    if (!pr) throw waits("prUnread", id);
    if (pr.status.state === "merged") {
      options.before?.();
      const there = await landed(r, id, pr, remote);
      const how = routes.of(r.config, r.card.pr);
      // As the poller reads it before it settles, so a story whose merged commit CI passed never leaves Done.
      const asks = how.via === "github" && how.checks === "ci" && passedElsewhere(r.card, pr.head);
      const verdict = asks ? (await ciRead(dir, r.card, pr, undefined, deps)).verdict : null;
      return { ...there, work: mergedNow({ ...pr, verdict: verdict ?? undefined }) };
    }
    if (r.stop) throw r.stop;
    const stops = prStops(id, pr, r.into);
    if (stops) throw stops;
    if (pr.head === null) throw waits("prUnread", id);
    if (pr.head !== r.tip) throw new ApiError(MERGE_MESSAGES.stale(id));
    const route = routes.of(r.config, r.card.pr);
    if (route.via !== "github") throw githubNeeded(route.via === "none" ? route.need : "unchecked");
    if (route.checks === "local") {
      if (!checkedTip(dir, id, r)) throw new ApiError(MERGE_MESSAGES.stale(id));
    } else {
      // CI's checks, read now: the poller's last read may be for a commit pushed before this one.
      const read = await readChecks(dir, r.card, pr, undefined, deps);
      if (checksUnread(read)) throw waits("unread", id);
      if (prCiOutcome(read).passed !== true) throw new ApiError(MERGE_MESSAGES.stale(id));
    }
    const conflicts = (await prMergeable(dir, pr.url, deps)) === "CONFLICTING";
    if (!conflicts) await options.asking?.(true);
    const outcome = conflicts ? { conflict: true as const } : await mergePr(dir, pr.url, r.tip, deps);
    if (outcome === null) {
      // Read again, as its base may have been changed since. Where it went is then shown soon, not at the next poll.
      const after = await readPrAt(dir, pr.url, deps);
      return landed(r, id, after, remote).catch((err: unknown) => {
        void ending.over(dir, id).then(() => readAgain(dir, id));
        throw err;
      });
    }
    if (!conflicts && ("conflict" in outcome || outcome.unmerged)) await options.asking?.(false);
    if ("error" in outcome)
      throw outcome.refused ? new StoryRefusal(outcome.error, "github", outcome.reason) : new ApiError(outcome.error);
    const files = await conflictsOnGithub(r.top, remote.name, r.into, r.tip);
    if (files.length === 0) throw new StoryRefusal(MERGE_MESSAGES.conflictUnknown(id), "conflictUnknown");
    return { kind: "conflict", into: r.into, files, root: r.root };
  }

  /**
   * Merges story `id` into its feature, unless a merge or an abandon of it already runs: on GitHub when it is usable
   * here, else with git when it is a local one.
   */
  const merge = (dir: string, id: string, options: MergeOptions = {}): Promise<MergeResult> =>
    ending.hold(dir, id, "merge", async () => {
      if (deps.prOpening?.(dir, id)) throw waits("prOpening", id);
      const routes = await mergeRoutes(settings, dir);
      const attempt = await (routes.usable ? mergeOnGithub : mergeLocally)(dir, id, options, routes);
      if (attempt.kind === "conflict") {
        const { message, reason } = await conflicted(dir, id, attempt);
        throw new StoryRefusal(message, "conflict", reason);
      }
      const { left: _, ...result } = await settle(dir, id, attempt.into, attempt.remote, attempt.work);
      if (attempt.remote) void readAgain(dir, id);
      return result;
    });

  /** Story `id`'s PR was merged on GitHub outside Featra: it settles as a merge Featra made does. */
  const merged = createMergedOutside({ scan: scanDir, settle, ending, git, outside, gitCommand: deps.gitCommand, log });

  /** Why story `id`'s session takes no message, Send back or Resume now: it is merging or being abandoned. */
  const busy = (dir: string, id: string) => ending.busy(dir, id);

  return { merge, merged, busy, idle };
}

export type StoryMerge = ReturnType<typeof createStoryMerge>;
