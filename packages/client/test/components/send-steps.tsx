/**
 * STORY-76: the fixtures and steps of Send's component tests. The real App over a fake host: the main process's take
 * (which empties its list and saves the marked screenshots) is the desktop's to prove; the fake hands over what it
 * last said and then says the pane has none.
 */
import { screen, within } from "@testing-library/react";
import { SEND_COPY } from "../../src/annotation-send.ts";
import type { Annotation, AnnotationsState } from "../../src/annotations.ts";
import { BROWSER_COPY } from "../../src/browser.ts";
import { CHAT_COPY } from "../../src/chats.ts";
import { PROJECT, renderApp } from "../harness.tsx";
import { STORY, browserPane, projectCards, rowOf } from "./browser-steps.tsx";

export const SHOT = "data:image/png;base64,iVBORw0KGgo=";
export const annotation = (id: string, comment: string, over: Partial<Annotation> = {}): Annotation => ({
  id,
  comment,
  kind: "elements",
  elements: [
    {
      selector: "#save",
      tag: "button",
      role: null,
      box: { x: 10, y: 20, width: 80, height: 24 },
      // Markup the card must show as text: the tag inside it is never made an element.
      snippet: '<button id="save">Save <img src="x" onerror="alert(1)"></button>',
      styles: { color: "rgb(0, 0, 0)" },
    },
  ],
  region: null,
  url: "http://localhost:5173/settings?tab=2",
  viewport: { width: 800, height: 600, dpr: 1, device: null },
  screenshot: SHOT,
  consoleErrors: [],
  source: null,
  ...over,
});
export const two = (): AnnotationsState => ({
  annotating: false,
  list: [annotation("a1", "Make it bigger"), annotation("a2", "Wrong colour")],
  editing: null,
  capturing: false,
});
export const SAVED = ["/data/attachments/take/annotation-1.png", "/data/attachments/take/annotation-2.png"];
export const LEAD = "chat-1";
export const SESSION = "story-chat-2";

export type Host = Parameters<typeof renderApp>[0];

/** A Dev Lead chat, and STORY-5 started under it: the story's session is listed. */
export async function started(host: Host = {}) {
  const app = renderApp({
    cards: { [PROJECT.dir]: projectCards("New") },
    cardProof: { [STORY]: { browser: true } },
    ...host,
  });
  await screen.findByRole("region", { name: "Work list" });
  await app.chats.bridge.start(PROJECT.dir, "dev-lead");
  // The list shows while the project's cards load; the feature's row comes with them.
  await app.user.click(await screen.findByRole("button", { name: "Delegation" }));
  await app.user.click(await screen.findByRole("button", { name: `Start ${STORY}` }));
  await within(rowOf()).findByRole("button", { name: `Open the session of ${STORY}` });
  return app;
}

/** The Browser pane opened from the story's card in Work, with two annotations made. */
export async function annotatedFromCard(host: Host = {}) {
  const app = await started(host);
  await app.user.click(within(rowOf()).getByRole("button", { name: "Spawn five" }));
  const card = await screen.findByRole("complementary", { name: `${STORY} card` });
  await app.user.click(await within(card).findByRole("button", { name: BROWSER_COPY.open }));
  const pane = await browserPane();
  await app.browser.annotations(two());
  return { ...app, pane };
}

/** The Browser pane beside the story's session it sends to, with two annotations made. */
export async function annotatedBesideSession(host: Host = {}) {
  const app = await started(host);
  await app.user.click(within(rowOf()).getByRole("button", { name: `Open the session of ${STORY}` }));
  const chat = await screen.findByRole("region", { name: "Developer" });
  await app.user.click(await within(chat).findByRole("button", { name: BROWSER_COPY.open }));
  const pane = await browserPane();
  await app.browser.annotations(two());
  return { ...app, pane, chat };
}

/** A chat's row in the sidebar's list, by its title. */
export const chatRow = (title: string) =>
  [...screen.getByRole("region", { name: CHAT_COPY.chats }).querySelectorAll<HTMLElement>(".chat-row")].find(
    (r) => r.querySelector(".chat-row-title")?.textContent === title,
  )!;

/** Send to's dropdown: named by its label, then the chat chosen ("Send to Dev Lead"). */
export const target = (pane: HTMLElement) =>
  within(pane).getByRole("button", { name: (name) => name.startsWith(`${SEND_COPY.sendTo} `) });
export const sendButton = (pane: HTMLElement) =>
  within(pane).getByRole<HTMLButtonElement>("button", { name: SEND_COPY.send });
export const draftForm = () => screen.findByRole("form", { name: SEND_COPY.draft });
export const box = (scope: HTMLElement) =>
  within(scope).getByRole<HTMLTextAreaElement>("textbox", { name: CHAT_COPY.composer });
/** The chip of `n` annotations in `scope`. */
export const chip = (scope: HTMLElement, n: number) => within(scope).getByRole("button", { name: SEND_COPY.chip(n) });
/** The chip's card, while it is open. */
export const openCard = (scope: HTMLElement) => within(scope).getByRole("group", { name: SEND_COPY.annotations });
/** Each row of an open card, as the user reads it. */
export const rows = (scope: HTMLElement) =>
  within(openCard(scope))
    .getAllByRole("listitem")
    .map((li) => li.textContent);
/** The pictures in `scope`, by their names. */
export const pictures = (scope: HTMLElement) =>
  within(scope)
    .queryAllByRole("img")
    .map((i) => i.getAttribute("alt"));
/** The annotations a `chat.send` to `chat` went with, as the server was given them. */
export const sentWith = (calls: string[], chat: string) => {
  const call = calls.find((c) => c.startsWith(`chat.send.annotations:${chat}:`));
  return call ? (JSON.parse(call.slice(`chat.send.annotations:${chat}:`.length)) as unknown[]) : null;
};
