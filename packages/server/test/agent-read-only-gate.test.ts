/**
 * STORY-99 (review): Read only holds on the server, whatever the MCP lists. A Read only chat is given the MCP for its
 * hand-in, so every other agent call it could send is refused by the bridge with the Read only message; the hand-in and
 * asking whether Read only is on pass. The real bridge; with no services behind it, a call that passes the gate is
 * refused for want of its service instead, which shows it got past.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { AGENT_METHODS, type KnowledgePermission } from "@featra/work-format";
import { AGENT_MESSAGES, createAgentBridge } from "../src/agent-bridge.ts";
import { OWN_REFUSAL, UNDER_READ_ONLY } from "../src/agent-read-only.ts";
import { createLogWriter } from "../src/log-writer.ts";

const settings: { knowledge: KnowledgePermission } = { knowledge: "read-only" };
const writer = createLogWriter({ fs: { read: async () => null, write: async () => {} }, now: () => new Date() });

/** A bridge over no services whose chat-1 is a Dev Lead's in project /p. */
const bridge = () =>
  createAgentBridge({
    entry: null,
    enabled: async () => true,
    knowledge: async () => settings.knowledge,
    chats: {
      info: (id) => (id === "chat-1" ? { dir: "/p", session: "Dev Lead" } : null),
      report: () => {},
      retitle: () => {},
    },
    writer,
  });

/**
 * The calls that write, or wait on the user, which say nothing of Read only themselves: every agent call but those Read
 * only lets through and those that refuse it themselves, so a new call is held to Read only here as it is added.
 */
const GATED = AGENT_METHODS.filter((m) => !UNDER_READ_ONLY.has(m) && !OWN_REFUSAL.has(m));

beforeEach(() => {
  settings.knowledge = "read-only";
});

describe("a Read only chat's agent calls", () => {
  it("are refused for a feature summary and a bug report", async () => {
    await expect(bridge().call("chat-1", "feature.summary", { feature: "FEAT-1" })).rejects.toThrow(
      AGENT_MESSAGES.readOnly,
    );
    await expect(bridge().call("chat-1", "bug.report", { story: "STORY-5", text: "Broke." })).rejects.toThrow(
      AGENT_MESSAGES.readOnly,
    );
  });

  it("are refused for every call that writes or asks the user", async () => {
    expect(GATED).toEqual(expect.arrayContaining(["feature.summary", "bug.report", "session.message", "browser.call"]));
    for (const method of GATED) {
      await expect(bridge().call("chat-1", method, {}), method).rejects.toThrow(AGENT_MESSAGES.readOnly);
    }
  });

  it("let the hand-in through, and asking whether Read only is on", async () => {
    await expect(bridge().call("chat-1", "knowledge.handIn", { changes: [] })).rejects.toThrow(AGENT_MESSAGES.noHandIn);
    await expect(bridge().call("chat-1", "knowledge.readOnly", null)).resolves.toEqual({ on: true });
  });

  it("are not refused for Read only under Propose edits", async () => {
    settings.knowledge = "propose";
    for (const method of GATED) {
      const said = await bridge()
        .call("chat-1", method, {})
        .then(
          () => null,
          (e: unknown) => (e instanceof Error ? e.message : String(e)),
        );
      expect(said, method).not.toBe(AGENT_MESSAGES.readOnly);
    }
  });
});

describe("saving the knowledge setting", () => {
  it("tells each chat's MCP to list its tools again", async () => {
    const pushes: unknown[] = [];
    const b = bridge();
    b.connected("chat-1", {}, (frame) => pushes.push(frame));
    settings.knowledge = "propose";
    await b.settingsSaved();
    expect(pushes).toEqual([{ event: "tools" }]);
  });
});
