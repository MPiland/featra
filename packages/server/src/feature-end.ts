/**
 * Ending a feature (STORY-14, STORY-70, ADR 0037): Approve (Accept and Merge to main in one click), its PR to the base,
 * the facts the merge waits on, and the merge. A feature is finished once every story and bug under it is Done or
 * Cancelled; with "Open feature PRs automatically" on and GitHub usable, its PR then opens (or is adopted), so its CI
 * runs before the user approves. Each project's finished features are read again on the PR interval, on focus, and when
 * their branch or the base moves (feature-refresh.ts). A PR merged on GitHub at the commit the branch is at here settles
 * as Featra's own once the user accepted or approved it (feature-approvals.ts), and its Dev Lead is told what stays to
 * do; else it waits, saying why.
 */
import {
  FEATURE_END_MESSAGES,
  GITHUB_COPY,
  mergeStateOf,
  type CardChecks,
  type CardPr,
  type FeatureMergeFacts,
  type FeatureMergeState,
  type UatMergeRead,
} from "@featra/work-format";
import type { AllowedProjects } from "./allowed-projects.ts";
import { ApiError, havingDone } from "./api-error.ts";
import type { CardLane } from "./card-lane.ts";
import type { ChatManager } from "./chat-manager.ts";
import type { CheckSettings } from "./check-settings.ts";
import { createFeatureAccept } from "./feature-accept.ts";
import { createFeatureApprovals } from "./feature-approvals.ts";
import { createFeatureChecks } from "./feature-checks.ts";
import { createFeatureFacts } from "./feature-facts.ts";
import { needLanded, type FeatureLook } from "./feature-look.ts";
import { createFeatureMerge } from "./feature-merge.ts";
import { createFeaturePrs } from "./feature-pr.ts";
import { createFeatureRejoin } from "./feature-rejoin.ts";
import type { FeatureReverts } from "./feature-reverted.ts";
import { createFeatureRefresh, keyOf, waitingIn, type UatNote } from "./feature-refresh.ts";
import { seenOf, unfinished } from "./feature-seen.ts";
import type { GithubPrDeps } from "./github-prs.ts";
import type { Timers } from "./inbox.ts";
import { createMergeGit } from "./merge-git.ts";
import { createLocally } from "./merge-settle.ts";
import type { OutsideMerges } from "./outside-merges.ts";
import { mergeRoutes, unusableRefusal } from "./merge-route.ts";
import { createPrPoller } from "./pr-poller.ts";
import { watchProjects } from "./project-watch.ts";
import type { Scan } from "./work-scan.ts";
import type { WorkWatches } from "./work-watch.ts";
import type { runGit } from "./git-run.ts";

export interface FeatureEndDeps extends GithubPrDeps {
  scan: (dir: string) => Promise<Scan | null>;
  /** The scan an action decides on, which throws why the project can't be read (BUG-115); `scan` by default. */
  read?: (dir: string) => Promise<Scan | null>;
  observe: WorkWatches["observe"];
  allowed: Pick<AllowedProjects, "dirs" | "has" | "onChange">;
  settings: Pick<CheckSettings, "github" | "githubUse" | "confirmed">;
  chats: Pick<ChatManager, "notify" | "list">;
  now: () => Date;
  timers: Timers;
  lane: CardLane;
  log: (message: string) => void;
  /** The Inbox's items of what merged on GitHub: a feature's PR that went into another branch is one (BUG-113). */
  outside?: Pick<OutsideMerges, "set" | "drop">;
  /** The judge of what the base reverted, which the scan asks too (BUG-124). */
  reverts: FeatureReverts;
  focusMs?: number;
  checkTimeoutMs?: number;
  /** The clock of the check run limit; the system's by default. */
  checkTimers?: Timers;
  gitRun?: typeof runGit;
}

export const FEATURE_PR_REFUSALS = { hasPr: "This feature already has a PR." } as const;

