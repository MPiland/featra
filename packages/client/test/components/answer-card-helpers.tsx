import { act, screen, within } from "@testing-library/react";
import type { ChatEvent, Question } from "@featra/work-format";
import { CHAT_COPY } from "../../src/chats.ts";
import { renderApp, sidebar } from "../harness.tsx";

/** STORY-86's questions, as an agent asks them. */
export const COLOUR: Question = {
  question: "Which colour do you prefer?",
  header: "Colour",
  options: [
    { label: "Blue", description: "Calm" },
    { label: "Red", description: "Loud" },
  ],
  multiSelect: false,
};
export const FEATURES: Question = {
  question: "Which features?",
  header: "Features",
  options: [
    { label: "Search", description: "Find things" },
    { label: "Export", description: "Get data out" },
  ],
  multiSelect: true,
};

/** The AskUserQuestion call and the question it waits on, as the server tells the chat. */
export const asks = (questions: Question[], id = "q1"): ChatEvent[] => [
  { type: "tool", id, name: "AskUserQuestion", input: { questions } },
  { type: "question", id, name: "AskUserQuestion", questions },
];

export type App = ReturnType<typeof renderApp>;

/** Starts a Developer chat through the UI and sends `text`, which names it; its id is chat-N in start order. */
export async function startChat(app: App, text: string) {
  await app.user.click(screen.getByRole("button", { name: CHAT_COPY.newChat }));
  const dialog = await screen.findByRole("dialog", { name: CHAT_COPY.newChat });
  await app.user.click(await within(dialog).findByRole("button", { name: /^Developer/ }));
  await screen.findByRole("region", { name: "Developer" });
  await app.user.type(screen.getByRole("textbox", { name: CHAT_COPY.composer }), `${text}{Enter}`);
}

/** A chat named "ask me" whose agent did `events`, with Work in front: the chat itself is not open. */
export async function chatWith(events: ChatEvent[], opts: Parameters<typeof renderApp>[0] = {}) {
  const app = renderApp(opts);
  await startChat(app, "ask me");
  app.chats.emit("chat-1", ...events);
  await app.user.click(within(sidebar()).getByRole("button", { name: "Work" }));
  return app;
}

/** A chat named "ask me" whose agent asks `questions`, with Work in front. */
export const asking = (questions: Question[], opts: Parameters<typeof renderApp>[0] = {}) =>
  chatWith(asks(questions), opts);

export const row = (chat = "chat-1") => document.querySelector<HTMLElement>(`.chat-row[data-chat="${chat}"]`)!;
export const card = (name = "ask me") => screen.queryByRole("dialog", { name: CHAT_COPY.answerCard(name) });
export const dot = (chat = "chat-1") => row(chat).querySelector(".chat-dot");
export const answers = (app: App) => app.calls.filter((c) => c.startsWith("chat.answer"));

/** Focuses the row as the keyboard does: no press first. */
export const focusRow = (chat = "chat-1") => act(() => row(chat).focus());
