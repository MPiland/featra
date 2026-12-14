/**
 * STORY-99 (the user's side): a merged story's knowledge to review is one Inbox item: its changes listed by file,
 * each ticked, as in the Accept view, each can be unticked or reworded, and Approve sends that review, its result kept
 * said on the page; Dismiss, once confirmed, drops them all. A change that didn't fit says so, tied to its tick. The
 * real Inbox view and review; only the host's bridge is faked (writing the changes is the server's to prove).
 */
import { cleanup, render, screen, within, type RenderResult } from "@testing-library/react";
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
const itemOf = (changes: KnowledgeChange[], problem?: string, project = DIR): KnowledgeItem => ({
  project,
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

const view = (knowledge: KnowledgeItem[], bridge: KnowledgeActions) => (
  <InboxView
    items={[]}
    projects={[
      { dir: DIR, name: "App" },
      { dir: OTHER, name: "Other" },
    ]}
    chats={{ approve: async () => null, answer: async () => null }}
    onOpenChat={() => {}}
    knowledge={knowledge}
    knowledgeActions={bridge}
  />
);
const OTHER = "/work/other";

function show(
  item: KnowledgeItem | KnowledgeItem[],
  bridge: KnowledgeActions,
): { user: ReturnType<typeof userEvent.setup> } & RenderResult {
  const user = userEvent.setup();
  return { user, ...render(view(Array.isArray(item) ? item : [item], bridge)) };
}
const APPROVE = KNOWLEDGE_INBOX_COPY.approveLabel("STORY-5");
const DISMISS = KNOWLEDGE_INBOX_COPY.dismissLabel("STORY-5");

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

  it("sends Approve the review: one unticked, one reworded; and keeps saying what was written once the item goes", async () => {
    const { bridge, sent } = actions({ ok: true, written: 1, unfit: 0 });
    const { user, rerender } = show(itemOf([TERM, NOTE]), bridge);
    const item = document.querySelector<HTMLElement>('[data-knowledge="STORY-5"]')!;
    await user.click(within(item).getByRole("checkbox", { name: KNOWLEDGE_REVIEW_COPY.keep("Unit suites") }));
    await user.click(within(item).getByRole("button", { name: KNOWLEDGE_REVIEW_COPY.editOf("Hand-in") }));
    const definition = within(item).getByRole("textbox", { name: "Definition" });
    await user.clear(definition);
    await user.type(definition, "Reworded.");
    await user.click(within(item).getByRole("button", { name: APPROVE }));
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
    expect((await screen.findByText(KNOWLEDGE_INBOX_COPY.approved(1, 0))).getAttribute("role")).toBe("status");
    rerender(view([], bridge));
    expect(screen.getByRole("status").textContent).toBe(KNOWLEDGE_INBOX_COPY.approved(1, 0));
  });

  it("shows why a change didn't fit, and what Approve left waiting", async () => {
    const { bridge } = actions({ ok: true, written: 1, unfit: 1 });
    const { user } = show(itemOf([TERM, NOTE], "CONTEXT.md has no term Hand-in."), bridge);
    const item = document.querySelector<HTMLElement>('[data-knowledge="STORY-5"]')!;
    const row = within(item)
      .getByRole("checkbox", { name: KNOWLEDGE_REVIEW_COPY.keep("Hand-in") })
      .closest("li")!;
    const problem = `${KNOWLEDGE_REVIEW_COPY.notFit} CONTEXT.md has no term Hand-in.`;
    expect(row.querySelector(".knowledge-review-problem")?.textContent).toBe(problem);
    const box = within(item).getByRole("checkbox", { name: KNOWLEDGE_REVIEW_COPY.keep("Hand-in") });
    expect(document.getElementById(box.getAttribute("aria-describedby") ?? "")?.textContent).toBe(problem);
    await user.click(within(item).getByRole("button", { name: APPROVE }));
    expect((await screen.findByRole("status")).textContent).toBe(KNOWLEDGE_INBOX_COPY.approved(1, 1));
  });

  it("clears what Approve said at the next Inbox action, a polite status still", async () => {
    const { bridge } = actions({ ok: true, written: 1, unfit: 0 });
    const { user } = show([itemOf([NOTE]), { ...itemOf([TERM]), card: "STORY-6" }], bridge);
    await user.click(screen.getByRole("button", { name: APPROVE }));
    const status = screen.getByRole("status");
    expect((await screen.findByText(KNOWLEDGE_INBOX_COPY.approved(1, 0))).getAttribute("role")).toBe("status");
    await user.click(screen.getByRole("button", { name: KNOWLEDGE_INBOX_COPY.dismissLabel("STORY-6") }));
    expect(screen.getByRole("status")).toBe(status);
    expect(status.textContent).toBe("");
    expect(status.getAttribute("aria-live")).not.toBe("assertive");
  });

  it("says too when Approve left the branch ahead of GitHub", async () => {
    const ahead = "feature/2-x has one commit GitHub doesn't have yet; send it to GitHub.";
    const { bridge } = actions({ ok: true, written: 2, unfit: 0, note: ahead });
    const { user } = show(itemOf([TERM, NOTE]), bridge);
    await user.click(screen.getByRole("button", { name: APPROVE }));
    expect((await screen.findByRole("status")).textContent).toBe(`${KNOWLEDGE_INBOX_COPY.approved(2, 0)} ${ahead}`);
  });

  it("sends Dismiss once confirmed, and shows why when Approve is refused", async () => {
    const { bridge, sent } = actions({ ok: false, error: "STORY-5 has no knowledge changes waiting." });
    const { user } = show(itemOf([NOTE]), bridge);
    const item = document.querySelector<HTMLElement>('[data-knowledge="STORY-5"]')!;
    await user.click(within(item).getByRole("button", { name: APPROVE }));
    expect((await within(item).findByRole("alert")).textContent).toBe("STORY-5 has no knowledge changes waiting.");
    await user.click(within(item).getByRole("button", { name: DISMISS }));
    const ask = within(item).getByRole("alertdialog", { name: DISMISS });
    expect(ask.textContent).toContain(KNOWLEDGE_INBOX_COPY.confirmDismiss("STORY-5"));
    expect(sent.dismiss).toEqual([]);
    await user.click(within(ask).getByRole("button", { name: KNOWLEDGE_INBOX_COPY.dismiss }));
    expect(sent.dismiss).toEqual([[DIR, "STORY-5"]]);
  });

  it("drops nothing when Dismiss's question is cancelled, and puts focus back on Dismiss", async () => {
    const { bridge, sent } = actions();
    const { user } = show(itemOf([NOTE]), bridge);
    const item = document.querySelector<HTMLElement>('[data-knowledge="STORY-5"]')!;
    await user.click(within(item).getByRole("button", { name: DISMISS }));
    const ask = within(item).getByRole("alertdialog", { name: DISMISS });
    expect(document.activeElement?.textContent).toBe(KNOWLEDGE_INBOX_COPY.cancel);
    await user.click(within(ask).getByRole("button", { name: KNOWLEDGE_INBOX_COPY.cancel }));
    expect(within(item).queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(within(item).getByRole("button", { name: DISMISS }));
    expect(sent.dismiss).toEqual([]);
  });

  it("gives the same card's items in two projects ids of their own", async () => {
    const { bridge } = actions();
    const { user } = show([itemOf([TERM], "Not here."), itemOf([TERM], "Not there.", OTHER)], bridge);
    const [here, there] = [...document.querySelectorAll<HTMLElement>('[data-knowledge="STORY-5"]')];
    const boxes = [here!, there!].map((i) =>
      within(i).getByRole("checkbox", { name: KNOWLEDGE_REVIEW_COPY.keep("Hand-in") }),
    );
    const described = boxes.map((b) => b.getAttribute("aria-describedby"));
    expect(new Set(described).size).toBe(2);
    expect(described.map((id) => document.getElementById(id ?? "")?.textContent)).toEqual([
      `${KNOWLEDGE_REVIEW_COPY.notFit} Not here.`,
      `${KNOWLEDGE_REVIEW_COPY.notFit} Not there.`,
    ]);
    for (const i of [here!, there!])
      await user.click(within(i).getByRole("button", { name: KNOWLEDGE_REVIEW_COPY.editOf("Hand-in") }));
    const forms = [here!, there!].map((i) =>
      within(i)
        .getByRole("button", { name: KNOWLEDGE_REVIEW_COPY.editOf("Hand-in") })
        .getAttribute("aria-controls"),
    );
    expect(new Set(forms).size).toBe(2);
    expect(new Set([...document.querySelectorAll("[id]")].map((e) => e.id)).size).toBe(
      document.querySelectorAll("[id]").length,
    );
  });
});
