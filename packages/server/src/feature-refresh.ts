/**
 * Reading a project's finished features again (STORY-14, STORY-70, ADR 0037): on the PR interval, on focus, and when
 * their branch or the base moves. A finished feature's PR opens when that is on; then whether the base is in its
 * history, whether they conflict, its PR, and its checks at the commit its branch is at are read. A PR merged on GitHub
 * is read first, so a pull of the base afterwards doesn't hide it: at the commit the branch is at here, it settles as
 * Featra's own once the user accepted or approved it (feature-approvals.ts), and its Dev Lead is told what stays to do;
 * else it waits, saying why. A feature the user accepted by passing every UAT scenario (STORY-94) has its PR opened
 * whether or not that is on, and merges on its own once nothing stops it, as Approve's merge does; until then, or when
 * its checks fail, its facts say why. A try that fails is kept as its note, and so is a merge that leaves its branch
 * checked out, its card there still In Progress, so the Work list and the card say what stays to do.
 */
import {
  checksUnknown,
  mergeStateOf,
  needPasses,
  OUTSIDE_COPY,
  PR_STAGE_COPY,
  revertedNotice,
  uatMerges,
  type FeatureMergeFacts,
} from "@featra/work-format";
import type { CheckSettings } from "./check-settings.ts";
import type { FeatureApprovals } from "./feature-approvals.ts";
import type { ByHand } from "./feature-by-hand.ts";
import type { createFeatureFacts } from "./feature-facts.ts";
import type { Landing } from "./feature-landing.ts";
import { lookAt, lookAtLanded, type FeatureLook } from "./feature-look.ts";
import type { FeatureMerge } from "./feature-merge.ts";
import { leftover } from "./feature-merge-notes.ts";
import type { FeaturePrs } from "./feature-pr.ts";
import type { FeatureReverts } from "./feature-reverted.ts";
import { forAgent } from "./folder-missing.ts";
import { byHandFacts, landingFacts, seenOf } from "./feature-seen.ts";
import type { MergeGit } from "./merge-git.ts";
import { MergeWait, mergeRoutes } from "./merge-route.ts";
import { cardOn, toldAgent } from "./merge-settle.ts";
import type { OutsideLeft } from "./outside-item.ts";
import type { OutsideMerges } from "./outside-merges.ts";
import { loggedError, plainError } from "./plain-error.ts";
import type { Scan } from "./work-scan.ts";

export const keyOf = (dir: string, id: string) => `${dir}\0${id}`;

/** The finished features in `scan` the user hasn't accepted yet: those an approval waits on. */
export const waitingIn = (scan: Scan) =>
  new Set(
    seenOf(scan)
      .features.filter((f) => !f.accepted)
      .map((f) => f.id),
  );

/**
 * Whether what the review screen shows changed; `unread` when it did, and GitHub is to be read again soon (BUG-160).
 */
type Changed = boolean | "unread";

/** How a feature's work got to its base: `also` as in `cardOnBranch`, or `byHand`, without a PR. */
type Arrived = { also?: string; byHand?: ByHand };

/**
 * What the merge of a feature accepted at UAT left to say: it merged, with what stays to do, or why it failed.
 * `onlyHere` while GitHub's base doesn't have what was merged (BUG-151).
 */
export type UatNote = { merged: string; onlyHere?: true } | { error: string };

export interface FeatureRefreshDeps {
  scan: (dir: string) => Promise<Scan | null>;
  git: MergeGit;
  settings: Pick<CheckSettings, "github" | "githubUse">;
  log: (message: string) => void;
  merges: Pick<FeatureMerge, "merge" | "merged" | "isMerging">;
  prs: Pick<FeaturePrs, "open" | "mayOpen" | "record" | "readNow" | "noteOf" | "elsewhereOf">;
  read: Pick<
    ReturnType<typeof createFeatureFacts>,
    "factsOf" | "pushBehind" | "tell" | "tellOnce" | "sayOnce" | "landing" | "reverted" | "byHand" | "onlyHere"
  >;
  reverts: Pick<FeatureReverts, "tellOnce" | "prune">;
  /** The Inbox's items of what merged on GitHub (BUG-113). */
  outside?: Pick<OutsideMerges, "set" | "drop">;
  approvals: Pick<FeatureApprovals, "has" | "prune">;
  /** The facts last read, by `keyOf`. */
  facts: Map<string, FeatureMergeFacts>;
  /** The notes the merges after UAT left, by `keyOf`. */
  notes: Map<string, UatNote>;
  /** Whether GitHub was usable at each project's last read. */
  usable: Map<string, boolean>;
  closed: () => boolean;
  /** Pushes `dir`'s scan to its watchers. */
  push: (dir: string) => Promise<unknown>;
}

