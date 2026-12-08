/**
 * UAT (STORY-93, ADR 0062). With UAT on, a feature whose stories are all finished waits at UAT: this service watches
 * every open project and, for each such feature no Tester has started on, records `writing` on its card and starts a
 * Tester chat on it with the feature's and stories' descriptions and criteria. It is state-based, so a restart or a
 * missed change picks it up at the next scan, and the card's `writing` keeps a second Tester from starting. The Tester
 * saves its scenarios through the Featra MCP's `save_scenarios`, written into the feature's card where its branch has it
 * (feature-look's `writeFeature`), in the card lane. Features ready to test are told to the Inbox.
 */
import {
  draftAuthor,
  itemsOf,
  needsTester,
  serializeCard,
  testerPrompt,
  TESTER_ROLE,
  toIso,
  uatOf,
  UAT_MESSAGES,
  withScenarios,
  withUatStarted,
  type ReadyItem,
  type ScenariosInput,
} from "@featra/work-format";
import type { AllowedProjects } from "./allowed-projects.ts";
import { ApiError } from "./api-error.ts";
import type { CardLane } from "./card-lane.ts";
import type { ChatManager } from "./chat-manager.ts";
import { lookAt, writeFeature } from "./feature-look.ts";
import type { runGit } from "./git-run.ts";
import { createMergeGit } from "./merge-git.ts";
import { watchProjects } from "./project-watch.ts";
import type { Scan } from "./work-scan.ts";
import type { WorkWatches } from "./work-watch.ts";

export interface UatDeps {
  scan: (dir: string) => Promise<Scan | null>;
  observe: WorkWatches["observe"];
  allowed: Pick<AllowedProjects, "dirs" | "has" | "onChange">;
  lane: CardLane;
  now: () => Date;
  chats: Pick<ChatManager, "start" | "send" | "list">;
  log: (message: string) => void;
  gitCommand?: string;
  gitRun?: typeof runGit;
}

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
      if (uatOf(f, cards, config)?.status !== "ready") return [];
      const since = f.history.findLast((e) => e.field === "uat")?.at ?? "";
      return [{ project: dir, feature: f.id, title: f.title, since }];
    }),
  };
}

export function createUat(deps: UatDeps) {
  const { scan: scanDir, observe, allowed, lane, now, chats, log } = deps;
  const git = createMergeGit(deps.gitCommand, deps.gitRun);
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

  /** Records `writing` on feature `id`, read fresh, then starts its Tester; nothing when it no longer needs one. */
  async function startTester(dir: string, id: string): Promise<void> {
    const started = await lane.exclusive(async () => {
      const look = await lookAt(git, await scanDir(dir), id);
      const cards = look?.scan.resolution.cards.map((c) => c.card) ?? [];
      if (!look || !needsTester(look.card, cards, look.config)) return null;
      const next = withUatStarted(look.card, toIso(now()));
      await writeFeature(git, look, serializeCard(next), `${id}: UAT scenarios being written`);
      return testerPrompt(look.card, cards);
    });
    if (started === null) return;
    await scanDir(dir).catch(() => null);
    const chat = await chats.start(dir, TESTER_ROLE, id);
    chats.send(chat, started);
  }

  function begin(dir: string, ids: readonly string[]) {
    for (const id of ids) {
      const key = `${dir}\0${id}`;
      if (starting.has(key)) continue;
      starting.add(key);
      const job = startTester(dir, id)
        .catch((err: unknown) =>
          log(`UAT can't start the Tester on ${id}: ${err instanceof Error ? err.message : String(err)}`),
        )
        .finally(() => {
          starting.delete(key);
          running.delete(job);
        });
      running.add(job);
    }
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
        if (!look || !uatOf(look.card, cards, look.config)) throw new ApiError(UAT_MESSAGES.notWaiting(id));
        const tester = chats.list(dir).find((c) => c.id === chat);
        if (tester?.role.id !== TESTER_ROLE || tester.card !== id) throw new ApiError(UAT_MESSAGES.notTester);
        const stories = new Set(itemsOf(id, cards).map((c) => c.id));
        const stray = input.scenarios.find((s) => !stories.has(s.story));
        if (stray) throw new ApiError(UAT_MESSAGES.notStory(stray.story, id));
        const next = withScenarios(look.card, input.scenarios, draftAuthor(chat), toIso(now()));
        await writeFeature(git, look, serializeCard(next), `${id}: UAT scenarios by the Tester`);
      });
      await scanDir(dir).catch(() => null);
      return { feature: id, message: UAT_MESSAGES.saved(id, input.scenarios.length) };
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
