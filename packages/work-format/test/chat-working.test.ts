/** STORY-91: which chats count as working agents, for Restart to update: the chat list's own rule. */
import { describe, expect, it } from "vitest";
import {
  BUILT_IN_ROLES,
  isWorking,
  newSummary,
  normalizeWorking,
  reduceSummary,
  workingAgents,
  type ChatEvent,
} from "../src/index.ts";

const DEVELOPER = BUILT_IN_ROLES.find((r) => r.id === "developer")!;
const fold = (events: ChatEvent[]) =>
  events.reduce(reduceSummary, newSummary("c1", "claude", DEVELOPER, "2026-11-09T10:00:00.000Z"));
const sent: ChatEvent = { type: "user", text: "test it" };
const approval: ChatEvent = { type: "approval", id: "t1", name: "Bash", input: { command: "npm test" }, forChat: true };
const done: ChatEvent = { type: "turn-end", outcome: "done" };

describe("isWorking", () => {
  it("is a chat whose turn is running, waiting on you or not", () => {
    expect(isWorking(fold([]))).toBe(false);
    expect(isWorking(fold([sent]))).toBe(true);
    const asking = fold([sent, approval]);
    expect(asking.waiting).not.toBeNull();
    expect(isWorking(asking)).toBe(true);
  });

  it("is a chat Queued for a story slot: it starts on its own", () => {
    const queued = { ...fold([]), queued: true as const };
    expect(queued.running).toBe(false);
    expect(isWorking(queued)).toBe(true);
  });

  it("is not a chat waiting on your reply: its turn has ended", () => {
    const replied = fold([sent, done]);
    expect(replied.waiting).toBe("reply");
    expect(isWorking(replied)).toBe(false);
  });
});

describe("workingAgents", () => {
  it("counts the chats that are working", () => {
    expect(workingAgents([])).toBe(0);
    expect(workingAgents([fold([sent]), fold([sent, done]), fold([sent, approval]), fold([])])).toBe(2);
  });
});

describe("normalizeWorking", () => {
  it("keeps a whole count, and reads anything else as none working", () => {
    expect(normalizeWorking({ count: 3 })).toEqual({ count: 3 });
    for (const bad of [null, "3", {}, { count: "3" }, { count: -1 }, { count: 1.5 }, { count: Number.NaN }])
      expect(normalizeWorking(bad)).toEqual({ count: 0 });
  });
});
