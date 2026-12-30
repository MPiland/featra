/**
 * Starting an approved feature (STORY-52, ADR 0024): `feature/<N>-<slug>` is made from the base branch and the feature
 * is active on it. Featra's own card-only bookkeeping commit is built with git plumbing and published to a branch with
 * no checkout, so no hook runs and nothing in the user's checkout is touched (no switch, no file, no index): the
 * updated card becomes a blob, a temporary index seeded from the base commit's tree takes that one path, `write-tree`
 * and `commit-tree` make the commit, and `update-ref` creates the branch only if it doesn't exist. Never pushed.
 * Ownership then moves by the ordinary rules (`ownerOf`): a started feature, and its stories, belong to its branch.
 * It runs in the card lane and is all or nothing: nothing is published until the last step, an object left behind is
 * unreferenced, and a branch somebody else made is never deleted.
 */
import {
  existingBranchOf,
  featureBranchName,
  notStartableReason,
  ownerUnreadReason,
  parseCard,
  serializeCard,
  startedFeature,
  startMessage,
  toIso,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { commitCard } from "./card-commit.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import { failed, runGit, type GitOptions, type Run } from "./git-run.ts";
import { excludeTempFiles } from "./info-exclude.ts";
import { mustMove } from "./own-commits.ts";
import { plainError } from "./plain-error.ts";
import { SLOW_MS, timed } from "./slow-log.ts";
import type { Scan } from "./work-scan.ts";

export const START_MESSAGES = {
  notProject: "This folder isn't a Featra project in git.",
  noBranch: (base: string) => `There's no ${base} branch. Create it, or set baseBranch in .featra/config.yaml.`,
  exists: (id: string, branch: string) => `${id} already has a branch, ${branch}.`,
  remoteExists: (id: string, branch: string) =>
    `${id} already has a remote branch, ${branch}. Switch the project to it instead.`,
  notApprovedOnBase: (id: string, base: string) => `${id} isn't approved on ${base} yet. Commit it there first.`,
  failed: (id: string, why: string) => `Couldn't start ${id}; nothing was changed. ${why}`,
} as const;

export interface FeatureStartDeps {
  scan: (dir: string) => Promise<Scan | null>;
  /** The scan Start decides on, which throws why the project can't be read (BUG-111); `scan` when not given. */
  read?: (dir: string) => Promise<Scan | null>;
  now: () => Date;
  /** The lane every card write goes through; the server shares one. */
  lane?: CardLane;
  /** The git command (default `git`). */
  gitCommand?: string;
  /** How git is run: runGit, unless a test stands in for another git letting go of a lock. */
  run?: typeof runGit;
  /** A seam for tests: runs just before the branch is created, when everything else is ready. */
  beforeBranch?: () => Promise<void>;
  /** The host's log: each step of a Start that took `SLOW_MS` or more is written there (BUG-67). */
  log?: (message: string) => void;
}

export interface StartResult {
  branch: string;
}

/** A remote-tracking ref without its remote's name: `refs/remotes/origin/feature/5-x` is `feature/5-x`. */
function remoteBranches(refs: string[]): { ref: string; branch: string }[] {
  return refs.flatMap((full) => {
    const rest = full.slice("refs/remotes/".length);
    const branch = rest.slice(rest.indexOf("/") + 1);
    return rest.includes("/") && branch !== "HEAD" ? [{ ref: rest, branch }] : [];
  });
}

export function createFeatureStart({
  scan: scanDir,
  read = scanDir,
  now,
  lane = createCardLane(),
  gitCommand = "git",
  run = runGit,
  beforeBranch,
  log = () => {},
}: FeatureStartDeps) {
  const git = (root: string, args: string[], options?: GitOptions) => run(gitCommand, root, args, options);
  const must = async (root: string, args: string[], options?: GitOptions): Promise<Run> => {
    const r = await git(root, args, options);
    if (r.code !== 0) throw failed(`git ${args[0] ?? ""}`, r);
    return r;
  };
  /** What git says of feature `id`, owned at `path`: the base branch, the feature as it has it, and its new branch. */
  async function readGit(top: string, base: string, id: string, path: string) {
    // Git answers here, not the scan, which may be reusing what git said earlier. The three reads go at once: each git
    // is a new process, which a busy Windows machine can take most of a second to start (BUG-81).
    const [found, committed, allRefs] = await Promise.all([
      git(top, ["rev-parse", "--verify", "-q", `refs/heads/${base}^{commit}`]),
      // The feature as the base branch has it (what Approve committed), not whatever main's working tree holds now:
      // the branch is named from it, and it is what the new commit changes.
      git(top, ["show", `refs/heads/${base}:${path}`]),
      git(top, ["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes"]),
    ]);
    if (found.code !== 0) throw new ApiError(START_MESSAGES.noBranch(base));
    const onBase = committed.code === 0 ? parseCard(committed.stdout, path) : undefined;
    if (notStartableReason(onBase, id) !== null || !onBase)
      throw new ApiError(START_MESSAGES.notApprovedOnBase(id, base));
    const branch = featureBranchName(onBase);

    if (allRefs.code !== 0) throw failed("git for-each-ref", allRefs);
    const refs = allRefs.stdout.split(/\r?\n/).filter(Boolean);
    const local = refs.filter((r) => r.startsWith("refs/heads/")).map((r) => r.slice("refs/heads/".length));
    const existing = local.includes(branch) ? branch : existingBranchOf(id, local);
    if (existing !== null) throw new ApiError(START_MESSAGES.exists(id, existing));
    const remote = remoteBranches(refs.filter((r) => r.startsWith("refs/remotes/")));
    const onRemote = remote.find((r) => r.branch === branch || existingBranchOf(id, [r.branch]) !== null);
    if (onRemote) throw new ApiError(START_MESSAGES.remoteExists(id, onRemote.ref));
    return { onBase, branch };
  }

  async function start(dir: string, id: string, by: string): Promise<StartResult> {
    const step = <T>(what: string, work: () => Promise<T>) => timed(log, `Start ${id}: ${what}`, work);
    const scan = await step("reading the cards", () => read(dir));
    const top = scan?.collected.paths.top;
    if (!scan || !top) throw new ApiError(START_MESSAGES.notProject);
    const owned = scan.resolution.cards.find((c) => c.card.id === id);
    // A stale copy shown while the owner's can't be read never makes the feature look startable (BUG-24).
    const refusal = owned?.ownerUnread ? ownerUnreadReason(id) : notStartableReason(owned?.card, id);
    if (refusal !== null || !owned) throw new ApiError(refusal ?? "That card is gone.");

    const base = scan.collected.config.baseBranch;
    const { onBase, branch } = await step("reading git", () => readGit(top, base, id, owned.path));

    const started = startedFeature(onBase, by, toIso(now()));
    try {
      const [{ commit }] = await step("making its commit", () =>
        Promise.all([
          commitCard(must, top, `refs/heads/${base}`, owned.path, serializeCard(started), startMessage(started)),
          // Agents work on the feature's branch too, and may add everything they find (BUG-134).
          excludeTempFiles(must, top, log),
        ]),
      );
      await beforeBranch?.();
      // The empty old value makes this create-only: it fails if the branch exists by now, and then it isn't ours to touch.
      await step("creating its branch", () => mustMove(git, top, ["update-ref", `refs/heads/${branch}`, commit, ""]));
    } catch (err) {
      const raced = await git(top, ["rev-parse", "--verify", "-q", `refs/heads/${branch}`]).catch(() => null);
      if (raced?.code === 0) throw new ApiError(START_MESSAGES.exists(id, branch));
      const why = plainError(err);
      throw new ApiError(START_MESSAGES.failed(id, why.message), why.detail);
    }
    await step("reading the cards again", () => scanDir(dir));
    return { branch };
  }

  return {
    /** Starts approved feature `id` as `by` (`user`, or `session:<chat>`): its branch, active, unpushed. */
    start: (dir: string, id: string, by: string): Promise<StartResult> => {
      const asked = performance.now();
      return lane.exclusive(() => {
        const waited = Math.round(performance.now() - asked);
        if (waited >= SLOW_MS) log(`Start ${id}: waited ${waited} ms for other card writes`);
        return start(dir, id, by);
      });
    },
  };
}

export type FeatureStart = ReturnType<typeof createFeatureStart>;
