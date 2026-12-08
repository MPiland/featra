/**
 * UAT on the server (STORY-93): a real repository with FEAT-1 in progress on its branch, the real scanner, watches,
 * card lane and UAT service, and work-format's rules (uat-world.ts). Only the chat manager is faked: it records the
 * Tester chats started and what they are sent, and lists them as the real one does.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BUILT_IN_ROLES,
  TESTER_ROLE,
  UAT_MESSAGES,
  uatOf,
  uatStatusOf,
  type ReadyItem,
  type Scenario,
} from "@featra/work-format";
import { uatWorld, type UatWorld } from "./uat-world.ts";

const SCENARIO: Scenario = {
  title: "Sign in",
  steps: ["Open the app", "Sign in"],
  expected: "The home page shows",
  story: "STORY-1",
};

let w: UatWorld;

beforeEach(async () => {
  w = await uatWorld();
});

afterEach(async () => {
  await w.dispose();
});

describe("STORY-93 AC2: accepting a feature's last story starts a Tester session", () => {
  it("records writing on the feature's card and starts a Tester on it, sent the descriptions and criteria", async () => {
    await w.start();
    expect(w.started).toEqual([{ dir: w.repo.main, role: TESTER_ROLE, card: "FEAT-1", id: "chat-1" }]);
    expect(BUILT_IN_ROLES.some((r) => r.id === TESTER_ROLE)).toBe(true);
    expect(uatStatusOf(w.onBranch())).toBe("writing");
    const [first] = w.sent;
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
    await w.start();
    await w.restart();
    expect(w.started).toHaveLength(1);
  });

  it("starts none while a story is still open", async () => {
    await w.start({ story1: "In Progress" });
    expect(w.started).toEqual([]);
    expect(uatStatusOf(w.onBranch())).toBeNull();
  });

  it("changes nothing with UAT off", async () => {
    await w.start({ yaml: "" });
    expect(w.started).toEqual([]);
    expect(uatStatusOf(w.onBranch())).toBeNull();
  });

  it("says whether the project has UAT on", async () => {
    await w.start();
    expect(await w.uat.on(w.repo.main)).toBe(true);
  });

  it("says the project has UAT off when its config doesn't turn it on", async () => {
    await w.start({ yaml: "" });
    expect(await w.uat.on(w.repo.main)).toBe(false);
  });
});

describe("STORY-93 AC2: a Tester that can't start leaves the feature for the user to start again", () => {
  it("starts none when the project's agents get no Featra tools, says so on the card, and starts one once they do", async () => {
    w.tools = false;
    await w.start();
    expect(w.started).toEqual([]);
    expect(uatStatusOf(w.onBranch())).toBe("no-tools");
    await w.restart();
    expect(w.started).toEqual([]);
    expect(w.onBranch().history.filter((e) => e.field === "uat")).toHaveLength(1);

    // Still none: asking again records nothing more.
    await w.uat.retry(w.repo.main, "FEAT-1");
    expect(w.onBranch().history.filter((e) => e.field === "uat")).toHaveLength(1);

    w.tools = true;
    await w.uat.retry(w.repo.main, "FEAT-1");
    await w.settle();
    expect(w.started).toEqual([{ dir: w.repo.main, role: TESTER_ROLE, card: "FEAT-1", id: "chat-1" }]);
    expect(uatStatusOf(w.onBranch())).toBe("writing");
  });

  it("records a start that fails, not writing, and the user's retry starts the Tester", async () => {
    w.startFails = "The provider isn't signed in.";
    await w.start();
    expect(w.started).toEqual([]);
    expect(uatStatusOf(w.onBranch())).toBe("failed");
    expect(w.logs.join("\n")).toContain("The provider isn't signed in.");
    await w.restart();
    expect(w.started).toEqual([]);

    w.startFails = null;
    await w.uat.retry(w.repo.main, "FEAT-1");
    await w.settle();
    expect(w.started.map((c) => c.card)).toEqual(["FEAT-1"]);
    expect(uatStatusOf(w.onBranch())).toBe("writing");
  });

  it("refuses a retry while a Tester is on the feature, and on a feature not at UAT", async () => {
    await w.start();
    await expect(w.uat.retry(w.repo.main, "FEAT-1")).rejects.toThrow(UAT_MESSAGES.notStuck("FEAT-1"));
    await expect(w.uat.retry(w.repo.main, "FEAT-9")).rejects.toThrow(UAT_MESSAGES.notStuck("FEAT-9"));
    expect(w.started).toHaveLength(1);
  });
});

describe("STORY-93 AC2: the Tester saves the scenarios on the feature's card", () => {
  it("writes them to the card on the feature's branch, where a restart reads them, and says the feature is ready", async () => {
    await w.start();
    const heard: ReadyItem[][] = [];
    const watching = w.uat.watch((items) => heard.push(items));
    expect(watching.ready).toEqual([]);
    const answer = await w.uat.save(w.repo.main, { feature: "FEAT-1", scenarios: [SCENARIO] }, "chat-1");
    expect(answer).toEqual({ feature: "FEAT-1", message: UAT_MESSAGES.saved("FEAT-1", 1) });
    await w.settle();
    const saved = w.onBranch();
    expect(saved.history.at(-1)).toMatchObject({ field: "uat", to: "ready", by: "session:chat-1" });
    const scan = await w.watches.scan(w.repo.main);
    const cards = scan!.resolution.cards.map((c) => c.card);
    expect(uatOf(saved, cards, scan!.collected.config)).toEqual({ status: "ready", scenarios: [SCENARIO] });
    expect(heard.at(-1)).toEqual([
      { project: w.repo.main, feature: "FEAT-1", title: "Ship it", since: "2026-12-01T10:00:00Z" },
    ]);
    watching.stop();
  });

  it("refuses a chat that isn't the feature's Tester", async () => {
    await w.start();
    w.started.push({ dir: w.repo.main, role: "developer", card: "FEAT-1", id: "dev-1" });
    w.started.push({ dir: w.repo.main, role: TESTER_ROLE, card: "FEAT-9", id: "other-1" });
    for (const chat of ["dev-1", "other-1", "nobody"])
      await expect(w.uat.save(w.repo.main, { feature: "FEAT-1", scenarios: [SCENARIO] }, chat)).rejects.toThrow(
        UAT_MESSAGES.notTester,
      );
    expect(uatStatusOf(w.onBranch())).toBe("writing");
  });

  it("refuses a scenario from a story that isn't the feature's", async () => {
    await w.start();
    const stray = { ...SCENARIO, story: "STORY-7" };
    await expect(w.uat.save(w.repo.main, { feature: "FEAT-1", scenarios: [stray] }, "chat-1")).rejects.toThrow(
      UAT_MESSAGES.notStory("STORY-7", "FEAT-1"),
    );
  });

  it("refuses a feature that isn't waiting at UAT", async () => {
    await w.start({ story1: "In Progress" });
    w.started.push({ dir: w.repo.main, role: TESTER_ROLE, card: "FEAT-1", id: "tester-1" });
    await expect(w.uat.save(w.repo.main, { feature: "FEAT-1", scenarios: [SCENARIO] }, "tester-1")).rejects.toThrow(
      UAT_MESSAGES.notWaiting("FEAT-1"),
    );
  });
});
