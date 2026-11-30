import { describe, expect, it, vi } from "vitest";
import { BROWSER_AGENT_COPY } from "@featra/work-format";
import { createHostBrowser, NO_ANSWER, NO_PANE_HOST, type DriveRequest } from "../src/host-browser.ts";
import { parseHostMessage, parseServerMessage, type ServerMessage } from "../src/host-messages.ts";

/** STORY-40: the server asks the desktop host to carry out an agent's call on the Browser pane, over Node's IPC. */
const request: DriveRequest = {
  dir: "/work/app",
  story: "STORY-9",
  call: { action: "click", target: { ref: "e4" } },
  allowed: ["docs.test:8080"],
  once: ["example.com"],
  own: ["localhost:5173"],
};

describe("asking the host to drive the pane", () => {
  it("numbers each ask, and settles each with the host's own answer", async () => {
    const sent: ServerMessage[] = [];
    const host = createHostBrowser((m) => sent.push(m));
    const first = host.drive(request);
    const second = host.drive({ ...request, call: { action: "screenshot" } });
    expect(sent.map((m) => m.type === "browser" && m.seq)).toEqual([1, 2]);
    expect(sent[0]).toEqual({ type: "browser", seq: 1, ...request });
    host.settle({ type: "browsed", seq: 2, outcome: { kind: "paused" } });
    host.settle({ type: "browsed", seq: 1, outcome: { kind: "done", url: "http://localhost:5173/" } });
    expect(await first).toEqual({ kind: "done", url: "http://localhost:5173/" });
    expect(await second).toEqual({ kind: "paused" });
  });

  it("without a host, or once the host is gone, each call ends undone", async () => {
    expect(await createHostBrowser(null).drive(request)).toEqual({ kind: "failed", message: NO_PANE_HOST });
    const host = createHostBrowser(() => {});
    const waiting = host.drive(request);
    host.close();
    expect(await waiting).toEqual({ kind: "failed", message: NO_PANE_HOST });
  });

  it("a host that never answers ends the call, and its late answer is dropped (review of PR #99)", async () => {
    vi.useFakeTimers();
    try {
      const host = createHostBrowser(() => {}, 1000);
      const hung = host.drive(request);
      await vi.advanceTimersByTimeAsync(1000);
      expect(await hung).toEqual({ kind: "failed", message: NO_ANSWER });
      host.settle({ type: "browsed", seq: 1, outcome: { kind: "paused" } });
      const next = host.drive(request);
      host.settle({ type: "browsed", seq: 2, outcome: { kind: "paused" } });
      expect(await next).toEqual({ kind: "paused" });
    } finally {
      vi.useRealTimers();
    }
  });

  // Re-review of PR #99: the host went on clicking and typing for a call the server had given up on.
  it("tells the host to cancel a call it gave up on, so the host does no more of it", async () => {
    vi.useFakeTimers();
    try {
      const sent: ServerMessage[] = [];
      const host = createHostBrowser((m) => sent.push(m), 1000);
      const hung = host.drive(request);
      await vi.advanceTimersByTimeAsync(1000);
      expect(await hung).toEqual({ kind: "failed", message: NO_ANSWER });
      expect(sent.at(-1)).toEqual({ type: "browserCancel", seq: 1 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("a cancelled call ends at once, and the host is told", async () => {
    const sent: ServerMessage[] = [];
    const host = createHostBrowser((m) => sent.push(m));
    const stop = new AbortController();
    const waiting = host.drive(request, stop.signal);
    stop.abort();
    await expect(waiting).rejects.toThrow(BROWSER_AGENT_COPY.cancelled);
    expect(sent.map((m) => m.type)).toEqual(["browser", "browserCancel"]);
    expect(sent[1]).toEqual({ type: "browserCancel", seq: 1 });
    // One cancelled before it was asked isn't asked at all.
    await expect(host.drive(request, stop.signal)).rejects.toThrow(BROWSER_AGENT_COPY.cancelled);
    expect(sent).toHaveLength(2);
    expect(parseServerMessage(JSON.parse(JSON.stringify(sent[1])))).toEqual(sent[1]);
    expect(parseServerMessage({ type: "browserCancel", seq: "1" })).toBeNull();
  });

  it("tells the host when a project's browser tools are switched off (review of PR #99)", () => {
    const sent: ServerMessage[] = [];
    createHostBrowser((m) => sent.push(m)).off("/work/app");
    expect(sent).toEqual([{ type: "browserOff", dir: "/work/app" }]);
    expect(parseServerMessage(JSON.parse(JSON.stringify(sent[0])))).toEqual(sent[0]);
    expect(parseServerMessage({ type: "browserOff", dir: 4 })).toBeNull();
  });

  it("tells the host when a project's browser tools, switched off, are on again (STORY-40 final check)", () => {
    const sent: ServerMessage[] = [];
    createHostBrowser((m) => sent.push(m)).on("/work/app");
    expect(sent).toEqual([{ type: "browserOn", dir: "/work/app" }]);
    expect(parseServerMessage(JSON.parse(JSON.stringify(sent[0])))).toEqual(sent[0]);
    expect(parseServerMessage({ type: "browserOn" })).toBeNull();
  });

  it("the messages survive the channel, and malformed ones are dropped", () => {
    const ask = { type: "browser", seq: 3, ...request };
    expect(parseServerMessage(JSON.parse(JSON.stringify(ask)))).toEqual(ask);
    expect(parseServerMessage({ ...ask, call: { action: "eval" } })).toBeNull();
    expect(parseServerMessage({ ...ask, story: 4 })).toBeNull();
    expect(parseServerMessage({ ...ask, allowed: ["a b", "ok.test"] })).toEqual({ ...ask, allowed: ["ok.test"] });
    expect(parseServerMessage({ ...ask, own: ["localhost:5173", 4] })).toEqual({ ...ask, own: ["localhost:5173"] });
    expect(parseServerMessage({ ...ask, once: ["a b"] })).toEqual({ ...ask, once: [] });
    expect(parseHostMessage({ type: "browsed", seq: 3, outcome: { kind: "blocked", host: "evil.test" } })).toEqual({
      type: "browsed",
      seq: 3,
      outcome: { kind: "blocked", host: "evil.test" },
    });
    expect(parseHostMessage({ type: "browsed", seq: 3, outcome: { kind: "nope" } })).toEqual({
      type: "browsed",
      seq: 3,
      outcome: { kind: "failed", message: "The Browser pane gave an unexpected answer." },
    });
    expect(parseHostMessage({ type: "browsed", seq: "3" })).toBeNull();
  });
});
