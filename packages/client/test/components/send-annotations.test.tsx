/**
 * STORY-76 (the user's side): Send in the Browser pane. It is tied to the story's session (or picks another chat), puts
 * one draft with every annotation and its screenshot in that chat's composer and opens the chat, and nothing is sent
 * until the user sends it. The real App over a fake host: the main process's take (which empties its list and saves the
 * screenshots) is the desktop's to prove; the fake hands over what it last said and then says the pane has none.
 */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DRAFT_COPY } from "../../src/annotation-draft.ts";
import { SEND_COPY } from "../../src/annotation-send.ts";
import { ANNOTATE_COPY, type Annotation, type AnnotationsState } from "../../src/annotations.ts";
import { BROWSER_COPY } from "../../src/browser.ts";
import { CHAT_COPY } from "../../src/chats.ts";
import { PROJECT, renderApp } from "../harness.tsx";
import { STORY, browserPane, projectCards, rowOf } from "./browser-steps.tsx";

afterEach(cleanup);

const SHOT = "data:image/png;base64,iVBORw0KGgo=";
const annotation = (id: string, comment: string, over: Partial<Annotation> = {}): Annotation => ({
  id,
  comment,
  kind: "elements",
  elements: [{ selector: "#save", tag: "button", snippet: '<button id="save">Save</button>', styles: {} }],
  region: null,
  url: "http://localhost:5173/settings",
  viewport: { width: 800, height: 600, dpr: 1, device: null },
  screenshot: SHOT,
  consoleErrors: [],
  source: null,
  ...over,
});
const two = (): AnnotationsState => ({
  annotating: false,
  list: [annotation("a1", "Make it bigger"), annotation("a2", "Wrong colour")],
  editing: null,
  capturing: false,
});
const SAVED = ["/data/attachments/take/annotation-1.png", "/data/attachments/take/annotation-2.png"];
const LEAD = "chat-1";
const SESSION = "story-chat-2";

type Host = Parameters<typeof renderApp>[0];

