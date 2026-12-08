/**
 * UAT (STORY-93, ADR 0062). With UAT on, a feature whose stories are all finished waits at UAT: this service watches
 * every open project and, for each such feature no Tester has started on, records `writing` on its card and starts a
 * Tester chat on it with the feature's and stories' descriptions and criteria. It is state-based, so a restart or a
 * missed change picks it up at the next scan, and the card's `writing` keeps a second Tester from starting. The Tester
 * saves its scenarios through the Featra MCP's `save_scenarios`, written into the feature's card where its branch has it
 * (feature-look's `writeFeature`), in the card lane. Features ready to test are told to the Inbox.
 *
 * A Tester that can't save, because the project's agents get no Featra tools, isn't started: the card says `no-tools`.
 * One whose start fails leaves the card `failed`, not `writing`. Either way the user's "Write scenarios again" (`retry`)
 * starts it once the cause is fixed.
 */
import {
  atUat,
  canRetryTester,
  draftAuthor,
  errorMessage,
  itemsOf,
  hasRun,
  needsTester,
  noteRefusal,
  resultRefusal,
  runFailed,
  scenariosOf,
  serializeCard,
  testerBrief,
  TESTER_ROLE,
  toIso,
  uatOf,
  uatStatusOf,
  UAT_BACK_MESSAGES,
  UAT_MESSAGES,
  withScenarios,
  withUatResult,
  withUatStatus,
  type ReadyItem,
  type UatResultAnswer,
  type UatResultParams,
  type ScenariosInput,
} from "@featra/work-format";
import type { AllowedProjects } from "./allowed-projects.ts";
import { ApiError } from "./api-error.ts";
import type { CardLane } from "./card-lane.ts";
import type { ChatManager } from "./chat-manager.ts";
import { commitFeature, lookAt, writeFeature } from "./feature-look.ts";
import type { runGit } from "./git-run.ts";
import { createMergeGit } from "./merge-git.ts";
import { watchProjects } from "./project-watch.ts";
import { createUatBack, type UatBackDeps } from "./uat-back.ts";
import type { Scan } from "./work-scan.ts";
import type { WorkWatches } from "./work-watch.ts";

export interface UatDeps {
  scan: WorkWatches["scan"];
  observe: WorkWatches["observe"];
  allowed: Pick<AllowedProjects, "dirs" | "has" | "onChange">;
  lane: CardLane;
  now: () => Date;
  chats: Pick<ChatManager, "start" | "send" | "list" | "open" | "dirOf">;
  /** Files a UAT failure that fits no story as a bug under its feature (STORY-95). */
  bugs?: UatBackDeps["bugs"];
  /**
   * Whether project `dir`'s agents get the Featra tools a Tester saves with: the MCP is on and its knowledge isn't
   * read-only, which withholds the whole MCP (agent-bridge's `attach`).
   */
  tools: (dir: string) => Promise<boolean>;
  log: (message: string) => void;
  gitCommand?: string;
  gitRun?: typeof runGit;
}

const STARTED = "UAT scenarios being written";
const NO_TOOLS = "UAT scenarios can't be written: no Featra tools";
const FAILED = "UAT Tester didn't start";
const RESULT = "UAT result";
const ACCEPTED = "UAT passed, accepted by the user";

/** What one scan says of a project's UAT: the features a Tester should start on, and those ready to test. */
interface UatSeen {
  start: string[];
  ready: ReadyItem[];
}

function seenOf(dir: string, scan: Scan | null): UatSeen {
  if (!scan) return { start: [], ready: [] };
  const config = scan.collected.config;
  const cards = scan.resolution.cards.map((c) => c.card);
  const features = cards.filter((c) => c.type === "feature");
  return {
    start: features.filter((f) => needsTester(f, cards, config)).map((f) => f.id),
    ready: features.flatMap((f) => {
      const uat = uatOf(f, cards, config);
      if (uat?.status !== "ready" || uat.merge) return [];
      const since = f.history.findLast((e) => e.field === "uat")?.at ?? "";
      return [{ project: dir, feature: f.id, title: f.title, since }];
    }),
  };
}

