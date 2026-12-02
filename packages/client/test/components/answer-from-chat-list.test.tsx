/**
 * STORY-86: answering a chat's question from the chat list, through the real App. The host's server is faked
 * (chat-server.ts): it records the answer, keeps the Inbox's pending asks, and the test emits what the server tells the
 * chat. The hover delays are the product's own constants; only the clock is faked where a test is about them.
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CHAT_COPY } from "../../src/chats.ts";
import { HOVER_CLOSE_MS, HOVER_OPEN_MS } from "../../src/components/chat/useHoverCard.ts";
import { sidebar } from "../harness.tsx";
import {
  answers,
  asking,
  asks,
  card,
  chatWith,
  COLOUR,
  dot,
  FEATURES,
  focusRow,
  row,
  startChat,
} from "./answer-card-helpers.tsx";

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

const button = (name: string) => within(card()!).getByRole("button", { name });
const reply = () => within(card()!).getByRole("textbox", { name: CHAT_COPY.reply });
/** The answer the chat's own card sends for Red (chat-questions.test.tsx, AC2): the list sends the very same. */
const RED = `chat.answer:chat-1:q1:${JSON.stringify({ [COLOUR.question]: ["Red"] })}`;
/** Moves the faked clock, as the time passes in the app. */
const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const fakeClock = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

