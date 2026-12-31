/**
 * What Merge to main waits on (STORY-14, ADR 0037), read fresh for an accepted feature: whether the base's tip (as
 * GitHub has it, when it is usable) is in the feature branch's history, whether they conflict, its PR, whether GitHub's
 * copy of the branch has commits this computer doesn't, whether the base's checkout has local changes the merge would
 * overwrite, and its checks at the commit its branch is at: CI on its PR, or the check command run here. Reading them
 * changes nothing on GitHub: a branch GitHub is behind on is pushed (`pushBehind`, never forced) by the periodic read
 * before it reads them, never by the read a merge makes. When the base has moved on, the Dev Lead leading the feature
 * is told once per base commit to merge it in with a merge commit, never a rebase; not while its PR is queued on GitHub.
 */
import {
  behindMessage,
  prCiOutcome,
  safeBranch,
  type FeatureChecks,
  type FeatureMergeFacts,
  type MergeRoute,
  type Notice,
} from "@featra/work-format";
import type { ChatManager } from "./chat-manager.ts";
import { baseInTheWay } from "./feature-base.ts";
import { aheadOn, byHandOf, onlyHereOf, type ByHand } from "./feature-by-hand.ts";
import { leadOf } from "./feature-lead.ts";
import type { FeatureChecksRunner } from "./feature-checks.ts";
import type { Landing } from "./feature-landing.ts";
import type { FeatureLook } from "./feature-look.ts";
import { byHandFacts, landingFacts } from "./feature-seen.ts";
import type { FeaturePrs } from "./feature-pr.ts";
import { githubRemote } from "./github-detect.ts";
import { prQueued } from "./github-merge.ts";
import type { FoundPr, GithubPrDeps } from "./github-prs.ts";
import type { MergeGit } from "./merge-git.ts";
import type { MergeRoutes } from "./merge-route.ts";
import { checksUnread, readChecks } from "./pr-ci.ts";

export interface FeatureFactsDeps extends GithubPrDeps {
  git: MergeGit;
  chats: Pick<ChatManager, "notify" | "list">;
  checks: Pick<FeatureChecksRunner, "verdict" | "request">;
  prs: Pick<FeaturePrs, "readNow" | "landing" | "reverted">;
  log: (message: string) => void;
}

/** The facts, and the commits they were judged at: a merge goes ahead only while both are where they were. */
export interface Judged {
  facts: FeatureMergeFacts;
  tip: string;
  /** How it merges by what GitHub answered then: the merge goes by this, and asks no second time (BUG-92). */
  route: MergeRoute;
  /** The base's tip the facts were read against: GitHub's when it is usable, else the local branch's. */
  baseTip: string | null;
  /** The base got the branch by hand: all there is to do is the Done card. */
  byHand?: ByHand;
}

const keyOf = (dir: string, id: string) => `${dir}\0${id}`;

