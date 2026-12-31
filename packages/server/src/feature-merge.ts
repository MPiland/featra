/**
 * Merge to main (STORY-14, STORY-70, ADR 0037): an accepted feature, every story and bug under it Done or Cancelled,
 * merges into the base branch with a merge commit, by the user's click only, once nothing stops it (feature-end.ts). Approve merges a finished feature not accepted yet the
 * same way, with the user's Accept carried in the Done card. It shares STORY-12's merge path: on GitHub its PR merges
 * with `gh pr merge --merge --match-head-commit` at the commit its checks passed on, and the Done card is then
 * committed onto the base as GitHub has it (merge-settle's `cardOnBranch`); else the merge commit is made by plumbing
 * with the Done card in it and published to the base. The merge goes ahead, in the card lane, only while the feature
 * branch and the base are at the commits its facts were judged at (`Judged`); else it is refused and nothing is done.
 * The user's checkout of the base moves only by fast-forward, which git refuses when a local change is in the way; that
 * is found before anything is done (feature-base.ts). Never squash, rebase or force. Once the base has the feature, its
 * cards are the base's (ADR 0002), and the feature is Done. A PR merged on GitHub outside Featra settles the same way
 * (`merged`), once only, and only when it merged at the commit the branch is at here. When `gh` fails after GitHub
 * merged, GitHub's own word decides: the PR is read again, and a merge there settles as Featra's.
 */
import {
  acceptedFeature,
  checksUnknown,
  doneFeature,
  evidenceState,
  featureAcceptRefusal,
  featureItemsRefusal,
  FEATURE_END_MESSAGES,
  GITHUB_NEEDS,
  type FeatureMergeFacts,
  mergeCommitMessage,
  mergeStateOf,
  serializeCard,
  toIso,
  withFeatureAccepted,
} from "@featra/work-format";
import { ApiError, ProjectUnread } from "./api-error.ts";
import type { CardLane } from "./card-lane.ts";
import { baseInTheWay } from "./feature-base.ts";
import type { ByHand } from "./feature-by-hand.ts";
import type { Judged } from "./feature-facts.ts";
import { githubRemote, type GithubRemote } from "./github-detect.ts";
import { mergePr, prMergeable, prQueued } from "./github-merge.ts";
import type { GithubPrDeps } from "./github-prs.ts";
import type { Landing } from "./feature-landing.ts";
import { lookAtLanded, needLanded, type FeatureLook } from "./feature-look.ts";
import type { FeaturePrs } from "./feature-pr.ts";
import type { MergeGit } from "./merge-git.ts";
import { whereWent } from "./merged-elsewhere.ts";
import { AskedWait, BaseWait, githubNeeded, GithubWait, QueuedWait } from "./merge-route.ts";
import { cardOn, cardOnBranch, SETTLE_NOTES, type MergeResult } from "./merge-settle.ts";
import type { Reverted } from "./revert-judge.ts";
import type { Scan } from "./work-scan.ts";

export interface FeatureMergeDeps extends GithubPrDeps {
  scan: (dir: string) => Promise<Scan | null>;
  /** The scan an action decides on, which throws why the project can't be read (BUG-115); `scan` by default. */
  read?: (dir: string) => Promise<Scan | null>;
  git: MergeGit;
  lane: CardLane;
  now: () => Date;
  prs: Pick<FeaturePrs, "readNow" | "landing" | "reverted">;
  /** What the merge waits on, read fresh, the commits it was judged at, and how it merges. */
  check: (dir: string, look: FeatureLook) => Promise<Judged>;
}

export const MERGE_NOTES = {
  checkedOut: (branch: string, base: string) =>
    `${branch} is still open in the project, so its cards stay there. Switch the project to ${base}.`,
  failed: "Couldn't merge.",
} as const;

const keyOf = (dir: string, id: string) => `${dir}\0${id}`;

/** A merge refused only because the feature's checks still run: a wait, not a verdict (BUG-63). */
export class ChecksStillRunning extends ApiError {
  constructor(blocked: string | null) {
    super(blocked ?? FEATURE_END_MESSAGES.running);
  }
}

