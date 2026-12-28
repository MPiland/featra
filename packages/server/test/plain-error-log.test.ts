/**
 * BUG-103 review: when the disk or git stops something, the answer is plain and the host's log has the system's own
 * words, whoever asked: the window, an agent, or the Dev Lead's `request_merge`. Real services, sockets, git and cards;
 * only the Agent SDK, the clock and the disk's rename (refused as Windows does for a file in use) are faked.
 */
import type * as FsPromises from "node:fs/promises";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ApiError } from "../src/api-error.ts";
import { writeAtomic } from "../src/atomic-write.ts";
import { failedRun, GIT_BUSY } from "../src/git-run.ts";
import { startServer } from "../src/ws-server.ts";
import { storyWorld, type Client, type StoryWorld } from "./story-fixture.ts";
import { connect, request } from "./ws-client.ts";

const disk = vi.hoisted(() => ({ held: false }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>();
  return {
    ...real,
    rename: async (...args: Parameters<typeof real.rename>) => {
      if (!disk.held) return real.rename(...args);
      const [path, dest] = args.map(String);
      const message = `EBUSY: resource busy or locked, rename '${path}' -> '${dest}'`;
      throw Object.assign(new Error(message), { code: "EBUSY", syscall: "rename", path, dest });
    },
  };
});

let w: StoryWorld;
let session: Client;
/** Set: the hand-in's knowledge files are written, and its card is held. */
let cardHeld = false;
const writeCard = async (path: string, text: string) => {
  disk.held = cardHeld;
  await writeAtomic(path, text).finally(() => (disk.held = false));
};
beforeAll(async () => {
  w = await storyWorld({ drafted: true, config: "knowledge: edit\n", handIns: { writeCard } });
  const story = await w.spawnAs({ agent: await w.agentOf(w.drafter) }, "STORY-5");
  session = await w.agentOf(story.chat);
});
afterEach(() => {
  disk.held = false;
  cardHeld = false;
});
afterAll(() => w.close());

const PLAIN =
  /^Can't save the card: \S.*STORY-\d+-card\.md can't be opened or changed\. Another program may have it open/;

describe("a card that can't be saved (BUG-103)", () => {
  it("is plain to the user who edited it, with the system's words in the log", async () => {
    disk.held = true;
    const edit = { field: "notes", from: "", to: "picked up soon" };
    const { result } = await w.window.ask("card.update", { dir: w.repo.main, id: "STORY-5", edit });
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(PLAIN) });
    expect(w.logged).toContainEqual(expect.stringMatching(/^STORY-5 couldn't be saved: EBUSY: .* rename /));
  });

  it("is plain to the agent that reported on it, with the system's words in the log", async () => {
    disk.held = true;
    const answer = await session.ask("card.update", { card: "STORY-5", stage: "In Review" });
    expect(answer).toMatchObject({ ok: false, error: expect.stringMatching(PLAIN) });
    expect(w.logged).toContainEqual(expect.stringMatching(/^An agent's card\.update failed: EBUSY: .* rename /));
  });

  it("is plain to the agent that handed in knowledge, with the system's words in the log", async () => {
    cardHeld = true;
    const changes = [{ kind: "note", topic: "Sockets", note: "Kept." }];
    const answer = await session.ask("knowledge.handIn", { changes });
    expect(answer).toMatchObject({ ok: false, error: expect.stringMatching(PLAIN) });
    expect(w.logged).toContainEqual(expect.stringMatching(/^An agent's knowledge\.handIn failed: EBUSY: .* rename /));
  });
});

describe("a git that is busy (BUG-103)", () => {
  it("is plain to the user, with git's words in the log", async () => {
    const stderr = "fatal: Unable to create '/repo/.git/index.lock': File exists.";
    const logged: string[] = [];
    const token = "test-token-0123456789";
    const server = await startServer({
      token,
      api: () => Promise.reject(failedRun(["commit"], { code: 128, stdout: "", stderr })),
      log: (line) => void logged.push(line),
    });
    const socket = await connect(`${server.url}?token=${token}`);
    try {
      const answer = await socket.ask(request(1, "story.accept", { dir: "/repo", id: "STORY-1" }));
      expect(answer).toEqual({ id: 1, ok: false, error: `Couldn't finish Accept for STORY-1. ${GIT_BUSY}` });
      expect(logged).toContain(`story.accept failed: git commit failed: ${stderr}`);
    } finally {
      socket.close();
      await server.close();
    }
  });
});

describe("a refusal with more for the log (BUG-106)", () => {
  it("is logged without the sign-ins in what it says", async () => {
    const logged: string[] = [];
    const token = "test-token-0123456789";
    const refusal = new ApiError("The hook at https://sam:hunter2@example.invalid/x says no.", "exit code 1");
    const server = await startServer({
      token,
      api: () => Promise.reject(refusal),
      log: (line) => void logged.push(line),
    });
    const socket = await connect(`${server.url}?token=${token}`);
    try {
      const said = "The hook at https://example.invalid/x says no.";
      const answer = await socket.ask(request(1, "story.accept", { dir: "/repo", id: "STORY-1" }));
      expect(answer).toEqual({ id: 1, ok: false, error: said });
      expect(logged).toContain(`story.accept refused: ${said} (exit code 1)`);
    } finally {
      socket.close();
      await server.close();
    }
  });
});
