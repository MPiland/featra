/**
 * STORY-76 (the user's side): Send in the Browser pane. It is tied to the story's session (or picks another chat), puts
 * every annotation in that chat's composer as one chip, never as text in the box, and opens the chat; nothing is sent
 * until the user sends it. The chip's card edits and deletes them; its ✕ removes them all.
 */
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SEND_COPY } from "../../src/annotation-send.ts";
import { ANNOTATE_COPY } from "../../src/annotations.ts";
import { CHAT_COPY } from "../../src/chats.ts";
import { PROJECT, renderApp } from "../harness.tsx";
import { STORY, browserPane, projectCards, rowOf } from "./browser-steps.tsx";
import { BROWSER_COPY } from "../../src/browser.ts";
import { stubLayout } from "./chip-layout.ts";
import { choose, dropdownValue, listOf } from "./dropdown-steps.ts";
import { variantOf } from "./action-groups.ts";
import {
  LEAD,
  SAVED,
  SESSION,
  annotatedBesideSession,
  annotatedFromCard,
  box,
  chatRow,
  chip,
  draftForm,
  openCard,
  pictures,
  rows,
  sendButton,
  sentWith,
  target,
  two,
} from "./send-steps.tsx";

afterEach(cleanup);

const noSend = (calls: string[]) => expect(calls.some((c) => c.startsWith("chat.send"))).toBe(false);

describe("AC1: Send goes to the session tied to the preview, and a picker changes it", () => {
  it("is tied to the story's session, and offers every other chat in the project", async () => {
    const { pane, user } = await annotatedFromCard();
    expect(dropdownValue(target(pane))).toBe(SESSION);
    await user.click(target(pane));
    const options = within(listOf(target(pane))).getAllByRole("option");
    expect(options.map((o) => [o.getAttribute("data-value"), o.textContent])).toEqual([
      [LEAD, "Dev Lead"],
      [SESSION, `${STORY} Spawn five`],
    ]);
  });

  it("goes to the chat picked instead, which opens with the annotations in its composer", async () => {
    const app = await annotatedFromCard();
    await choose(app.user, target(app.pane), LEAD);
    await app.user.click(sendButton(app.pane));
    const chat = await screen.findByRole("region", { name: "Dev Lead" });
    await waitFor(() => expect(chip(chat, 2)).toBeTruthy());
    expect(within(chat).queryByRole("form", { name: SEND_COPY.draft })).toBeNull();
    noSend(app.calls);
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
    expect(dropdownValue(target(pane))).toBe("");
    expect(target(pane).textContent).toBe(SEND_COPY.choose);
    await app.user.click(target(pane));
    expect(within(listOf(target(pane))).getByRole("option", { name: SEND_COPY.choose })).toBeTruthy();
    await app.user.keyboard("{Escape}");
    expect(sendButton(pane).disabled).toBe(true);
  });
});

