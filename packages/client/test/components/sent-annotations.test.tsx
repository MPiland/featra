/**
 * STORY-76 (the thread): a message sent with annotations shows what the user typed, the marked screenshots (read from
 * the app's attachments by `chat.image`) and the chip, whose card is read-only: each annotation's kind, text and
 * comment, no screenshots and no Edit or Delete. The details the agent was given are never shown as text. The same
 * from a message sent now and from the chat's history, which the server reads back into the same summaries.
 */
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { stubLayout } from "./chip-layout.ts";
import { forAgent } from "@featra/work-format/annotation-details";
import { summaryOf, type SentAnnotation } from "@featra/work-format/annotations";
import { SEND_COPY } from "../../src/annotation-send.ts";
import { CHAT_COPY } from "../../src/chats.ts";
import { renderApp } from "../harness.tsx";
import { STORY } from "./browser-steps.tsx";
import {
  SAVED,
  SHOT,
  annotatedFromCard,
  annotation,
  box,
  chatRow,
  chip,
  draftForm,
  openCard,
  pictures,
  rows,
  sendButton,
} from "./send-steps.tsx";

afterEach(cleanup);

const IMAGES = { [SAVED[0]!]: SHOT, [SAVED[1]!]: SHOT };
const log = () => screen.getByRole("log", { name: CHAT_COPY.transcript });
/** A thread thumbnail loaded with a screenshot `width` px wide and 40 tall, in its 120 x 80 box: jsdom sizes none. */
function loaded(img: HTMLElement, width: number) {
  const sizes = { naturalWidth: width, naturalHeight: 40, clientWidth: 120, clientHeight: 80 };
  for (const [k, v] of Object.entries(sizes)) Object.defineProperty(img, k, { value: v, configurable: true });
  fireEvent.load(img);
}

/** Sends the pane's two annotations to the story's session with `text`, and returns its transcript. */
async function sent(text: string) {
  const app = await annotatedFromCard({ images: IMAGES });
  await app.user.click(sendButton(app.pane));
  const form = await draftForm();
  if (text) await app.user.type(box(form), text);
  await app.user.click(within(form).getByRole("button", { name: CHAT_COPY.send }));
  await within(log()).findByRole("button", { name: SEND_COPY.chip(2) });
  return { ...app, log: log() };
}

