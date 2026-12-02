/**
 * STORY-81 AC1, AC2: a tool call reads as what it did, in words, never its mcp__ name; front matter, session ids and
 * temp or worktree paths are left out of what a reply and a card's text show, with the text as written one click away
 * under Details. Real rows and the real App over fake hosts; the chat items are folded by work-format's real rules.
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { Card } from "@featra/work-format";
import { chatRule, noticeMessage, turnSummary } from "@featra/work-format";
import { foldChat } from "@featra/work-format/chat";
import type { ChatEvent } from "@featra/work-format/chat-events";
import { HIDDEN_COPY } from "@featra/work-format/hidden-detail";
import { CARD_COPY } from "../../src/card-pane.ts";
import { CHAT_COPY } from "../../src/chats.ts";
import { ActionRequestPrompt } from "../../src/components/chat/ActionRequestPrompt.tsx";
import { AgentReply } from "../../src/components/chat/AgentReply.tsx";
import { LogRow } from "../../src/components/chat/LogRow.tsx";
import { UserMessage } from "../../src/components/chat/UserMessage.tsx";
import { ToolRow } from "../../src/components/chat/ToolRow.tsx";
import { PROJECT, renderApp } from "../harness.tsx";
import { declarations, readSheets } from "../styles-lint.ts";
import { cardOf } from "../work-fixtures.ts";

afterEach(cleanup);

const noAnswer = async () => null;
const noImage = async () => null;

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
  `Done (session id: ${SID}): wrote D:\\dev\\app\\.claude\\worktrees\\story-12\\src\\app.ts and C:\\Users\\me\\AppData\\Local\\Temp\\run-1\\out.log.`,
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

  it("asks for an MCP tool in words, and no tooltip or title names it by its mcp__ name (review M1)", async () => {
    const name = "mcp__linear__create_issue";
    const input = { title: "Follow up" };
    const covers = chatRule(name, input, PROJECT.dir)?.covers ?? "";
    const app = renderApp();
    await app.user.click(screen.getByRole("button", { name: CHAT_COPY.newChat }));
    const dialog = await screen.findByRole("dialog", { name: CHAT_COPY.newChat });
    await app.user.click(await within(dialog).findByRole("button", { name: /^Developer/ }));
    await app.user.type(await screen.findByRole("textbox", { name: CHAT_COPY.composer }), "file it{Enter}");
    app.chats.emit(
      "chat-1",
      { type: "tool", id: "t1", name, input },
      { type: "approval", id: "t1", name, input, forChat: true, covers },
    );
    const prompt = await screen.findByRole("group", { name: CHAT_COPY.approveTool("Create issue") });
    expect(within(prompt).getByRole("button", { name: CHAT_COPY.allowForChat }).getAttribute("title")).toBe(covers);
    const tips = [...document.querySelectorAll("[data-tip], [title]")].map(
      (el) => `${el.getAttribute("data-tip") ?? ""} ${el.getAttribute("title") ?? ""}`,
    );
    expect(tips.length).toBeGreaterThan(0);
    for (const tip of tips) expect(tip).not.toContain("mcp__");
  });

  it("never says Tool said", () => {
    render(<ToolRow item={toolItem("mcp__featra__log_decision", { text: "x" })} onAnswer={noAnswer} />);
    expect(document.body.textContent).not.toMatch(/Tool said|mcp__/);
  });
});

/** The chat list's rules, as the shipped stylesheet sets them: `prop` on `selector`, or undefined. */
const CHAT_LIST = readSheets()
  .filter((s) => s.file === "chat-list.css")
  .flatMap(declarations);
const rule = (selector: string, prop: string) =>
  CHAT_LIST.findLast((d) => d.prop === prop && d.selector.split(",").some((s) => s.trim() === selector))?.value;