describe("AC2: Send puts the annotations in the chat's composer as one chip, and nothing is sent until the user sends it", () => {
  it("opens the story's session with one chip of every annotation, and leaves the box empty", async () => {
    const app = await annotatedFromCard();
    await app.user.click(sendButton(app.pane));
    await screen.findByRole("region", { name: "Developer" });
    const form = await draftForm();
    expect(box(form).value).toBe("");
    expect(chip(form, 2).getAttribute("aria-expanded")).toBe("false");
    expect(within(form).queryByRole("group", { name: SEND_COPY.annotations })).toBeNull();
    expect(document.activeElement).toBe(box(form));
    noSend(app.calls);
  });

  it("opens the chip's card on hover and on focus: each annotation's screenshot, kind, text and comment", async () => {
    const app = await annotatedFromCard();
    await app.user.click(sendButton(app.pane));
    const form = await draftForm();
    await app.user.hover(chip(form, 2));
    expect(rows(form)).toEqual([
      `1buttonSaveMake it bigger${SEND_COPY.editShort}${SEND_COPY.deleteShort}`,
      `2buttonSaveWrong colour${SEND_COPY.editShort}${SEND_COPY.deleteShort}`,
    ]);
    // The page's markup is shown as text: the image tag in it is not an image.
    expect(pictures(openCard(form))).toEqual([SEND_COPY.shot(1), SEND_COPY.shot(2)]);
    await app.user.unhover(chip(form, 2));
    expect(within(form).queryByRole("group", { name: SEND_COPY.annotations })).toBeNull();
    act(() => chip(form, 2).focus());
    expect(chip(form, 2).getAttribute("aria-expanded")).toBe("true");
    await app.user.keyboard("{Escape}");
    expect(within(form).queryByRole("group", { name: SEND_COPY.annotations })).toBeNull();
  });

  it("places the open card again as the window is resized or the chat scrolls, above the chip where it fits", async () => {
    const app = await annotatedFromCard();
    await app.user.click(sendButton(app.pane));
    const form = await draftForm();
    // Near the window's top there is no room above the chip for the card.
    const stub = stubLayout({ log: [0, 600], chipTop: 100, cardHeight: 200 });
    try {
      await app.user.hover(chip(form, 2));
      expect(openCard(form).dataset.place).toBe("below");
      stub.layout.chipTop = 500;
      act(() => void window.dispatchEvent(new Event("resize")));
      expect(openCard(form).dataset.place).toBe("above");
      stub.layout.chipTop = 100;
      act(() => void form.dispatchEvent(new Event("scroll")));
      expect(openCard(form).dataset.place).toBe("below");
    } finally {
      stub.restore();
    }
  });

  it("edits a comment and deletes an annotation from the card, by keyboard, and sends what is left", async () => {
    const app = await annotatedFromCard();
    await app.user.click(sendButton(app.pane));
    const form = await draftForm();
    const button = (name: string) => within(form).getByRole("button", { name });
    act(() => chip(form, 2).focus());
    // The chip, its ✕, then the card's rows.
    await app.user.tab();
    await app.user.tab();
    expect(document.activeElement).toBe(button(SEND_COPY.edit(1)));
    await app.user.keyboard("{Enter}");
    const comment = within(form).getByRole("textbox", { name: SEND_COPY.comment(1) });
    expect(document.activeElement).toBe(comment);
    await app.user.clear(comment);
    await app.user.type(comment, "Twice as big");
    await app.user.tab();
    await app.user.keyboard("{Enter}");
    expect(document.activeElement).toBe(button(SEND_COPY.edit(1)));
    await app.user.tab();
    await app.user.tab();
    await app.user.tab();
    expect(document.activeElement).toBe(button(SEND_COPY.remove(2)));
    await app.user.keyboard("{Enter}");
    expect(chip(form, 1)).toBeTruthy();
    expect(rows(form)).toEqual([`1buttonSaveTwice as big${SEND_COPY.editShort}${SEND_COPY.deleteShort}`]);
    await app.user.click(within(form).getByRole("button", { name: CHAT_COPY.send }));
    expect(app.calls).toContain(`chat.send:${SESSION}:`);
    expect(sentWith(app.calls, SESSION)).toEqual([
      expect.objectContaining({ number: 1, comment: "Twice as big", screenshot: SAVED[0] }),
    ]);
  });

  it("removes every annotation with the chip's ✕, and sends nothing", async () => {
    const app = await annotatedFromCard();
    await app.user.click(sendButton(app.pane));
    const form = await draftForm();
    await app.user.click(within(form).getByRole("button", { name: SEND_COPY.clear }));
    // A story session's composer shows only while it holds a draft.
    expect(screen.queryByRole("form", { name: SEND_COPY.draft })).toBeNull();
    expect(screen.queryByRole("button", { name: SEND_COPY.chip(2) })).toBeNull();
    noSend(app.calls);
  });

  it("sends the text as typed and each annotation as an attachment: its number, comment, screenshot and page", async () => {
    const app = await annotatedFromCard();
    await app.user.click(sendButton(app.pane));
    const form = await draftForm();
    await app.user.type(box(form), "Please fix both.");
    await app.user.click(within(form).getByRole("button", { name: CHAT_COPY.send }));
    expect(app.calls).toContain(`chat.send:${SESSION}:Please fix both.`);
    const sent = sentWith(app.calls, SESSION);
    expect(sent).toEqual([
      expect.objectContaining({ number: 1, comment: "Make it bigger", screenshot: SAVED[0] }),
      expect.objectContaining({ number: 2, comment: "Wrong colour", screenshot: SAVED[1] }),
    ]);
    expect(JSON.stringify(sent)).not.toContain("data:image");
    // The story session's composer goes once its draft is sent.
    await waitFor(() => expect(screen.queryByRole("form", { name: SEND_COPY.draft })).toBeNull());
  });

  it("drops the draft on Discard, and sends nothing", async () => {
    const app = await annotatedFromCard();
    await app.user.click(sendButton(app.pane));
    const form = await draftForm();
    // STORY-78 AC2: Discard and each annotation's Delete are danger.
    expect(variantOf(within(form).getByRole("button", { name: SEND_COPY.discard }))).toBe("danger");
    await app.user.click(within(form).getByRole("button", { name: SEND_COPY.chip(2) }));
    expect(variantOf(within(form).getByRole("button", { name: SEND_COPY.remove(1) }))).toBe("danger");
    await app.user.click(within(form).getByRole("button", { name: SEND_COPY.discard }));
    expect(screen.queryByRole("form", { name: SEND_COPY.draft })).toBeNull();
    noSend(app.calls);
  });

  it("keeps the draft in the composer when the server refuses it, with why", async () => {
    const app = await annotatedFromCard({ sendError: "The agent is busy." });
    await app.user.click(sendButton(app.pane));
    const form = await draftForm();
    await app.user.click(within(form).getByRole("button", { name: CHAT_COPY.send }));
    expect(await within(form).findByRole("alert")).toHaveProperty("textContent", "The agent is busy.");
    expect(chip(form, 2)).toBeTruthy();
  });
});

