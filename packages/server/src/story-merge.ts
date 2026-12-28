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
  evidenceState,
  isHeld,
  mergeCommitMessage,
  mergedStory,
  MERGE_MESSAGES,
  MERGE_RETRYING,
  prCiOutcome,
  serializeCard,
  toIso,
  type Card,
  type ProjectConfig,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { ownedIn, writeAtomic } from "./card-actions.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import type { ChatManager } from "./chat-manager.ts";
import type { CheckSettings } from "./check-settings.ts";
import { githubRemote, type GithubRemote } from "./github-detect.ts";
import { mergePr, prMergeable } from "./github-merge.ts";
import { readPrAt, type FoundPr, type GithubPrDeps } from "./github-prs.ts";
import type { runGit } from "./git-run.ts";
import { createMergeConflict, type Conflict } from "./merge-conflict.ts";
import { featureHas } from "./merged-elsewhere.ts";
import { createMergedOutside } from "./merged-outside.ts";
import { createMergeGit } from "./merge-git.ts";
import { BaseWait, FolderWait, githubNeeded, GithubWait, mergeRoutes, type MergeRoutes } from "./merge-route.ts";
import { createMergeSettle, featureBranchOf, type MergeResult } from "./merge-settle.ts";
import type { OutsideMerges } from "./outside-merges.ts";
import { checksUnread, readChecks } from "./pr-ci.ts";
import { createStoryEnding, type StoryEnding } from "./story-ending.ts";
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

/** How a merge is asked for: `auto` is auto-merge's own try (STORY-59), which a held story refuses (STORY-61). */
export interface MergeOptions {
  auto?: boolean;
}

/**
 * Auto-merge's try of a story held since it was picked (STORY-61): a race, not the story's own failure, so it is
 * neither recorded on the card nor told to the Dev Lead. Its `kind` says so to whoever sorts merge errors.
 */
export class HeldRefusal extends ApiError {
  readonly kind = "held";
}

/** How an attempt ended: merged into `into` (through `remote` on GitHub), or stopped on the conflicting `files`. */
type Attempt = { kind: "merged"; into: string; remote: GithubRemote | null } | ({ kind: "conflict" } & Conflict);

/** What about the story, at the commit it is at, refused its merge (STORY-60). */
export type StoryRefusalKind =
  | "conflict"
  | "conflictUnknown"
  | "dirty"
  | "github"
  | "prClosed"
  | "prElsewhere"
  | "noPr";

/**
 * A merge refused for the story's own reason at its commit: a conflict, work left uncommitted, or its PR (none, closed,
 * or GitHub refusing it). Auto-merge records these and tells the Dev Lead; any other refusal is a race or a passing
 * failure, which it looks at again later.
 */
export class StoryRefusal extends ApiError {
  readonly kind: StoryRefusalKind;
  /** Why, as the story's card records it: the message, or for GitHub only its own reason (`githubReason`). */
  readonly reason: string;
  constructor(message: string, kind: StoryRefusalKind, reason: string = message) {
    super(message);
    this.kind = kind;
    this.reason = reason;
  }
}

/** Story `id`'s merge waits for `what`, said to a click and to a merge Featra tries again itself. */
const waits = (what: Exclude<keyof typeof MERGE_RETRYING, "prBase" | "incomplete">, id: string) =>
  new GithubWait(MERGE_MESSAGES[what](id), MERGE_RETRYING[what](id));

/** Story `id`'s folder is without `files` of its commit: it waits, as the folder may be only partly back (BUG-118). */
const incomplete = (id: string, files: string[]) =>
  new FolderWait(
    MERGE_MESSAGES.incomplete(id, files),
    MERGE_MESSAGES.incompleteAgent(id, files),
    MERGE_RETRYING.incomplete(id),
  );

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
}

