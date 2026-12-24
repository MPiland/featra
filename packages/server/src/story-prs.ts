/**
 * Story PRs (STORY-11). When a story moves into review and the project opens story PRs automatically, its branch is
 * pushed and its PR opened against the feature branch (an open PR from the branch is adopted instead); the card's
 * Create PR does the same on request. The PR is recorded on the owner copy by `system`. Each project's open PRs are
 * read again on an interval and on focus, and when checks run in CI their verdict is the story's evidence.
 *
 * In local mode (no GitHub remote, or no signed-in `gh`) nothing is pushed or opened, nothing is read, and nothing
 * errors. While Featra can't tell whether GitHub is usable (BUG-92) nothing is either, but it asks again soon, and then
 * does what a move into review meanwhile was for. Only `gh` and `git` run, so none of this costs tokens.
 */
import {
  checksApply,
  checksWhere,
  evidenceState,
  isMerged,
  prIsOpen,
  stageCategory,
  type CardPr,
  withPrStatus,
  type PrStatus,
  type WorkList,
} from "@featra/work-format";
import type { AllowedProjects } from "./allowed-projects.ts";
import { ApiError } from "./api-error.ts";
import { ownedIn } from "./card-actions.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import { createCiProven } from "./ci-proven.ts";
import type { CiReportDeps } from "./ci-report.ts";
import { recordEvidence } from "./check-evidence.ts";
import type { CheckSettings } from "./check-settings.ts";
import { readPrAt, PR_NOTES } from "./github-prs.ts";
import type { Timers } from "./inbox.ts";
import { unusableRefusal } from "./merge-route.ts";
import { ciRead, pushNeed, type UNVERIFY } from "./pr-ci.ts";
import { createPrPoller } from "./pr-poller.ts";
import { watchProjects } from "./project-watch.ts";
import { openStoryPr, PR_REFUSALS } from "./story-pr-open.ts";
import { createPrPush } from "./story-pr-push.ts";
import { recordPr } from "./story-pr-record.ts";
import { keyOf, seenOf, type Followed, type ProjectSeen } from "./story-prs-seen.ts";
import type { Scan } from "./work-scan.ts";
import type { WorkWatches } from "./work-watch.ts";

export interface StoryPrsDeps extends CiReportDeps {
  scan: (dir: string) => Promise<Scan | null>;
  observe: WorkWatches["observe"];
  allowed: Pick<AllowedProjects, "dirs" | "has" | "onChange">;
  settings: Pick<CheckSettings, "github" | "githubUse">;
  now: () => Date;
  timers: Timers;
  lane?: CardLane;
  log: (message: string) => void;
  focusMs?: number;
  /** A story's PR was read as merged while its worktree still has it: the merge settles (STORY-12, story-merge.ts). */
  onMerged?: (dir: string, id: string) => Promise<void>;
}

export { PR_REFUSALS };