describe("AC2: the draft waits in the chat until it is sent or discarded", () => {
  it("is still there, chip and text, after the user opens another chat and comes back", async () => {
    const app = await annotatedFromCard();
    await app.user.click(sendButton(app.pane));
    const form = await draftForm();
    await app.user.type(box(form), "Please fix both.");
    await app.user.click(chatRow("Dev Lead"));
    await screen.findByRole("region", { name: "Dev Lead" });
    expect(screen.queryByRole("form", { name: SEND_COPY.draft })).toBeNull();
    await app.user.click(chatRow(`${STORY} Spawn five`));
    const back = await draftForm();
    expect(box(back).value).toBe("Please fix both.");
    expect(chip(back, 2)).toBeTruthy();
    noSend(app.calls);
  });

  it("joins a second Send to the same chip, numbered on, each screenshot its own", async () => {
    // The pane beside the session it sends to stays open, so the user can annotate and Send again.
    const app = await annotatedBesideSession();
    await app.user.click(sendButton(app.pane));
    await draftForm();
    await app.browser.annotations(two());
    await app.user.click(sendButton(app.pane));
    const form = await draftForm();
    await waitFor(() => expect(chip(form, 4)).toBeTruthy());
    await app.user.hover(chip(form, 4));
    expect(pictures(openCard(form))).toEqual([1, 2, 3, 4].map(SEND_COPY.shot));
    expect(within(form).queryAllByRole("button", { name: /^Annotations/ })).toHaveLength(1);
  });
});

describe("AC3: the annotations sent clear from the page", () => {
  it("takes them from the pane as Send puts them in the composer: a pane beside the session shows none left", async () => {
    const app = await annotatedBesideSession();
    await app.user.click(sendButton(app.pane));
    expect(app.browser.log).toContain(`take:${app.browser.current()}`);
    await waitFor(() => expect(within(app.pane).queryByRole("region", { name: ANNOTATE_COPY.list })).toBeNull());
    expect(chip(await draftForm(), 2)).toBeTruthy();
  });
});
