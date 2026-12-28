/**
 * UAT (STORY-93, ADR 0062). With UAT on, a feature whose stories are all finished waits at UAT: this service watches
 * every open project and, for each such feature no Tester has started on, records `writing` on its card and starts a
 * Tester chat on it with the feature's and stories' descriptions and criteria. It is state-based, so a restart or a
 * missed change picks it up at the next scan, and the card's `writing` keeps a second Tester from starting. The Tester
 * saves its scenarios through the Featra MCP's `save_scenarios`, written into the feature's card where its branch has it,
 * in the card lane. Every UAT write here is a commit on the feature's branch, also where the branch is checked out
 * (feature-look's `commitFeature`): an edit left in a checkout, such as a developer's worktree removed right after its
 * own commit, would be lost with it, and the Tester's start with it (BUG-66). Features ready to test are told to the
 * Inbox, and so are those whose start git refused to record (uat-stalled.ts), for the user to try again.
 *
 * A Tester that can't save, because the project's agents get no Featra tools, isn't started: the card says `no-tools`.
 * One whose start fails leaves the card `failed`, not `writing`. Either way the user's "Write scenarios again" (`retry`)
 * starts it once the cause is fixed. A card left `writing` with no Tester chat on it since, as when git refused to
 * record `failed`, is started again like one that needs a Tester (uat-seen.ts `startable`), once the saved chats are
 * listed.
 */
import {
  atUat,
  canRetryTester,
  type Card,
  draftAuthor,
  errorMessage,
  itemsOf,
  hasRun,
  scenariosOf,
  serializeCard,
  testerBrief,
  TESTER_ROLE,
  toIso,
  uatStatusOf,
  UAT_BACK_MESSAGES,
  UAT_MESSAGES,
  withScenarios,
  withUatStatus,
  type ReadyItem,
  type ScenariosInput,
} from "@featra/work-format";
import type { AllowedProjects } from "./allowed-projects.ts";
import { ApiError } from "./api-error.ts";
import type { CardLane } from "./card-lane.ts";
import type { ChatManager } from "./chat-manager.ts";
import { commitFeature, lookAt, type FeatureLook } from "./feature-look.ts";
import type { runGit } from "./git-run.ts";
import { createMergeGit } from "./merge-git.ts";
import { watchProjects } from "./project-watch.ts";
import { createUatAnnotations, type UatAnnotations } from "./uat-annotations.ts";
import { createUatBack, type UatBackDeps } from "./uat-back.ts";
import { createUatResult } from "./uat-result.ts";
import { checkoutAt, seenOf, startable, testerSince, writingSince, type MayStart, type UatSeen } from "./uat-seen.ts";
import { createUatStalled } from "./uat-stalled.ts";
import type { WorkWatches } from "./work-watch.ts";

export interface UatDeps {
  scan: WorkWatches["scan"];
  /** The scan an action decides on, which throws why the project can't be read (BUG-115); `scan` by default. */
  read?: WorkWatches["read"];
  observe: WorkWatches["observe"];
  allowed: Pick<AllowedProjects, "dirs" | "has" | "onChange">;
  lane: CardLane;
  now: () => Date;
  /** `ready` once the saved chats are listed: until then a Tester on a `writing` card can't be told from none. */
  chats: Pick<ChatManager, "start" | "send" | "list" | "open" | "dirOf" | "ready">;
  /** Files a UAT failure that fits no story as a bug under its feature (STORY-95). */
  bugs?: UatBackDeps["bugs"];
  /**
   * Whether project `dir`'s agents get the Featra tools a Tester saves with: the MCP is on and its knowledge isn't
   * read-only, under which the MCP lists only the hand-in (STORY-99).
   */
  tools: (dir: string) => Promise<boolean>;
  log: (message: string) => void;
  gitCommand?: string;
  gitRun?: typeof runGit;
  /** The annotations made in a run's preview (STORY-96); kept in memory without. */
  shots?: UatAnnotations;
}

const STARTED = "UAT scenarios being written";
const NO_TOOLS = "UAT scenarios can't be written: no Featra tools";
const FAILED = "UAT Tester didn't start";

