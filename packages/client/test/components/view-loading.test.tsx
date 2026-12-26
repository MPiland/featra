/**
 * BUG-85: a card's pane, a feature's review and a chat's transcript are busy until their first update, and show its
 * content with it.
 */
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CARD_COPY } from "../../src/card-pane.ts";
import { CHAT_COPY } from "../../src/chats.ts";
import { REVIEW_COPY } from "@featra/work-format/review";
import { PROJECT, findCard, findChat, findReview, findWorkList, renderApp, sidebar } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";
import { startChat } from "./answer-card-helpers.tsx";

afterEach(cleanup);

const cards = {
  [PROJECT.dir]: [
    cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Delegation" }),
    cardOf({ id: "STORY-5", type: "story", parent: "FEAT-2", status: "Verified", title: "Spawn five" }),
  ],
};
/** Clicks without waiting, so the view is seen before its first update. */
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
/** The open chat, its transcript still busy. */
const loadingChat = () => {
  const chat = screen.getByRole("region", { name: "Developer" });
  expect(within(chat).getByRole("log", { name: CHAT_COPY.transcript, busy: true })).toBeTruthy();
  return chat;
};

describe("a view while its first update is on its way (BUG-85)", () => {
  it("shows a card's pane busy, saying Loading, until the card lands", async () => {
    const app = renderApp({ cards });
    await findWorkList();
    await app.user.click(screen.getByRole("button", { name: "Delegation" }));
    press("Spawn five");
    const loading = screen.getByRole("complementary", { name: "STORY-5 card", busy: true });
    expect(loading.textContent).toContain(CARD_COPY.loading);
    const pane = await findCard("STORY-5 card");
    expect(pane).toBe(loading);
    expect(pane.textContent).not.toContain(CARD_COPY.loading);
    expect(within(pane).getByRole("region", { name: "Acceptance criteria" })).toBeTruthy();
  });

  it("shows a feature's review busy, saying Loading, until the review lands", async () => {
    renderApp({ cards });
    await findWorkList();
    press("Review FEAT-2");
    const loading = screen.getByRole("region", { name: "Review FEAT-2", busy: true });
    expect(loading.textContent).toContain(REVIEW_COPY.loading);
    const review = await findReview("Review FEAT-2");
    expect(review).toBe(loading);
    expect(review.textContent).not.toContain(REVIEW_COPY.loading);
    expect(review.textContent).toContain("Delegation");
  });

  it("shows a chat's transcript busy until its log lands", async () => {
    const app = renderApp();
    await startChat(app, "Fix the login");
    await app.user.click(within(sidebar()).getByRole("button", { name: "Work" }));
    fireEvent.click(document.querySelector<HTMLElement>('.chat-row[data-chat="chat-1"]')!);
    const loading = loadingChat();
    expect(within(loading).queryByText("Fix the login")).toBeNull();
    const chat = await findChat("Developer");
    expect(chat).toBe(loading);
    expect(within(chat).getByText("Fix the login")).toBeTruthy();
  });

  it("isn't busy while it says why an action failed, so the alert is announced, though its log is still to come", async () => {
    const app = renderApp({ browserToolsError: "The chat has ended." });
    await startChat(app, "Fix the login");
    await app.user.click(within(sidebar()).getByRole("button", { name: "Work" }));
    // The server hasn't sent the chat yet.
    app.chats.bridge.watch = () => () => {};
    await app.user.click(document.querySelector<HTMLElement>('.chat-row[data-chat="chat-1"]')!);
    const chat = loadingChat();
    await app.user.click(await within(chat).findByRole("button", { name: CHAT_COPY.browserTools }));
    const alert = await within(chat).findByRole("alert");
    expect(alert.textContent).toBe("The chat has ended.");
    expect(alert.closest('[aria-busy="true"]')).toBeNull();
    expect(loadingChat()).toBe(chat);
  });
});
