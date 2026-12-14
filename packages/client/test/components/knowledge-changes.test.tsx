/**
 * STORY-97 (the user's side): a story waiting in Acceptance lists the knowledge changes its hand-in wrote, grouped by
 * file, with no ticks; nothing shows when there are none. A bug's changes kept for the Inbox are counted on its card
 * till it can finish (STORY-99). The real App over a fake host whose card server builds the card view with
 * work-format's own rules from the card's stored hand-in.
 */
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  changeId,
  KNOWLEDGE_COPY,
  KNOWLEDGE_INBOX_COPY,
  withHandIn,
  type KnowledgeChange,
  type StoredChange,
  type StoredHandIn,
} from "@featra/work-format";
import { PROJECT, renderApp } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";

afterEach(cleanup);

const CHANGES: KnowledgeChange[] = [
  { kind: "note", topic: "Unit suites", note: "Run them one at a time." },
  { kind: "term", term: "Hand-in", definition: "What a session learned." },
  { kind: "answer", question: "Who reviews?", answer: "The user", why: "They accept." },
];

const each = (list: KnowledgeChange[]): StoredChange[] =>
  list.map((change) => ({ id: changeId(change), change, markers: [] }));
/** A hand-in kept on the card: `written` in the files, `pending` waiting for review. */
const kept = (written: KnowledgeChange[], pending: KnowledgeChange[] = []): StoredHandIn => ({
  written: each(written),
  pending: each(pending),
  applied: written.map(changeId),
});

async function openStory(status: string, stored: StoredHandIn | null, type: "story" | "bug" = "story") {
  const story = cardOf({ id: "STORY-5", type, parent: "FEAT-2", status, title: "Spawn five" });
  const app = renderApp({
    cards: {
      [PROJECT.dir]: [
        cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Delegation" }),
        stored ? withHandIn(story, stored) : story,
      ],
    },
  });
  await screen.findByRole("region", { name: "Work list" });
  await app.user.click(screen.getByRole("button", { name: "Delegation" }));
  await app.user.click(await screen.findByRole("button", { name: "Spawn five" }));
  return screen.findByRole("complementary", { name: "STORY-5 card" });
}

const list = (pane: HTMLElement) => within(pane).queryByRole("region", { name: KNOWLEDGE_COPY.heading });

describe("the Accept view's knowledge changes", () => {
  it("lists the written changes by file, with no ticks", async () => {
    const pane = await openStory("Acceptance", kept(CHANGES));
    const region = list(pane);
    expect(region).not.toBeNull();
    const files = within(region!)
      .getAllByRole("heading", { level: 4 })
      .map((h) => h.textContent);
    expect(files).toEqual(["CONTEXT.md", "decisions.md", "open-questions.md", "NOTES.md"]);
    expect(within(within(region!).getByRole("list", { name: "NOTES.md" })).getByRole("listitem").textContent).toBe(
      "New note Unit suites — Run them one at a time.",
    );
    expect(
      within(within(region!).getByRole("list", { name: "open-questions.md" })).getByRole("listitem").textContent,
    ).toBe("Answered Who reviews?");
    expect(within(region!).queryAllByRole("checkbox")).toEqual([]);
  });

  it("shows nothing when the hand-in had no changes", async () => {
    expect(list(await openStory("Acceptance", kept([])))).toBeNull();
  });

  it("shows nothing while the changes wait for review, or before the story waits for acceptance", async () => {
    expect(list(await openStory("Acceptance", kept([], CHANGES)))).toBeNull();
    cleanup();
    expect(list(await openStory("In Review", kept(CHANGES)))).toBeNull();
  });
});

describe("a bug's knowledge changes kept for the Inbox", () => {
  it("are counted on its card, and a story's aren't", async () => {
    const inbox: StoredHandIn = { ...kept([], CHANGES), inbox: true };
    const pane = await openStory("In Progress", inbox, "bug");
    expect(within(pane).getByText(KNOWLEDGE_INBOX_COPY.bugWaits(3))).toBeTruthy();
    cleanup();
    expect(within(await openStory("In Progress", inbox)).queryByText(KNOWLEDGE_INBOX_COPY.bugWaits(3))).toBeNull();
  });
});
