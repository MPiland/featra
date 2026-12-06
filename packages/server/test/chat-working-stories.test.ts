/**
 * STORY-91 (review): the working count never reads 0 while Featra is about to start more work on its own: a story
 * session queued behind one whose turn ends, or a Dev Lead about to be told how a story's turn went. A restart waiting
 * on that 0 would drop the queue and the notices, which live only in memory. Through the real session manager and
 * Claude adapter; only the Agent SDK is faked, and a worktree that takes a while to make is a gated `prepare`.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createChatManager, type ChatManager } from "../src/chat-manager.ts";
import { createClaudeProvider } from "../src/claude-provider.ts";
import { createRoleRegistry } from "../src/role-registry.ts";
import { fakeClaude, sdk } from "./fake-query.ts";
import { until } from "./until.ts";

const DIR = "/home/me/demo";
const managers: ChatManager[] = [];
afterEach(() => {
  for (const m of managers.splice(0)) m.close();
});

/** The real manager with one story slot per project. */
function app() {
  const claude = fakeClaude();
  const manager = createChatManager({
    providers: [createClaudeProvider(claude.deps)],
    roles: createRoleRegistry(),
    storyLimit: async () => 1,
  });
  managers.push(manager);
  const story = (id: string, parent: string | null, prepare: () => Promise<unknown>) =>
    manager.startStory({
      dir: DIR,
      roleId: "developer",
      story: { id, parent, feature: "FEAT-2", featureTitle: "Delegation" },
      prepare: prepare as never,
    });
  return { ...claude, manager, story };
}

/** A promise and what settles it. */
function gate() {
  let settle: (() => void) | undefined;
  const promise = new Promise<void>((done) => (settle = done));
  return { promise, resolve: () => settle?.() };
}

const prepared = (first: string) => async () => ({ cwd: DIR, first, undo: async () => {} });

/** Every count pushed from now on, after the one the watch starts with. */
function counts(manager: ChatManager) {
  const seen: number[] = [];
  const { count } = manager.watchWorking((n) => seen.push(n));
  return { start: count, seen, now: () => seen.at(-1) ?? count };
}

describe("work Featra is about to start counts as working", () => {
  it("a story session queued behind one whose turn ends: the count never drops to 0 on the way", async () => {
    const a = app();
    await a.story("STORY-5", null, prepared("Do 5."));
    await until(() => (a.runs[0]?.heard.length ?? 0) === 1);
    // The next one waits for the slot, and its worktree takes a while to make once it has it.
    const { promise: making, resolve: made } = gate();
    await a.story("STORY-6", null, async () => {
      await making;
      return prepared("Do 6.")();
    });
    const watch = counts(a.manager);
    expect(watch.start).toBe(2);

    a.runs[0]!.say(sdk.init(), sdk.success("Done."));
    await until(() => a.manager.list(DIR).find((c) => c.story?.id === "STORY-5")?.running === false);
    made();
    await until(() => (a.runs[1]?.heard.length ?? 0) === 1);
    expect(watch.seen).not.toContain(0);
    expect(watch.now()).toBe(1);
  });

  it("a Dev Lead with a story's notice still to be sent: the count never drops to 0 before it starts", async () => {
    const a = app();
    const lead = await a.manager.start(DIR, "developer");
    await a.story("STORY-5", lead, prepared("Do 5."));
    await until(() => (a.runs[0]?.heard.length ?? 0) === 1);
    const watch = counts(a.manager);
    expect(watch.start).toBe(1);

    a.runs[0]!.say(sdk.init(), sdk.success("Done."));
    // The notice reaches the Dev Lead, whose turn starts with it.
    await until(() => (a.runs[1]?.heard.length ?? 0) === 1);
    expect(watch.seen).not.toContain(0);
    expect(watch.now()).toBe(1);
  });

  it("a queued session that is taken off the queue stops counting", async () => {
    const a = app();
    await a.story("STORY-5", null, prepared("Do 5."));
    await until(() => (a.runs[0]?.heard.length ?? 0) === 1);
    const { chat } = await a.story("STORY-6", null, prepared("Do 6."));
    const watch = counts(a.manager);
    expect(watch.start).toBe(2);
    expect(a.manager.dropQueued(chat)).toBe(true);
    await until(() => watch.now() === 1);
  });
});