/** A merge refused because only the user can say whether the base reverted the feature (BUG-124): Approve is their Accept. */
export class AcceptOnly extends ApiError {}

/** A merge refused because GitHub didn't give the PR, or `checksOnly` its checks: it says nothing of them (BUG-88). */
const githubUnread = (checksOnly = false) => {
  const m = FEATURE_END_MESSAGES;
  return checksOnly ? new GithubWait(m.unreadClick, m.unread) : new GithubWait(m.prUnreadClick, m.prUnread);
};

/** GitHub took the merge, and then didn't give the PR: it may be merged. */
const askedUnread = () => new AskedWait(FEATURE_END_MESSAGES.prUnreadClick, FEATURE_END_MESSAGES.prUnread);

/** GitHub took the merge into `base` and has it queued. */
const queuedFor = (base: string) =>
  new QueuedWait(FEATURE_END_MESSAGES.prQueuedClick(base), FEATURE_END_MESSAGES.prQueued);

/** A merge refused because the feature's PR isn't for `base` (BUG-113): it goes into another branch, or went there. */
const notForBase = (at: { pr: "retargeted" | "elsewhere"; into: string }, base: string) => {
  const m = FEATURE_END_MESSAGES;
  if (at.pr === "elsewhere") return new ApiError(m.prElsewhere(at.into, base));
  return new BaseWait(m.prBase(at.into, base));
};

/** A merge refused because the base reverted feature `look` (BUG-124). */
const revertedRefusal = ({ base, branch }: FeatureLook, { seems, unsure, undone }: Reverted) => {
  const m = FEATURE_END_MESSAGES;
  return new ApiError(undone ? m.bringBackUndone(branch) : m.reverted(base, seems, !unsure));
};

/** Whether only the checks stop the merge `facts` are of: as passed, nothing else would. */
const waitsOnChecks = (facts: FeatureMergeFacts) => mergeStateOf({ ...facts, checks: "passed" }).mergeable;

/** What stays to do after the merge: a checkout of the feature branch keeps its cards there. */
const leftover = (look: FeatureLook) => (look.root ? [MERGE_NOTES.checkedOut(look.branch, look.base)] : []);

