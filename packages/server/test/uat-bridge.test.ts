/**
 * STORY-93: the Tester's `save_scenarios` through the real agent bridge and the real UAT service (uat-world.ts). The
 * MCP's off switch applies, and so does Read only, which lets only the hand-in through (STORY-99). The MCP lists the
 * tool only while the project has UAT on.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  scenariosOf,
  uatStatusOf,
  UAT_BACK_MESSAGES,
  UAT_MESSAGES,
  type KnowledgePermission,
  type Scenario,
} from "@featra/work-format";
import { AGENT_MESSAGES, createAgentBridge } from "../src/agent-bridge.ts";
import { createLogWriter } from "../src/log-writer.ts";
import { LEAD, LEAD_CHATS, uatWorld, type UatWorld } from "./uat-world.ts";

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
      info: (id) => (id === "chat-1" || id === LEAD ? { dir: w.repo.main, session: id } : null),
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
  // Spec change (STORY-99): Read only used to withhold the whole MCP, so a Tester never had this tool (uat-service.ts);
  // now its chats have the MCP for their hand-in alone, and the server refuses this call, as that did.
  it("is refused with the knowledge setting read-only, which lets only the hand-in through", async () => {
    await w.start();
    settings.knowledge = "read-only";
    await expect(bridge().call("chat-1", "uat.scenarios", params)).rejects.toThrow(AGENT_MESSAGES.readOnly);
    expect(uatStatusOf(w.onBranch())).toBe("writing");
  });

  it("saves under Propose edits: it writes the feature's card, no knowledge file", async () => {
    await w.start();
    settings.knowledge = "propose";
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

/** FEAT-1's run over with Sign in failed, and the failure sent to the Dev Lead. */
async function sent() {
  await w.start();
  w.others = LEAD_CHATS;
  await bridge().call("chat-1", "uat.scenarios", params);
  await w.settle();
  await w.uat.result({ dir: w.repo.main, id: "FEAT-1", scenario: 0, title: "Sign in", result: "failed", note: "x" });
}

describe("STORY-95: the Dev Lead's and the follow-up Tester's calls on the bridge", () => {
  it("puts a failure somewhere with route_failure, by the feature's Dev Lead", async () => {
    await sent();
    const answer = await bridge().call(LEAD, "uat.routeFailure", {
      feature: "FEAT-1",
      scenario: "Sign in",
      to: "STORY-1",
    });
    expect(answer).toMatchObject({ feature: "FEAT-1" });
    expect(scenariosOf(w.onBranch())[0]?.sentTo).toBe("STORY-1");
  });

  it("refuses input to fix, and every call with the MCP off", async () => {
    await sent();
    await expect(bridge().call(LEAD, "uat.routeFailure", { feature: "FEAT-1", to: "STORY-1" })).rejects.toThrow(
      UAT_BACK_MESSAGES.badRoute,
    );
    await expect(bridge().call("chat-1", "uat.markAffected", { feature: "FEAT-1" })).rejects.toThrow(
      UAT_BACK_MESSAGES.badAffected,
    );
    settings.enabled = false;
    await expect(
      bridge().call(LEAD, "uat.routeFeedback", { feature: "FEAT-1", feedback: 1, to: "roadmap" }),
    ).rejects.toThrow(AGENT_MESSAGES.mcpOff);
  });
});