export function createFeatureEnd(deps: FeatureEndDeps) {
  const { scan: scanDir, observe, allowed, settings, now, timers, log } = deps;
  const git = createMergeGit(deps.gitCommand, deps.gitRun);
  const facts = new Map<string, FeatureMergeFacts>();
  const notes = new Map<string, UatNote>();
  const seen = new Map<string, ReturnType<typeof seenOf>>();
  const usable = new Map<string, boolean>();
  /** The user's Approves not on their feature's branch yet: a PR merged on GitHub settles with them, after a restart too. */
  const approvals = createFeatureApprovals(log);
  let closed = false;

  const push = (dir: string) => (closed ? Promise.resolve(null) : scanDir(dir).catch(() => null));
  const checks = createFeatureChecks({
    git,
    settings,
    now,
    log,
    timeoutMs: deps.checkTimeoutMs,
    timers: deps.checkTimers,
    changed: (dir, id) => {
      // A run that ended makes the facts read before it stale (BUG-63): none count until they are read again.
      if (!checks.running(dir, id)) facts.delete(keyOf(dir, id));
      void push(dir);
      if (!closed) void poller.now(dir);
    },
  });
  // A PR being opened as Featra closes isn't asked for any more (BUG-137).
  const ended = () => closed || deps.ended?.() === true;
  const prs = createFeaturePrs({ ...deps, git, ended });
  const { locally, idle } = createLocally(ended);
  const read = createFeatureFacts({ ...deps, git, checks, prs });
  const merges = createFeatureMerge({
    ...deps,
    git,
    prs,
    locally,
    check: async (dir, look) => read.factsOf(dir, look, await mergeRoutes(settings, dir)),
  });
  const rejoin = createFeatureRejoin({ ...deps, read: deps.read ?? scanDir, git, prs, facts: read });
  const accepts = createFeatureAccept({
    ...deps,
    git,
    merges,
    approving: (dir, scan, id) => approvals.add(dir, scan, id),
    withdrawn: (dir, scan, id) => approvals.withdraw(dir, scan, id),
  });

  const refresh = createFeatureRefresh({
    ...deps,
    git,
    merges,
    prs,
    read,
    approvals,
    facts,
    notes,
    usable,
    closed: () => closed,
    push,
  });
  const poller = createPrPoller({
    timers,
    refresh,
    minutes: (dir) => seen.get(dir)?.minutes ?? 2,
    log,
    focusMs: deps.focusMs,
  });

  async function watchProject(dir: string): Promise<() => void> {
    const { value, stop } = await observe(
      dir,
      (scan) => seenOf(scan),
      (next) => {
        const before = seen.get(dir);
        seen.set(dir, next);
        if (before && before.minutes !== next.minutes) poller.reschedule(dir);
        if (!closed) void poller.now(dir);
      },
    );
    seen.set(dir, value);
    const stopPolling = poller.start(dir);
    return () => {
      stop();
      stopPolling();
      seen.delete(dir);
      usable.delete(dir);
      prs.forget(dir);
      read.forget(dir);
      approvals.forget(dir);
      for (const map of [facts, notes])
        for (const key of map.keys()) if (key.startsWith(keyOf(dir, ""))) map.delete(key);
    };
  }

  const projects = watchProjects(allowed, watchProject, log, "Features");

  /** What stays to do of merged feature `id`, whose branch is still open. */
  const leftOf = (dir: string, id: string) => {
    const note = notes.get(keyOf(dir, id));
    return note && "merged" in note ? note : undefined;
  };

  /** Feature `id` in progress with its branch, read fresh; throws why not. */
  const featureOf = async (dir: string, id: string): Promise<FeatureLook> =>
    needLanded(git, await (deps.read ?? scanDir)(dir), id);

  return {
    /**
     * The review screen's Approve (STORY-70): Accept and Merge to main in one click, once nothing stops either; what
     * stays to do. When the merge fails, the Accept stands and why is thrown: Merge to main is then the retry.
     */
    async approve(dir: string, id: string): Promise<{ remains: string[] }> {
      try {
        return await accepts.approve(dir, id);
      } finally {
        facts.delete(keyOf(dir, id));
        const scan = await push(dir);
        // Settled, or its Accept recorded on the branch: the approval isn't needed any more.
        if (scan) await approvals.prune(dir, scan, waitingIn(scan));
        if (!closed) void poller.now(dir);
      }
    },

    /**
     * Create PR for a finished feature; refused in local mode, before it is finished, or when it has one for the base. One
     * the base reverted is brought back first (BUG-124).
     */
    async createPr(dir: string, id: string): Promise<null> {
      const use = await settings.githubUse(dir);
      if (!use.usable) throw unusableRefusal(use, GITHUB_COPY.noRemote);
      usable.set(dir, true);
      let look = await featureOf(dir, id);
      const why = unfinished(look);
      if (why !== null) throw new ApiError(why);
      const old = look.card.pr;
      const back = (await rejoin.needed(dir, look)) ? await rejoin.bringBack(dir, id) : null;
      if (back !== null) {
        look = await featureOf(dir, id);
      } else if (old && prs.elsewhereOf(dir, id, old) === undefined) throw new ApiError(FEATURE_PR_REFUSALS.hasPr);
      const url = await prs.open(dir, look, false);
      await push(dir);
      if (url === null) throw new ApiError(prs.noteOf(dir, id) ?? FEATURE_END_MESSAGES.noPr);
      const recorded = await prs.record(dir, id, url, old);
      if (recorded && back !== null) await rejoin.sent(dir, look, back);
      await push(dir);
      // The PR opened, but the feature's branch couldn't be read to record it: a later read adopts it.
      if (!recorded) await havingDone(FEATURE_END_MESSAGES.prOpened, () => featureOf(dir, id));
      if (!recorded) throw new ApiError(FEATURE_END_MESSAGES.noBranch(id));
      if (!closed) void poller.now(dir);
      return null;
    },

    /**
     * Runs the finished feature's checks here again, at the commit its branch is at; answers once the watchers have
     * heard they run, so no screen offers Approve on the result before (BUG-63).
     */
    async rerunChecks(dir: string, id: string): Promise<null> {
      const look = await featureOf(dir, id);
      const why = unfinished(look);
      if (why !== null) throw new ApiError(why);
      void checks.request(dir, id, look.top, look.tip, look.config, true);
      await push(dir);
      return null;
    },

    /** Merge to main, by the user's click; what stays to do. */
    async merge(dir: string, id: string): Promise<{ remains: string[] }> {
      try {
        return await merges.merge(dir, id);
      } finally {
        facts.delete(keyOf(dir, id));
        await push(dir);
        if (!closed) void poller.now(dir);
      }
    },

    /**
     * Whether finished feature `id` can merge now, as last read, with its checks running while a run here is under way
     * (BUG-63: the last read may predate it); undefined before the first read.
     */
    mergeState(dir: string, id: string): FeatureMergeState | undefined {
      if (merges.isMerging(dir, id)) return { mergeable: false, blocked: FEATURE_END_MESSAGES.merging(id) };
      const known = facts.get(keyOf(dir, id));
      const left = leftOf(dir, id)?.merged;
      if (!known) return left === undefined ? undefined : { mergeable: false, blocked: left, merged: true };
      return mergeStateOf(checks.running(dir, id) ? { ...known, checks: "running" } : known);
    },

    /**
     * The merge after UAT of finished feature `id` as last read (STORY-94): what it waits on, and that it merged or why
     * its last try failed; undefined before the first read.
     */
    uatRead(dir: string, id: string): UatMergeRead | undefined {
      const key = keyOf(dir, id);
      const [known, note] = [facts.get(key), notes.get(key)];
      const said = note && ("merged" in note ? { merged: note.merged } : note);
      return known || said ? { ...(known ? { facts: known } : {}), ...said } : undefined;
    },

    /** What the card pane shows of a finished feature's PR; no Create PR while it would have nothing in it (BUG-151). */
    prState(dir: string, id: string): CardPr | undefined {
      const feature = seen.get(dir)?.features.find((f) => f.id === id);
      if (!feature) return undefined;
      const left = leftOf(dir, id);
      const has = facts.get(keyOf(dir, id))?.onRemote || (left !== undefined && !left.onlyHere);
      return prs.state(dir, id, { finished: true, pr: feature.pr, usable: usable.get(dir) === true && !has });
    },

    /** What the card pane shows of a finished feature's checks run here. */
    checksFor: (dir: string, id: string): CardChecks | undefined =>
      seen.get(dir)?.features.some((f) => f.id === id) ? checks.checksFor(dir, id) : undefined,

    /** The window regained focus: read every project's finished features soon. */
    focus: () => poller.focus(),

    /** Reads `dir`'s finished features now; resolves once read. */
    refresh: (dir: string) => poller.now(dir),

    /** Waits for the watches, reads, check runs and what merges do on this computer. */
    async idle() {
      await idle();
      await projects.ready();
      await poller.idle();
      await checks.idle();
      await poller.idle();
    },

    close() {
      closed = true;
      projects.close();
      poller.close();
      checks.close();
    },
  };
}

export type FeatureEnd = ReturnType<typeof createFeatureEnd>;
