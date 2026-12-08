/**
 * STORY-93: the Tester's `save_scenarios` through the real agent bridge and the real UAT service (uat-world.ts). The
 * MCP's off switch applies; the knowledge setting does not, as for the Dev Lead's summary: the save writes the
 * feature's card, no knowledge file. The MCP lists the tool only while the project has UAT on.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { uatStatusOf, UAT_MESSAGES, type KnowledgePermission, type Scenario } from "@featra/work-format";
import { AGENT_MESSAGES, createAgentBridge } from "../src/agent-bridge.ts";
import { createLogWriter } from "../src/log-writer.ts";
import { uatWorld, type UatWorld } from "./uat-world.ts";

const SCENARIO: Scenario = {
  title: "Sign in",
  steps: ["Open the app", "Sign in"],
  expected: "The home page shows",
  story: "STORY-1",
};
const params = { feature: "FEAT-1", scenarios: [SCENARIO] };
const settings: { enabled: boolean; knowledge: KnowledgePermission } = { enabled: true, knowledge: "propose" };
const writer = createLogWriter({ fs: { read: async () => null, write: async () => {} }, now: () => new Date() });

let w: UatWorld;

/** A bridge whose chat-1 is the Tester the UAT service started on FEAT-1. */
function bridge(withScenarios = true) {
  return createAgentBridge({
    entry: null,
    enabled: async () => settings.enabled,
    knowledge: async () => settings.knowledge,
    chats: {
      info: (id) => (id === "chat-1" ? { dir: w.repo.main, session: "Tester" } : null),
      report: () => {},
      retitle: () => {},
    },
    writer,
    ...(withScenarios ? { scenarios: w.uat } : {}),
  });
}

beforeEach(async () => {
  settings.enabled = true;
  settings.knowledge = "propose";
  w = await uatWorld();
});

afterEach(async () => {
  await w.dispose();
});

describe("uat.scenarios on the bridge", () => {
  it("saves with the knowledge setting read-only: it writes the feature's card, no knowledge file", async () => {
    await w.start();
    settings.knowledge = "read-only";
    await expect(bridge().call("chat-1", "uat.scenarios", params)).resolves.toEqual({
      feature: "FEAT-1",
      message: UAT_MESSAGES.saved("FEAT-1", 1),
    });
    expect(uatStatusOf(w.onBranch())).toBe("ready");
  });

  it("is refused when the project's MCP is off", async () => {
    await w.start();
    settings.enabled = false;
    await expect(bridge().call("chat-1", "uat.scenarios", params)).rejects.toThrow(AGENT_MESSAGES.mcpOff);
    expect(uatStatusOf(w.onBranch())).toBe("writing");
  });

  it("says saving isn't available when the server has no UAT", async () => {
    await w.start();
    await expect(bridge(false).call("chat-1", "uat.scenarios", params)).rejects.toThrow(UAT_MESSAGES.noSave);
  });
});

describe("uat.tools: the MCP lists save_scenarios only while the project has UAT on", () => {
  it("is on with UAT and the MCP on", async () => {
    await w.start();
    expect(await bridge().call("chat-1", "uat.tools", null)).toEqual({ on: true });
  });

  it("is off with UAT off", async () => {
    await w.start({ yaml: "" });
    expect(await bridge().call("chat-1", "uat.tools", null)).toEqual({ on: false });
  });

  it("is off without UAT on the server", async () => {
    await w.start();
    expect(await bridge(false).call("chat-1", "uat.tools", null)).toEqual({ on: false });
  });

  it("stays on with the MCP switched off under a running chat, whose save is then told why it is refused", async () => {
    await w.start();
    settings.enabled = false;
    expect(await bridge().call("chat-1", "uat.tools", null)).toEqual({ on: true });
  });
});
