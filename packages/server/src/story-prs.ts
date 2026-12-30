/**
 * Story PRs (STORY-11). When a story moves into review and the project opens story PRs automatically, its branch is
 * pushed and its PR opened against the feature branch (an open PR from the branch is adopted instead); the card's
 * Create PR does the same on request. The PR is recorded on the owner copy by `system`. Each project's open PRs are
 * read again on an interval and on focus, and when checks run in CI their verdict is the story's evidence.
 *
 * Without a GitHub remote nothing is pushed, opened or read, and nothing errors. Nothing is either while `gh` isn't
 * there or signed in, or Featra can't tell (BUG-92); then the card of a story owed a PR says what GitHub needs. Each
 * read opens the PRs still owed (BUG-97): after a sign-in, a restart or a try that failed, with no click. Only `gh` and
 * `git` run, so none of this costs tokens.
 */
import { errorMessage, type CardPr, withPrStatus, type WorkList } from "@featra/work-format";
import type { AllowedProjects } from "./allowed-projects.ts";
import { ApiError } from "./api-error.ts";
import { ownedIn } from "./card-actions.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import { createCiProven } from "./ci-proven.ts";
import type { CiReportDeps } from "./ci-report.ts";
import { recordEvidence } from "./check-evidence.ts";
import type { CheckSettings } from "./check-settings.ts";
import { PR_NOTES } from "./github-prs.ts";
import type { RemoteLimits } from "./git-remote.ts";
import type { Timers } from "./inbox.ts";
import { createMergeGit } from "./merge-git.ts";
import { unusableRefusal } from "./merge-route.ts";
import { noteAsked } from "./pr-asked.ts";
import type { UNVERIFY } from "./pr-ci.ts";
import { createPrPoller } from "./pr-poller.ts";
import { watchProjects } from "./project-watch.ts";
import type { StoryEnding } from "./story-ending.ts";
import { PR_REFUSALS } from "./story-pr-open.ts";
import { closedOff, givesWay } from "./story-prs-off-branch.ts";
import { createPrPush } from "./story-pr-push.ts";
import { createPrsGithub } from "./story-prs-github.ts";
import { createPrOpening } from "./story-prs-opening.ts";
import { createPrReads, type PrReadsDeps } from "./story-prs-read.ts";
import { followedOf, keyOf, reviewMoves, seenOf, type Followed, type ProjectSeen } from "./story-prs-seen.ts";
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
  /** The time limits of what Featra sends by itself (git-remote.ts). */
  limits?: RemoteLimits;
  /** The stories being merged or abandoned, whose PRs don't open meanwhile (BUG-97). */
  ending?: Pick<StoryEnding, "endingOf" | "over" | "busy">;
  onMerged?: PrReadsDeps["onMerged"];
}

export { PR_REFUSALS };