export function createFeatureMerge(deps: FeatureMergeDeps) {
  const { scan: scanDir, read = scanDir, git, lane, now } = deps;
  const merging = new Set<string>();

  /**
   * The feature read fresh: in progress with its branch, accepted (or for Approve, `approve`, not accepted yet), and
   * finished, every story and bug under it Done or Cancelled; throws why not.
   */
  async function ready(dir: string, id: string, approve: boolean): Promise<FeatureLook> {
    const look = await needLanded(git, await read(dir), id);
    if (!approve && !acceptedFeature(look.card)) throw new ApiError(FEATURE_END_MESSAGES.notAccepted(id));
    const cards = look.scan.resolution.cards.map((c) => c.card);
    const why = approve
      ? featureAcceptRefusal(look.card, id, cards, look.config)
      : featureItemsRefusal(id, cards, look.config);
    if (why !== null) throw new ApiError(why);
    return look;
  }

  /** The feature read fresh in the lane, refused unless its branch is still at the commit it was judged at. */
  async function unmoved(dir: string, id: string, judged: Judged, approve: boolean): Promise<FeatureLook> {
    const look = await ready(dir, id, approve);
    if (look.tip !== judged.tip) throw new ApiError(FEATURE_END_MESSAGES.moved(look.branch));
    return look;
  }

  /** Refuses, before anything is done, when the base's checkout has a local change the merge would overwrite. */
  async function baseReady(look: FeatureLook, from: string, to: string[]) {
    if ((await baseInTheWay(git, look, from, to)).length > 0) {
      throw new ApiError(FEATURE_END_MESSAGES.baseBusy(look.base));
    }
  }

  /** The Done card, with the user's Accept in it first when the merge is their Approve (STORY-70). */
  const done = (look: FeatureLook, pr: string | null, approve: boolean) => {
    const at = toIso(now());
    const card = approve ? withFeatureAccepted(look.card, "user", at) : look.card;
    return serializeCard(doneFeature(card, look.branch, look.base, pr ?? look.card.pr, "system", at));
  };

  /** The merge commit into the base, with the Done card in it, made and published in the lane. */
  const mergeLocally = (dir: string, id: string, judged: Judged, approve: boolean) =>
    lane.exclusive(async () => {
      const look = await unmoved(dir, id, judged, approve);
      const old = await git.commitOf(look.top, `refs/heads/${look.base}`);
      if (!old) throw new ApiError(MERGE_NOTES.failed);
      if (old !== judged.baseTip) throw new ApiError(FEATURE_END_MESSAGES.moved(look.base));
      if (!(await git.isAncestor(look.top, old, look.tip))) throw new ApiError(FEATURE_END_MESSAGES.behind(look.base));
      await baseReady(look, old, [look.tip]);
      const message = mergeCommitMessage(look.card);
      const made = await git.mergeCommit(look.top, {
        parents: [old, look.tip],
        path: look.path,
        text: done(look, null, approve),
        message,
      });
      if ("conflicts" in made) throw new ApiError(FEATURE_END_MESSAGES.conflicts(look.base));
      if (!(await git.publish(look.top, look.base, made.commit, old))) {
        throw new ApiError(FEATURE_END_MESSAGES.baseBusy(look.base));
      }
      await scanDir(dir);
      return { remains: leftover(look) };
    });

  /**
   * The Done card committed onto the base as GitHub has it, after its PR merged there; what stays to do. Only for a
   * feature the user accepted, or is approving (`approve`), and only while its branch is where `judged` found it, so no
   * later commit is left out of a Done feature (BUG-122): moved, a later read judges it again. `click` when the user
   * waits for the answer. `also` as in `cardOnBranch`. No `pr` for one that the base got by hand (BUG-139), which goes
   * only onto a base that has the branch, and no `remote` where that is only here.
   */
  async function settleNow(
    dir: string,
    judged: FeatureLook,
    remote: GithubRemote | null,
    pr: string | null,
    { approve, also, click = false }: { approve: boolean; also?: string; click?: boolean },
  ): Promise<MergeResult> {
    const m = FEATURE_END_MESSAGES;
    const { id } = judged.card;
    // Merged, but the project can't be read just now (BUG-115): a later read settles it.
    const scan = await read(dir).catch((err: unknown) => {
      if (err instanceof ProjectUnread) return err;
      throw err;
    });
    // An accepted one that came by hand waits for a click each time: no later read settles it.
    const again = pr === null && !approve;
    const later = again ? m.notDone : m.settleLater(judged.base);
    if (scan instanceof ProjectUnread) return { remains: [`${later} ${scan.message}`] };
    const look = await lookAtLanded(git, scan, id);
    if (!look || !(approve || evidenceState(look.card).accepted)) return { remains: [] };
    const there = await cardOn(git, look.top, look.base, look.path);
    if (there?.status === "done" && there.history.some((e) => e.field === "merged")) return { remains: [] };
    // An accepted feature can have got a new story since: it is Done only once that is too (ADR 0037).
    const cards = look.scan.resolution.cards.map((c) => c.card);
    const open = featureItemsRefusal(id, cards, look.config);
    if (open !== null) return { remains: [open] };
    /** The branch moved meanwhile. */
    const moved = () => {
      if (click && pr === null) throw new ApiError(m.moved(look.branch));
      return { remains: click ? [m.prMergedBehind] : [] };
    };
    if (look.tip !== judged.tip) return moved();
    const gone: { by: Reverted | null; back: boolean } = { by: null, back: false };
    // Asked once the base is fetched: a revert that landed since stops it too (BUG-124), and so does a base set back.
    const still = async (made: string) =>
      (await git.commitOf(look.top, `refs/heads/${look.branch}`)) === judged.tip &&
      !(gone.back = pr === null && !(await git.isAncestor(look.top, judged.tip, made))) &&
      (gone.by = await deps.prs.reverted(dir, look, remote?.name ?? null)) === null;
    const card = { path: look.path, text: done(look, pr, approve), id };
    const local = await git.commitOf(look.top, `refs/heads/${look.base}`);
    const made = await cardOnBranch(git, look.top, remote?.name ?? null, look.base, card, { also, still });
    if ("why" in made) {
      // The base couldn't take the card now: Featra settles it on a later read (feature-end.ts), with the Accept.
      if (gone.by && click) throw revertedRefusal(look, gone.by);
      if (gone.back) {
        if (click) throw new ApiError(m.moved(look.base));
        return { remains: [] };
      }
      if (made.why === "moved") return moved();
      if (made.why === "apart") return { remains: [(again ? SETTLE_NOTES.feature : SETTLE_NOTES.apart)(look.base)] };
      if (made.why === "missing") return { remains: [made.note], agent: [made.agent] };
      const to = [look.tip, ...(made.commit ? [made.commit] : [])];
      const busy = local !== null && (await baseInTheWay(git, look, local, to)).length > 0;
      const inTheWay = click ? m.baseBusy(look.base) : m.settleBusy(look.base);
      return { remains: [busy ? inTheWay : later] };
    }
    await scanDir(dir);
    const ahead = made.ahead === null ? [] : [SETTLE_NOTES.ahead(look.base, made.ahead)];
    return { remains: [...ahead, ...leftover(look)] };
  }

  /** Where feature `look`'s PR at `url` stands once Featra asked GitHub to merge it, read again: its base may have changed. */
  async function landingAfter(dir: string, look: FeatureLook, remote: string, url: string): Promise<Landing> {
    const pr = await deps.prs.readNow(dir, look.card.id, url);
    const at = pr ? await deps.prs.landing(dir, look, remote, pr) : null;
    if (at && at.pr !== "open") return at;
    const went = await whereWent(git, look.top, remote, look.base, null, look.tip);
    return { pr: went === "arrived" ? "landed" : (at?.pr ?? "unread") };
  }

  /** `settleNow` for the user's click, which waits for the answer. */
  const settleClick = async (...[dir, look, remote, pr, as]: Parameters<typeof settleNow>) => {
    const { remains } = await settleNow(dir, look, remote, pr, { ...as, click: true });
    return { remains };
  };

  /** The feature's PR merged on GitHub, at the commit its checks passed on, in the lane; what stays to do. */
  const mergeOnGithub = (dir: string, id: string, judged: Judged, approve: boolean) =>
    lane.exclusive(async () => {
      const look = await unmoved(dir, id, judged, approve);
      if (!look.card.pr) throw new ApiError(FEATURE_END_MESSAGES.noPr);
      const remote = await githubRemote(dir, deps.gitCommand);
      if (!remote) throw githubNeeded("unchecked");
      const pr = await deps.prs.readNow(dir, id, look.card.pr);
      if (!pr) throw githubUnread();
      const at = await deps.prs.landing(dir, look, remote.name, pr);
      if (at.pr === "landed") return settleClick(dir, look, remote, pr.url, { approve, also: at.also });
      if (at.pr === "closed") throw new ApiError(FEATURE_END_MESSAGES.prClosed);
      if (at.pr === "reverted") throw revertedRefusal(look, at);
      if ("into" in at) throw notForBase(at, look.base);
      if (at.pr === "unread" || pr.head === null) throw githubUnread();
      if (pr.head !== judged.tip) throw new ApiError(FEATURE_END_MESSAGES.moved(look.branch));
      // Asked for already: GitHub merges it by itself.
      if (await prQueued(dir, pr.url, deps)) throw queuedFor(look.base);
      const local = await git.commitOf(look.top, `refs/heads/${look.base}`);
      if (!local) throw new ApiError(MERGE_NOTES.failed);
      await baseReady(look, local, [judged.tip, ...(judged.baseTip ? [judged.baseTip] : [])]);
      if ((await prMergeable(dir, pr.url, deps)) === "CONFLICTING") {
        throw new ApiError(FEATURE_END_MESSAGES.conflicts(look.base));
      }
      const outcome = await mergePr(dir, pr.url, judged.tip, deps);
      // `gh` can fail after GitHub merged (a timeout, a dropped connection): GitHub's own word decides, read again.
      const after = await landingAfter(dir, look, remote.name, pr.url);
      if (after.pr === "elsewhere" || (after.pr === "retargeted" && outcome === null))
        throw notForBase(after, look.base);
      if (after.pr === "reverted") throw revertedRefusal(look, after);
      if (outcome !== null && after.pr !== "landed") {
        throw new ApiError("error" in outcome ? outcome.error : FEATURE_END_MESSAGES.conflicts(look.base));
      }
      if (after.pr === "unread") throw askedUnread();
      if (after.pr === "closed") throw new ApiError(FEATURE_END_MESSAGES.prClosed);
      if (after.pr === "open") throw queuedFor(look.base);
      return settleClick(dir, look, remote, pr.url, { approve });
    });

  /** Runs `work` for feature `id` unless a merge of it already runs. */
  async function once<T>(dir: string, id: string, work: () => Promise<T>): Promise<T> {
    const key = keyOf(dir, id);
    if (merging.has(key)) throw new ApiError(FEATURE_END_MESSAGES.merging(id));
    merging.add(key);
    try {
      return await work();
    } finally {
      merging.delete(key);
    }
  }

  return {
    /**
     * Merges feature `id` to the base, once nothing stops it: on GitHub, or with git for a local one (`mergeRoute`). For
     * Approve (`approve`, STORY-70) the feature is finished but not accepted yet, and the Done card carries the
     * user's Accept: nothing is committed to its branch first, so the merge stays at the commit its checks passed on.
     */
    merge: (dir: string, id: string, approve = false): Promise<{ remains: string[] }> =>
      once(dir, id, async () => {
        const judged = await deps.check(dir, await ready(dir, id, approve));
        const state = mergeStateOf(judged.facts);
        if (!state.mergeable) {
          if (state.acceptOnly) throw new AcceptOnly(state.blocked ?? undefined);
          const { checks, github } = judged.facts;
          if (github && state.blocked === GITHUB_NEEDS[github].waiting) throw githubNeeded(github);
          if (checks === "running" && waitsOnChecks(judged.facts)) throw new ChecksStillRunning(state.blocked);
          if (checksUnknown(checks) && waitsOnChecks(judged.facts)) throw githubUnread(checks === "unread");
          throw new ApiError(state.blocked ?? MERGE_NOTES.failed);
        }
        const { byHand } = judged;
        if (byHand) {
          const settle = async () =>
            settleClick(dir, await unmoved(dir, id, judged, approve), byHand.remote, null, { approve });
          return lane.exclusive(settle);
        }
        // The route the facts were judged by, never asked again: GitHub going away since can't turn it local (BUG-92).
        const local = judged.route.via === "local";
        return local ? mergeLocally(dir, id, judged, approve) : mergeOnGithub(dir, id, judged, approve);
      }),

    /**
     * Feature `look`'s PR was merged on GitHub outside Featra, at the commit its branch is at, or the base has its work
     * otherwise: it settles as Featra's, with the user's Accept when it is one they approved (`approve`) whose settling
     * failed. `also` as in `cardOnBranch`; `byHand` for one that the base got without a PR.
     */
    async merged(
      dir: string,
      look: FeatureLook,
      url: string | null,
      approve = false,
      { also, byHand }: { also?: string; byHand?: ByHand } = {},
    ): Promise<MergeResult> {
      const { id } = look.card;
      if (merging.has(keyOf(dir, id))) return { remains: [] };
      const remote = byHand ? byHand.remote : await githubRemote(dir, deps.gitCommand);
      if (!remote && !byHand) return { remains: [] };
      const settle = () => lane.exclusive(() => settleNow(dir, look, remote, url, { approve, also }));
      return once(dir, id, settle);
    },

    /** Whether feature `id` is merging now. */
    isMerging: (dir: string, id: string) => merging.has(keyOf(dir, id)),
  };
}

export type FeatureMerge = ReturnType<typeof createFeatureMerge>;