export function createStoryPrs(deps: StoryPrsDeps) {
  const { scan: scanDir, observe, allowed, settings, now, timers, log, lane = createCardLane() } = deps;
  /** The PR last read for each story: the URL it was read from (a changed `pr` field makes it stale), and its head. */
  const read = new Map<string, { url: string; status: PrStatus; head: string | null }>();
  const notes = new Map<string, string>();
  const opening = new Set<string>();
  const inFlight = new Set<Promise<unknown>>();
  const seen = new Map<string, ProjectSeen>();
  const usable = new Map<string, boolean>();
  /** The projects whose last look couldn't tell whether GitHub is usable, and the stories moved into review then. */
  const unsure = new Set<string>();
  const owed = new Set<string>();
  let closed = false;

  const evidenceDeps = { scan: scanDir, lane, now, gitCommand: deps.gitCommand };
  const refreshUse = async (dir: string) => {
    const use = await settings.githubUse(dir);
    usable.set(dir, use.usable);
    if (use.unknown) unsure.add(dir);
    else unsure.delete(dir);
    return use;
  };
  const push = (dir: string) => (closed ? Promise.resolve(null) : scanDir(dir).catch(() => null));
  const track = <T>(work: Promise<T>) => {
    inFlight.add(work);
    void work.finally(() => inFlight.delete(work));
    return work;
  };
  /** Evidence is recorded only for a project still watched, and dropped when read for a commit the branch left. */
  const evidence = (dir: string, id: string, outcome: typeof UNVERIFY, readAt?: string) =>
    closed || !seen.has(dir) ? false : recordEvidence(evidenceDeps, dir, id, outcome, readAt);
  const proven = createCiProven({ ...deps, record: evidence });
  const { pushAgain, pushOnce, behind } = createPrPush({
    scan: scanDir,
    settings,
    git: deps,
    notes,
    shown: push,
    track,
    evidence,
    headMoved: proven.headMoved,
    readSoon: (dir) => {
      if (!closed) void poller.now(dir);
    },
  });

  /** Opens story `id`'s PR, showing Opening meanwhile and the reason on the card when it can't. */
  function open(dir: string, id: string): Promise<string | null> {
    if (opening.has(keyOf(dir, id))) return Promise.resolve(null);
    return track(openShown(dir, id));
  }

  async function openShown(dir: string, id: string): Promise<string | null> {
    const key = keyOf(dir, id);
    opening.add(key);
    notes.delete(key);
    await push(dir);
    let note: string | null = null;
    try {
      const pr = await openStoryPr(scanDir, dir, id, deps);
      if (pr === null || typeof pr === "string") note = pr;
      else {
        read.set(key, { url: pr.url, status: pr.status, head: pr.head });
        await recordPr(evidenceDeps, dir, id, pr.url);
      }
    } catch (err) {
      note = `${PR_NOTES.open}: ${err instanceof Error ? err.message : String(err)}`;
    }
    opening.delete(key);
    if (note !== null) notes.set(key, note);
    await push(dir);
    // A new PR's checks are read soon, not after the full interval.
    if (note === null && !closed) void poller.now(dir);
    return note;
  }

  /** Story `story` moved into review: its PR gets its commits, or is opened when `auto` says so. */
  function reviewed(dir: string, story: Followed, auto: boolean) {
    if (story.pr) void track(pushAgain(dir, story.id));
    else if (auto) void open(dir, story.id);
  }

  /**
   * Reads `dir`'s open PRs of stories not yet done; their checks are the evidence when checks run in CI. A PR merged
   * while its story still has its worktree (a Done story too) settles that merge. `unread`, to be read again soon, when
   * Featra couldn't tell whether GitHub is usable.
   */
  async function refresh(dir: string): Promise<void | "unread"> {
    const use = await refreshUse(dir);
    if (use.unknown) return "unread";
    if (!use.usable || closed) return;
    const project = seen.get(dir);
    for (const story of project?.stories ?? [])
      if (owed.delete(keyOf(dir, story.id)) && story.inReview) reviewed(dir, story, project?.auto === true);
    const scan = await scanDir(dir);
    if (!scan || closed) return;
    const { config } = scan.collected;
    const ci = checksWhere(config, await settings.github(dir)) === "ci";
    let changed = false;
    for (const { card, owner } of scan.resolution.cards) {
      const category = stageCategory(card.status, config);
      const unsettled = owner.kind === "worktree" && !isMerged(card);
      if (card.type !== "story" || !card.pr || category === null || (category === "done" && !unsettled)) continue;
      const key = keyOf(dir, card.id);
      const last = read.get(key);
      if (last?.url === card.pr && !prIsOpen(last.status) && !(unsettled && last.status.state === "merged")) continue;
      const pr = await readPrAt(dir, card.pr, deps);
      if (!pr || closed || !seen.has(dir)) continue;
      changed ||= JSON.stringify(last?.status) !== JSON.stringify(pr.status) || last?.url !== card.pr;
      read.set(key, { url: card.pr, status: pr.status, head: pr.head });
      if (pr.status.state === "merged" && unsettled) {
        if (deps.onMerged) await deps.onMerged(dir, card.id);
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
    if (changed) await push(dir);
  }

  const poller = createPrPoller({
    timers,
    refresh,
    minutes: (dir) => seen.get(dir)?.minutes ?? 2,
    log,
    focusMs: deps.focusMs,
  });

  async function watchProject(dir: string): Promise<() => void> {
    await refreshUse(dir);
    if (closed) return () => {};
    let baseline = true;
    // Each story as last seen. A scan that caught its card mid-write leaves it out; that isn't the story leaving, so
    // its move into review is still told from the last scan that had it (BUG-23).
    const known = new Map<string, Followed>();
    const consider = (next: ProjectSeen) => {
      const before = seen.get(dir);
      seen.set(dir, next);
      if (before && before.minutes !== next.minutes) poller.reschedule(dir);
      for (const story of next.stories) {
        const key = keyOf(dir, story.id);
        if (!story.inReview) {
          notes.delete(key);
          owed.delete(key);
        }
        const was = known.get(story.id);
        known.set(story.id, story);
        // Only a move into review opens a PR or pushes again; stories already in review when Featra starts are left.
        if (baseline || !was || was.inReview || !story.inReview) continue;
        if (usable.get(dir)) reviewed(dir, story, next.auto);
        else if (unsure.has(dir)) owed.add(key);
      }
    };
    const { value, stop } = await observe(dir, (scan) => seenOf(scan), consider);
    consider(value);
    baseline = false;
    const stopPolling = poller.start(dir);
    return () => {
      stop();
      stopPolling();
      seen.delete(dir);
      usable.delete(dir);
      unsure.delete(dir);
      proven.forget(dir);
      for (const kept of [read, notes, owed])
        for (const key of kept.keys()) if (key.startsWith(keyOf(dir, ""))) kept.delete(key);
    };
  }

  const projects = watchProjects(allowed, watchProject, log, "PRs");

  return {
    /** What the card pane shows of story `id`'s PR: its state, Create PR, Opening, or why it couldn't open. */
    prState(dir: string, id: string): CardPr | undefined {
      const story = seen.get(dir)?.stories.find((s) => s.id === id);
      if (!story) return undefined;
      const key = keyOf(dir, id);
      const last = read.get(key);
      const status = story.pr && last?.url === story.pr ? last.status : null;
      const isOpening = opening.has(key);
      const create = usable.get(dir) === true && story.inReview && !story.pr && story.worktree && !isOpening;
      const note = notes.get(key) ?? null;
      const report = proven.proofOf(dir, id);
      if (!status && !create && !isOpening && !note) return undefined;
      return { status, create, opening: isOpening, note, ...(report ? { report } : {}) };
    },

    /** The Work list with each story's PR state as last read. */
    decorate: (dir: string, list: WorkList): WorkList =>
      withPrStatus(list, (id, pr) => {
        const last = read.get(keyOf(dir, id));
        return last?.url === pr ? last.status : undefined;
      }),

    /** The card's Create PR: refused in local mode, outside review, or when it has one; a failure shows on the card. */
    async createPr(dir: string, id: string): Promise<null> {
      const use = await settings.githubUse(dir);
      if (!use.usable) throw unusableRefusal(use, PR_REFUSALS.notReady);
      usable.set(dir, true);
      const scan = await scanDir(dir);
      const found = ownedIn(scan, id);
      if (found?.owned.card.pr) throw new ApiError(PR_REFUSALS.hasPr);
      if (!scan || !found?.root || found.owned.owner.kind !== "worktree") throw new ApiError(PR_REFUSALS.notReady);
      if (!checksApply(found.owned.card, scan.collected.config)) throw new ApiError(PR_REFUSALS.notReady);
      const note = await open(dir, id);
      if (note !== null) throw new ApiError(note);
      return null;
    },

    /** Story `id`'s branch has a commit of Featra's own (its accepted knowledge, STORY-98): pushed to its PR, if any. */
    pushAgain: (dir: string, id: string): Promise<void> =>
      usable.get(dir) === true ? pushOnce(dir, id) : Promise.resolve(),

    /** The head commit story `id`'s PR at `url` had when last read; null when unknown. */
    headOf: (dir: string, id: string, url: string): string | null => {
      const last = read.get(keyOf(dir, id));
      return last?.url === url ? last.head : null;
    },

    /** The window regained focus: read every project's open PRs soon. */
    focus: () => poller.focus(),

    /** Reads `dir`'s PRs now; resolves once read. */
    refresh: (dir: string) => poller.now(dir),

    /** Waits for PR opens and reads in flight. */
    async idle() {
      await projects.ready();
      while (inFlight.size) await Promise.all(inFlight);
      await poller.idle();
    },

    close() {
      closed = true;
      projects.close();
      poller.close();
    },
  };
}

export type StoryPrs = ReturnType<typeof createStoryPrs>;
