/**
 * The PRs of each project's stories, as last read from GitHub (story-prs.ts), and the reading of them. When checks run
 * in CI, what it says of a PR is the story's evidence. A PR merged on GitHub settles its story's merge, or is kept with
 * the other branch it went into (BUG-104).
 */
import {
  checksApply,
  checksWhere,
  doneAnywayWhy,
  evidenceState,
  isMerged,
  prIsOpen,
  stageCategory,
  type Card,
  type ProjectConfig,
} from "@featra/work-format";
import type { CheckSettings } from "./check-settings.ts";
import type { CiProven } from "./ci-proven.ts";
import type { CiReportDeps } from "./ci-report.ts";
import { branchGone, readPrAt, type FoundPr } from "./github-prs.ts";
import { OPENING_LIMITS, runRemote } from "./git-remote.ts";
import type { MergedPr } from "./merged-elsewhere.ts";
import { passedElsewhere } from "./merged-work.ts";
import { forgetAsked, wasAsked } from "./pr-asked.ts";
import { ciRead, pushNeed, UNVERIFY, type CiRead } from "./pr-ci.ts";
import type { createPrPush } from "./story-pr-push.ts";
import { createPrTries } from "./story-pr-tries.ts";
import { mergedOffBranch, type ReadPr } from "./story-prs-off-branch.ts";
import { keyOf } from "./story-prs-seen.ts";
import type { Scan } from "./work-scan.ts";

export interface PrReadsDeps
  extends CiReportDeps, Pick<ReturnType<typeof createPrPush>, "pushOnce" | "behind" | "settled"> {
  scan: (dir: string) => Promise<Scan | null>;
  settings: Pick<CheckSettings, "github">;
  proven: Pick<CiProven, "read">;
  now: () => Date;
  /** Records what CI says of story `id`, read for the commit `readAt`; null when that is the merged one. */
  evidence: (dir: string, id: string, outcome: typeof UNVERIFY, readAt?: string | null) => Promise<boolean> | boolean;
  /** Whether `dir`'s PRs are still followed: what was read for one that no longer is counts for nothing. */
  watching: (dir: string) => boolean;
  /** Sends the project's state to the app. */
  shown: (dir: string) => Promise<unknown>;
  /**
   * A story's PR was read as merged while its worktree still has it: the merge settles (STORY-12, story-merge.ts), or
   * this answers which other branch the PR went into (BUG-104). `judge` is to run just before it settles (BUG-131).
   */
  onMerged?: (dir: string, id: string, pr: MergedPr, judge?: () => Promise<unknown>) => Promise<string | undefined>;
}