export function createFeatureFacts(deps: FeatureFactsDeps) {
  const { git, chats, checks, prs, log } = deps;
  /** What each feature's Dev Lead was last told of each outcome: the base commit it was about, or the notice itself. */
  const told = new Map<string, string>();
  /** What the log last said of each feature, by what it was about: said again only when it changes. */
  const logged = new Map<string, string>();

  /** Posts `notice` to the feature's Dev Lead; false when none was found or the post failed. */
  function tell(dir: string, look: FeatureLook, notice: Omit<Notice, "story">): boolean {
    const lead = leadOf(chats, dir, look);
    if (!lead) return false;
    try {
      chats.notify(lead, { story: look.card.id, ...notice });
      return true;
    } catch (err) {
      log(`The Dev Lead couldn't be told about ${look.card.id}: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  /** Posts `notice` to the feature's Dev Lead, unless the last of its outcome it got was `about` the same. */
  function tellOnce(dir: string, look: FeatureLook, notice: Omit<Notice, "story">, about = notice.summary) {
    const key = `${keyOf(dir, look.card.id)}\0${notice.outcome}`;
    if (told.get(key) !== about && tell(dir, look, notice)) told.set(key, about);
  }

  /** Tells the feature's Dev Lead to merge the base in, once per commit the base is at, once the notice is posted. */
  const tellBehind = (dir: string, look: FeatureLook, baseTip: string, files: string[]) =>
    tellOnce(dir, look, { outcome: "behind main", summary: behindMessage(look.branch, look.base, files) }, baseTip);

  /** Logs `lines` on feature `id`, unless the last it said `about` the same was the same (BUG-122); none forgets it. */
  function sayOnce(dir: string, id: string, about: "unread" | "merged", lines: string[]) {
    const key = `${keyOf(dir, id)}\0${about}`;
    const said = lines.join("\n");
    if (logged.get(key) !== said) for (const line of lines) log(line);
    logged.set(key, said);
  }

  /**
   * Where the feature's checks stand at its tip: CI on its PR, or the check command here (started when due). Pending
   * while GitHub is needed first: what a run here found never stands in for CI (BUG-92).
   */
  async function checksAt(
    dir: string,
    look: FeatureLook,
    pr: FoundPr | null,
    route: MergeRoute,
  ): Promise<FeatureChecks> {
    if (route.via === "none") return "pending";
    if (route.via === "github" && route.checks === "ci") {
      const { id } = look.card;
      const unread = (...lines: string[]) => sayOnce(dir, id, "unread", lines);
      if (!look.card.pr || (pr && pr.head !== null && pr.head !== look.tip)) {
        unread();
        return "pending";
      }
      // Not the same as not passed (BUG-88): it is said, logged, and read again soon (feature-refresh.ts).
      if (!pr || pr.head === null) {
        unread(`${id}'s PR couldn't be read${pr ? ": GitHub gave no head commit" : ""}`);
        return "pr-unread";
      }
      const read = await readChecks(dir, { ...look.card, branch: look.branch }, pr, undefined, deps);
      if (checksUnread(read)) {
        unread(`${id}'s checks couldn't be read`);
        return "unread";
      }
      unread();
      const { passed } = prCiOutcome(read);
      return passed === true ? "passed" : passed === false ? "failed" : "pending";
    }
    const verdict = checks.verdict(dir, look.card.id, look.tip, look.config.checkCommand);
    if (verdict !== "pending") return verdict;
    void checks.request(dir, look.card.id, look.top, look.tip, look.config);
    // Read again: the run this read just started is running from its request on (BUG-63), not still to start.
    return checks.verdict(dir, look.card.id, look.tip, look.config.checkCommand);
  }

  /** Where feature `look`'s PR, just read as `pr`, stands for its base; not known while the remote isn't either. */
  async function landing(dir: string, look: FeatureLook, pr: FoundPr): Promise<Landing> {
    const remote = await githubRemote(dir, deps.gitCommand);
    return remote ? prs.landing(dir, look, remote.name, pr) : { pr: "unread" };
  }

  /**
   * That feature `look`'s base reverted it, whatever GitHub says of its PR (BUG-124); null when it didn't. So a merge
   * made by hand, or one GitHub doesn't tell of now, isn't taken for work that is still to merge.
   */
  async function reverted(dir: string, look: FeatureLook, usable: boolean) {
    const remote = usable ? await githubRemote(dir, deps.gitCommand) : null;
    const found = await prs.reverted(dir, look, remote?.name ?? null);
    return found && { pr: "reverted" as const, ...found };
  }

  const byHand = (dir: string, look: FeatureLook, routes: MergeRoutes) =>
    byHandOf(git, dir, look, routes, deps.gitCommand);
  const onlyHere = (dir: string, look: FeatureLook) => onlyHereOf(git, dir, look, deps.gitCommand);

  return {
    landing,
    reverted,
    byHand,
    onlyHere,

    /** What Merge to main waits on, read fresh, with GitHub when `routes` says it is usable. Pushes nothing. */
    async factsOf(dir: string, look: FeatureLook, routes: MergeRoutes): Promise<Judged> {
      const remote = routes.usable ? await githubRemote(dir, deps.gitCommand) : null;
      // Usable, yet its remote can't be read now: not known, never local.
      const lost: MergeRoute | null = routes.usable && !remote ? { via: "none", need: "unchecked" } : null;
      const route = lost ?? routes.of(look.config, look.card.pr);
      const found = remote && look.card.pr ? await prs.readNow(dir, look.card.id, look.card.pr) : null;
      const said: Landing = remote && found ? await prs.landing(dir, look, remote.name, found) : { pr: "unread" };
      const at = "into" in said || said.pr === "landed" ? said : ((await reverted(dir, look, routes.usable)) ?? said);
      // One GitHub said too little of is as one it didn't give: its checks say so.
      const pr = at.pr === "unread" ? null : found;
      const prFact = !remote ? null : !look.card.pr ? "none" : at.pr === "unread" ? "open" : at.pr;
      const local = await git.commitOf(look.top, `refs/heads/${look.base}`);
      // The base has it already, or reverted it, or its PR isn't for it: nothing else counts (no notice to merge the base in).
      if (at.pr === "landed" || at.pr === "elsewhere" || at.pr === "retargeted" || at.pr === "reverted")
        return { facts: landingFacts(look, at, routes.usable), tip: look.tip, baseTip: local, route };
      const baseTip = (remote ? await git.fetchTip(look.top, remote.name, look.base) : null) ?? local;
      const hand = await byHand(dir, look, routes);
      if (hand) return { facts: byHandFacts(look, hand), tip: look.tip, baseTip, route, byHand: hand };
      const moved = baseTip !== null && !(await git.isAncestor(look.top, baseTip, look.tip));
      // A queued one GitHub brings together with the base itself, and a commit now would take it out (BUG-113).
      const queued = moved && at.pr === "open" && pr ? await prQueued(dir, pr.url, deps) : false;
      const behind = moved && queued !== true;
      const tree = behind && baseTip ? await git.mergeTree(look.top, baseTip, look.tip) : { tree: "" };
      const conflicts = "conflicts" in tree;
      // Not while GitHub doesn't say whether it is queued: the next read tells.
      if (behind && baseTip && queued !== null) tellBehind(dir, look, baseTip, conflicts ? tree.conflicts : []);
      const remoteAhead = remote !== null && (await aheadOn(git, look, remote));
      const busy = local ? await baseInTheWay(git, look, local, [look.tip, ...(baseTip ? [baseTip] : [])]) : [];
      const facts: FeatureMergeFacts = {
        base: look.base,
        branch: look.branch,
        behind,
        conflicts,
        pr: prFact,
        remoteAhead,
        baseBusy: busy.length > 0,
        checks: await checksAt(dir, look, pr, route),
        ...(route.via === "none" ? { github: route.need } : {}),
      };
      return { facts, tip: look.tip, baseTip, route };
    },

    /** Pushes the feature branch, never forced, when GitHub's copy is behind it; the periodic read does, before it reads. */
    async pushBehind(dir: string, look: FeatureLook): Promise<void> {
      const remote = await githubRemote(dir, deps.gitCommand);
      if (!remote || !safeBranch(look.branch)) return;
      const there = await git.fetchTip(look.top, remote.name, look.branch);
      if (there === null || there === look.tip || !(await git.isAncestor(look.top, there, look.tip))) return;
      const ref = `refs/heads/${look.branch}`;
      const pushed = await git.git(look.top, ["push", "--quiet", remote.name, `${ref}:${ref}`]);
      if (pushed.code !== 0) log(`${look.branch} couldn't be pushed: ${pushed.stderr.trim()}`);
    },

    tell,
    tellOnce,
    sayOnce,

    forget(dir: string) {
      for (const kept of [told, logged])
        for (const key of kept.keys()) if (key.startsWith(keyOf(dir, ""))) kept.delete(key);
    },
  };
}
