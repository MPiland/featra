/**
 * BUG-89: no error a chat shows is inside a busy section, where a screen reader may hold it back, whichever part of the
 * chat shows it. Only the transcript is busy until the chat's first update. The real App over a fake host whose chat
 * server hasn't sent the open chat yet.
 */
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { recordEvidence, setStatus, type Card } from "@featra/work-format";
import { ATTACHMENT_COPY } from "@featra/work-format/attachment-files";
import { CHAT_COPY } from "../../src/chats.ts";
import { binary, paste, RULES } from "../attach-chat.ts";
import { PROJECT, findWorkList, renderApp, sidebar } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";
import { startChat, type App } from "./answer-card-helpers.tsx";

afterEach(cleanup);

const WHY = "Not now.";
const refuse = async () => ({ ok: false as const, error: WHY });
const row = () => screen.getByRole("row", { name: /Spawn five/ });
/** From here on, a chat that is opened never hears from the server. */
const hush = (app: App) => {
  app.chats.bridge.watch = () => () => {};
};
/** The nearest busy part `el` is in, itself included. */
const busyAround = (el: HTMLElement) => el.closest('[aria-busy="true"]');
/** The open chat, still loading: its transcript is busy. */
const loading = () => {
  const chat = screen.getByRole("region", { name: "Developer" });
  expect(busyAround(within(chat).getByRole("log", { name: CHAT_COPY.transcript }))).not.toBeNull();
  return chat;
};
/** The error the chat shows while it still loads, and the busy part it is in: none, or it may not be announced. */
async function shownError() {
  const alert = await screen.findByRole("alert");
  expect(loading().contains(alert)).toBe(true);
  return { text: alert.textContent, busy: busyAround(alert) };
}
/** A started story, its agent idle, as `change` leaves its card; then its session, still loading. */
async function session(review: NonNullable<Parameters<typeof renderApp>[0]>["review"], change: (card: Card) => Card) {
  const cards = [
    cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Delegation" }),
    cardOf({ id: "STORY-5", type: "story", parent: "FEAT-2", status: "New", title: "Spawn five", acs: [0, 1] }),
  ];
  const app = renderApp({ cards: { [PROJECT.dir]: cards }, review });
  await findWorkList();
  await app.user.click(screen.getByRole("button", { name: "Delegation" }));
  await app.user.click(await screen.findByRole("button", { name: "Start STORY-5" }));
  const open = await within(row()).findByRole("button", { name: "Open the session of STORY-5" });
  app.chats.emit("story-chat-1", { type: "user", text: "Do STORY-5." }, { type: "turn-end", outcome: "failed" });
  const story = app.cardsIn(PROJECT.dir).find((c) => c.id === "STORY-5") as Card;
  app.pushCard(PROJECT.dir, change(story));
  hush(app);
  await app.user.click(open);
  return app;
}
const AT = "2026-12-26T10:00:00Z";
const staged = (stage: string) => (card: Card) =>
  recordEvidence(setStatus(card, stage, "session:story-chat-1", AT), "verified", "system", AT);

/** A chat opened again, still loading, and its composer's text. */
async function reopened(host: Parameters<typeof renderApp>[0]) {
  const app = renderApp(host);
  await startChat(app, "Fix the login");
  await app.user.click(within(sidebar()).getByRole("button", { name: "Work" }));
  hush(app);
  await app.user.click(document.querySelector<HTMLElement>('.chat-row[data-chat="chat-1"]')!);
  await within(loading()).findByRole("button", { name: /^Model:/ });
  return within(loading()).getByRole("textbox", { name: CHAT_COPY.composer });
}

describe("an error shown while the chat loads isn't in a busy section (BUG-89)", () => {
  it("why a message wasn't sent", async () => {
    const field = await reopened({ sendError: WHY });
    fireEvent.change(field, { target: { value: "Fix the login" } });
    fireEvent.submit(field.closest("form")!);
    expect(await shownError()).toEqual({ text: WHY, busy: null });
  });

  it("why a file wasn't attached", async () => {
    paste(await reopened({ attach: { rules: RULES } }), [binary("tool.exe")]);
    expect(await shownError()).toEqual({ text: ATTACHMENT_COPY.kind("tool.exe", RULES.agent), busy: null });
  });

  it.each([
    ["Accept", { acceptStory: refuse }, staged("Acceptance")],
    ["Merge", { mergeStory: refuse }, staged("In Review")],
    ["Resume", { resumeStory: refuse }, (card: Card) => card],
  ])("why %s was refused in a story's session", async (action, review, change) => {
    const app = await session(review, change);
    await app.user.click(await within(loading()).findByRole("button", { name: `${action} STORY-5` }));
    expect(await shownError()).toEqual({ text: WHY, busy: null });
  });
});