export function createStoryPrs(deps: StoryPrsDeps) {
  const { scan: scanDir, observe, allowed, settings, now, timers, log, lane = createCardLane() } = deps;
  const notes = new Map<string, string>();
  const inFlight = new Set<Promise<unknown>>();
  const seen = new Map<string, ProjectSeen>();
  let closed = false;

  const git = createMergeGit(deps.gitCommand);
  const evidenceDeps = { scan: scanDir, lane, now, git, gitCommand: deps.gitCommand };
  const watching = (dir: string) => !closed && seen.has(dir);
  const push = (dir: string) => (closed ? Promise.resolve(null) : scanDir(dir).catch(() => null));
  const track = <T>(work: Promise<T>) => {
    inFlight.add(work);
    void work.finally(() => inFlight.delete(work));
    return work;
  };
  /** Evidence is recorded only for a project still watched, and dropped when read for a commit the branch left. */
  const evidence = (dir: string, id: string, outcome: typeof UNVERIFY, readAt?: string | null) =>
    watching(dir) ? recordEvidence(evidenceDeps, dir, id, outcome, readAt) : false;
  const readSoon = (dir: string) => {
    if (!closed) void poller.now(dir);
  };
  const proven = createCiProven({ ...deps, record: evidence });
  const { pushAgain, pushOnce, behind, settled } = createPrPush({
    scan: scanDir,
    settings,
    git: deps,
    notes,
    shown: push,
    track,
    evidence,
    headMoved: proven.headMoved,
    readSoon,
  });
  const reads = createPrReads({ ...deps, proven, evidence, pushOnce, behind, settled, watching, shown: push });
  const opening = createPrOpening({
    scan: scanDir,
    lane,
    now,
    git: deps,
    ending: deps.ending,
    limits: deps.limits,
    notes,
    shown: push,
    track,
    opened: reads.opened,
    pushAgain,
    readSoon,
  });
  const github = createPrsGithub(settings, opening.afresh);

  /** Story `story` moved into review: its PR gets its commits, or is opened when it is owed one. */
  function reviewed(dir: string, story: Followed) {
    if (story.pr) void track(pushAgain(dir, story.id));
    else if (story.owed) void opening.own(dir, story.id, story.head);
  }

  /** The projects whose owed PRs are being opened. */
  const paying = new Set<string>();
  /**
   * Opens the PRs still owed one after another, so one that fails doesn't hold up the others. Nothing waits for it, as a
   * push can take long: the project's PRs are read meanwhile.
   */
  function openOwed(dir: string) {
    if (paying.has(dir)) return;
    paying.add(dir);
    const all = async () => {
      for (const { id, owed, head } of seenOf(await scanDir(dir)).stories) {
        if (!watching(dir)) return;
        if (owed) await opening.own(dir, id, head);
      }
    };
    const failed = (err: unknown) => log(`PRs of ${dir} couldn't be opened: ${errorMessage(err)}`);
    void track(all().catch(failed)).finally(() => paying.delete(dir));
  }

  /**
   * Reads `dir`'s PRs, then opens the ones owed. `unread`, to be read again soon, when Featra couldn't tell whether
   * GitHub is usable.
   */
  async function refresh(dir: string): Promise<void | "unread"> {
    const { use, changed: said } = await github.look(dir);
    if (said) await push(dir);
    if (use.unknown) return "unread";
    if (!use.usable || closed) return;
    for (const story of seen.get(dir)?.stories ?? [])
      if (github.settlePush(dir, story.id) && story.inReview && story.pr) reviewed(dir, story);
    await reads.readPrs(dir);
    if (!closed) openOwed(dir);
  }

  const poller = createPrPoller({
    timers,
    refresh,
    minutes: (dir) => seen.get(dir)?.minutes ?? 2,
    log,
    focusMs: deps.focusMs,
  });

  async function watchProject(dir: string): Promise<() => void> {
    await github.look(dir);
    if (closed) return () => {};
    const movedToReview = reviewMoves();
    const consider = (next: ProjectSeen) => {
      const before = seen.get(dir);
      seen.set(dir, next);
      if (before && before.minutes !== next.minutes) poller.reschedule(dir);
      for (const story of next.stories) {
        // Someone gave it a PR, or another one: why Featra opened none is no longer so.
        const was = before?.stories.find((s) => s.id === story.id);
        if (story.pr && was && was.pr !== story.pr) notes.delete(keyOf(dir, story.id));
        // One that is owed none now, such as one put on hold, starts afresh when it is owed one again.
        const owedNone = !story.pr && was?.owed === true && !story.owed;
        if (story.inReview && !owedNone) continue;
        notes.delete(keyOf(dir, story.id));
        opening.afresh(dir, story.id);
        if (!story.inReview) github.settlePush(dir, story.id);
      }
      // A move into review opens a PR, or pushes again, at once. Any other story owed a PR gets it at the next read.
      for (const story of movedToReview(next)) {
        if (github.usable(dir)) reviewed(dir, story);
        else if (story.pr) github.owePush(dir, story.id);
      }
    };
    const { value, stop } = await observe(dir, (scan) => seenOf(scan), consider);
    consider(value);
    const stopPolling = poller.start(dir);
    return () => {
      stop();
      stopPolling();
      seen.delete(dir);
      opening.drop(dir);
      github.forget(dir);
      proven.forget(dir);
      reads.forget(dir);
      for (const key of notes.keys()) if (key.startsWith(keyOf(dir, ""))) notes.delete(key);
    };
  }

  const projects = watchProjects(allowed, watchProject, log, "PRs");

  return {
    /** What the card pane shows of story `id`'s PR: its state, Create PR, Opening, or why it couldn't open. */
    prState(dir: string, id: string): CardPr | undefined {
      const story = seen.get(dir)?.stories.find((s) => s.id === id);
      if (!story) return undefined;
      const key = keyOf(dir, id);
      const last = reads.lastOf(dir, id, story.pr);
      const status = last?.status ?? null;
      const isOpening = opening.shows(dir, id);
      const went = last?.elsewhere;
      const lacksPr = story.pr ? givesWay(last) && (story.inReview || story.done) : story.inReview;
      const create = github.usable(dir) && lacksPr && story.worktree && !isOpening;
      const gone = last?.gone === undefined ? null : PR_NOTES.goneAndClosed(last.gone);
      const offer = create ? (gone ?? (last?.asked ? PR_NOTES.stillClosed : null)) : null;
      const note = (story.owed ? github.lineOf(dir) : null) ?? notes.get(key) ?? offer;
      const report = proven.proofOf(dir, id);
      if (!status && !create && !isOpening && !note) return undefined;
      return {
        status,
        create,
        opening: isOpening,
        note,
        ...(went ? { elsewhere: went } : {}),
        ...(closedOff(last) ? { closedOff: true as const } : {}),
        ...(report ? { report } : {}),
      };
    },

    /** The Work list with each story's PR state as last read. */
    decorate: (dir: string, list: WorkList): WorkList =>
      withPrStatus(
        list,
        (id, pr) => {
          const last = reads.lastOf(dir, id, pr);
          return last && { ...last.status, elsewhere: last.elsewhere };
        },
        (id, pr) => closedOff(reads.lastOf(dir, id, pr)),
      ),

    /**
     * The card's Create PR: refused in local mode, outside review, or when it has one; a failure shows on the card. A PR
     * that went into another branch (BUG-104), or was closed with its branch gone (BUG-117), gives way to the new one,
     * also once the story is accepted.
     */
    async createPr(dir: string, id: string): Promise<null> {
      const use = await github.ask(dir);
      if (!use.usable) throw unusableRefusal(use, PR_REFUSALS.notReady);
      const scan = await scanDir(dir);
      const found = ownedIn(scan, id);
      const old = found?.owned.card.pr ?? undefined;
      const last = old === undefined ? undefined : reads.lastOf(dir, id, old);
      const again = givesWay(last);
      if (old && !again) throw new ApiError(PR_REFUSALS.hasPr);
      if (!scan || !found?.root || found.owned.owner.kind !== "worktree") throw new ApiError(PR_REFUSALS.notReady);
      const story = followedOf(scan, id);
      if (!story?.inReview && !(again && story?.done)) throw new ApiError(PR_REFUSALS.notReady);
      if (last?.gone !== undefined) last.asked = await noteAsked(dir, found.owned.card, deps);
      await opening.click(dir, id, old);
      return null;
    },

    /** Story `id`'s branch has a commit of Featra's own (its accepted knowledge, STORY-98): pushed to its PR, if any. */
    pushAgain: (dir: string, id: string): Promise<void> => (github.usable(dir) ? pushOnce(dir, id) : Promise.resolve()),

    /** Whether story `id`'s PR is opening, or is owed and no try to open it has failed yet (BUG-92, BUG-97). */
    prComing: (dir: string, id: string): boolean =>
      opening.shows(dir, id) ||
      (seen.get(dir)?.stories.find((s) => s.id === id)?.owed === true && !notes.has(keyOf(dir, id))),
    /** Whether story `id`'s PR is being opened now. */
    prOpening: (dir: string, id: string): boolean => opening.opens(dir, id),
    /** Stops the opening of story `id`'s PR, if any, and resolves once it is over. */
    stopOpening: (dir: string, id: string): Promise<void> => opening.stop(dir, id),

    /** The head commit story `id`'s PR at `url` had when last read; null when unknown. */
    headOf: (dir: string, id: string, url: string): string | null => reads.lastOf(dir, id, url)?.head ?? null,

    /** What CI said of story `id`'s PR at `url` when its checks were last read; undefined when that isn't known. */
    verdictOf: (dir: string, id: string, url: string) => reads.lastOf(dir, id, url)?.verdict,

    /** The window regained focus: read every project's open PRs soon. */
    focus: () => poller.focus(),

    /** Reads `dir`'s PRs now; resolves once read. */
    refresh: (dir: string) => poller.now(dir),

    /** Waits for PR opens and reads in flight. */
    async idle() {
      await projects.ready();
      do {
        while (inFlight.size) await Promise.all(inFlight);
        await poller.idle();
      } while (inFlight.size);
    },

    close() {
      closed = true;
      projects.close();
      poller.close();
    },
  };
}

export type StoryPrs = ReturnType<typeof createStoryPrs>;