describe("AC1: hovering or focusing a chat with a pending question shows its card", () => {
  it("shows the chat's title, the question and its options as buttons once the pointer rests on the row", async () => {
    const app = await asking([COLOUR]);
    expect(card()).toBeNull();
    await app.user.hover(row());
    const shown = await screen.findByRole("dialog", { name: CHAT_COPY.answerCard("ask me") });
    expect(within(shown).getByText("ask me")).toBeTruthy();
    expect(within(shown).getByText(COLOUR.question, { exact: false })).toBeTruthy();
    expect(within(shown).getByText(COLOUR.header)).toBeTruthy();
    expect(
      within(shown)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Blue", "Red"]);
    expect(row().getAttribute("aria-expanded")).toBe("true");
    expect(row().getAttribute("aria-controls")).toBe(shown.id);
  });

  it("opens only after the pointer rests: a pass over the row opens nothing", async () => {
    await asking([COLOUR]);
    fakeClock();
    fireEvent.pointerEnter(row());
    pass(HOVER_OPEN_MS - 1);
    expect(card()).toBeNull();
    fireEvent.pointerLeave(row().closest("li")!);
    pass(HOVER_OPEN_MS);
    expect(card()).toBeNull();
    fireEvent.pointerEnter(row());
    pass(HOVER_OPEN_MS);
    expect(card()).not.toBeNull();
  });

  it("opens at once when the row gets keyboard focus", async () => {
    await asking([COLOUR]);
    focusRow();
    expect(card()).not.toBeNull();
  });

  it("shows the question as the chat shows it: hidden detail stays out (STORY-81)", async () => {
    const id = "3f2a9c1e-1b2c-4d5e-8f90-a1b2c3d4e5f6";
    await asking([{ ...COLOUR, question: `Which colour do you prefer? (session id: ${id})` }]);
    focusRow();
    expect(card()!.textContent).toContain("Which colour do you prefer?");
    expect(card()!.textContent).not.toContain(id);
  });

  it("shows one card at a time: focusing another chat's row moves the card there", async () => {
    const app = await asking([COLOUR]);
    await startChat(app, "and me");
    app.chats.emit("chat-2", ...asks([COLOUR], "q2"));
    await app.user.click(within(sidebar()).getByRole("button", { name: "Work" }));
    focusRow("chat-1");
    expect(card("ask me")).not.toBeNull();
    focusRow("chat-2");
    expect(card("and me")).not.toBeNull();
    expect(card("ask me")).toBeNull();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });
});

describe("AC2: choosing an option answers exactly as answering in the chat", () => {
  it("sends the chat's own answer, closes the card, and the waiting dot clears once the agent goes on", async () => {
    const app = await asking([COLOUR]);
    expect(dot()?.getAttribute("data-waiting")).toBe("question");
    focusRow();
    await app.user.click(button("Red"));
    expect(answers(app)).toEqual([RED]);
    await waitFor(() => expect(card()).toBeNull());
    app.chats.emit("chat-1", { type: "question-answered", id: "q1", answers: { [COLOUR.question]: ["Red"] } });
    expect(dot()).toBeNull();
  });

  it("puts focus back on the chat's row once answered, without opening the card again", async () => {
    const app = await asking([COLOUR]);
    focusRow();
    await app.user.click(button("Blue"));
    await waitFor(() => expect(card()).toBeNull());
    expect(document.activeElement).toBe(row());
  });

  it("stays open and says why when the answer is refused", async () => {
    const app = await asking([COLOUR], { answerError: "This request isn't waiting for an answer." });
    focusRow();
    await app.user.click(button("Red"));
    expect((await within(card()!).findByRole("alert")).textContent).toBe("This request isn't waiting for an answer.");
  });

  it("is not the chat opening: the chat in front stays as it was", async () => {
    const app = await asking([COLOUR]);
    focusRow();
    await app.user.click(button("Red"));
    expect(screen.queryByRole("region", { name: "Developer" })).toBeNull();
  });
});

describe("AC3: a question that takes the user's own words has a reply box that sends with Enter", () => {
  it("sends the reply, trimmed, with Enter, as the chat's Other does", async () => {
    const app = await asking([COLOUR]);
    focusRow();
    await app.user.type(reply(), "  Green {Enter}");
    expect(answers(app)).toEqual([`chat.answer:chat-1:q1:${JSON.stringify({ [COLOUR.question]: ["Green"] })}`]);
    await waitFor(() => expect(card()).toBeNull());
  });

  it("sends nothing for a blank reply", async () => {
    const app = await asking([COLOUR]);
    focusRow();
    await app.user.type(reply(), "   {Enter}");
    expect(answers(app)).toEqual([]);
    expect(card()).not.toBeNull();
  });

  it("has no reply box for a question that takes only its options", async () => {
    await asking([{ ...COLOUR, optionsOnly: true }]);
    focusRow();
    expect(within(card()!).queryByRole("textbox")).toBeNull();
    expect(within(card()!).getAllByRole("button")).toHaveLength(2);
  });
});

describe("AC4: a question one choice can't answer shows Open chat instead of options", () => {
  it("shows each question and Open chat for several questions, which opens the chat", async () => {
    const app = await asking([COLOUR, FEATURES]);
    focusRow();
    expect(card()!.textContent).toContain(COLOUR.question);
    expect(card()!.textContent).toContain(FEATURES.question);
    expect(
      within(card()!)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual([CHAT_COPY.openChat]);
    expect(within(card()!).queryByRole("textbox")).toBeNull();
    await app.user.click(button(CHAT_COPY.openChat));
    expect(await screen.findByRole("form", { name: CHAT_COPY.question })).toBeTruthy();
    expect(card()).toBeNull();
    expect(answers(app)).toEqual([]);
  });

  it("shows Open chat for a single choice of several", async () => {
    await asking([FEATURES]);
    focusRow();
    expect(
      within(card()!)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual([CHAT_COPY.openChat]);
  });
});

describe("AC5: the card is reached by keyboard, closes on Escape and pointer leave, and focus returns to the row", () => {
  // The Dev Lead's keyboard decision (review of PR #109): Tab goes row to row; ArrowRight enters the card.
  it("is entered with ArrowRight from the row, and Escape closes it with focus back on the row", async () => {
    const app = await asking([COLOUR]);
    focusRow();
    await app.user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(button("Blue"));
    await app.user.keyboard("{Escape}");
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(row());
    expect(row().getAttribute("aria-expanded")).toBe("false");
  });

  it("closes on Escape from the row itself", async () => {
    const app = await asking([COLOUR]);
    focusRow();
    await app.user.keyboard("{Escape}");
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(row());
  });

  it("closes a moment after the pointer leaves the row and the card, so the pointer can travel into it", async () => {
    await asking([COLOUR]);
    fakeClock();
    fireEvent.pointerEnter(row());
    pass(HOVER_OPEN_MS);
    const item = row().closest("li")!;
    fireEvent.pointerLeave(item);
    pass(HOVER_CLOSE_MS - 1);
    expect(card()).not.toBeNull();
    fireEvent.pointerEnter(card()!);
    pass(HOVER_CLOSE_MS);
    expect(card()).not.toBeNull();
    fireEvent.pointerLeave(item);
    pass(HOVER_CLOSE_MS);
    expect(card()).toBeNull();
  });

  it("stays while a reply is being typed, even when the pointer leaves", async () => {
    await asking([COLOUR]);
    focusRow();
    act(() => reply().focus());
    fakeClock();
    fireEvent.pointerLeave(row().closest("li")!);
    pass(HOVER_CLOSE_MS);
    expect(card()).not.toBeNull();
  });

  it("closes when focus leaves the row and its card", async () => {
    await asking([COLOUR]);
    focusRow();
    act(() => within(sidebar()).getByRole("button", { name: "Work" }).focus());
    expect(card()).toBeNull();
  });

  it("opens the chat, not the card, when the row is clicked", async () => {
    const app = await asking([COLOUR]);
    fakeClock();
    fireEvent.pointerDown(row());
    act(() => row().focus());
    expect(card()).toBeNull();
    vi.useRealTimers();
    await app.user.click(row());
    expect(await screen.findByRole("form", { name: CHAT_COPY.question })).toBeTruthy();
    expect(card()).toBeNull();
  });
});

describe("AC6: a chat without a pending question shows no card", () => {
  it("shows none for a chat waiting on a reply", async () => {
    await chatWith([{ type: "turn-end", outcome: "done" }]);
    expect(dot()?.getAttribute("data-waiting")).toBe("reply");
    focusRow();
    expect(card()).toBeNull();
    expect(row().hasAttribute("aria-haspopup")).toBe(false);
  });

  it("shows none for a chat waiting on a tool approval: that is not a question", async () => {
    await chatWith([{ type: "approval", id: "t1", name: "Bash", input: { command: "ls" }, forChat: false }]);
    expect(dot()?.getAttribute("data-waiting")).toBe("approval");
    focusRow();
    expect(card()).toBeNull();
  });

  it("shows none once the question is answered in the chat", async () => {
    const app = await asking([COLOUR]);
    app.chats.emit("chat-1", { type: "question-answered", id: "q1", answers: { [COLOUR.question]: ["Blue"] } });
    focusRow();
    expect(card()).toBeNull();
  });
});