export function createPrReads(deps: PrReadsDeps) {
  const { scan: scanDir, settings, proven, evidence, pushOnce, behind, settled, watching, shown } = deps;
  /** The PR last read for each story: the URL it was read from (a changed `pr` field makes it stale), and its head. */
  const read = new Map<string, ReadPr>();
  /** When CI is asked again about a merged story it hasn't passed. */
  const tries = createPrTries(deps.now);

  /** Story `id`'s PR as last read, when it was read from `url`. */
  const lastOf = (dir: string, id: string, url: string | null): ReadPr | undefined => {
    const last = read.get(keyOf(dir, id));
    return last && last.url === url ? last : undefined;
  };
  /** Story `id`'s PR was read as merged: it settles, or this keeps where the PR went, and answers whether it did. */
  async function merged(dir: string, id: string, judge?: () => Promise<unknown>): Promise<boolean> {
    const last = read.get(keyOf(dir, id));
    if (last) last.elsewhere = (await deps.onMerged?.(dir, id, last, judge)) ?? undefined;
    return last?.elsewhere !== undefined;
  }

  /** Keeps what CI said of story `id`'s PR; true when that is news. One it couldn't read is none. */
  function said(dir: string, id: string, verdict: CiRead["verdict"]): boolean {
    const last = read.get(keyOf(dir, id));
    if (!last || verdict === null || last.verdict === verdict) return false;
    last.verdict = verdict;
    return true;
  }

  /**
   * Records what CI said of the commit that was merged with `pr`, the PR of story `card` (BUG-131). A Verified the card
   * has for that commit stands; one for another commit, or for one it doesn't name as the story settles, goes unless CI
   * passed this one. Until it has, it is asked again, each time after a longer wait. A closed PR of merged work is read the
   * same way, but its pass counts only for the commit its branch is at. True when what the card shows changed.
   */
  async function judged(dir: string, card: Card, config: ProjectConfig, pr: FoundPr): Promise<boolean> {
    const { verified, checkedHead } = evidenceState(card);
    // First, as CI's pass can make the story Done, which takes no proof any more.
    let shows = await proven.read(dir, card, config, pr);
    const landed = pr.status.state === "merged";
    if (!verified || pr.head === null || checkedHead !== pr.head) {
      const { outcome, verdict } = await ciRead(dir, card, pr, undefined, deps);
      shows = said(dir, card.id, verdict) || shows;
      // One that was kept from asking says nothing (BUG-137): it is asked when Featra starts again.
      if (deps.ended?.()) return shows;
      const goes = landed && verified && outcome.passed === null && (checkedHead !== null || !isMerged(card));
      const recorded = await evidence(dir, card.id, goes ? UNVERIFY : outcome, landed ? null : undefined);
      if (outcome.passed !== true || !recorded) tries.failed(dir, card.id, pr.head);
    }
    return shows;
  }

  /**
   * Reads what CI said of the commit that was merged with `pr`, for story `card`, Done on another one's pass, which takes
   * no evidence any more: its merge settles by that (BUG-152). True when it is news.
   */
  async function passedSince(dir: string, card: Card, pr: FoundPr): Promise<boolean> {
    if (!passedElsewhere(card, pr.head)) return false;
    return said(dir, card.id, (await ciRead(dir, card, pr, undefined, deps)).verdict);
  }

  /** How git asks GitHub here, with a time limit and no question to the user. */
  const ask = (cwd: string, args: string[]) => {
    const options = { signal: new AbortController().signal, limits: OPENING_LIMITS, prompts: false };
    return runRemote(deps.gitCommand ?? "git", cwd, args, options);
  };

  /**
   * Looks whether `card`'s branch is gone from GitHub, while its PR is closed (BUG-117). It is looked at each time, as
   * someone may delete or restore it later; true when that changed. While GitHub can't say, what was known stands.
   */
  async function lookForBranch(dir: string, card: Card): Promise<boolean> {
    const last = read.get(keyOf(dir, card.id));
    const gone = card.branch ? await branchGone(dir, card.branch, deps, ask) : false;
    if (!last || gone === undefined) return false;
    const was = last.gone;
    last.gone = gone ? (card.branch ?? undefined) : undefined;
    last.wasGone ||= gone;
    return was !== last.gone;
  }

  /**
   * Reads `dir`'s open PRs of stories not yet done; their checks are the evidence when checks run in CI. A PR merged
   * while its story still has its worktree (a Done story too) settles that merge. A closed one
   * is read again only when its branch was gone since: with the branch back, it may be open again. A merged one is
   * while CI hasn't passed what was merged, less and less often, also once the user marked its story done anyway.
   */
  async function readPrs(dir: string): Promise<void> {
    const scan = await scanDir(dir);
    if (!scan || !watching(dir)) return;
    const { config } = scan.collected;
    const ci = checksWhere(config, await settings.github(dir)) === "ci";
    let changed = false;
    for (const { card, owner } of scan.resolution.cards) {
      const category = stageCategory(card.status, config);
      const unsettled = owner.kind === "worktree" && !isMerged(card);
      // In review, or accepted and not merged: it still needs a PR.
      const needsPr = category === "done" || checksApply(card, config);
      const anyway = owner.kind !== "main" && doneAnywayWhy(card, config) !== null;
      const judges = ci && (checksApply(card, config) || anyway);
      if (card.type !== "story" || !card.pr || category === null) continue;
      if (category === "done" && !unsettled && !(anyway && judges)) continue;
      const key = keyOf(dir, card.id);
      const last = read.get(key);
      const unproved = judges && isMerged(card) && !evidenceState(card).verified;
      if (
        last?.url === card.pr &&
        !prIsOpen(last.status) &&
        !(unproved && !tries.waits(dir, card.id, last.head)) &&
        !(unsettled && (last.status.state === "merged" ? !last.elsewhere : needsPr && last.wasGone))
      ) {
        // One that went into another branch isn't read again, so a push that failed while GitHub couldn't be read is no news.
        if (last.elsewhere !== undefined) changed = settled(dir, card.id) || changed;
        if (last.status.state === "closed" && unsettled && needsPr)
          changed = (await lookForBranch(dir, card)) || changed;
        continue;
      }
      const pr = await readPrAt(dir, card.pr, deps);
      if (!pr || !watching(dir)) continue;
      changed ||= JSON.stringify(last?.status) !== JSON.stringify(pr.status) || last?.url !== card.pr;
      const closed = pr.status.state === "closed";
      const still = closed && last?.url === card.pr && last.status.state === "closed";
      const first = last?.url !== card.pr;
      // Its branch was gone then, so a PR reopened since is seen as well.
      const asked = first && closed && unsettled && (await wasAsked(dir, card, deps));
      const known = still ? { gone: last.gone, wasGone: last.wasGone, asked: last.asked } : { asked, wasGone: asked };
      const verdict = last?.url === card.pr && last.head === pr.head ? last.verdict : undefined;
      const { status, head, base, merge } = pr;
      read.set(key, { url: card.pr, status, head, base, merge, verdict, ...known });
      // It takes no commits any more, so why they weren't sent is no news. Reopened, it is the story's PR again, so why
      // no other opened in its place isn't either.
      const reopened = prIsOpen(pr.status) && last?.url === card.pr && last.status.state === "closed";
      if (prIsOpen(pr.status) && (first || reopened)) await forgetAsked(dir, card, deps);
      if (!prIsOpen(pr.status) || reopened) changed = settled(dir, card.id, reopened) || changed;
      if ((closed && isMerged(card)) || (pr.status.state === "merged" && (unsettled || isMerged(card)))) {
        const judge = async () =>
          judges ? await judged(dir, card, config, pr) : ci && unsettled && (await passedSince(dir, card, pr));
        changed = (unsettled ? await merged(dir, card.id, judge) : await judge()) || changed;
        continue;
      }
      if (closed && unsettled && needsPr) changed = (await lookForBranch(dir, card)) || changed;
      // What it proved was read when it was found closed.
      if (still) continue;
      if (judges) {
        const { outcome, verdict: now } = await ciRead(
          dir,
          card,
          pr,
          last?.url === card.pr ? last.head : undefined,
          deps,
        );
        changed = said(dir, card.id, now) || changed;
        // A pass counts only for the commit it was read for, checked again in the lane (STORY-98).
        await evidence(dir, card.id, outcome, outcome.passed === true ? (pr.head ?? undefined) : undefined);
        changed = (await proven.read(dir, card, config, pr)) || changed;
      }
      // An accepted story whose branch has commits its PR lacks (its accepted knowledge, STORY-98) is pushed again,
      // until a push takes: the one after Accept may have failed. One whose PR has commits it lacks is told once, and
      // the note goes once they're brought in, accepted or not (a push after Accept may have set it).
      const need = await pushNeed(dir, card, pr, deps);
      // Its PR has the branch's commits, whoever sent them, so a push that failed before is no news.
      if (need === "sent" && prIsOpen(pr.status)) changed = settled(dir, card.id, true) || changed;
      if (category === "done" || !prIsOpen(pr.status)) continue;
      if (need === "push" && checksApply(card, config) && evidenceState(card).accepted) void pushOnce(dir, card.id);
      changed = behind(dir, card.id, need === "behind") || changed;
    }
    for (const id of await mergedOffBranch(dir, scan, read, deps)) changed = (await merged(dir, id)) || changed;
    if (changed) await shown(dir);
  }

  return {
    readPrs,
    lastOf,
    /** Story `id`'s PR as just opened. */
    opened: (dir: string, id: string, pr: Pick<ReadPr, "url" | "status" | "head" | "base">) =>
      void read.set(keyOf(dir, id), { url: pr.url, status: pr.status, head: pr.head, base: pr.base }),
    forget(dir: string) {
      tries.afresh(dir);
      for (const key of read.keys()) if (key.startsWith(keyOf(dir, ""))) read.delete(key);
    },
  };
}
