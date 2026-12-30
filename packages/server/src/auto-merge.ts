/**
 * Auto-merge (STORY-59, ADR 0034). With a project's `autoMerge` on, a story that is Verified and Proven at the commit it
 * merges, under an active feature, merges into that feature on its own, through the merge Merge makes (story-merge.ts),
 * so by `system` and the same way; Accept gates Done, not the merge. The Dev Lead that started the story is told it
 * merged, as after a `request_merge`.
 *
 * Each project's stories are looked at when it opens, whenever a scan changes which stories could merge (their
 * evidence, status, commit or the project's setting), when a chat of the project changes (a story's session going
 * idle), and when the app's settings are saved (`recheck`). A story whose session is running or waiting is passed over
 * until it is idle, as Merge would refuse it. Stories of one feature merge one at a time, in a line of their own, never
 * inside the card lane (the merge takes it itself). A story is tried once for each commit, checked commit and feature
 * tip it is at, and again once it has a PR. A held story is never picked, and one held while its try waits is refused
 * inside the merge (STORY-61, `HeldRefusal`): a race, not a `StoryRefusal`, so it is only logged.
 *
 * A merge that fails (STORY-60) does what Merge does: on a conflict nothing merges, the story goes back to its first
 * active stage and its session gets the files. A refusal that is the story's own at its commit (`StoryRefusal`: a
 * conflict, work left uncommitted, or its PR) is told to the Dev Lead as a "not merged" notice and recorded on the card
 * with its commit (`not-merged`), and with the feature branch's tip for a conflict. Its card and session show it, and
 * the story isn't tried again while it stands, even after a restart: until its checks settle on another commit, or,
 * for a conflict, the feature branch moves. Any other refusal is a race or a passing failure: it is logged, nothing is
 * told or recorded, and the story is tried again on a timer too, as nothing seen here changes when GitHub answers
 * (BUG-92), a merge in the story's folder is cancelled (BUG-98), the rest of its files are back (BUG-118) or git can
 * read the project again (BUG-97). For the folder, or a PR whose base was changed on GitHub (BUG-104), the Dev Lead is
 * told once for each reason and commit, and nothing is recorded on the card, where it would stand; but files that stay
 * missing are, while the story is still tried (`MERGE_WAITS`, BUG-118). When what is unfinished took the folder off the
 * story's branch, so that its card can't be read, the story is tried as it was last picked, here (BUG-100) or
 * before a restart (`auto-merge-known.ts`, BUG-123). Anything else thrown is a bug, and is only logged.
 */
import { autoMergedSummary, MERGE_WAITS, notMergedSummary } from "@featra/work-format";
import type { AllowedProjects } from "./allowed-projects.ts";
import { ApiError } from "./api-error.ts";
import { createKnownStories } from "./auto-merge-known.ts";
import { readyOf, refusedHere, stillKnown, type Candidate, type Ready } from "./auto-merge-ready.ts";
import type { ChatManager } from "./chat-manager.ts";
import type { Timers } from "./inbox.ts";
import { tellLead } from "./merge-request.ts";
import { createMergeRetry } from "./merge-retry.ts";
import { BaseWait, FolderWait, MergeWait } from "./merge-route.ts";
import { toldAgent } from "./merge-settle.ts";
import type { TriedAt } from "./not-merged-record.ts";
import { loggedError } from "./plain-error.ts";
import { watchProjects } from "./project-watch.ts";
import { sessionBusy, type StoryMerge } from "./story-merge.ts";
import { IncompleteWait, StoryRefusal } from "./story-refusal.ts";
import { keyOf } from "./story-prs-seen.ts";
import type { WorkWatches } from "./work-watch.ts";

export interface AutoMergeDeps {
  observe: WorkWatches["observe"];
  allowed: Pick<AllowedProjects, "dirs" | "has" | "onChange">;
  /** Whether the project's stories merge on their own: its `autoMerge`, else the app default (`readAutoMerge`). */
  enabled: (dir: string) => Promise<boolean>;
  merge: StoryMerge["merge"];
  chats: Pick<ChatManager, "storySession" | "list" | "notify" | "watchList">;
  /** Records on story id's card that it didn't merge on its own where it was tried, and why (`recordNotMerged`). */
  record: (dir: string, id: string, tried: TriedAt, reason: string | null) => Promise<void>;
  log: (message: string) => void;
  /** The clock of the tries after one waited. */
  timers: Timers;
  /** The app's data folder, where the stories ready to merge are kept over a restart; none keeps none. */
  dataDir?: string;
}

/** A try of a story at the commits `at`; an attempt runs only while it is still the story's latest. */
interface Try {
  at: string;
}

/** A watched project: its latest pick, and the latest look at it, which an older one gives way to. */
interface Watched {
  dir: string;
  ready: Ready;
  /** The stories that could merge, by id, as last picked. */
  last: Map<string, Candidate>;
  looks: number;
  stopped: boolean;
}

