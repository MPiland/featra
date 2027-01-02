/**
 * STORY-101 AC6 (the user's side): a chat that can't take messages offers no comments and says why; a story's session,
 * which has no message box of its own, takes them in a draft. The real App over a fake host.
 */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { abandonedStory, mergedStory, SESSION_ENDED, type Card } from "@featra/work-format";
import { CHAT_MESSAGES } from "@featra/work-format/chat-events";
import { LINE_COMMENT_COPY as COPY } from "@featra/work-format/line-comments";
import { CHAT_COPY } from "../../src/chats.ts";
import { findChat, PROJECT } from "../harness.tsx";
import { STORY, rowOf } from "./browser-steps.tsx";
import {
  button,
  CHAT,
  comment,
  commentRows,
  editor,
  linesOpen,
  noChip,
  number,
  sentComments,
  showLines,
} from "./line-comment-steps.tsx";
import { box, draftForm, SESSION, started } from "./send-steps.tsx";

afterEach(cleanup);

const AT = "2026-11-12T11:00:00Z";
const noNumbers = () => screen.queryByRole("button", { name: /^Comment on / }) === null;

/** STORY-5's session, open with its changed lines. */
async function session() {
  const app = await started();
  await app.user.click(within(rowOf()).getByRole("button", { name: `Open the session of ${STORY}` }));
  await findChat("Developer");
  await showLines(app, SESSION);
  return app;
}
type Session = Awaited<ReturnType<typeof session>>;
const becomes = (app: Session, next: (card: Card) => Card) =>
  app.pushCard(PROJECT.dir, next(app.cardsIn(PROJECT.dir).find((c) => c.id === STORY)!));
const merged = (card: Card) => mergedStory(card, "feature/2-delegation", "user", AT);

describe("a story's session", () => {
  it("takes comments in a draft, sent to that session", async () => {
    const app = await session();
    expect(screen.queryByRole("form", { name: "Draft" })).toBeNull();
    await comment(app.user, "line 2", "Why?");
    const form = await draftForm();
    await app.user.type(box(form), "One thing.");
    await app.user.click(within(form).getByRole("button", { name: CHAT_COPY.send }));
    await waitFor(() => expect(sentComments(app.calls, SESSION)).toMatchObject([{ comment: "Why?" }]));
    expect(app.calls).toContain(`chat.send:${SESSION}:One thing.`);
  });

  it.each([
    ["merged", merged, SESSION_ENDED.merged(STORY)],
    ["cancelled", (c: Card) => abandonedStory(c, "user", AT), SESSION_ENDED.cancelled(STORY)],
  ])("offers none once the story is %s, and says why", async (_how, next, why) => {
    const app = await session();
    expect(screen.getByText(COPY.hint)).toBeTruthy();
    becomes(app, next);
    expect(await screen.findByText(COPY.cant(why))).toBeTruthy();
    expect(noNumbers()).toBe(true);
    expect(screen.queryByText(COPY.hint)).toBeNull();
  });

  it("keeps what was written when the story merges meanwhile: it can be read, copied and let go, not added", async () => {
    const app = await session();
    await comment(app.user, "line 1", "Done one");
    await app.user.click(number("line 2"));
    await app.user.type(editor("line 2"), "Half a");
    becomes(app, merged);
    await screen.findByText(COPY.cant(SESSION_ENDED.merged(STORY)));
    expect((await commentRows(app.user, 1))[0]?.text).toBe("Done one");
    expect(editor("line 2").value).toBe("Half a");
    expect(button(COPY.add).disabled).toBe(true);
    await app.user.type(editor("line 2"), "{Control>}{Enter}{/Control}");
    expect(screen.queryByRole("button", { name: COPY.chip(2) })).toBeNull();
    await app.user.click(button(COPY.clear));
    expect(noChip()).toBe(true);
  });
});

describe("other chats that take no message", () => {
  it("offers none once the chat's history is gone", async () => {
    const app = await linesOpen();
    app.chats.emit(CHAT, { type: "problem", problem: { type: "gone" } });
    expect(await screen.findByText(COPY.cant(CHAT_MESSAGES.gone))).toBeTruthy();
    expect(noNumbers()).toBe(true);
  });

  it("offers none for a subagent", async () => {
    const app = await linesOpen();
    const sub = app.chats.addSubagent(CHAT, "Review the diff", true);
    await app.user.click(await screen.findByRole("button", { name: /Review the diff/ }));
    await waitFor(() => expect(screen.getByRole("note").textContent).toBe(CHAT_COPY.watchingSubagent));
    await showLines(app, sub);
    expect(screen.getByText(COPY.cant(CHAT_MESSAGES.subagent))).toBeTruthy();
    expect(noNumbers()).toBe(true);
  });
});
