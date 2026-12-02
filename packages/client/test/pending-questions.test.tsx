/**
 * STORY-86: which questions the chat list can answer, read from the Inbox's own requests (ADR 0057). `questionsByChat`
 * is the real rule over Inbox items; the watch is proved through the real App with the fake Inbox server.
 */
import { cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { InboxItem } from "@featra/work-format/inbox";
import { questionsByChat } from "../src/components/chat/usePendingQuestions.ts";
import { asks, chatWith, COLOUR, FEATURES } from "./components/answer-card-helpers.tsx";

afterEach(cleanup);

const item = (chat: string, request: InboxItem["request"]): InboxItem => ({
  chat,
  chatName: chat,
  request,
  since: "2026-12-01T00:00:00.000Z",
});
const question = (id: string, questions = [COLOUR]) => asks(questions, id)[1] as InboxItem["request"];
const APPROVAL: InboxItem["request"] = {
  type: "approval",
  id: "t1",
  name: "Bash",
  input: { command: "ls" },
  forChat: false,
};

describe("AC1, AC6: questionsByChat — the question each chat waits on", () => {
  it("is each chat's question, by chat", () => {
    const byChat = questionsByChat({ items: [item("a", question("q1")), item("b", question("q2", [FEATURES]))] });
    expect([...byChat.keys()]).toEqual(["a", "b"]);
    expect(byChat.get("b")?.questions).toEqual([FEATURES]);
  });

  it("leaves tool approvals out: an approval is not a question", () => {
    expect(questionsByChat({ items: [item("a", APPROVAL)] }).size).toBe(0);
  });

  it("takes a chat's oldest question when it waits on more than one", () => {
    const byChat = questionsByChat({ items: [item("a", question("q1")), item("a", question("q2"))] });
    expect(byChat.get("a")?.id).toBe("q1");
  });
});

/** The Inbox watches opened at no wait: the Inbox page's own wait is the setting's, never none. */
const atOnce = (app: Awaited<ReturnType<typeof chatWith>>) => app.chats.inbox.watches.filter((w) => w.wait === 0);

describe("AC6: the chat list watches the Inbox at no wait only while a chat waits on a question", () => {
  it("opens no watch of its own while no chat waits on a question", async () => {
    const app = await chatWith([{ type: "turn-end", outcome: "done" }]);
    expect(atOnce(app)).toEqual([]);
  });

  it("watches the project at no wait once a chat asks", async () => {
    const app = await chatWith(asks([COLOUR]));
    expect(atOnce(app).map((w) => w.dir)).toEqual([expect.any(String)]);
  });
});
