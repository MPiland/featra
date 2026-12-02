/**
 * STORY-81 AC1, AC2: a tool call reads as what it did, in words, never its mcp__ name; front matter, session ids and
 * temp or worktree paths are left out of what a reply and a card's text show, with the text as written one click away
 * under Details. Real rows and the real App over fake hosts; the chat items are folded by work-format's real rules.
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { Card } from "@featra/work-format";
import { foldChat } from "@featra/work-format/chat";
import type { ChatEvent } from "@featra/work-format/chat-events";
import { HIDDEN_COPY } from "@featra/work-format/hidden-detail";
import { CARD_COPY } from "../../src/card-pane.ts";
import { AgentReply } from "../../src/components/chat/AgentReply.tsx";
import { ToolRow } from "../../src/components/chat/ToolRow.tsx";
import { PROJECT, renderApp } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";

afterEach(cleanup);

const noAnswer = async () => null;

/** One finished call, folded into the item the chat shows. */
function toolItem(name: string, input: Record<string, unknown>) {
  const events: ChatEvent[] = [
    { type: "tool", id: "t1", name, input },
    { type: "tool-result", id: "t1", output: "ok", isError: false },
  ];
  const item = foldChat(events).items[0];
  if (item?.kind !== "tool") throw new Error("not a tool item");
  return item;
}

const SID = "3f2b9c1e-8a4d-4e2f-9b6a-1c2d3e4f5a6b";
const REPLY = [
  "---",
  "id: STORY-12",
  "status: In Progress",
  "---",
  `Done: session ${SID} wrote D:\\dev\\app\\.claude\\worktrees\\story-12\\src\\app.ts and C:\\Users\\me\\AppData\\Local\\Temp\\run-1\\out.log.`,
].join("\n");

describe("AC1: tool activity shows a human label, never an mcp__ name", () => {
  it("reads a Featra tool under its provider prefix as what it did, with the raw name under the row", async () => {
    render(
      <ToolRow
        item={toolItem("mcp__featra__update_card", { card: "STORY-12", status: "In Review" })}
        onAnswer={noAnswer}
      />,
    );
    const head = screen.getByRole("button", { expanded: false });
    expect(head.textContent).toBe("Updated STORY-12");
    expect(head.textContent).not.toContain("mcp__");
    await userEvent.click(head);
    expect(screen.getByText("mcp__featra__update_card").tagName).toBe("PRE");
    expect(screen.getByText(/"status": "In Review"/)).toBeTruthy();
  });

  it("reads an unknown tool in words made from its name", () => {
    render(<ToolRow item={toolItem("mcp__linear__create_issue", { title: "x" })} onAnswer={noAnswer} />);
    expect(screen.getByRole("button").textContent).toBe("Created issue");
  });

  it("never says Tool said", () => {
    render(<ToolRow item={toolItem("mcp__featra__log_decision", { text: "x" })} onAnswer={noAnswer} />);
    expect(document.body.textContent).not.toMatch(/Tool said|mcp__/);
  });
});

describe("AC2: front matter, session ids and temp or worktree paths stay out of the chat and the card", () => {
  it("leaves them out of a reply, and shows the reply as written under Details", async () => {
    render(<AgentReply text={REPLY} />);
    const reply = document.querySelector(".chat-msg") as HTMLElement;
    const shown = reply.querySelector(".more-details")?.previousSibling?.textContent ?? "";
    expect(shown).toBe("Done: wrote src/app.ts and out.log.");
    const details = within(reply).getByText(HIDDEN_COPY.details);
    expect(details.closest("details")?.open).toBe(false);
    // A closed disclosure keeps nothing in the page's text: not read, copied or found until it opens.
    expect(reply.textContent).not.toMatch(/status:|---/);
    await userEvent.click(details);
    expect(details.closest("details")?.open).toBe(true);
    expect(within(reply).getByText(/status: In Progress/).textContent).toBe(REPLY);
  });

  it("adds no Details to a reply with nothing left out", () => {
    render(<AgentReply text="All tests pass." />);
    expect(screen.queryByText(HIDDEN_COPY.details)).toBeNull();
  });

  it("leaves them out of a card's notes, and shows the notes as written under Details", async () => {
    const notes = `---\nsession: ${SID}\n---\nRan in /tmp/featra-1/check.log; see .featra/worktrees/story-5/notes.md.`;
    const story = (c: Card): Card => ({ ...c, notes });
    const app = renderApp({
      cards: {
        [PROJECT.dir]: [
          cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Delegation" }),
          story(cardOf({ id: "STORY-5", type: "story", parent: "FEAT-2", status: "In Progress", title: "Spawn five" })),
        ],
      },
    });
    await screen.findByRole("region", { name: "Work list" });
    await app.user.click(screen.getByRole("button", { name: "Delegation" }));
    await app.user.click(screen.getByRole("button", { name: "Spawn five" }));
    const pane = await screen.findByRole("complementary", { name: "STORY-5 card" });
    const section = within(pane).getByRole("region", { name: CARD_COPY.notes });
    const read = within(section).getByRole("button", { name: /^Notes/ });
    expect(read.textContent).toContain("Ran in check.log; see notes.md.");
    expect(read.textContent).not.toMatch(/---|session|\/tmp|worktrees/);
    expect(section.textContent).not.toMatch(/---|session|\/tmp|worktrees/);
    await app.user.click(within(section).getByText(HIDDEN_COPY.details));
    expect(within(section).getByText(/session:/).textContent).toBe(notes);
  });
});
