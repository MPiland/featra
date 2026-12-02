/**
 * STORY-86, review of PR #109: the chat list's answer card never stays open on its own, never acts on another chat's
 * card, follows the window, and is quiet for the keyboard. Through the real App; only the clock and the host are faked.
 */
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CHAT_COPY } from "../../src/chats.ts";
import { HOVER_CLOSE_MS, HOVER_OPEN_MS } from "../../src/components/chat/useHoverCard.ts";
import { sidebar } from "../harness.tsx";
import { asking, asks, card, COLOUR, focusRow, row, startChat, type App } from "./answer-card-helpers.tsx";

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

const button = (name: string, chat = "ask me") => within(card(chat)!).getByRole("button", { name });
const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const fakeClock = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
const item = (chat = "chat-1") => row(chat).closest("li")!;
const hoverOpen = (chat = "chat-1") => {
  fireEvent.pointerEnter(row(chat));
  pass(HOVER_OPEN_MS);
};

/** A second chat, "and me", which asks too (when `asks` is set), with Work in front again. */
async function andMe(app: App, ask = true) {
  await startChat(app, "and me");
  if (ask) app.chats.emit("chat-2", ...asks([COLOUR], "q2"));
  else app.chats.emit("chat-2", { type: "turn-end", outcome: "done" });
  await app.user.click(within(sidebar()).getByRole("button", { name: "Work" }));
}

describe("an open card closes once the pointer has left, whatever rows it crosses", () => {
  it("closes after the pointer crosses another waiting row within the grace", async () => {
    const app = await asking([COLOUR]);
    await andMe(app);
    fakeClock();
    hoverOpen();
    fireEvent.pointerLeave(item());
    fireEvent.pointerEnter(row("chat-2"));
    fireEvent.pointerLeave(item("chat-2"));
    pass(HOVER_CLOSE_MS);
    expect(screen.queryByRole("dialog")).toBeNull();
    pass(HOVER_OPEN_MS);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes after the pointer crosses a row with no question within the grace", async () => {
    const app = await asking([COLOUR]);
    await andMe(app, false);
    fakeClock();
    hoverOpen();
    fireEvent.pointerLeave(item());
    fireEvent.pointerEnter(row("chat-2"));
    fireEvent.pointerLeave(item("chat-2"));
    pass(HOVER_CLOSE_MS);
    expect(card()).toBeNull();
  });
});

describe("the card goes with its question", () => {
  it("closes when the question is answered elsewhere, puts focus back on the row, and doesn't pop up for the next", async () => {
    const app = await asking([COLOUR]);
    focusRow();
    act(() => button("Blue").focus());
    app.chats.emit("chat-1", { type: "question-answered", id: "q1", answers: { [COLOUR.question]: ["Red"] } });
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(row());
    act(() => within(sidebar()).getByRole("button", { name: "Work" }).focus());
    app.chats.emit("chat-1", ...asks([COLOUR], "q2"));
    expect(card()).toBeNull();
  });
});

describe("Escape closes a card opened by hover (WCAG 1.4.13)", () => {
  it("closes it from anywhere, with focus left where it was", async () => {
    await asking([COLOUR]);
    fakeClock();
    hoverOpen();
    const before = document.activeElement;
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(before);
  });
});

describe("a slow answer acts only on its own chat's card", () => {
  it("leaves another chat's open card and focus alone when it lands", async () => {
    let release!: () => void;
    const answerHold = new Promise<void>((r) => (release = r));
    const app = await asking([COLOUR], { answerHold });
    await andMe(app);
    focusRow("chat-1");
    fireEvent.click(button("Red"));
    focusRow("chat-2");
    expect(card("and me")).not.toBeNull();
    await act(async () => release());
    expect(card("and me")).not.toBeNull();
    expect(document.activeElement).toBe(row("chat-2"));
  });
});

describe("the card follows the window", () => {
  it("is placed again when the window is resized", async () => {
    await asking([COLOUR]);
    focusRow();
    const side = { left: 0, top: 0, right: 272, bottom: 800, width: 272, height: 800, x: 0, y: 0 };
    vi.spyOn(sidebar(), "getBoundingClientRect").mockReturnValue({ ...side, toJSON: () => side });
    act(() => void window.dispatchEvent(new Event("resize")));
    expect(card()!.style.left).toBe("280px");
  });

  it("closes when the chat list scrolls", async () => {
    await asking([COLOUR]);
    focusRow();
    fireEvent.scroll(screen.getByRole("region", { name: CHAT_COPY.chats }));
    expect(card()).toBeNull();
  });
});

describe("keyboard use is quiet: Tab goes row to row, ArrowRight enters the card", () => {
  it("moves on from the row with Tab, past the card, which closes", async () => {
    const app = await asking([COLOUR]);
    focusRow();
    expect(card()).not.toBeNull();
    await app.user.tab();
    expect(card()).toBeNull();
    expect(document.activeElement).not.toBe(row());
  });

  it("enters the card with ArrowRight, whose controls then take Tab", async () => {
    const app = await asking([COLOUR]);
    focusRow();
    await app.user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(button("Blue"));
    await app.user.tab();
    expect(document.activeElement).toBe(button("Red"));
  });

  it("describes the row by the question, so a screen reader hears it on focus", async () => {
    await asking([COLOUR]);
    focusRow();
    const described = document.getElementById(row().getAttribute("aria-describedby") ?? "");
    expect(described?.textContent).toContain(COLOUR.question);
  });
});
