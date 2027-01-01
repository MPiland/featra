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
 * What follows a merge that fails is auto-merge-failed.ts's (STORY-60). One that waits is tried again on a timer, for
 * which git is read again, as the report of what ended the wait may be lost (BUG-129); a project where nothing waits has
 * no timer. When what is unfinished took a story's folder off its branch, so that its card can't be read, the story is
 * tried as it was last picked, here (BUG-100) or before a restart (`auto-merge-known.ts`, BUG-123).
 */
import { autoMergedSummary } from "@featra/work-format";
import type { AllowedProjects } from "./allowed-projects.ts";
import { createMergeFailed } from "./auto-merge-failed.ts";
import { createKnownStories } from "./auto-merge-known.ts";
import { readyOf, refusedHere, stillKnown, type Candidate, type Ready } from "./auto-merge-ready.ts";
import type { ChatManager } from "./chat-manager.ts";
import type { Timers } from "./inbox.ts";
import { tellLead } from "./merge-request.ts";
import { createMergeRetry } from "./merge-retry.ts";
import { toldAgent } from "./merge-settle.ts";
import type { TriedAt } from "./not-merged-record.ts";
import { loggedError } from "./plain-error.ts";
import { watchProjects } from "./project-watch.ts";
import { sessionBusy, type StoryMerge } from "./story-merge.ts";
import { keyOf } from "./story-prs-seen.ts";
import type { WorkWatches } from "./work-watch.ts";

export interface AutoMergeDeps {
  observe: WorkWatches["observe"];
  /** Scans a watched project with git read again. */
  fresh: WorkWatches["fresh"];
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
  const { observe, fresh, allowed, enabled, merge, chats, log, timers } = deps;
  const remembered = createKnownStories(deps.dataDir, allowed, log);
  /** The latest try of each story, by `keyOf(dir, id)`. */
  const tried = new Map<string, Try>();
  /** The tries queued or running, kept while their project is removed, so one added back doesn't try them twice. */
  const pending = new Map<string, Try>();
  /** The last merge queued for each feature branch of each project: the next one waits for it. */
  const lines = new Map<string, Promise<void>>();
  const watched = new Set<Watched>();
  /** The looks and saves running. */
  const inFlight = new Set<Promise<unknown>>();
  /** The project's stories tried again on the timer, also when git couldn't be read again: their tries set the next one. */
  const retry = async (dir: string) => {
    await fresh(dir).catch((err: unknown) => log(`${dir} couldn't be read again: ${loggedError(err)}`));
    recheck(dir);
  };
  const waits = createMergeRetry(timers, (dir) => track(retry(dir)));
  const failed = createMergeFailed(deps, waits, remembered);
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

  async function attempt(dir: string, story: Candidate, mine: Try) {
    const key = keyOf(dir, story.id);
    const latest = () => !closed && allowed.has(dir) && tried.get(key) === mine;
    try {
      if (!latest()) return;
      const on = await enabled(dir);
      if (!latest()) return;
      // Turned off, or its session started a turn, while it waited: it is tried again once that changes.
      if (!(on || story.landed) || sessionBusy(chats, dir, story.id)) {
        tried.delete(key);
        return;
      }
      const lead = leadOf(dir, story.id);
      // As auto-merge's own try: a story held since it was picked is refused inside the merge (`HeldRefusal`), a
      // race that `failed` only logs.
      let whole = false;
      let onGithub = false;
      const options = {
        auto: true,
        landed: !on,
        whole: () => void (whole = true),
        before: () => void (onGithub = true),
        // Once Featra closes, GitHub isn't asked (BUG-137).
        asking: async (asked: boolean) => {
          if (!(asked && closed)) await remembered.asking(dir, story, asked);
        },
      };
      // Read before the merge: once that settles the story, a scan forgets it.
      const before = await remembered.of(dir, story);
      const merged = await merge(dir, story.id, options).catch((err: unknown) => ({ err }));
      // The merge was someone's click, who isn't told that it merged on its own, nor why it didn't (BUG-137).
      if (!on) {
        if ("err" in merged) log(`Didn't finish ${story.id}'s merge: ${loggedError(merged.err)}`);
        return;
      }
      const again = () => {
        if (tried.get(key) === mine) tried.delete(key);
        return !closed && allowed.has(dir);
      };
      if ("err" in merged) return await failed(dir, story, { lead, err: merged.err, whole, again });
      waits.answered(dir);
      // One whose merge can't settle yet, as its feature's folder is missing, is found merged again after a restart.
      // No chat hears it once Featra closes.
      if (closed || !lead || !(await remembered.news(dir, story, toldAgent(merged).join(" "), before?.merged))) return;
      const outside = onGithub && !before?.asked;
      const summary = autoMergedSummary(story.into, toldAgent(merged), outside);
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
    const next: Promise<void> = (lines.get(line) ?? Promise.resolve())
      .then(() => attempt(dir, story, mine))
      .catch((err: unknown) => log(`${story.id} didn't merge on its own: ${loggedError(err)}`));
    lines.set(line, next);
    void next.then(() => {
      if (lines.get(line) === next) lines.delete(line);
    });
  }

  async function consider(w: Watched) {
    const { dir, ready } = w;
    const look = ++w.looks;
    if (closed || w.stopped) return;
    const known = stillKnown(ready, w.last);
    const stories = [...ready.stories, ...known.filter((s) => s.off)];
    if (ready.read) {
      w.last = new Map([...ready.stories, ...known].map((s) => [s.id, s]));
      // One that the user holds still waits for what it waited for (BUG-141), also over a restart (BUG-143).
      const held = ready.others.flatMap((o) => (o.held ? [o.id] : []));
      track(remembered.keep(dir, [...w.last.values()], held));
      waits.only(dir, new Set([...w.last.keys(), ...held].map((id) => keyOf(dir, id))));
    }
    // A story no longer picked is forgotten, so it is tried again if it comes back at the same commits.
    const picked = new Set(stories.map((s) => keyOf(dir, s.id)));
    for (const key of tried.keys()) if (key.startsWith(keyOf(dir, "")) && !picked.has(key)) tried.delete(key);
    if (stories.length === 0) return;
    const on = await enabled(dir);
    // A later look, or the project's removal, has the last word.
    if (w.stopped || look !== w.looks) return;
    for (const story of stories) {
      // Off, it only settles what is merged already, as a merge that closing cut off is.
      if (!on && !story.landed) continue;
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

  const going = () => (closed ? [...inFlight] : [...inFlight, ...lines.values()]);

  return {
    /** Looks at every watched project's stories again: the app default may have changed (app settings saved). */
    recheck: () => recheck(),
    /**
     * Waits for the projects still starting and the merges queued or running. Closed, not for the merges:
     * GitHub's answer can take long, and what one does on this computer is waited for by story-merge.ts (BUG-153).
     */
    async idle() {
      await projects.ready();
      for (let now = going(); now.length > 0; now = going()) await Promise.all(now);
    },
    close() {
      closed = true;
      waits.close();
      projects.close();
    },
  };
}

export type AutoMerge = ReturnType<typeof createAutoMerge>;
