/**
 * STORY-76: a draft's annotations against what the server takes, and a Send that lands while a message is still on
 * its way. The server refuses more than ANNOTATION_LIMITS.annotations in one message, so the composer holds Send back
 * and says why; and a refused message comes back to the composer beside whatever landed while it was being sent.
 */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SEND_COPY } from "../../src/annotation-send.ts";
import { ANNOTATION_LIMITS, type AnnotationsState } from "../../src/annotations.ts";
import { CHAT_COPY } from "../../src/chats.ts";
import {
  annotatedBesideSession,
  annotation,
  box,
  chip,
  draftForm,
  openCard,
  pictures,
  sendButton,
} from "./send-steps.tsx";

afterEach(cleanup);

const marked = (n: number, from = 1): AnnotationsState => ({
  annotating: false,
  list: Array.from({ length: n }, (_, i) => annotation(`a${from + i}`, `Comment ${from + i}`)),
  editing: null,
  capturing: false,
});
const sendOf = (form: HTMLElement) => within(form).getByRole<HTMLButtonElement>("button", { name: CHAT_COPY.send });
const sends = (calls: string[]) => calls.filter((c) => c.startsWith("chat.send:"));

describe("a draft over the annotations one message can take", () => {
  it("holds Send back and says why, by button and by Enter, until some are deleted", async () => {
    const half = ANNOTATION_LIMITS.annotations / 2 + 1;
    const app = await annotatedBesideSession();
    await app.browser.annotations(marked(half));
    await app.user.click(sendButton(app.pane));
    await draftForm();
    await app.browser.annotations(marked(half, half + 1));
    await app.user.click(sendButton(app.pane));
    const form = await draftForm();
    await waitFor(() => expect(chip(form, half * 2)).toBeTruthy());
    expect(sendOf(form).disabled).toBe(true);
    expect(within(form).getByRole("status").textContent).toBe(SEND_COPY.tooMany(ANNOTATION_LIMITS.annotations));
    await app.user.type(box(form), "Fix these.{Enter}");
    expect(sends(app.calls)).toEqual([]);
    await app.user.hover(chip(form, half * 2));
    await app.user.click(within(openCard(form)).getByRole("button", { name: SEND_COPY.remove(1) }));
    await app.user.click(within(openCard(form)).getByRole("button", { name: SEND_COPY.remove(2) }));
    expect(sendOf(form).disabled).toBe(false);
    expect(within(form).queryByRole("status")).toBeNull();
  });
});

describe("a Send that lands while the message is on its way", () => {
  it("numbers on past the message's, and stays beside it when the server refuses it", async () => {
    const gate: { open?: () => void } = {};
    const app = await annotatedBesideSession({
      sendError: "The agent is busy.",
      sendHold: new Promise<void>((done) => (gate.open = done)),
    });
    await app.user.click(sendButton(app.pane));
    const form = await draftForm();
    await app.user.click(sendOf(form));
    await app.browser.annotations(marked(1, 3));
    await app.user.click(sendButton(app.pane));
    gate.open?.();
    const back = await draftForm();
    expect(await within(back).findByRole("alert")).toHaveProperty("textContent", "The agent is busy.");
    await waitFor(() => expect(chip(back, 3)).toBeTruthy());
    await app.user.hover(chip(back, 3));
    expect(pictures(openCard(back))).toEqual([1, 2, 3].map(SEND_COPY.shot));
    expect(screen.getAllByRole("form", { name: SEND_COPY.draft })).toHaveLength(1);
  });
});
