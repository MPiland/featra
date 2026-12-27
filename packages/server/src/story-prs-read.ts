/**
 * The PRs of each project's stories, as last read from GitHub (story-prs.ts), and the reading of them. When checks run
 * in CI, what it says of a PR is the story's evidence. A PR merged on GitHub settles its story's merge, or is kept with
 * the other branch it went into (BUG-104).
 */
import { checksApply, checksWhere, evidenceState, isMerged, prIsOpen, stageCategory } from "@featra/work-format";
import type { CheckSettings } from "./check-settings.ts";
import type { CiProven } from "./ci-proven.ts";
import type { CiReportDeps } from "./ci-report.ts";
import { readPrAt } from "./github-prs.ts";
import type { MergedPr } from "./merged-elsewhere.ts";
import { ciRead, pushNeed, type UNVERIFY } from "./pr-ci.ts";
import type { createPrPush } from "./story-pr-push.ts";
import { mergedOffBranch, type ReadPr } from "./story-prs-off-branch.ts";
import { keyOf } from "./story-prs-seen.ts";
import type { Scan } from "./work-scan.ts";

export interface PrReadsDeps extends CiReportDeps, Pick<ReturnType<typeof createPrPush>, "pushOnce" | "behind"> {
  scan: (dir: string) => Promise<Scan | null>;
  settings: Pick<CheckSettings, "github">;
  proven: Pick<CiProven, "read">;
  /** Records what CI says of story `id`, read for the commit `readAt`. */
  evidence: (dir: string, id: string, outcome: typeof UNVERIFY, readAt?: string) => Promise<boolean> | boolean;
  /** Whether `dir`'s PRs are still followed: what was read for one that no longer is counts for nothing. */
  watching: (dir: string) => boolean;
  /** Sends the project's state to the app. */
  shown: (dir: string) => Promise<unknown>;
  /**
   * A story's PR was read as merged while its worktree still has it: the merge settles (STORY-12, story-merge.ts), or
   * this answers which other branch the PR went into (BUG-104).
   */
  onMerged?: (dir: string, id: string, pr: MergedPr) => Promise<string | undefined>;
}

export function createPrReads(deps: PrReadsDeps) {
  const { scan: scanDir, settings, proven, evidence, pushOnce, behind, watching, shown } = deps;
  /** The PR last read for each story: the URL it was read from (a changed `pr` field makes it stale), and its head. */
  const read = new Map<string, ReadPr>();

  /** Story `id`'s PR as last read, when it was read from `url`. */
  const lastOf = (dir: string, id: string, url: string | null): ReadPr | undefined => {
    const last = read.get(keyOf(dir, id));
    return last && last.url === url ? last : undefined;
  };
  /** Story `id`'s PR was read as merged: it settles, or this keeps where the PR went, and answers whether it did. */
  async function merged(dir: string, id: string): Promise<boolean> {
    const last = read.get(keyOf(dir, id));
    if (last) last.elsewhere = (await deps.onMerged?.(dir, id, last)) ?? undefined;
    return last?.elsewhere !== undefined;
  }

  /**
   * Reads `dir`'s open PRs of stories not yet done; their checks are the evidence when checks run in CI. A PR merged
   * while its story still has its worktree (a Done story too) settles that merge.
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
      if (card.type !== "story" || !card.pr || category === null || (category === "done" && !unsettled)) continue;
      const key = keyOf(dir, card.id);
      const last = read.get(key);
      if (
        last?.url === card.pr &&
        !prIsOpen(last.status) &&
        !(unsettled && last.status.state === "merged" && !last.elsewhere)
      )
        continue;
      const pr = await readPrAt(dir, card.pr, deps);
      if (!pr || !watching(dir)) continue;
      changed ||= JSON.stringify(last?.status) !== JSON.stringify(pr.status) || last?.url !== card.pr;
      read.set(key, { url: card.pr, status: pr.status, head: pr.head, base: pr.base });
      if (pr.status.state === "merged" && unsettled) {
        changed = (await merged(dir, card.id)) || changed;
        continue;
      }
      if (ci && checksApply(card, config)) {
        const outcome = await ciRead(dir, card, pr, last?.url === card.pr ? last.head : undefined, deps);
        // A pass counts only for the commit it was read for, checked again in the lane (STORY-98).
        await evidence(dir, card.id, outcome, outcome.passed === true ? (pr.head ?? undefined) : undefined);
        changed = (await proven.read(dir, card, config, pr)) || changed;
      }
      // An accepted story whose branch has commits its PR lacks (its accepted knowledge, STORY-98) is pushed again,
      // until a push takes: the one after Accept may have failed. One whose PR has commits it lacks is told once, and
      // the note goes once they're brought in, accepted or not (a push after Accept may have set it).
      if (category === "done") continue;
      const need = await pushNeed(dir, card, pr, deps);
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
    opened: (dir: string, id: string, pr: Omit<ReadPr, "elsewhere">) =>
      void read.set(keyOf(dir, id), { url: pr.url, status: pr.status, head: pr.head, base: pr.base }),
    forget(dir: string) {
      for (const key of read.keys()) if (key.startsWith(keyOf(dir, ""))) read.delete(key);
    },
  };
}
