/**
 * The UAT tests' world (STORY-93): a real repository with FEAT-1 in progress on its branch, the real scanner, watches,
 * card lane and UAT service, and work-format's rules. Only the chat manager is faked: it records the Tester chats
 * started and what they are sent, and lists them as the real one does, on a turn from a message until it ends; a test
 * can make its start fail. Whether the
 * project's agents get the Featra tools is a switch here, as the app's settings would answer it. The scanner is the
 * real one, counted: how many scans read git.
 */
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { parseCard, toIso, type ChatSummary } from "@featra/work-format";
import type { SentAnnotation } from "@featra/work-format/annotations";
import { createAllowedProjects } from "../src/allowed-projects.ts";
import { createBugFiling } from "../src/bug-filing.ts";
import { createCardLane } from "../src/card-lane.ts";
import { CLAUDE_IMAGES } from "../src/claude-input.ts";
import type { ImageAttachment } from "../src/provider.ts";
import { createUatAnnotations } from "../src/uat-annotations.ts";
import { createUat, type UatService } from "../src/uat-service.ts";
import type { runGit } from "../src/git-run.ts";
import { createRepoGit } from "../src/repo-git.ts";
import type { ChatManager } from "../src/chat-manager.ts";
import { createScanner, type Scanner } from "../src/work-scan.ts";
import { createWorkWatches, type WatchFolder, type WorkWatches } from "../src/work-watch.ts";
import { card, cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";

export const BRANCH = "feature/1-ship";
/** The Dev Lead's chat, and the story chat it started on STORY-1, which make it FEAT-1's Dev Lead (feature-lead.ts). */
export const LEAD = "lead-1";
export const LEAD_CHATS: UatWorld["others"] = [
  { id: LEAD, role: "dev-lead" },
  { id: "dev-1", role: "developer", story: { id: "STORY-1", parent: LEAD } },
];

export interface UatWorld {
  repo: CardRepo;
  watches: WorkWatches;
  uat: UatService;
  /** The chats started, listed as started now unless one says `startedAt`. */
  started: { dir: string; role: string; card?: string; id: string; startedAt?: string }[];
  sent: { id: string; text: string }[];
  /** What went with each message sent that took annotations (STORY-96): their screenshots read, and their details. */
  attached: { id: string; images: ImageAttachment[]; annotations: SentAnnotation[] }[];
  /** The app's data folder, where the run's annotations are kept and their screenshots saved; none by default. */
  dataDir: string | undefined;
  /** How the UAT service runs git, set before `start` or `restart`; the platform's by default (BUG-99). */
  gitRun: typeof runGit | undefined;
  logs: string[];
  /** Whether the project's agents get the Featra tools. Default: they do. */
  tools: boolean;
  /** Why the next Tester start fails, or null for a start that works. */
  startFails: string | null;
  /** Why a message to a chat is refused, as a busy chat refuses it, or null when it takes it (STORY-95). */
  sendFails: string | null;
  /** The chats on a turn: a chat sent a message is on one until `turnEnds`, as the real one is (STORY-95). */
  running: Set<string>;
  /** Chat `id`'s turn ended, or died. */
  turnEnds: (id: string) => void;
  /**
   * The chats that are the project's, beside the Testers started: a Dev Lead's, for one (STORY-95), or an earlier run's
   * Tester, started at `startedAt` (default: now, as the Testers started are).
   */
  others: { id: string; role: string; card?: string; startedAt?: string; story?: { id: string; parent: string } }[];
  /** The saved chats aren't listed yet: the chat manager's `ready` lists them only after the project's next scan. */
  loading: boolean;
  /** The UAT service's card lane: the one bug filing shares (STORY-95). */
  lane: ReturnType<typeof createCardLane>;
  /** The faked chat manager the UAT service is given, for other services over the same project (BUG-61). */
  chats: Pick<ChatManager, "start" | "send" | "list" | "open" | "dirOf" | "ready">;
  /** How many scans read git rather than reuse its last answer (BUG-61). */
  gitReads: number;
  /** FEAT-1 as its branch has it. */
  onBranch: () => ReturnType<typeof parseCard>;
  /** Scans, waits for the Testers being started, and again for what they changed. */
  settle: () => Promise<void>;
  /** A new UAT service over the same project, as after a restart. */
  restart: () => Promise<void>;
  /** The project with `yaml` in its config and STORY-1 at `story1`, FEAT-1 started on its branch, and UAT watching. */
  start: (options?: { yaml?: string; story1?: string }) => Promise<void>;
  dispose: () => Promise<void>;
}

const now = () => new Date("2026-12-01T10:00:00Z");

/** With `watchFolder`, the watches' file watcher: one that never fires stands in for a system that reports late. */
export async function uatWorld({ watchFolder }: { watchFolder?: WatchFolder } = {}): Promise<UatWorld> {
  const repo = await cardRepo();
  withIdentity(repo);
  const real = createScanner(createRepoGit());
  const scanner: Scanner = {
    ...real,
    scan: (dir, reuse, found) => {
      if (!reuse) world.gitReads++;
      return real.scan(dir, reuse, found);
    },
  };
  const watches = createWorkWatches(scanner, () => {}, watchFolder);
  const lane = createCardLane();
  const allowed = createAllowedProjects();

  const busy = (id: string) => ({ running: world.running.has(id), waiting: null });
  const chats: UatWorld["chats"] = {
    start: async (dir: string, role: string, on?: string) => {
      if (world.startFails !== null) throw new Error(world.startFails);
      const id = `chat-${world.started.length + 1}`;
      world.started.push({ dir, role, ...(on ? { card: on } : {}), id });
      return id;
    },
    send: (
      id: string,
      text: string,
      images: readonly ImageAttachment[] = [],
      annotations: readonly SentAnnotation[] = [],
    ) => {
      if (world.sendFails !== null) throw new Error(world.sendFails);
      world.sent.push({ id, text });
      if (annotations.length) world.attached.push({ id, images: [...images], annotations: [...annotations] });
      world.running.add(id);
    },
    list: () =>
      (world.loading
        ? []
        : [
            ...world.started.map((c) => ({
              id: c.id,
              card: c.card,
              startedAt: c.startedAt ?? toIso(now()),
              role: { id: c.role, name: c.role },
              ...busy(c.id),
            })),
            ...world.others.map((c) => ({
              startedAt: toIso(now()),
              ...c,
              role: { id: c.role, name: c.role },
              ...busy(c.id),
            })),
          ]) as unknown as ChatSummary[],
    ready: async () => {
      if (!world.loading) return;
      await watches.scan(repo.main);
      world.loading = false;
    },
    open: async () => {},
    dirOf: (id: string) =>
      world.started.some((c) => c.id === id) || world.others.some((c) => c.id === id) ? repo.main : null,
  };

  const world: UatWorld = {
    repo,
    watches,
    uat: undefined as unknown as UatService,
    started: [],
    sent: [],
    attached: [],
    dataDir: undefined,
    gitRun: undefined,
    logs: [],
    tools: true,
    startFails: null,
    sendFails: null,
    running: new Set(),
    turnEnds: (id) => world.running.delete(id),
    others: [],
    loading: false,
    lane,
    chats,
    gitReads: 0,
    onBranch: () => parseCard(repo.git(repo.main, "show", `${BRANCH}:.featra/cards/FEAT-1-card.md`) + "\n"),
    settle,
    restart,
    start,
    dispose,
  };

  const build = () =>
    createUat({
      scan: watches.scan,
      observe: watches.observe,
      allowed,
      lane,
      now,
      chats,
      bugs: createBugFiling({ scan: watches.scan, now, lane }),
      ...(world.gitRun ? { gitRun: world.gitRun } : {}),
      tools: async () => world.tools,
      log: (m) => world.logs.push(m),
      shots: createUatAnnotations({ dataDir: world.dataDir, takes: () => CLAUDE_IMAGES }),
    });

  async function settle() {
    await watches.scan(repo.main);
    await world.uat.idle();
    await watches.scan(repo.main);
    await world.uat.idle();
  }

  async function restart() {
    world.uat.close();
    await world.uat.idle();
    world.uat = build();
    await settle();
  }

  async function start({ yaml = "uat: true\n", story1 = "Done" } = {}) {
    await writeFile(join(repo.main, ".featra", "config.yaml"), `version: 1\n${yaml}`);
    await repo.write(
      repo.main,
      card("FEAT-1", "feature", null, "active", {
        title: "Ship it",
        description: "People sign in.",
        acs: [{ text: "Signed in, the home page shows", done: false, test: null }],
      }),
    );
    await repo.write(
      repo.main,
      card("STORY-1", "story", "FEAT-1", story1, {
        title: "Sign in",
        description: "A person signs in with a password.",
        acs: [{ text: "A wrong password says so", done: false, test: null }],
      }),
    );
    await repo.write(repo.main, card("STORY-2", "story", "FEAT-1", "Cancelled"));
    repo.commit(repo.main, "plan");
    repo.git(repo.main, "branch", BRANCH);
    await repo.commitOn(BRANCH, (tree) => writeFile(join(tree, "feature.txt"), "feature\n"), "work");
    allowed.set([repo.main]);
    world.uat = build();
    await watches.watch(repo.main, () => {});
    await settle();
  }

  async function dispose() {
    world.uat?.close();
    await world.uat?.idle();
    allowed.set([]);
    watches.close();
    await scanner.close();
    await repo.dispose();
  }

  return world;
}
