/**
 * STORY-91: how many agents are working, for Restart to update. Through the real session manager and Claude adapter;
 * only the SDK's `query` is fake. The count is the chat list's own rule (work-format's `isWorking`), across every open
 * project, pushed as it changes.
 */
import { afterEach, describe, expect, it } from "vitest";
import { isWorking } from "@featra/work-format";
import { createChatManager } from "../src/chat-manager.ts";
import { createClaudeProvider } from "../src/claude-provider.ts";
import { createRoleRegistry } from "../src/role-registry.ts";
import { chat, closeChats, DIR } from "./chat-fixture.ts";
import { fakeClaude, sdk } from "./fake-query.ts";
import { until } from "./until.ts";

afterEach(closeChats);

const BASH = { command: "npm test" };

/** Every count the manager pushes, from the one it answers as the watch starts. */
function counts(manager: Awaited<ReturnType<typeof chat>>["manager"]) {
  const seen: number[] = [];
  const { count, stop } = manager.watchWorking((n) => seen.push(n));
  seen.unshift(count);
  return { seen, stop, last: () => seen.at(-1) };
}

describe("the working count follows each chat's turn", () => {
  it("is 0 before a turn, 1 while it runs, and 0 once it ends: pushed only as it changes", async () => {
    const c = await chat();
    const watch = counts(c.manager);
    expect(watch.seen).toEqual([0]);
    c.send("do it");
    const run = await c.run();
    expect(watch.last()).toBe(1);
    run.say(sdk.init(), sdk.assistant("m1", [sdk.text("Working on it")]));
    run.say(sdk.success("done"));
    await until(() => watch.last() === 0);
    expect(watch.seen).toEqual([0, 1, 0]);
  });

  it("counts a chat waiting on an approval mid-turn, and not one waiting on your reply", async () => {
    const c = await chat();
    const watch = counts(c.manager);
    c.send("test it");
    const run = await c.run();
    run.say(sdk.init(), sdk.assistant("m1", [sdk.toolUse("t1", "Bash", BASH)]));
    const asked = run.ask("Bash", BASH, "t1");
    await until(() => c.events.some((e) => e.type === "approval"));
    expect(watch.last()).toBe(1);
    expect(c.manager.list(DIR)[0]!.waiting).toBeTruthy();
    c.manager.approve(c.id, "t1", { choice: "allow" });
    await asked;
    run.say(sdk.success("Over to you"));
    await until(() => watch.last() === 0);
    expect(isWorking(c.manager.list(DIR)[0]!)).toBe(false);
  });

  it("matches what the chat list shows as working", async () => {
    const c = await chat();
    const watch = counts(c.manager);
    c.send("do it");
    await c.run();
    expect(watch.last()).toBe(c.manager.list(DIR).filter(isWorking).length);
    expect(watch.last()).toBe(1);
  });

  it("stops pushing once the watch stops", async () => {
    const c = await chat();
    const watch = counts(c.manager);
    watch.stop();
    c.send("do it");
    await c.run();
    expect(watch.seen).toEqual([0]);
  });
});

describe("the working count spans every open project", () => {
  it("adds up the projects' chats, and drops a project the user closes", async () => {
    const claude = fakeClaude();
    const manager = createChatManager({ providers: [createClaudeProvider(claude.deps)], roles: createRoleRegistry() });
    try {
      const watch = counts(manager);
      const here = await manager.start(DIR, "developer");
      const there = await manager.start("/home/me/other", "developer");
      manager.send(here, "one");
      manager.send(there, "two");
      await until(() => claude.runs.length === 2);
      expect(watch.last()).toBe(2);
      manager.closeProjects((dir) => dir === DIR);
      await until(() => watch.last() === 1);
      expect(manager.list(DIR).filter(isWorking)).toHaveLength(1);
    } finally {
      manager.close();
    }
  });
});
