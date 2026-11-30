/**
 * STORY-83: the agent bar on a project's Browser pane lasts the turns that drove it. The server tells the desktop host
 * (`browserDone`) when the last turn that called the browser tools on the pane ends: done, stopped, or its session
 * ended. Another chat's turn ending leaves the pane to the chat still driving it. The real session manager, Claude
 * adapter and browser agent; only `query` (the SDK) and the desktop host that drives the pane are faked.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { BrowserOutcome, ChatEvent } from "@featra/work-format";
import { createBrowserAgent } from "../src/browser-agent.ts";
import type { ChatManager } from "../src/chat-manager.ts";
import { createHostBrowser, type DriveRequest } from "../src/host-browser.ts";
import { parseServerMessage, type ServerMessage } from "../src/host-messages.ts";
import { chat, closeChats, DIR } from "./chat-fixture.ts";
import { sdk } from "./fake-query.ts";
import { until } from "./until.ts";

afterEach(closeChats);

const consoled = { action: "console" };
const turnEnds = (events: ChatEvent[]) => events.filter((e) => e.type === "turn-end").length;

/** The real browser agent over `manager`'s chats, its tools on; `dones` is what the host is told of turns ending. */
function browsing(manager: ChatManager, hold = false) {
  const dones: string[] = [];
  const offs: string[] = [];
  const ons: string[] = [];
  const asked: DriveRequest[] = [];
  /** With `hold`, each call waits on the host until the test lets it answer. */
  const held: (() => void)[] = [];
  const page: BrowserOutcome = { kind: "page", url: "http://localhost:5173/", title: "App", content: "" };
  const browser = createBrowserAgent({
    chats: manager,
    projectOn: () => Promise.resolve(true),
    drive: (request): Promise<BrowserOutcome> => {
      asked.push(request);
      return hold ? new Promise((resolve) => held.push(() => resolve(page))) : Promise.resolve(page);
    },
    done: (dir) => void dones.push(dir),
    off: (dir) => void offs.push(dir),
    on: (dir) => void ons.push(dir),
  });
  const call = (id: string) => browser.call(id, consoled, { link: {} });
  const answer = () => held.shift()?.();
  return { browser, call, dones, offs, ons, asked, answer };
}

/** A chat whose turn is running: its message sent and its agent started. */
async function inTurn(c: Awaited<ReturnType<typeof chat>>, n = 0) {
  c.send("check the page");
  const run = await c.run(n);
  run.say(sdk.init());
  return run;
}

describe("the agent bar lasts the turn: the host is told when it ends (STORY-83)", () => {
  it("tells the host once the turn that called the tools ends, not after each call", async () => {
    const c = await chat();
    const b = browsing(c.manager);
    const run = await inTurn(c);
    await b.call(c.id);
    await b.call(c.id);
    expect(b.asked).toHaveLength(2);
    expect(b.dones).toEqual([]);
    run.say(sdk.success("Done."));
    await until(() => turnEnds(c.events) === 1);
    expect(b.dones).toEqual([DIR]);
  });

  it("tells it nothing when a turn that never called the tools ends", async () => {
    const c = await chat();
    const b = browsing(c.manager);
    const run = await inTurn(c);
    run.say(sdk.success("Done."));
    await until(() => turnEnds(c.events) === 1);
    expect(b.dones).toEqual([]);
  });

  it("tells it when the chat is stopped", async () => {
    const c = await chat();
    const b = browsing(c.manager);
    const run = await inTurn(c);
    await b.call(c.id);
    await c.manager.stop(c.id);
    // What the SDK answers an interrupt with.
    run.say(sdk.failure());
    await until(() => turnEnds(c.events) === 1);
    expect(b.dones).toEqual([DIR]);
  });

  it("tells it when the chat's session ends mid-turn, its project closed", async () => {
    const c = await chat();
    const b = browsing(c.manager);
    await inTurn(c);
    await b.call(c.id);
    c.manager.closeProjects(() => false);
    expect(b.dones).toEqual([DIR]);
  });

  it("tells it when the agent crashes mid-turn", async () => {
    const c = await chat();
    const b = browsing(c.manager);
    const run = await inTurn(c);
    await b.call(c.id);
    run.crash(new Error("claude exited"));
    await until(() => turnEnds(c.events) === 1);
    expect(b.dones).toEqual([DIR]);
  });

  it("tells it again for the next turn that calls them", async () => {
    const c = await chat();
    const b = browsing(c.manager);
    const run = await inTurn(c);
    await b.call(c.id);
    run.say(sdk.success("Done."));
    await until(() => turnEnds(c.events) === 1);
    c.send("again");
    await until(() => run.heard.length === 2);
    await b.call(c.id);
    run.say(sdk.success("Done."));
    await until(() => turnEnds(c.events) === 2);
    expect(b.dones).toEqual([DIR, DIR]);
  });
});

