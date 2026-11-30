/**
 * STORY-76 AC1: where Send goes (annotation-send.ts): the chat tied to what the pane previews, and the chats the picker
 * offers. Over the real Work list (work-format's) and chat summaries as the server sends them.
 */
import { describe, expect, it } from "vitest";
import { DRAFTED_BY, type Card } from "@featra/work-format";
import type { ChatSummary } from "@featra/work-format/chat-list";
import { sendChoices, sendTarget } from "../src/annotation-send.ts";
import { cardOf, workList } from "./work-fixtures.ts";

const summary = (id: string, over: Partial<ChatSummary> = {}): ChatSummary => ({
  id,
  provider: "claude",
  role: { id: "dev-lead", name: "Dev Lead", model: "opus", effort: "high" },
  title: null,
  startedAt: "2026-11-28T10:00:00Z",
  running: false,
  waiting: null,
  ...over,
});
const session = (id: string, story: string, parent: string | null, title: string | null = null) =>
  summary(id, {
    role: { id: "developer", name: "Developer", model: "opus", effort: "high" },
    title,
    story: { id: story, parent, feature: "FEAT-2", featureTitle: "Delegation" },
  });

const feature = (draftedBy?: string): Card => {
  const card = cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Delegation" });
  return draftedBy ? { ...card, extra: { ...card.extra, [DRAFTED_BY]: draftedBy } } : card;
};
const story = (sessions: string[] = []): Card => ({
  ...cardOf({ id: "STORY-5", type: "story", parent: "FEAT-2", status: "In Progress", title: "Spawn five" }),
  sessions,
});
const list = (cards: Card[]) => workList([], [], [], cards);

const LEAD = summary("lead", { title: "Shaping" });

describe("the chat Send is tied to", () => {
  it("is a story's latest session, from its card", () => {
    const chats = [LEAD, session("s1", "STORY-5", "lead"), session("s2", "STORY-5", "lead")];
    expect(sendTarget("STORY-5", list([feature(), story(["s1", "s2"])]), chats)).toBe("s2");
    expect(sendTarget("STORY-5", list([feature(), story(["s2", "s1"])]), chats)).toBe("s1");
  });

  it("is the story's last session in the chat list when its card names none that is listed", () => {
    const chats = [
      LEAD,
      session("s1", "STORY-5", "lead"),
      session("s3", "STORY-5", "lead"),
      session("x", "STORY-6", null),
    ];
    expect(sendTarget("STORY-5", list([feature(), story()]), chats)).toBe("s3");
    expect(sendTarget("STORY-5", list([feature(), story(["gone"])]), chats)).toBe("s3");
    expect(sendTarget("STORY-5", undefined, chats)).toBe("s3");
  });

  it("is the Dev Lead chat that drafted a feature, or else the one its stories' sessions nest under", () => {
    const chats = [LEAD, summary("other"), session("s1", "STORY-5", "other")];
    expect(sendTarget("FEAT-2", list([feature("lead"), story()]), chats)).toBe("lead");
    expect(sendTarget("FEAT-2", list([feature(), story()]), chats)).toBe("other");
    expect(sendTarget("FEAT-2", list([feature("gone"), story()]), chats)).toBe("other");
  });

  it("is none when no chat is tied yet: the user picks one", () => {
    expect(sendTarget("STORY-5", list([feature(), story()]), [LEAD])).toBeNull();
    expect(sendTarget("FEAT-2", list([feature(), story()]), [LEAD])).toBeNull();
  });

  it("is never a subagent", () => {
    const sub = summary("sub", { subagent: { parent: "s1", stoppable: false } });
    expect(sendTarget("FEAT-2", list([feature("sub"), story()]), [LEAD, sub])).toBeNull();
  });
});

describe("the chats the picker offers", () => {
  it("are every chat in the project but subagents, by name, with a story session's story", () => {
    const chats = [
      LEAD,
      summary("new"),
      session("s1", "STORY-5", "lead"),
      session("s2", "STORY-5", "lead", "STORY-5 Spawn five"),
      summary("sub", { title: "Explore", subagent: { parent: "s1", stoppable: true } }),
    ];
    expect(sendChoices(chats)).toEqual([
      { id: "lead", label: "Shaping" },
      { id: "new", label: "Dev Lead" },
      { id: "s1", label: "STORY-5 · Developer" },
      { id: "s2", label: "STORY-5 Spawn five" },
    ]);
  });
});