export function createUat(deps: UatDeps) {
  const { scan: scanDir, read = scanDir, observe, allowed, lane, now, chats, tools, log } = deps;
  const git = createMergeGit(deps.gitCommand, deps.gitRun);
  const shots = deps.shots ?? createUatAnnotations({ takes: () => undefined });
  const back = createUatBack({ scan: scanDir, read, lane, now, chats, bugs: deps.bugs, git, shots });
  const result = createUatResult({ scan: scanDir, read, lane, now, git, back, shots });
  const ready = new Map<string, ReadyItem[]>();
  const listeners = new Set<(items: ReadyItem[]) => void>();
  const starting = new Set<string>();
  const running = new Set<Promise<void>>();
  const stalled = createUatStalled(now);

  const all = (): ReadyItem[] =>
    [...ready.values()].flat().toSorted((a, b) => a.since.localeCompare(b.since) || a.feature.localeCompare(b.feature));
  const tell = () => {
    const items = all();
    for (const listener of listeners) listener(items);
  };

  /** Commits `next` as a Tester's start on the feature `look` read, or a failed one; a refusal goes to the Inbox. */
  async function commitStart(dir: string, look: FeatureLook, next: Card, message: string): Promise<void> {
    try {
      await commitFeature(git, look, serializeCard(next), message);
    } catch (err) {
      stalled.set(dir, look.card, err, checkoutAt(look.scan, look.card.id));
      throw err;
    }
    stalled.clear(dir, look.card.id);
  }

  /** Whether a Tester may start on a feature of project `dir`, asking for its chats when the rule is applied. */
  const mayStartIn = (dir: string): MayStart =>
    startable((card) => {
      const since = writingSince(card);
      return since !== null && testerSince(chats.list(dir), card.id, since);
    });

  /**
   * Records on feature `id`, read fresh, where `may` says it should get a Tester, what happens: `no-tools` when the
   * project's agents get no Featra tools to save with, else `writing`, and the Tester's prompt. Null when it needn't.
   */
  async function record(dir: string, id: string, may: MayStart): Promise<string | null> {
    return lane.exclusive(async () => {
      const look = await lookAt(git, await scanDir(dir), id);
      const cards = look?.scan.resolution.cards.map((c) => c.card) ?? [];
      if (!look || !may(look.card, cards, look.config)) return null;
      const on = await tools(dir);
      if (!on && uatStatusOf(look.card) === "no-tools") return null;
      const next = withUatStatus(look.card, on ? "writing" : "no-tools", toIso(now()));
      await commitStart(dir, look, next, `${id}: ${on ? STARTED : NO_TOOLS}`);
      return on ? testerBrief(look.card, cards) : null;
    });
  }

  /** Marks feature `id` `failed` if it is still `writing`: its Tester didn't start, so the user can start it again. */
  async function failed(dir: string, id: string): Promise<void> {
    await lane.exclusive(async () => {
      const look = await lookAt(git, await scanDir(dir), id);
      if (!look || uatStatusOf(look.card) !== "writing") return;
      await commitStart(dir, look, withUatStatus(look.card, "failed", toIso(now())), `${id}: ${FAILED}`);
    });
  }

  /** Starts feature `id`'s Tester where `may` says it should get one; a start that fails is recorded on the card. */
  async function startTester(dir: string, id: string, may: MayStart): Promise<void> {
    const prompt = await record(dir, id, may);
    await scanDir(dir).catch(() => null);
    if (prompt === null) return;
    try {
      const chat = await chats.start(dir, TESTER_ROLE, id);
      chats.send(chat, prompt);
    } catch (err) {
      log(`UAT can't start the Tester on ${id}: ${errorMessage(err)}`);
      await failed(dir, id);
      await scanDir(dir).catch(() => null);
    }
  }

  /** Runs `job` as the one start on feature `id` at a time; null when one is already running. */
  function once(dir: string, id: string, job: () => Promise<void>): Promise<void> | null {
    const key = `${dir}\0${id}`;
    if (starting.has(key)) return null;
    starting.add(key);
    const run = job().finally(() => {
      starting.delete(key);
      running.delete(run);
    });
    running.add(run);
    return run;
  }

  function begin(dir: string, start: UatSeen["start"]) {
    for (const { id, at, since } of start)
      if (!stalled.refusedAt(dir, id, at) && !(since !== null && testerSince(chats.list(dir), id, since)))
        void once(dir, id, () =>
          startTester(dir, id, mayStartIn(dir)).catch((err: unknown) =>
            log(`UAT can't start the Tester on ${id}: ${errorMessage(err)}`),
          ),
        );
  }

  function seen(dir: string, value: UatSeen) {
    stalled.keep(dir, value.retryable);
    begin(dir, value.start);
    const before = JSON.stringify(ready.get(dir) ?? []);
    if (value.ready.length) ready.set(dir, value.ready);
    else ready.delete(dir);
    if (JSON.stringify(value.ready) !== before) tell();
  }

  async function watchProject(dir: string): Promise<() => void> {
    await chats.ready();
    const { value, stop } = await observe(
      dir,
      (scan) => seenOf(dir, scan),
      (next) => seen(dir, next),
    );
    seen(dir, value);
    return () => {
      stop();
      stalled.close(dir);
      if (ready.delete(dir)) tell();
    };
  }

  const projects = watchProjects(allowed, watchProject, log, "UAT");

  return {
    /** The Tester's `save_scenarios`, by the chat `chat`, which must be the feature's Tester; what it is told. */
    async save(dir: string, input: ScenariosInput, chat: string): Promise<{ feature: string; message: string }> {
      const id = input.feature;
      await lane.exclusive(async () => {
        const look = await lookAt(git, await read(dir), id);
        const cards = look?.scan.resolution.cards.map((c) => c.card) ?? [];
        if (!look || !atUat(look.card, cards, look.config) || !uatStatusOf(look.card)) {
          throw new ApiError(UAT_MESSAGES.notWaiting(id));
        }
        const tester = chats.list(dir).find((c) => c.id === chat);
        if (tester?.role.id !== TESTER_ROLE || tester.card !== id) throw new ApiError(UAT_MESSAGES.notTester);
        if (hasRun(scenariosOf(look.card))) throw new ApiError(UAT_BACK_MESSAGES.noResave(id));
        const stories = new Set(itemsOf(id, cards).map((c) => c.id));
        const stray = input.scenarios.find((s) => !stories.has(s.story));
        if (stray) throw new ApiError(UAT_MESSAGES.notStory(stray.story, id));
        const next = withScenarios(look.card, input.scenarios, draftAuthor(chat), toIso(now()));
        await commitFeature(git, look, serializeCard(next), `${id}: UAT scenarios by the Tester`);
        stalled.clear(dir, id);
      });
      await scanDir(dir).catch(() => null);
      return { feature: id, message: UAT_MESSAGES.saved(id, input.scenarios.length) };
    },

    /** The UAT run's Pass or Fail on one scenario (uat-result.ts). */
    result,

    /**
     * The user's "Write scenarios again" on feature `id`, where no Tester could start: it starts one now, or records
     * that the project's agents still get no Featra tools. Refused while a Tester is on it or it isn't waiting at UAT.
     * The Inbox's Try again too, on a feature whose start git refused to record (BUG-66): its card may say it needs a
     * Tester, or `writing` with no Tester chat on it (`startable`).
     */
    async retry(dir: string, id: string): Promise<null> {
      const look = await lookAt(git, await read(dir), id);
      const cards = look?.scan.resolution.cards.map((c) => c.card) ?? [];
      const free = mayStartIn(dir);
      const may: MayStart = (...a) => canRetryTester(...a) || free(...a);
      if (!look || !may(look.card, cards, look.config)) throw new ApiError(UAT_MESSAGES.notStuck(id));
      const job = once(dir, id, () => startTester(dir, id, may));
      if (!job) throw new ApiError(UAT_MESSAGES.notStuck(id));
      await job;
      return null;
    },

    ...back,

    /** Whether project `dir` has UAT on now. */
    async on(dir: string): Promise<boolean> {
      return (await scanDir(dir))?.collected.config.uat === true;
    },

    /** The features ready to test across the open projects now, and each change to `listener` until `stop`. */
    watch(listener: (items: ReadyItem[]) => void): { ready: ReadyItem[]; stop: () => void } {
      listeners.add(listener);
      return { ready: all(), stop: () => listeners.delete(listener) };
    },

    /** The features whose Tester's start git refused to record, and each change to `listener` until `stop` (BUG-66). */
    watchStalled: stalled.watch,

    /** Waits for the watches still starting and the Testers being started. */
    async idle() {
      await projects.ready();
      while (running.size) await Promise.all(running);
    },

    close() {
      projects.close();
      listeners.clear();
      stalled.clearListeners();
    },
  };
}

export type UatService = ReturnType<typeof createUat>;