export function createStoryMerge(deps: StoryMergeDeps) {
  const { scan: scanDir, read: readDir, now, log, settings, chats, checkedHead, outside, write = writeAtomic } = deps;
  const lane = deps.lane ?? createCardLane();
  const git = createMergeGit(deps.gitCommand, deps.gitRun);
  const conflicted = createMergeConflict({ scan: scanDir, read: readDir, now, lane, log, chats, write });
  const { settle } = createMergeSettle({ scan: scanDir, now, lane, chats, git, write, log });
  const ending = deps.ending ?? createStoryEnding();

  async function ready(dir: string, id: string, { auto = false }: MergeOptions): Promise<Ready> {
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
    // Before the changed files, which a merge that stopped has too: committing them isn't all there is to do.
    const unfinished = await unfinishedRefusal(id, found.root);
    if (unfinished !== null) throw new FolderWait(unfinished);
    const changes = await git.changes(found.root, path);
    const missing = changes.filter((c) => c.missing).map((c) => c.path);
    if (missing.length > 0) throw incomplete(id, missing);
    const dirty = changes.map((c) => c.path);
    if (dirty.length > 0) throw new StoryRefusal(MERGE_MESSAGES.dirty(id, dirty), "dirty");
    return { card, config, top, path, root: found.root, into, tip };
  }

  /** Has the PR state of story `id` read again soon. */
  const readAgain = async (dir: string, id: string) =>
    deps.onGithubMerge?.(dir, id).catch((err: unknown) => log(`${id}'s PR couldn't be read again: ${String(err)}`));

  /** Whether the local checks settled on `r`'s tip, here or (before a restart) as its card recorded. */
  const checkedTip = (dir: string, id: string, r: Ready) =>
    checkedHead(dir, id, evidenceState(r.card).checkedHead) === r.tip;

  /**
   * The merge commit into the feature branch, made and published in the lane on the card as it is then: refused unless
   * the story, with the PR and the setting it has then, merges on this computer (BUG-92).
   */
  const mergeLocally = (dir: string, id: string, options: MergeOptions, routes: MergeRoutes): Promise<Attempt> =>
    lane.exclusive(async () => {
      const r = await ready(dir, id, options);
      const route = routes.of(r.config, r.card.pr);
      if (route.via !== "local") throw githubNeeded(route.via === "none" ? route.need : "unchecked");
      if (!checkedTip(dir, id, r)) throw new ApiError(MERGE_MESSAGES.stale(id));
      const old = await git.commitOf(r.top, `refs/heads/${r.into}`);
      if (!old) throw new ApiError(MERGE_MESSAGES.noFeature(id));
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
   * The story of `pr`, which is merged, as merged into its feature. Throws unless the feature has the work: the PR may
   * have gone into another branch (BUG-104). `pr` is null when it couldn't be read.
   */
  async function landed(r: Ready, id: string, pr: FoundPr | null, remote: GithubRemote): Promise<Attempt> {
    const has = pr?.base === r.into || (await featureHas(git, r.top, remote.name, r.into, r.tip));
    if (has) return { kind: "merged", into: r.into, remote };
    if (has === null || pr?.base === undefined) throw waits("prUnread", id);
    throw new StoryRefusal(MERGE_MESSAGES.prElsewhere(id, pr.base), "prElsewhere");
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
    if (pr.status.state === "merged") return landed(r, id, pr, remote);
    if (pr.status.state === "closed") throw new StoryRefusal(MERGE_MESSAGES.prClosed(id), "prClosed");
    if (pr.head === null || pr.base === undefined) throw waits("prUnread", id);
    if (pr.base !== r.into)
      throw new BaseWait(MERGE_MESSAGES.prBase(id, pr.base, r.into), MERGE_RETRYING.prBase(id, pr.base, r.into), false);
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
    const outcome =
      (await prMergeable(dir, pr.url, deps)) === "CONFLICTING"
        ? { conflict: true as const }
        : await mergePr(dir, pr.url, r.tip, deps);
    if (outcome === null) {
      // Read again, as its base may have been changed since. Where it went is then shown soon, not at the next poll.
      const after = await readPrAt(dir, pr.url, deps);
      return landed(r, id, after, remote).catch((err: unknown) => {
        void ending.over(dir, id).then(() => readAgain(dir, id));
        throw err;
      });
    }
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
      const { remains } = await settle(dir, id, attempt.into, attempt.remote);
      if (attempt.remote) void readAgain(dir, id);
      return { remains };
    });

  /** Story `id`'s PR was merged on GitHub outside Featra: it settles as a merge Featra made does. */
  const merged = createMergedOutside({ scan: scanDir, settle, ending, git, outside, gitCommand: deps.gitCommand, log });

  /** Why story `id`'s session takes no message, Send back or Resume now: it is merging or being abandoned. */
  const busy = (dir: string, id: string) => ending.busy(dir, id);

  return { merge, merged, busy };
}

export type StoryMerge = ReturnType<typeof createStoryMerge>;