export function createFeatureRefresh(deps: FeatureRefreshDeps) {
  const { scan: scanDir, git, settings, log, merges, prs, read, approvals, facts, notes, usable, closed, push } = deps;
  const { outside, reverts } = deps;

  /**
   * Settles feature `look`, merged outside Featra; its Dev Lead is told once what stays to do. Whether that is so as
   * GitHub couldn't be read.
   */
  async function settleOutside(dir: string, look: FeatureLook, url: string | null, approve: boolean, how: Arrived) {
    const result = await merges.merged(dir, look, url, approve, how);
    const { remains, unread = false } = result;
    if (remains.length === 0) return unread;
    const { id } = look.card;
    read.sayOnce(
      dir,
      id,
      "merged",
      remains.map((note) => `${id} merged ${how.byHand ? "by hand" : "on GitHub"}: ${note}`),
    );
    read.tellOnce(dir, look, { outcome: "merged", summary: forAgent(toldAgent(result).join(" ")) });
    return unread;
  }

  /**
   * Opens the PR of a finished feature that has none, when that is on: its CI runs before Approve (STORY-70). A feature
   * accepted at UAT gets its PR either way: its merge waits on it (STORY-94).
   */
  async function openPr(dir: string, look: FeatureLook): Promise<FeatureLook> {
    if (look.card.pr || !(look.config.openFeaturePrs || uatMerges(look.card))) return look;
    if (!(await prs.mayOpen(dir, look)) || closed()) return look;
    const url = await prs.open(dir, look, true);
    // Closed meanwhile: nothing more is read or written (a scan now would open the project's index again).
    if (url === null || closed()) return look;
    await prs.record(dir, look.card.id, url);
    if (closed()) return look;
    return (await lookAt(git, await scanDir(dir), look.card.id)) ?? look;
  }

  /** Keeps `next` as feature `key`'s facts; whether they changed. */
  function keep(key: string, next: FeatureMergeFacts): boolean {
    const same = JSON.stringify(facts.get(key)) === JSON.stringify(next);
    facts.set(key, next);
    return !same;
  }

  /** Keeps `next` as feature `key`'s note after UAT, or forgets it; whether it changed. */
  function setNote(key: string, next: UatNote | null): boolean {
    const same = JSON.stringify(notes.get(key) ?? null) === JSON.stringify(next);
    if (next) notes.set(key, next);
    else notes.delete(key);
    return !same;
  }

  /**
   * Feature `look`, merged already: one whose branch is still checked out keeps its card there, In Progress, so the note
   * says it merged and what stays to do (BUG-147). Whether that changed.
   */
  async function mergedNote(dir: string, look: FeatureLook): Promise<boolean> {
    const [merged] = leftover(look);
    const lacks = merged !== undefined && usable.get(dir) === true && (await read.onlyHere(dir, look));
    const note = merged === undefined ? null : { merged, ...(lacks ? { onlyHere: true as const } : {}) };
    return setNote(keyOf(dir, look.card.id), note);
  }

  /** Says in the Inbox why the base hasn't the work of feature `look`, whose PR at `url` is merged. */
  const sayLacks = (
    { scan, card, root, top, branch }: FeatureLook,
    dir: string,
    url: string,
    said: Pick<OutsideLeft, "notes" | "kind">,
  ) => outside?.set(dir, scan, card, { folder: root ?? top, branch, ...said, waits: true, pr: url });

  /**
   * Feature `look`'s base reverted it (BUG-124): it waits for the user, who can bring it back with Create PR, and its
   * Dev Lead is told once, so it doesn't merge the revert into the branch. Whether what the review screen shows changed.
   */
  async function reverted(dir: string, look: FeatureLook, at: Extract<Landing, { pr: "reverted" }>, use: boolean) {
    const { card, base } = look;
    const key = keyOf(dir, card.id);
    const create = use && !at.unsure;
    const why = PR_STAGE_COPY.featureReverted(base, at.seems, create);
    if (card.pr && !at.undone)
      await sayLacks(look, dir, card.pr, { notes: [why], kind: OUTSIDE_COPY.reverted(card.id, base, at.seems) });
    const summary = revertedNotice(base, at.seems, create);
    await reverts.tellOnce(look, () => read.tell(dir, look, { outcome: "reverted", summary }));
    const cleared = setNote(key, null);
    return keep(key, landingFacts(look, at, use)) || cleared;
  }

  /**
   * Feature `look`'s base has all of its work, by its PR at `url` or as `how` says. It settles when the user accepted or
   * approved it and nothing stops it; until then it waits, saying why. One that came by hand settles only by a click that
   * was made on that, however it was accepted: nothing tells for sure that its work is still there (BUG-139). Whether
   * what the review screen shows changed.
   */
  async function arrived(
    dir: string,
    look: FeatureLook,
    url: string | null,
    accepted: boolean,
    how: Arrived,
  ): Promise<Changed> {
    const key = keyOf(dir, look.card.id);
    // What the Inbox said of another branch isn't so any more.
    if (facts.get(key)?.pr !== "landed") await outside?.drop(dir, look.scan, look.card.id);
    const next = how.byHand ? byHandFacts(look, how.byHand) : landingFacts(look, { pr: "landed" });
    const settles = accepted && !how.byHand;
    if (mergeStateOf(next).mergeable && (settles || (await approvals.has(dir, look.scan, look.card.id)))) {
      const unread = await settleOutside(dir, look, url, !accepted, how);
      facts.delete(key);
      await mergedNote(dir, look);
      return unread ? "unread" : true;
    }
    return keep(key, next);
  }

  /**
   * Feature `look`'s PR merged on GitHub, or its base has its work otherwise (`arrived`). Merged at another commit,
   * settling would leave the branch's later commits out of the base, every time; merged into another branch, all of them
   * (BUG-113): it waits, saying why. Whether what the review screen shows changed.
   */
  async function landed(
    dir: string,
    look: FeatureLook,
    url: string,
    at: Extract<Landing, { pr: "landed" | "merged" | "elsewhere" }>,
    accepted: boolean,
  ): Promise<Changed> {
    const key = keyOf(dir, look.card.id);
    if (at.pr === "elsewhere") {
      const why = PR_STAGE_COPY.featureElsewhere(at.into, look.base);
      await sayLacks(look, dir, url, { notes: [why, OUTSIDE_COPY.elsewhereNext] });
      const cleared = setNote(key, null);
      return keep(key, landingFacts(look, at)) || cleared;
    }
    return at.pr === "landed" ? arrived(dir, look, url, accepted, at) : keep(key, landingFacts(look, at));
  }

  /**
   * Merges feature `id`, which the user accepted at UAT, now that nothing stops it. What stays to do, or why it failed,
   * is kept as its note: the Work list and the card say it. `unread` when the merge couldn't read GitHub itself.
   */
  async function mergeAfterUat(dir: string, id: string): Promise<"merged" | "failed" | "unread"> {
    const key = keyOf(dir, id);
    try {
      const { remains } = await merges.merge(dir, id);
      for (const note of remains) log(`${id} merged after UAT: ${note}`);
      setNote(key, remains.length ? { merged: remains.join(" ") } : null);
      return "merged";
    } catch (err) {
      const waits = err instanceof MergeWait ? err : null;
      const why = waits ? waits.retrying : plainError(err).message;
      if (setNote(key, { error: why })) log(`${id} didn't merge after UAT: ${waits ? why : loggedError(err)}`);
      return waits?.passes ? "unread" : "failed";
    }
  }

  /**
   * Reads `dir`'s finished features again; a PR merged outside Featra settles once the user accepted or approved it.
   * `unread` when a feature waits on a PR or checks that couldn't be read (BUG-88), or on GitHub, which gave no clear
   * answer (BUG-92), or told of a merge that this look couldn't settle (BUG-160): they are read again soon.
   */
  return async function refresh(dir: string): Promise<void | "unread"> {
    const routes = await mergeRoutes(settings, dir);
    const use = routes.usable;
    usable.set(dir, use);
    // Closed while GitHub was asked: a scan now would open the project's index again.
    if (closed()) return;
    const scan = await scanDir(dir);
    if (!scan || closed()) return;
    await approvals.prune(dir, scan, waitingIn(scan));
    await reverts.prune(scan);
    let changed = false;
    let unread = false;
    for (const { id, accepted } of seenOf(scan).features) {
      const key = keyOf(dir, id);
      const found = await lookAtLanded(git, scan, id);
      if (closed()) return;
      // Settled, or gone: a note on its merge after UAT is done with.
      if (!found) changed = setNote(key, null) || changed;
      if (!found || merges.isMerging(dir, id)) continue;
      // GitHub's merge first: a pull of the base afterwards puts the branch in its history, and it still settles.
      const pr = use && found.card.pr ? await prs.readNow(dir, id, found.card.pr) : null;
      if (closed()) return;
      const at = pr ? await read.landing(dir, found, pr) : null;
      if (closed()) return;
      if (pr && (at?.pr === "landed" || at?.pr === "merged" || at?.pr === "elsewhere")) {
        const now = await landed(dir, found, pr.url, at, accepted);
        changed = now !== false || changed;
        unread ||= now === "unread";
        continue;
      }
      const back = at?.pr === "reverted" ? at : await read.reverted(dir, found, use);
      if (closed()) return;
      if (back) {
        changed = (await reverted(dir, found, back, use)) || changed;
        continue;
      }
      const byHand = await read.byHand(dir, found, routes);
      if (closed()) return;
      if (byHand) {
        const now = await arrived(dir, found, null, accepted, { byHand });
        changed = now !== false || changed;
        const { github } = byHand.waits;
        unread ||= now === "unread" || (github !== undefined && needPasses(github));
        continue;
      }
      // Merged already, with its branch still checked out: its cards stay there until it isn't (merge's note). Only a
      // Done card on the base says so: one that is cancelled, planned or gone there doesn't.
      const { top, tip, base, path } = found;
      const has = await git.isAncestor(top, tip, `refs/heads/${base}`);
      const status = has ? (await cardOn(git, top, base, path))?.status : "active";
      if (status !== "active") {
        changed = facts.delete(key) || changed;
        changed = (status === "done" ? await mergedNote(dir, found) : setNote(key, null)) || changed;
        if (closed()) return;
        continue;
      }
      const said = prs.noteOf(dir, id);
      const look = use ? await openPr(dir, found) : found;
      if (closed()) return;
      changed = prs.noteOf(dir, id) !== said || changed;
      if (use) await read.pushBehind(dir, look);
      const next = (await read.factsOf(dir, look, routes)).facts;
      if (closed()) return;
      const tried = uatMerges(look.card) && mergeStateOf(next).mergeable;
      const before = JSON.stringify(notes.get(key) ?? null);
      const outcome = tried ? await mergeAfterUat(dir, id) : null;
      if (outcome === "merged") {
        facts.delete(key);
        changed = true;
        continue;
      }
      // Not tried: a failure from an earlier try no longer says why it waits.
      if (!tried) setNote(key, null);
      const note = notes.get(key);
      // The merge reads GitHub again itself, so it can fail to there too.
      const waits = next.github !== undefined && needPasses(next.github);
      // Its merge just went into another branch: read again soon, so the Inbox says so too.
      const went = outcome === "failed" && prs.elsewhereOf(dir, id, look.card.pr) !== undefined;
      // GitHub came back in the middle of this look (BUG-160): the next one settles it.
      const missed = next.pr === "landed";
      unread ||= missed || checksUnknown(next.checks) || waits || went || outcome === "unread";
      changed = keep(key, next) || JSON.stringify(note ?? null) !== before || changed;
    }
    if (changed) await push(dir);
    return unread ? "unread" : undefined;
  };
}