export function createAutoMerge(deps: AutoMergeDeps) {
  const { observe, allowed, enabled, merge, chats, record, log, timers } = deps;
  const remembered = createKnownStories(deps.dataDir, allowed, log);
  /** The latest try of each story, by `keyOf(dir, id)`. */
  const tried = new Map<string, Try>();
  /** The tries queued or running, kept while their project is removed, so one added back doesn't try them twice. */
  const pending = new Map<string, Try>();
  /** The last merge queued for each feature branch of each project: the next one waits for it. */
  const lines = new Map<string, Promise<void>>();
  const watched = new Set<Watched>();
  const inFlight = new Set<Promise<unknown>>();
  const waits = createMergeRetry(timers, (dir) => recheck(dir));
  let closed = false;

  const track = (work: Promise<unknown>) => {
    inFlight.add(work);
    void work.finally(() => inFlight.delete(work));
  };

  /** The Dev Lead chat that started story `id`, read before its merge ends its session. */
  const leadOf = (dir: string, id: string) => {
    const session = chats.storySession(dir, id);
    return chats.list(dir).find((c) => c.id === session)?.story?.parent ?? null;
  };

  const saved = (dir: string, id: string, where: TriedAt, reason: string | null) =>
    record(dir, id, where, reason).catch((e: unknown) =>
      log(`${id}'s card couldn't record that it didn't merge on its own: ${loggedError(e)}`),
    );

  /**
   * Says on `story`'s card that files of its commit stay missing from its folder, which someone may really have deleted
   * (BUG-118), and takes that off once a try saw its folder `whole`. While its folder is missing, or in the middle of
   * something git hasn't finished, nothing is written there.
   */
  async function noteMissing(dir: string, story: Candidate, err: ApiError, whole: boolean) {
    if (story.head === null || story.off) return;
    const where = { head: story.head, tip: MERGE_WAITS };
    if (err instanceof IncompleteWait) {
      if (waits.lasts(dir, story.id, story.head)) await saved(dir, story.id, where, err.message);
    } else if (story.refusal?.tip === MERGE_WAITS && whole) {
      await saved(dir, story.id, where, null);
    }
  }

  /**
   * A merge of `story` that failed. The story's own refusal is told to the Dev Lead `lead` and recorded on the card. Any
   * other refusal forgets the try, and the story is tried again later; one that waits for its folder, or its PR's base,
   * is told too. Anything else thrown is a bug, only logged. `whole` says that the try saw every file of the story's
   * commit in its folder.
   */
  async function failed(dir: string, story: Candidate, lead: string | null, err: unknown, mine: Try, whole: boolean) {
    // Right after a wait for its folder, a file may be only partly back: changes there are final at the next try (BUG-118).
    const arriving =
      err instanceof StoryRefusal && err.kind === "dirty" && waits.waitedForFolder(dir, story.id, story.head);
    if (err instanceof ApiError && (arriving || !(err instanceof StoryRefusal))) {
      const key = keyOf(dir, story.id);
      if (tried.get(key) === mine) tried.delete(key);
      // Nothing is tried again once the project is removed or auto-merge has closed: no timer is left behind.
      if (closed || !allowed.has(dir)) return;
      // Said once for each reason, and tried again later by Featra itself: no scan may follow once what stopped it has
      // passed (BUG-97). One that waits for its folder may wait for good, as after a merge that conflicted, so the Dev
      // Lead is told too (BUG-98), and so may one whose PR someone pointed at another branch (BUG-104).
      const why = err instanceof MergeWait ? err : { message: err.message, retrying: err.message, passes: true };
      // It has no folder at all, or its folder is back: nothing to say, and the next try or scan tells which.
      const quiet = story.off && !(err instanceof MergeWait);
      if (waits.stopped(dir, story.id, why, story.head, whole) && !quiet) {
        log(`${story.id} didn't merge on its own: ${why.retrying}`);
        const told = err instanceof FolderWait ? err.forAgent : err instanceof BaseWait ? err.retrying : null;
        if (told !== null && lead) {
          const summary = notMergedSummary(story.into, told);
          tellLead(chats, log, lead, { story: story.id, outcome: "not merged", summary });
        }
      }
      await noteMissing(dir, story, err, whole);
      return;
    }
    // Its folder is back: it is tried as the scan has it now, which says this.
    if (story.off && err instanceof StoryRefusal) return;
    waits.answered(dir);
    log(`${story.id} didn't merge on its own: ${loggedError(err)}`);
    if (!(err instanceof StoryRefusal)) return;
    const reason = err.reason;
    const summary = notMergedSummary(story.into, err.forAgent ?? reason);
    if (lead) tellLead(chats, log, lead, { story: story.id, outcome: "not merged", summary });
    if (story.head === null) return;
    const conflict = err.kind === "conflict" || err.kind === "conflictUnknown";
    const where = conflict && story.tip !== null ? { head: story.head, tip: story.tip } : { head: story.head };
    await saved(dir, story.id, where, reason);
  }

  async function attempt(dir: string, story: Candidate, mine: Try) {
    const key = keyOf(dir, story.id);
    const latest = () => !closed && allowed.has(dir) && tried.get(key) === mine;
    try {
      if (!latest()) return;
      const on = await enabled(dir);
      if (!latest()) return;
      // Turned off, or its session started a turn, while it waited: it is tried again once that changes.
      if (!on || sessionBusy(chats, dir, story.id)) {
        tried.delete(key);
        return;
      }
      const lead = leadOf(dir, story.id);
      // As auto-merge's own try: a story held since it was picked is refused inside the merge (`HeldRefusal`), a
      // race that `failed` only logs.
      let whole = false;
      let onGithub = false;
      const options = { auto: true, whole: () => void (whole = true), before: () => void (onGithub = true) };
      const merged = await merge(dir, story.id, options).catch((err: unknown) => ({ err }));
      if ("err" in merged) return await failed(dir, story, lead, merged.err, mine, whole);
      waits.answered(dir);
      // One whose merge can't settle yet, as its feature's folder is missing, is found merged again after a restart.
      if (!lead || !(await remembered.news(dir, story, toldAgent(merged).join(" ")))) return;
      const summary = autoMergedSummary(story.into, toldAgent(merged), onGithub);
      tellLead(chats, log, lead, { story: story.id, outcome: "merged", summary });
    } catch (err) {
      log(`${story.id} didn't merge on its own: ${loggedError(err)}`);
    } finally {
      if (pending.get(key) === mine) pending.delete(key);
    }
  }

  /** Story `story` queued behind the merges of its feature in `dir`. */
  function queue(dir: string, story: Candidate, mine: Try) {
    const line = `${dir}\0${story.into}`;
    const next = (lines.get(line) ?? Promise.resolve())
      .then(() => attempt(dir, story, mine))
      .catch((err: unknown) => log(`${story.id} didn't merge on its own: ${loggedError(err)}`));
    lines.set(line, next);
    track(
      next.finally(() => {
        if (lines.get(line) === next) lines.delete(line);
      }),
    );
  }

  async function consider(w: Watched) {
    const { dir, ready } = w;
    const look = ++w.looks;
    if (closed || w.stopped) return;
    const known = stillKnown(ready, w.last);
    const stories = [...ready.stories, ...known.filter((s) => s.off)];
    if (ready.read) {
      w.last = new Map([...ready.stories, ...known].map((s) => [s.id, s]));
      track(remembered.keep(dir, w.last.values()));
    }
    // A story no longer picked is forgotten, so it is tried again if it comes back at the same commits.
    const picked = new Set(stories.map((s) => keyOf(dir, s.id)));
    waits.only(dir, new Set([...w.last.keys()].map((id) => keyOf(dir, id))));
    for (const key of tried.keys()) if (key.startsWith(keyOf(dir, "")) && !picked.has(key)) tried.delete(key);
    if (stories.length === 0) return;
    const on = await enabled(dir);
    // A later look, or the project's removal, has the last word.
    if (!on || w.stopped || look !== w.looks) return;
    for (const story of stories) {
      const key = keyOf(dir, story.id);
      const at = `${story.head ?? ""}|${story.checked ?? ""}|${story.tip ?? ""}|${story.hasPr}|${story.off ?? false}`;
      // Tried at these commits already, here or (before a restart) as its card records it.
      if (tried.get(key)?.at === at || refusedHere(story)) continue;
      // Merge refuses a story whose session is working: it is looked at again when the session is idle.
      if (sessionBusy(chats, dir, story.id)) continue;
      const waiting = pending.get(key);
      if (waiting?.at === at) {
        tried.set(key, waiting);
        continue;
      }
      const mine = { at };
      tried.set(key, mine);
      pending.set(key, mine);
      queue(dir, story, mine);
    }
  }

  /** Looks at the stories of every watched project again, or of `dir` only. */
  function recheck(dir?: string) {
    for (const w of watched) if (dir === undefined || w.dir === dir) track(consider(w));
  }

  async function watchProject(dir: string): Promise<() => void> {
    const w: Watched = { dir, ready: readyOf(null), last: await remembered.last(dir), looks: 0, stopped: false };
    const look = (ready?: Ready) => {
      if (ready) w.ready = ready;
      track(consider(w));
    };
    const { value, stop } = await observe(dir, readyOf, look);
    // A story's session going idle is a chat change, which no scan sees.
    const list = chats.watchList(dir, () => look());
    watched.add(w);
    // The project opens: its stories are looked at once as they are.
    look(value);
    return () => {
      w.stopped = true;
      track(remembered.stopped(dir));
      watched.delete(w);
      waits.stop(dir);
      stop();
      list.stop();
      for (const key of tried.keys()) if (key.startsWith(keyOf(dir, ""))) tried.delete(key);
    };
  }

  const projects = watchProjects(allowed, watchProject, log, "Auto-merge");

  return {
    /** Looks at every watched project's stories again: the app default may have changed (app settings saved). */
    recheck: () => recheck(),
    /** Waits for the projects still starting and the merges queued or running. */
    async idle() {
      await projects.ready();
      while (inFlight.size) await Promise.all(inFlight);
    },
    close() {
      closed = true;
      waits.close();
      projects.close();
    },
  };
}

export type AutoMerge = ReturnType<typeof createAutoMerge>;