describe("a tool row is quieter than the reply around it (review S2)", () => {
  it("reads in the regular weight and the secondary text colour, with no frame, and opens on one click", async () => {
    expect(rule(".chat-tool-name", "font-weight")).toBe("var(--weight-regular)");
    expect(rule(".chat-tool-head", "color")).toBe("var(--tx2)");
    expect(rule(".chat-tool", "border")).toBeUndefined();
    render(<ToolRow item={toolItem("Read", { file_path: "/src/app.ts" })} onAnswer={noAnswer} />);
    expect(document.querySelector(".chat-tool")?.className).toBe("chat-tool");
    await userEvent.click(screen.getByRole("button", { name: "Read app.ts" }));
    expect(screen.getByRole("button", { expanded: true })).toBeTruthy();
  });

  it("keeps the frame and the weight on a call waiting for the user's answer", () => {
    const input = { command: "pnpm test" };
    const events: ChatEvent[] = [
      { type: "tool", id: "t1", name: "Bash", input },
      { type: "approval", id: "t1", name: "Bash", input, forChat: false },
    ];
    const item = foldChat(events).items[0];
    if (item?.kind !== "tool") throw new Error("not a tool item");
    render(<ToolRow item={item} onAnswer={noAnswer} />);
    expect(document.querySelector(".chat-tool")?.className).toBe("chat-tool asks");
    expect(rule(".chat-tool.asks", "border")).toBe("1px solid var(--line)");
    expect(rule(".chat-tool.asks .chat-tool-name", "font-weight")).toBe("var(--weight-semibold)");
    expect(rule(".chat-tool.asks .chat-tool-head", "color")).toBe("var(--tx)");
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

describe("AC2: a story's notice, an asked action and a logged entry leave the machine detail out too (review M6)", () => {
  const HIDDEN = /status: In Progress|3f2b9c1e|worktrees|AppData/;

  it("tells the Dev Lead what a story said last, without its front matter, session id or paths", () => {
    const events: ChatEvent[] = [
      { type: "user", text: "Go" },
      { type: "text", block: "m1", delta: REPLY },
    ];
    const notice = noticeMessage([{ story: "STORY-12", outcome: "ended", summary: turnSummary(events, "done") }]);
    render(<UserMessage text={notice} load={noImage} />);
    const shown = document.querySelector(".chat-msg.user")?.textContent ?? "";
    expect(shown).toContain("STORY-12");
    expect(shown).toContain("Done: wrote src/app.ts and out.log.");
    expect(shown).not.toMatch(HIDDEN);
  });

  it("shows a message's text as written under Details when something was left out of it", async () => {
    const text = `Saved C:\\Users\\me\\AppData\\Local\\Temp\\run-1\\shot.png for you.`;
    render(<UserMessage text={text} load={noImage} />);
    const message = document.querySelector(".chat-msg.user") as HTMLElement;
    expect(message.textContent).toBe(`Saved shot.png for you.${HIDDEN_COPY.details}`);
    await userEvent.click(within(message).getByText(HIDDEN_COPY.details));
    expect(within(message).getByText(text).tagName).toBe("PRE");
  });

  it("leaves it out of an asked action's reason and steps, and a logged entry's summary", () => {
    const path = "D:\\dev\\app\\.claude\\worktrees\\story-12\\README.md";
    render(
      <>
        <ActionRequestPrompt
          title="Sign in"
          why={`The session ${SID} needs you.`}
          steps={[{ text: `Open ${path}.` }]}
          onAnswer={noAnswer}
        />
        <LogRow
          item={{
            kind: "log",
            key: "l1",
            entry: "e1",
            file: "decisions.md",
            summary: `Chose X (session id: ${SID}).`,
            undone: false,
          }}
          onUndo={noAnswer}
        />
      </>,
    );
    expect(screen.getByText("The session needs you.")).toBeTruthy();
    expect(screen.getByText("Open README.md.")).toBeTruthy();
    expect(screen.getByText("Chose X.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(HIDDEN);
    expect(screen.getAllByText(HIDDEN_COPY.details)).toHaveLength(3);
  });
});