/** A Dev Lead chat, and STORY-5 started under it: the story's session is listed. */
async function started(host: Host = {}) {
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
async function annotatedFromCard(host: Host = {}) {
  const app = await started(host);
  await app.user.click(within(rowOf()).getByRole("button", { name: "Spawn five" }));
  const card = await screen.findByRole("complementary", { name: `${STORY} card` });
  await app.user.click(await within(card).findByRole("button", { name: BROWSER_COPY.open }));
  const pane = await browserPane();
  await app.browser.annotations(two());
  return { ...app, pane };
}

const target = (pane: HTMLElement) => within(pane).getByRole<HTMLSelectElement>("combobox", { name: SEND_COPY.sendTo });
const sendButton = (pane: HTMLElement) => within(pane).getByRole<HTMLButtonElement>("button", { name: SEND_COPY.send });
const draftForm = () => screen.findByRole("form", { name: SEND_COPY.draft });
/** A chat's row in the sidebar's list, by its title. */
const chatRow = (title: string) =>
  [...screen.getByRole("region", { name: CHAT_COPY.chats }).querySelectorAll<HTMLElement>(".chat-row")].find(
    (r) => r.querySelector(".chat-row-title")?.textContent === title,
  )!;
const box = (scope: HTMLElement) =>
  within(scope).getByRole<HTMLTextAreaElement>("textbox", { name: CHAT_COPY.composer });

describe("AC1: Send goes to the session tied to the preview, and a picker changes it", () => {
  it("is tied to the story's session, and offers every other chat in the project", async () => {
    const { pane } = await annotatedFromCard();
    expect(target(pane).value).toBe(SESSION);
    const options = within(target(pane)).getAllByRole<HTMLOptionElement>("option");
    expect(options.map((o) => [o.value, o.textContent])).toEqual([
      [LEAD, "Dev Lead"],
      [SESSION, `${STORY} Spawn five`],
    ]);
  });

  it("goes to the chat picked instead, which opens with the draft in its composer", async () => {
    const app = await annotatedFromCard();
    await app.user.selectOptions(target(app.pane), LEAD);
    await app.user.click(sendButton(app.pane));
    const chat = await screen.findByRole("region", { name: "Dev Lead" });
    await waitFor(() => expect(box(chat).value).toContain(DRAFT_COPY.title(1)));
    expect(within(chat).queryByRole("form", { name: SEND_COPY.draft })).toBeNull();
    expect(app.calls.some((c) => c.startsWith("chat.send"))).toBe(false);
  });

  it("asks for a chat when none is tied yet", async () => {
    const app = renderApp({ cards: { [PROJECT.dir]: projectCards() }, cardProof: { [STORY]: { browser: true } } });
    await screen.findByRole("region", { name: "Work list" });
    await app.user.click(await screen.findByRole("button", { name: "Delegation" }));
    await app.user.click(await within(rowOf()).findByRole("button", { name: "Spawn five" }));
    const card = await screen.findByRole("complementary", { name: `${STORY} card` });
    await app.user.click(await within(card).findByRole("button", { name: BROWSER_COPY.open }));
    const pane = await browserPane();
    await app.browser.annotations(two());
    expect(target(pane).value).toBe("");
    expect(within(target(pane)).getByRole("option", { name: SEND_COPY.choose })).toBeTruthy();
    expect(sendButton(pane).disabled).toBe(true);
  });
});

describe("AC2: Send drafts every annotation into the chat's composer, and nothing is sent until the user sends it", () => {
  it("opens the story's session with one draft: each annotation numbered, its comment and details, its screenshot", async () => {
    const app = await annotatedFromCard();
    await app.user.click(sendButton(app.pane));
    await screen.findByRole("region", { name: "Developer" });
    const form = await draftForm();
    const text = box(form).value;
    expect(text.startsWith(DRAFT_COPY.header)).toBe(true);
    expect(text).toContain(`${DRAFT_COPY.title(1)}\n\n> Make it bigger`);
    expect(text).toContain(`${DRAFT_COPY.title(2)}\n\n> Wrong colour`);
    expect(text).toContain("Address: http://localhost:5173/settings");
    expect(text).toContain("Screenshot: annotation-2.png");
    const shots = within(form).getByRole("list", { name: SEND_COPY.screenshots });
    expect(
      within(shots)
        .getAllByRole("img")
        .map((i) => i.getAttribute("alt")),
    ).toEqual([SEND_COPY.preview("annotation-1.png"), SEND_COPY.preview("annotation-2.png")]);
    expect(document.activeElement).toBe(box(form));
    expect(app.calls.some((c) => c.startsWith("chat.send"))).toBe(false);
  });

  it("sends the draft as the user leaves it, with its screenshots, when they send it", async () => {
    const app = await annotatedFromCard();
    await app.user.click(sendButton(app.pane));
    const form = await draftForm();
    await app.user.type(box(form), "{End} Please fix both.");
    await app.user.click(within(form).getByRole("button", { name: CHAT_COPY.send }));
    const sent = app.calls.find((c) => c.startsWith(`chat.send:${SESSION}:`));
    expect(sent?.endsWith(" Please fix both.")).toBe(true);
    expect(sent).toContain(DRAFT_COPY.title(2));
    expect(app.calls).toContain(`chat.send.images:${SESSION}:${SAVED.join(",")}`);
    // The story session's composer goes once its draft is sent.
    await waitFor(() => expect(screen.queryByRole("form", { name: SEND_COPY.draft })).toBeNull());
  });

  it("sends without a screenshot the user removed", async () => {
    const app = await annotatedFromCard();
    await app.user.click(sendButton(app.pane));
    const form = await draftForm();
    await app.user.click(within(form).getByRole("button", { name: SEND_COPY.remove("annotation-1.png") }));
    expect(within(form).getAllByRole("img")).toHaveLength(1);
    expect(box(form).value.match(/^Screenshot: .*$/gm)).toEqual([
      `${DRAFT_COPY.screenshot}: ${DRAFT_COPY.removed}`,
      "Screenshot: annotation-2.png",
    ]);
    await app.user.click(within(form).getByRole("button", { name: CHAT_COPY.send }));
    expect(app.calls).toContain(`chat.send.images:${SESSION}:${SAVED[1]}`);
  });

  it("drops the draft on Discard, and sends nothing", async () => {
    const app = await annotatedFromCard();
    await app.user.click(sendButton(app.pane));
    const form = await draftForm();
    await app.user.click(within(form).getByRole("button", { name: SEND_COPY.discard }));
    expect(screen.queryByRole("form", { name: SEND_COPY.draft })).toBeNull();
    expect(app.calls.some((c) => c.startsWith("chat.send"))).toBe(false);
  });

  it("keeps the draft in the composer when the server refuses it, with why", async () => {
    const app = await annotatedFromCard({ sendError: "The agent is busy." });
    await app.user.click(sendButton(app.pane));
    const form = await draftForm();
    await app.user.click(within(form).getByRole("button", { name: CHAT_COPY.send }));
    expect(await within(form).findByRole("alert")).toHaveProperty("textContent", "The agent is busy.");
    expect(box(form).value).toContain(DRAFT_COPY.title(1));
    expect(within(form).getAllByRole("img")).toHaveLength(2);
  });
});

describe("AC2: the draft waits in the chat until it is sent or discarded", () => {
  it("is still there, with its screenshots, after the user opens another chat and comes back", async () => {
    const app = await annotatedFromCard();
    await app.user.click(sendButton(app.pane));
    const form = await draftForm();
    await app.user.type(box(form), "{End} Please fix both.");
    await app.user.click(chatRow("Dev Lead"));
    await screen.findByRole("region", { name: "Dev Lead" });
    expect(screen.queryByRole("form", { name: SEND_COPY.draft })).toBeNull();
    await app.user.click(chatRow(`${STORY} Spawn five`));
    const back = await draftForm();
    expect(box(back).value.startsWith(DRAFT_COPY.header)).toBe(true);
    expect(box(back).value.endsWith(" Please fix both.")).toBe(true);
    expect(
      within(back)
        .getAllByRole("img")
        .map((i) => i.getAttribute("alt")),
    ).toEqual([SEND_COPY.preview("annotation-1.png"), SEND_COPY.preview("annotation-2.png")]);
    expect(app.calls.some((c) => c.startsWith("chat.send"))).toBe(false);
  });

  it("takes a second Send after the first: numbered on, under one header, each screenshot named apart", async () => {
    // The pane beside the session it sends to stays open, so the user can annotate and Send again.
    const app = await started();
    await app.user.click(within(rowOf()).getByRole("button", { name: `Open the session of ${STORY}` }));
    const chat = await screen.findByRole("region", { name: "Developer" });
    await app.user.click(await within(chat).findByRole("button", { name: BROWSER_COPY.open }));
    const pane = await browserPane();
    await app.browser.annotations(two());
    await app.user.click(sendButton(pane));
    await draftForm();
    await app.browser.annotations(two());
    await app.user.click(sendButton(pane));
    await waitFor(async () => expect(box(await draftForm()).value).toContain(DRAFT_COPY.title(4)));
    const form = await draftForm();
    const text = box(form).value;
    expect(text.split(DRAFT_COPY.header)).toHaveLength(2);
    expect(text.match(/^## Annotation \d+$/gm)).toEqual([1, 2, 3, 4].map(DRAFT_COPY.title));
    expect(text.match(/^Screenshot: .*$/gm)).toEqual([1, 2, 3, 4].map((n) => `Screenshot: annotation-${n}.png`));
    expect(
      within(form)
        .getAllByRole("img")
        .map((i) => i.getAttribute("alt")),
    ).toEqual([1, 2, 3, 4].map((n) => SEND_COPY.preview(`annotation-${n}.png`)));
  });
});

describe("AC3: the annotations sent clear from the page", () => {
  it("takes them from the pane as Send drafts them: a pane beside the session it sends to shows none left", async () => {
    const app = await started();
    await app.user.click(within(rowOf()).getByRole("button", { name: `Open the session of ${STORY}` }));
    const chat = await screen.findByRole("region", { name: "Developer" });
    await app.user.click(await within(chat).findByRole("button", { name: BROWSER_COPY.open }));
    const pane = await browserPane();
    await app.browser.annotations(two());
    await app.user.click(sendButton(pane));
    expect(app.browser.log).toContain(`take:${app.browser.current()}`);
    await waitFor(() => expect(within(pane).queryByRole("region", { name: ANNOTATE_COPY.list })).toBeNull());
    expect(box(await draftForm()).value).toContain(DRAFT_COPY.title(2));
  });
});
