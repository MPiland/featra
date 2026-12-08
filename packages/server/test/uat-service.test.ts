/**
 * UAT on the server (STORY-93): a real repository with FEAT-1 in progress on its branch, the real scanner, watches,
 * card lane and UAT service, and work-format's rules. Only the chat manager is faked: it records the Tester chats
 * started and what they are sent, and lists them as the real one does.
 */
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BUILT_IN_ROLES,
  parseCard,
  TESTER_ROLE,
  UAT_MESSAGES,
  uatOf,
  uatStatusOf,
  type ChatSummary,
  type ReadyItem,
  type Scenario,
} from "@featra/work-format";
import { createAllowedProjects } from "../src/allowed-projects.ts";
import { createCardLane } from "../src/card-lane.ts";
import { createUat, type UatService } from "../src/uat-service.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner } from "../src/work-scan.ts";
import { createWorkWatches, type WorkWatches } from "../src/work-watch.ts";
import { card, cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";

const BRANCH = "feature/1-ship";
const SCENARIO: Scenario = {
  title: "Sign in",
  steps: ["Open the app", "Sign in"],
  expected: "The home page shows",
  story: "STORY-1",
};

let repo: CardRepo;
let scanner: ReturnType<typeof createScanner>;
let watches: WorkWatches;
let uat: UatService;
let started: { dir: string; role: string; card?: string; id: string }[];
let sent: { id: string; text: string }[];
let logs: string[];
const lane = createCardLane();
const now = () => new Date("2026-12-01T10:00:00Z");
const allowed = createAllowedProjects();

const chats = {
  start: async (dir: string, role: string, on?: string) => {
    const id = `chat-${started.length + 1}`;
    started.push({ dir, role, ...(on ? { card: on } : {}), id });
    return id;
  },
  send: (id: string, text: string) => void sent.push({ id, text }),
  list: () =>
    started.map((c) => ({ id: c.id, card: c.card, role: { id: c.role, name: c.role } })) as unknown as ChatSummary[],
};

const build = () =>
  createUat({ scan: watches.scan, observe: watches.observe, allowed, lane, now, chats, log: (m) => logs.push(m) });

/** FEAT-1 as its branch has it. */
const onBranch = () => parseCard(repo.git(repo.main, "show", `${BRANCH}:.featra/cards/FEAT-1-card.md`) + "\n");

async function settle() {
  await watches.scan(repo.main);
  await uat.idle();
  await watches.scan(repo.main);
  await uat.idle();
}

/** The project with `yaml` in its config and STORY-1 at `story1`, FEAT-1 started on its branch, and UAT watching. */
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
  uat = build();
  await watches.watch(repo.main, () => {});
  await settle();
}

beforeEach(async () => {
  started = [];
  sent = [];
  logs = [];
  repo = await cardRepo();
  withIdentity(repo);
  scanner = createScanner(createRepoGit());
  watches = createWorkWatches(scanner, () => {});
});

afterEach(async () => {
  uat?.close();
  await uat?.idle();
  allowed.set([]);
  watches.close();
  await scanner.close();
  await repo.dispose();
});

describe("STORY-93 AC2: accepting a feature's last story starts a Tester session", () => {
  it("records writing on the feature's card and starts a Tester on it, sent the descriptions and criteria", async () => {
    await start();
    expect(started).toEqual([{ dir: repo.main, role: TESTER_ROLE, card: "FEAT-1", id: "chat-1" }]);
    expect(BUILT_IN_ROLES.some((r) => r.id === TESTER_ROLE)).toBe(true);
    expect(uatStatusOf(onBranch())).toBe("writing");
    const [first] = sent;
    expect(first?.id).toBe("chat-1");
    for (const words of [
      "FEAT-1, Ship it",
      "People sign in.",
      "Signed in, the home page shows",
      "STORY-1: Sign in",
      "A person signs in with a password.",
      "A wrong password says so",
      "save_scenarios",
      "not from the code",
    ])
      expect(first?.text).toContain(words);
  });

  it("starts one Tester only, after a restart too", async () => {
    await start();
    uat.close();
    await uat.idle();
    uat = build();
    await settle();
    expect(started).toHaveLength(1);
  });

  it("starts none while a story is still open", async () => {
    await start({ story1: "In Progress" });
    expect(started).toEqual([]);
    expect(uatStatusOf(onBranch())).toBeNull();
  });

  it("changes nothing with UAT off", async () => {
    await start({ yaml: "" });
    expect(started).toEqual([]);
    expect(uatStatusOf(onBranch())).toBeNull();
  });
});

describe("STORY-93 AC2: the Tester saves the scenarios on the feature's card", () => {
  it("writes them to the card on the feature's branch, where a restart reads them, and says the feature is ready", async () => {
    await start();
    const heard: ReadyItem[][] = [];
    const watching = uat.watch((items) => heard.push(items));
    expect(watching.ready).toEqual([]);
    const answer = await uat.save(repo.main, { feature: "FEAT-1", scenarios: [SCENARIO] }, "chat-1");
    expect(answer).toEqual({ feature: "FEAT-1", message: UAT_MESSAGES.saved("FEAT-1", 1) });
    await settle();
    const saved = onBranch();
    expect(saved.history.at(-1)).toMatchObject({ field: "uat", to: "ready", by: "session:chat-1" });
    const scan = await watches.scan(repo.main);
    const cards = scan!.resolution.cards.map((c) => c.card);
    expect(uatOf(saved, cards, scan!.collected.config)).toEqual({ status: "ready", scenarios: [SCENARIO] });
    expect(heard.at(-1)).toEqual([
      { project: repo.main, feature: "FEAT-1", title: "Ship it", since: "2026-12-01T10:00:00Z" },
    ]);
    watching.stop();
  });

  it("refuses a chat that isn't the feature's Tester", async () => {
    await start();
    started.push({ dir: repo.main, role: "developer", card: "FEAT-1", id: "dev-1" });
    started.push({ dir: repo.main, role: TESTER_ROLE, card: "FEAT-9", id: "other-1" });
    for (const chat of ["dev-1", "other-1", "nobody"])
      await expect(uat.save(repo.main, { feature: "FEAT-1", scenarios: [SCENARIO] }, chat)).rejects.toThrow(
        UAT_MESSAGES.notTester,
      );
    expect(uatStatusOf(onBranch())).toBe("writing");
  });

  it("refuses a scenario from a story that isn't the feature's", async () => {
    await start();
    const stray = { ...SCENARIO, story: "STORY-7" };
    await expect(uat.save(repo.main, { feature: "FEAT-1", scenarios: [stray] }, "chat-1")).rejects.toThrow(
      UAT_MESSAGES.notStory("STORY-7", "FEAT-1"),
    );
  });

  it("refuses a feature that isn't waiting at UAT", async () => {
    await start({ story1: "In Progress" });
    started.push({ dir: repo.main, role: TESTER_ROLE, card: "FEAT-1", id: "tester-1" });
    await expect(uat.save(repo.main, { feature: "FEAT-1", scenarios: [SCENARIO] }, "tester-1")).rejects.toThrow(
      UAT_MESSAGES.notWaiting("FEAT-1"),
    );
  });
});