export function createUat(deps: UatDeps) {
  const { observe, allowed, lane, now, chats, tools, log } = deps;
  // UAT's writes are commits onto the feature's branch, often not checked out: each read of it reads git again.
  const scanDir = (dir: string) => deps.scan(dir, { git: true });
  const git = createMergeGit(deps.gitCommand, deps.gitRun);
  const back = createUatBack({ scan: scanDir, lane, now, chats, bugs: deps.bugs, git });
  const ready = new Map<string, ReadyItem[]>();
  const listeners = new Set<(items: ReadyItem[]) => void>();
  const starting = new Set<string>();
  const running = new Set<Promise<void>>();

  const all = (): ReadyItem[] =>
    [...ready.values()].flat().toSorted((a, b) => a.since.localeCompare(b.since) || a.feature.localeCompare(b.feature));
  const tell = () => {
    const items = all();
    for (const listener of listeners) listener(items);
  };

  /**
   * Records on feature `id`, read fresh, where `may` says it should get a Tester, what happens: `no-tools` when the
   * project's agents get no Featra tools to save with, else `writing`, and the Tester's prompt. Null when it needn't.
   */
  async function record(dir: string, id: string, may: typeof needsTester): Promise<string | null> {
    return lane.exclusive(async () => {
      const look = await lookAt(git, await scanDir(dir), id);
      const cards = look?.scan.resolution.cards.map((c) => c.card) ?? [];
      if (!look || !may(look.card, cards, look.config)) return null;
      const on = await tools(dir);
      if (!on && uatStatusOf(look.card) === "no-tools") return null;
      const next = withUatStatus(look.card, on ? "writing" : "no-tools", toIso(now()));
      await writeFeature(git, look, serializeCard(next), `${id}: ${on ? STARTED : NO_TOOLS}`);
      return on ? testerBrief(look.card, cards) : null;
    });
  }

  /** Marks feature `id` `failed` if it is still `writing`: its Tester didn't start, so the user can start it again. */
  async function failed(dir: string, id: string): Promise<void> {
    await lane.exclusive(async () => {
      const look = await lookAt(git, await scanDir(dir), id);
      if (!look || uatStatusOf(look.card) !== "writing") return;
      const next = withUatStatus(look.card, "failed", toIso(now()));
      await writeFeature(git, look, serializeCard(next), `${id}: ${FAILED}`);
    });
  }

  /** Starts feature `id`'s Tester where `may` says it should get one; a start that fails is recorded on the card. */
  async function startTester(dir: string, id: string, may: typeof needsTester): Promise<void> {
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

  function begin(dir: string, ids: readonly string[]) {
    for (const id of ids)
      void once(dir, id, () =>
        startTester(dir, id, needsTester).catch((err: unknown) =>
          log(`UAT can't start the Tester on ${id}: ${errorMessage(err)}`),
        ),
      );
  }

  function seen(dir: string, value: UatSeen) {
    begin(dir, value.start);
    const before = JSON.stringify(ready.get(dir) ?? []);
    if (value.ready.length) ready.set(dir, value.ready);
    else ready.delete(dir);
    if (JSON.stringify(value.ready) !== before) tell();
  }

  async function watchProject(dir: string): Promise<() => void> {
    const { value, stop } = await observe(
      dir,
      (scan) => seenOf(dir, scan),
      (next) => seen(dir, next),
    );
    seen(dir, value);
    return () => {
      stop();
      if (ready.delete(dir)) tell();
    };
  }

  const projects = watchProjects(allowed, watchProject, log, "UAT");

  return {
    /** The Tester's `save_scenarios`, by the chat `chat`, which must be the feature's Tester; what it is told. */
    async save(dir: string, input: ScenariosInput, chat: string): Promise<{ feature: string; message: string }> {
      const id = input.feature;
      await lane.exclusive(async () => {
        const look = await lookAt(git, await scanDir(dir), id);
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
        await writeFeature(git, look, serializeCard(next), `${id}: UAT scenarios by the Tester`);
      });
      await scanDir(dir).catch(() => null);
      return { feature: id, message: UAT_MESSAGES.saved(id, input.scenarios.length) };
    },

    /**
     * The UAT run's Pass or Fail on one scenario of feature `id` (STORY-94), written into it on the card where its branch
     * has it, and committed there where the branch is checked out (feature-look's `commitFeature`). The click that makes every scenario passed records the user's Accept as well; the merge follows on its own
     * (feature-refresh). Refused when it isn't waiting at UAT, its scenarios aren't ready (a follow-up run's Tester is
     * still picking them), or its scenarios changed since the run showed them.
     *
     * The click that ends the run with failures sends them to the Dev Lead. The result stays saved when that send
     * doesn't go: the answer says why (`unsent`), and the run offers the send again (ADR 0064).
     */
    async result(p: UatResultParams): Promise<UatResultAnswer> {
      const { dir, id } = p;
      if (p.stop && p.result !== "failed") throw new ApiError(UAT_BACK_MESSAGES.stopOnFail);
      const tooLong = noteRefusal(p.note);
      if (tooLong) throw new ApiError(tooLong);
      const over = await lane.exclusive(async () => {
        const look = await lookAt(git, await scanDir(dir), id);
        const cards = look?.scan.resolution.cards.map((c) => c.card) ?? [];
        if (!look || !atUat(look.card, cards, look.config)) throw new ApiError(UAT_MESSAGES.notWaiting(id));
        const why = resultRefusal(look.card);
        if (why) throw new ApiError(why);
        const next = withUatResult(look.card, p.scenario, p.title, p.result, toIso(now()), p.note);
        if (!next) throw new ApiError(UAT_MESSAGES.changed);
        const accepted = next.history.length > look.card.history.length;
        await commitFeature(git, look, serializeCard(next), `${id}: ${accepted ? ACCEPTED : RESULT}`);
        return runFailed(scenariosOf(next));
      });
      await scanDir(dir).catch(() => null);
      // The run is over with failures, or the user stopped it at one: they go to the Dev Lead (STORY-95).
      if (!(over || p.stop)) return null;
      return back.send(dir, id).catch((err: unknown) => ({ unsent: errorMessage(err) }));
    },
    /**
     * The user's "Write scenarios again" on feature `id`, where no Tester could start: it starts one now, or records
     * that the project's agents still get no Featra tools. Refused while a Tester is on it or it isn't waiting at UAT.
     */
    async retry(dir: string, id: string): Promise<null> {
      const look = await lookAt(git, await scanDir(dir), id);
      const cards = look?.scan.resolution.cards.map((c) => c.card) ?? [];
      if (!look || !canRetryTester(look.card, cards, look.config)) throw new ApiError(UAT_MESSAGES.notStuck(id));
      const job = once(dir, id, () => startTester(dir, id, canRetryTester));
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

    /** Waits for the watches still starting and the Testers being started. */
    async idle() {
      await projects.ready();
      while (running.size) await Promise.all(running);
    },

    close() {
      projects.close();
      listeners.clear();
    },
  };
}

export type UatService = ReturnType<typeof createUat>;
