/** STORY-101: a chat with changed lines to comment on, and what the user does with them, shared by its tests. */
import { screen, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { LINE_COMMENT_COPY as COPY, type LineComment } from "@featra/work-format/line-comments";
import { changed, listed, patchOf } from "../changes-fake.ts";
import type { renderApp } from "../harness.tsx";
import { chatOpen, diff, findPane, row, toggle } from "./changes-steps.tsx";

export type App = ReturnType<typeof renderApp>;
export const CHAT = "chat-1";

/** Lines as read: new 1, old 2, new 2, new 3. */
export const PATCH = `@@ -1,3 +1,3 @@ function save()
 one
-two
+2
 three
`;
/** The same change, two lines further down. */
export const MOVED = `@@ -1,3 +1,5 @@ function save()
+zero
+half
 one
-two
+2
 three
`;
/** Other code where line 2 was. */
export const REWRITTEN = `@@ -1,3 +1,3 @@ function save()
 one
-two
+TWO
 three
`;

/** What the agent does to a file: the folder's list and the file's lines say so, as the server's watch would. */
export function agentWrites(app: App, patch: string, mark: string, chat = CHAT) {
  app.chats.changes.patch("src/save.ts", patchOf(patch));
  app.chats.changes.push(chat, listed([changed("src/save.ts", { mark }), changed("b.ts")]));
}

/** The pane open on `src/save.ts`, whose lines are `PATCH`'s, in the chat that shows. */
export async function showLines(app: App, chat = CHAT) {
  app.chats.changes.patch("b.ts", patchOf(PATCH));
  agentWrites(app, PATCH, "first", chat);
  await app.user.click(toggle());
  await findPane();
  await app.user.click(row("save.ts"));
  return diff("src/save.ts");
}

export async function linesOpen(host: Parameters<typeof chatOpen>[0] = {}) {
  const app = await chatOpen(host);
  await showLines(app);
  return app;
}

/** A line's number, by its button's name: "line 2", "old line 2". */
export const number = (line: string) => screen.getByRole("button", { name: `Comment on ${line}` });
/** The comment being written on `where`. */
export const editor = (where: string) => screen.getByRole<HTMLTextAreaElement>("textbox", { name: COPY.on(where) });
export const noEditor = () => screen.queryByRole("textbox", { name: /^Comment on / }) === null;
export const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

/** Writes a comment on one line and adds it. */
export async function comment(user: UserEvent, line: string, text: string) {
  await user.click(number(line));
  await user.type(editor(line), text);
  await user.click(button(COPY.add));
}

/** The message box's chip of `n` comments, and its card's rows once it is open, as the user reads them. */
export const commentChip = (n: number) => screen.getByRole("button", { name: COPY.chip(n) });
export const noChip = () => screen.queryByRole("button", { name: /^Comments · / }) === null;
export async function commentRows(user: UserEvent, n: number) {
  await user.click(commentChip(n));
  const card = screen.getByRole("group", { name: COPY.comments });
  return within(card)
    .getAllByRole("listitem")
    .map((li) => ({
      where: li.querySelector(".annotation-kind")?.textContent,
      text: li.querySelector(".annotation-chip-comment")?.textContent,
      code: li.querySelector(".annotation-chip-code")?.textContent,
      said: li.querySelector(".annotation-chip-said")?.textContent ?? null,
    }));
}

/** What the last message to `chat` carried, as the server was given it. */
export const sentComments = (calls: readonly string[], chat = CHAT) => {
  const start = `chat.send.comments:${chat}:`;
  const call = calls.findLast((c) => c.startsWith(start));
  return call ? (JSON.parse(call.slice(start.length)) as LineComment[]) : null;
};