describe("AC2: a message sent with annotations, in the thread", () => {
  it("shows the text, each marked screenshot, and the chip", async () => {
    const app = await sent("Please fix both.");
    expect(app.log.querySelector(".chat-msg.user")?.textContent).toBe("Please fix both.");
    const shots = within(app.log).getByRole("list", { name: SEND_COPY.screenshots });
    await within(shots).findAllByRole("img");
    expect(pictures(shots)).toEqual([SEND_COPY.shot(1), SEND_COPY.shot(2)]);
    expect(app.calls).toEqual(expect.arrayContaining(SAVED.map((p) => `chat.image:${p}`)));
  });

  it("has a read-only card: kind, text and comment, with no screenshots and no Edit, Delete or ✕", async () => {
    const app = await sent("Please fix both.");
    await app.user.hover(chip(app.log, 2));
    expect(rows(app.log)).toEqual(["1buttonSaveMake it bigger", "2buttonSaveWrong colour"]);
    expect(pictures(openCard(app.log))).toEqual([]);
    expect(within(openCard(app.log)).queryAllByRole("button")).toEqual([]);
    expect(within(app.log).queryByRole("button", { name: SEND_COPY.clear })).toBeNull();
    // Opens on focus too, and Escape closes it.
    await app.user.unhover(chip(app.log, 2));
    act(() => chip(app.log, 2).focus());
    expect(openCard(app.log)).toBeTruthy();
    await app.user.keyboard("{Escape}");
    expect(within(app.log).queryByRole("group", { name: SEND_COPY.annotations })).toBeNull();
  });

  it("never shows the details the agent was given", async () => {
    const app = await sent("Please fix both.");
    await app.user.hover(chip(app.log, 2));
    const shown = app.log.textContent ?? "";
    for (const detail of ["#save", "rgb(", "localhost", "<button", "selector"]) expect(shown).not.toContain(detail);
  });

  it("reads each screenshot once, not again each time the thread shows it", async () => {
    const app = await sent("Please fix both.");
    await within(app.log).findAllByRole("img");
    await app.user.click(chatRow("Dev Lead"));
    await screen.findByRole("region", { name: "Dev Lead" });
    await app.user.click(chatRow(`${STORY} Spawn five`));
    const shots = await within(log()).findAllByRole("img", { name: /^Screenshot of annotation/ });
    expect(shots).toHaveLength(2);
    for (const path of SAVED) expect(app.calls.filter((c) => c === `chat.image:${path}`)).toHaveLength(1);
  });

  it("opens the card below the chip, never over the message, and scrolls the thread to show it whole", async () => {
    const app = await sent("Please fix both.");
    // The thread is 600 px tall, the chip sits near its bottom, and the card is 200 px: 188 px of it would be hidden.
    const stub = stubLayout({ log: [0, 600], chipTop: 560, cardHeight: 200 });
    try {
      await app.user.hover(chip(app.log, 2));
      expect(openCard(app.log).dataset.place).toBe("below");
      expect(stub.scrolled).toEqual([188]);
    } finally {
      stub.restore();
    }
  });

  it("opens the card below the chip in the thread, and scrolls nothing, while it fits there", async () => {
    const app = await sent("Please fix both.");
    const stub = stubLayout({ log: [0, 600], chipTop: 100, cardHeight: 200 });
    try {
      await app.user.hover(chip(app.log, 2));
      expect(openCard(app.log).dataset.place).toBe("below");
      expect(stub.scrolled).toEqual([]);
    } finally {
      stub.restore();
    }
  });

  it("fills each thumbnail from its top left, and shows a screenshot smaller than the box whole", async () => {
    const app = await sent("Please fix both.");
    const [wide, small] = await within(app.log).findAllByRole("img", { name: /^Screenshot of annotation/ });
    // In a 120 x 80 box: one screenshot 900 px wide, one 100 px.
    loaded(wide!, 900);
    loaded(small!, 100);
    expect([wide?.dataset.fit, small?.dataset.fit]).toEqual(["cover", "contain"]);
  });

  it("shows no empty message when the user sent the annotations alone", async () => {
    const app = await sent("");
    expect(app.calls).toContain("chat.send:story-chat-2:");
    expect(app.log.querySelector(".chat-msg.user")).toBeNull();
    expect(chip(app.log, 2)).toBeTruthy();
  });
});

describe("AC2: a message with annotations from the chat's history", () => {
  it("shows the same read-only chip, with no page text for an external site", async () => {
    const app = renderApp({ images: { "/data/a/annotation-3.png": SHOT } });
    await app.user.click(screen.getByRole("button", { name: CHAT_COPY.newChat }));
    const dialog = await screen.findByRole("dialog", { name: CHAT_COPY.newChat });
    await app.user.click(await within(dialog).findByRole("button", { name: /^Developer/ }));
    await screen.findByRole("region", { name: "Developer" });
    const {
      id: _id,
      comment: _comment,
      screenshot: _shot,
      ...page
    } = annotation("a3", "Too tight", { url: "https://example.com/" });
    const a: SentAnnotation = { number: 3, comment: "Too tight", screenshot: "/data/a/annotation-3.png", page };
    // What the server reads back from the session's history: the summaries the agent's details give.
    app.chats.emit("chat-1", {
      type: "user",
      text: "Look",
      annotations: [summaryOf({ ...forAgent(a), screenshot: a.screenshot })],
    });
    await app.user.hover(chip(log(), 1));
    expect(rows(log())).toEqual(["3buttonToo tight"]);
    await within(log()).findByRole("img", { name: SEND_COPY.shot(3) });
  });
});
