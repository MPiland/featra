/**
 * STORY-99 (the user's side): a finished story's knowledge to review is one Inbox item: its changes listed by file,
 * each ticked, as in the Accept view, each can be unticked or reworded, and Approve sends that review; Dismiss drops
 * them all. A change that didn't fit says so. The real Inbox view and review; only the host's bridge is faked
 * (writing the changes is the server's to prove).
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import {
  changeId,
  KNOWLEDGE_INBOX_COPY,
  KNOWLEDGE_REVIEW_COPY,
  reviewItems,
  type KnowledgeChange,
  type KnowledgeItem,
  type ReviewedChange,
} from "@featra/work-format";
import { InboxView } from "../../src/components/inbox/InboxView.tsx";
import { INBOX_COPY, type KnowledgeApproved } from "../../src/inbox.ts";
import type { KnowledgeActions } from "../../src/components/inbox/KnowledgeInboxItem.tsx";

afterEach(cleanup);

const NOTE: KnowledgeChange = { kind: "note", topic: "Unit suites", note: "Run them one at a time." };
const TERM: KnowledgeChange = { kind: "term", term: "Hand-in", definition: "What a session learned." };
const DIR = "/work/app";
const itemOf = (changes: KnowledgeChange[], problem?: string): KnowledgeItem => ({
  project: DIR,
  card: "STORY-5",
  title: "Spawn five",
  since: "2026-12-11T10:00:00Z",
  changes: reviewItems(
    changes.map((change, i) => ({
      id: changeId(change),
      change,
      markers: [],
      ...(problem && i === 0 ? { problem } : {}),
    })),
  ),
});

/** The bridge's Approve and Dismiss, answering `approved` and keeping what each was sent. */
function actions(approved: KnowledgeApproved = { ok: true, written: 1, unfit: 0 }) {
  const sent: { approve: [string, string, ReviewedChange[]][]; dismiss: [string, string][] } = {
    approve: [],
    dismiss: [],
  };
  const bridge: KnowledgeActions = {
    approveKnowledge: async (dir, id, review) => {
      sent.approve.push([dir, id, review]);
      return approved;
    },
    dismissKnowledge: async (dir, id) => {
      sent.dismiss.push([dir, id]);
      return { ok: true };
    },
  };
  return { bridge, sent };
}

function show(item: KnowledgeItem, bridge: KnowledgeActions) {
  const user = userEvent.setup();
  render(
    <InboxView
      items={[]}
      projects={[{ dir: DIR, name: "App" }]}
      chats={{ approve: async () => null, answer: async () => null }}
      onOpenChat={() => {}}
      knowledge={[item]}
      knowledgeActions={bridge}
    />,
  );
  return { user };
}

describe("a finished work's knowledge in the Inbox", () => {
  it("is counted and named, with each change listed by file, ticked", () => {
    const { bridge } = actions();
    show(itemOf([TERM, NOTE]), bridge);
    expect(screen.getByText(INBOX_COPY.count(1))).toBeTruthy();
    const item = document.querySelector<HTMLElement>('[data-knowledge="STORY-5"]')!;
    expect(within(item).getByText(KNOWLEDGE_INBOX_COPY.kind)).toBeTruthy();
    expect(within(item).getByText("Spawn five")).toBeTruthy();
    expect(within(item).getByText("App")).toBeTruthy();
    const review = within(item).getByRole("region", { name: KNOWLEDGE_REVIEW_COPY.heading });
    expect(
      within(review)
        .getAllByRole("heading", { level: 4 })
        .map((h) => h.textContent),
    ).toEqual(["CONTEXT.md", "NOTES.md"]);
    for (const box of within(review).getAllByRole("checkbox")) expect((box as HTMLInputElement).checked).toBe(true);
  });

  it("sends Approve the review: one unticked, one reworded; and says what was written", async () => {
    const { bridge, sent } = actions({ ok: true, written: 1, unfit: 0 });
    const { user } = show(itemOf([TERM, NOTE]), bridge);
    const item = document.querySelector<HTMLElement>('[data-knowledge="STORY-5"]')!;
    await user.click(within(item).getByRole("checkbox", { name: KNOWLEDGE_REVIEW_COPY.keep("Unit suites") }));
    await user.click(within(item).getByRole("button", { name: KNOWLEDGE_REVIEW_COPY.editOf("Hand-in") }));
    const definition = within(item).getByRole("textbox", { name: "Definition" });
    await user.clear(definition);
    await user.type(definition, "Reworded.");
    await user.click(within(item).getByRole("button", { name: KNOWLEDGE_INBOX_COPY.approve }));
    expect(sent.approve).toEqual([
      [
        DIR,
        "STORY-5",
        [
          { id: changeId(TERM), keep: true, fields: { definition: "Reworded." } },
          { id: changeId(NOTE), keep: false },
        ],
      ],
    ]);
    expect((await within(item).findByRole("status")).textContent).toBe(KNOWLEDGE_INBOX_COPY.approved(1, 0));
  });

  it("shows why a change didn't fit, and what Approve left waiting", async () => {
    const { bridge } = actions({ ok: true, written: 1, unfit: 1 });
    const { user } = show(itemOf([TERM, NOTE], "CONTEXT.md has no term Hand-in."), bridge);
    const item = document.querySelector<HTMLElement>('[data-knowledge="STORY-5"]')!;
    const row = within(item)
      .getByRole("checkbox", { name: KNOWLEDGE_REVIEW_COPY.keep("Hand-in") })
      .closest("li")!;
    expect(row.querySelector(".knowledge-review-problem")?.textContent).toBe(
      `${KNOWLEDGE_REVIEW_COPY.notFit} CONTEXT.md has no term Hand-in.`,
    );
    await user.click(within(item).getByRole("button", { name: KNOWLEDGE_INBOX_COPY.approve }));
    expect((await within(item).findByRole("status")).textContent).toBe(KNOWLEDGE_INBOX_COPY.approved(1, 1));
  });

  it("sends Dismiss, and shows why when Approve is refused", async () => {
    const { bridge, sent } = actions({ ok: false, error: "STORY-5 has no knowledge changes waiting." });
    const { user } = show(itemOf([NOTE]), bridge);
    const item = document.querySelector<HTMLElement>('[data-knowledge="STORY-5"]')!;
    await user.click(within(item).getByRole("button", { name: KNOWLEDGE_INBOX_COPY.approve }));
    expect((await within(item).findByRole("alert")).textContent).toBe("STORY-5 has no knowledge changes waiting.");
    await user.click(within(item).getByRole("button", { name: KNOWLEDGE_INBOX_COPY.dismiss }));
    expect(sent.dismiss).toEqual([[DIR, "STORY-5"]]);
  });
});