describe("two chats on one project's pane (STORY-83)", () => {
  it("another chat's turn ending leaves the bar of the chat still driving the pane", async () => {
    const first = await chat();
    const b = browsing(first.manager);
    const other = await first.manager.start(DIR, "developer");
    const events: ChatEvent[] = [];
    first.manager.watch(other, (e) => events.push(e));
    const one = await inTurn(first);
    first.manager.send(other, "check it too");
    const two = await first.run(1);
    two.say(sdk.init("claude-sonnet-5-5", "session-2"));
    await b.call(first.id);
    await b.call(other);
    two.say(sdk.success("Done."));
    await until(() => turnEnds(events) === 1);
    expect(b.dones).toEqual([]);
    one.say(sdk.success("Done."));
    await until(() => turnEnds(first.events) === 1);
    expect(b.dones).toEqual([DIR]);
  });

  it("a chat whose turn never called the tools ending leaves the bar too", async () => {
    const first = await chat();
    const b = browsing(first.manager);
    const other = await first.manager.start(DIR, "developer");
    const events: ChatEvent[] = [];
    first.manager.watch(other, (e) => events.push(e));
    await inTurn(first);
    await b.call(first.id);
    first.manager.send(other, "hello");
    const two = await first.run(1);
    two.say(sdk.init("claude-sonnet-5-5", "session-2"), sdk.success("Hi."));
    await until(() => turnEnds(events) === 1);
    expect(b.dones).toEqual([]);
  });
});

describe("switched off, then on again, across a turn's end (STORY-83)", () => {
  it("after the turn ended, switching back on doesn't give the pane back to the agent", async () => {
    const c = await chat();
    const b = browsing(c.manager);
    const run = await inTurn(c);
    await b.call(c.id);
    await b.browser.setChat(c.id, false);
    expect(b.offs).toEqual([DIR]);
    run.say(sdk.success("Done."));
    await until(() => turnEnds(c.events) === 1);
    expect(b.dones).toEqual([DIR]);
    await b.browser.setChat(c.id, true);
    expect(b.ons).toEqual([]);
  });
});

describe("the host is told over the channel (STORY-83)", () => {
  it("as browserDone with the project, which survives the channel; a malformed one is dropped", () => {
    const sent: ServerMessage[] = [];
    createHostBrowser((m) => sent.push(m)).done("/work/app");
    expect(sent).toEqual([{ type: "browserDone", dir: "/work/app" }]);
    expect(parseServerMessage(JSON.parse(JSON.stringify(sent[0])))).toEqual(sent[0]);
    expect(parseServerMessage({ type: "browserDone", dir: null })).toBeNull();
  });
});

describe("a call still in flight when its turn ends (STORY-83, review of PR #101)", () => {
  it("the host is told only once the call has ended, so the bar doesn't stay up after it", async () => {
    const c = await chat();
    const b = browsing(c.manager, true);
    const run = await inTurn(c);
    const call = b.call(c.id);
    await until(() => b.asked.length === 1);
    run.say(sdk.success("Done."));
    await until(() => turnEnds(c.events) === 1);
    expect(b.dones).toEqual([]);
    b.answer();
    await call;
    expect(b.dones).toEqual([DIR]);
  });

  it("after Stop, too: a call still waiting on the host holds the done until it ends", async () => {
    const c = await chat();
    const b = browsing(c.manager, true);
    const run = await inTurn(c);
    const call = b.call(c.id);
    await until(() => b.asked.length === 1);
    await c.manager.stop(c.id);
    run.say(sdk.failure());
    await until(() => turnEnds(c.events) === 1);
    expect(b.dones).toEqual([]);
    b.answer();
    await call;
    expect(b.dones).toEqual([DIR]);
  });

  it("a call after its turn ended (a background subagent's) holds no other chat's bar once it ends", async () => {
    const first = await chat();
    const b = browsing(first.manager, true);
    const one = await inTurn(first);
    one.say(sdk.success("Done."));
    await until(() => turnEnds(first.events) === 1);
    const late = b.call(first.id);
    await until(() => b.asked.length === 1);
    const other = await first.manager.start(DIR, "developer");
    const events: ChatEvent[] = [];
    first.manager.watch(other, (e) => events.push(e));
    first.manager.send(other, "check it too");
    const two = await first.run(1);
    two.say(sdk.init("claude-sonnet-5-5", "session-2"));
    const second = b.call(other);
    await until(() => b.asked.length === 2);
    b.answer();
    await late;
    expect(b.dones).toEqual([]);
    b.answer();
    await second;
    two.say(sdk.success("Done."));
    await until(() => turnEnds(events) === 1);
    expect(b.dones).toEqual([DIR]);
  });
});
