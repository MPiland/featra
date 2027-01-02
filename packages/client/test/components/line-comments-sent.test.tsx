/**
 * STORY-101 (the user's side): comments on changed lines go with the user's message, wait while the agent works, stay
 * with their code as the agent changes it, and last while the user is elsewhere. The real App over a fake host.
 */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LINE_COMMENT_COPY as COPY } from "@featra/work-format/line-comments";
import { changed, listed } from "../changes-fake.ts";
import { CHAT_COPY } from "../../src/chats.ts";
import { findChat, PROJECT } from "../harness.tsx";
import { diff, pane, row, toggle } from "./changes-steps.tsx";
import {
  agentWrites,
  button,
  CHAT,
  comment,
  commentRows,
  editor,
  linesOpen,
  MOVED,
  noChip,
  noEditor,
  number,
  PATCH,
  REWRITTEN,
  sentComments,
  type App,
} from "./line-comment-steps.tsx";

afterEach(cleanup);

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: CHAT_COPY.composer });
const LINE_2 = { kind: "added", text: "2", old: null, new: 2 };

describe("AC3: one message takes them all", () => {
  it("sends the user's text with each comment's file, lines, code and words, and the thread shows them", async () => {
    const app = await linesOpen();
    await comment(app.user, "line 2", "Why a number?");
    await comment(app.user, "old line 2", "Keep this one.");
    await app.user.type(box(), "Two things.");
    await app.user.click(button(CHAT_COPY.send));

    await waitFor(() => expect(noChip()).toBe(false));
    expect(app.calls.filter((c) => c.startsWith("chat.send:"))).toHaveLength(1);
    expect(sentComments(app.calls)).toEqual([
      { path: "src/save.ts", lines: [LINE_2], comment: "Why a number?" },
      {
        path: "src/save.ts",
        lines: [{ kind: "removed", text: "two", old: 2, new: null }],
        comment: "Keep this one.",
      },
    ]);
    // The message in the thread has them, to read only; the message box and the lines have none left.
    const log = within(screen.getByRole("log", { name: "Chat" }));
    expect(log.getByText("Two things.")).toBeTruthy();
    await app.user.click(log.getByRole("button", { name: COPY.chip(2) }));
    const card = within(log.getByRole("group", { name: COPY.comments }));
    expect(card.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "1save.ts 22Why a number?",
      "2save.ts old 2twoKeep this one.",
    ]);
    expect(card.queryByRole("button")).toBeNull();
    expect(screen.getAllByRole("button", { name: /^Comments · / })).toHaveLength(1);
    expect(within(await diff("src/save.ts")).queryByText("Why a number?")).toBeNull();
  });

  it("sends comments with no text of the user's own", async () => {
    const app = await linesOpen();
    expect(button(CHAT_COPY.send).disabled).toBe(true);
    await comment(app.user, "line 2", "Why?");
    await app.user.click(button(CHAT_COPY.send));
    await waitFor(() => expect(sentComments(app.calls)).toHaveLength(1));
  });

  it("gives the text and the comments back, with the reason, when the message is refused", async () => {
    const app = await linesOpen({ sendError: "The agent is gone." });
    await comment(app.user, "line 2", "Why?");
    await app.user.type(box(), "One thing.");
    await app.user.click(button(CHAT_COPY.send));
    expect(await screen.findByText("The agent is gone.")).toBeTruthy();
    expect(box().value).toBe("One thing.");
    expect(await commentRows(app.user, 1)).toMatchObject([{ where: "save.ts 2", text: "Why?" }]);
  });

  it("leaves an unfinished comment where it is when the message goes", async () => {
    const app = await linesOpen();
    await comment(app.user, "line 1", "Done one");
    await app.user.click(number("line 2"));
    await app.user.type(editor("line 2"), "Half a");
    await app.user.click(button(CHAT_COPY.send));
    await waitFor(() => expect(sentComments(app.calls)).toHaveLength(1));
    expect(editor("line 2").value).toBe("Half a");
  });
});

describe("AC4: while the agent is busy", () => {
  it("takes comments, which wait in the message box until the turn ends and the user sends", async () => {
    const app = await linesOpen();
    app.chats.emit(CHAT, { type: "user", text: "Go." }, { type: "text", block: "m1:0", delta: "Working." });
    await comment(app.user, "line 2", "Why?");
    expect(screen.queryByRole("button", { name: CHAT_COPY.send })).toBeNull();
    app.chats.emit(CHAT, { type: "turn-end", outcome: "done" });
    expect(sentComments(app.calls)).toBeNull();
    await app.user.click(await screen.findByRole("button", { name: CHAT_COPY.send }));
    await waitFor(() => expect(sentComments(app.calls)).toHaveLength(1));
  });
});

async function commented(): Promise<App> {
  const app = await linesOpen();
  await comment(app.user, "line 2", "Why?");
  return app;
}

describe("AC5: when the lines change", () => {
  it("follows lines that only moved, and gives their numbers of now", async () => {
    const app = await commented();
    agentWrites(app, MOVED, "second");
    await waitFor(async () => expect((await commentRows(app.user, 1))[0]?.where).toBe("save.ts 4"));
    expect((await commentRows(app.user, 1))[0]).toMatchObject({ code: "2", said: null });
    expect(number("line 4").closest(".diff-line")?.nextElementSibling?.textContent).toContain("Why?");
  });

  it("stays with its code and says so when other code is there, and is sent that way", async () => {
    const app = await commented();
    agentWrites(app, REWRITTEN, "second");
    await waitFor(async () => expect((await commentRows(app.user, 1))[0]?.said).toBe(COPY.now.changed));
    expect((await commentRows(app.user, 1))[0]).toMatchObject({ where: "save.ts 2", code: "2", text: "Why?" });
    // In the pane it is above the lines, with the code it was made on, and can still be edited and deleted there.
    const away = document.querySelector<HTMLElement>(".diff-away")!;
    expect(within(away).getByText(COPY.now.changed)).toBeTruthy();
    expect(within(away).getByText("2")).toBeTruthy();
    expect(within(away).getByRole("button", { name: COPY.remove(1) })).toBeTruthy();
    await app.user.click(button(CHAT_COPY.send));
    await waitFor(() =>
      expect(sentComments(app.calls)).toEqual([
        { path: "src/save.ts", lines: [LINE_2], comment: "Why?", now: "changed" },
      ]),
    );
  });

  it("finds its lines again when the agent puts them back", async () => {
    const app = await commented();
    agentWrites(app, REWRITTEN, "second");
    await waitFor(async () => expect((await commentRows(app.user, 1))[0]?.said).toBe(COPY.now.changed));
    agentWrites(app, PATCH, "third");
    await waitFor(async () => expect((await commentRows(app.user, 1))[0]?.said).toBeNull());
  });

  it("says so when the file has no changes any more, or has another name, with the pane closed too", async () => {
    const app = await commented();
    await app.user.click(toggle());
    expect(pane()).toBeNull();
    app.chats.changes.push(CHAT, listed([changed("src/store.ts", { status: "added" })]));
    await waitFor(async () => expect((await commentRows(app.user, 1))[0]?.said).toBe(COPY.now.away));
    expect((await commentRows(app.user, 1))[0]).toMatchObject({ where: "save.ts 2", code: "2" });
  });

  it("says nothing new of a file whose lines can't be shown, or that the list leaves out", async () => {
    const app = await commented();
    app.chats.changes.push(CHAT, listed([changed("src/save.ts", { unshown: "large", mark: "second" })]));
    const cut = listed([changed("b.ts")]);
    app.chats.changes.patch("src/save.ts", { state: "large" });
    app.chats.changes.push(CHAT, { ...cut, ...(cut.state === "files" && { total: { ...cut.total, files: 9 } }) });
    await waitFor(() => expect(app.calls.filter((c) => c.endsWith("src/save.ts")).length).toBeGreaterThan(1));
    expect((await commentRows(app.user, 1))[0]?.said).toBeNull();
  });

  it("keeps an unfinished comment with its code too", async () => {
    const app = await linesOpen();
    await app.user.click(number("line 2"));
    await app.user.type(editor("line 2"), "Half a");
    agentWrites(app, MOVED, "second");
    expect((await screen.findByRole<HTMLTextAreaElement>("textbox", { name: COPY.on("line 4") })).value).toBe("Half a");
    agentWrites(app, MOVED.replace("+2", "+TWO"), "third");
    expect(await screen.findByText(COPY.now.changed)).toBeTruthy();
    await app.user.click(button(COPY.add));
    expect((await commentRows(app.user, 1))[0]).toMatchObject({ code: "2", text: "Half a", said: COPY.now.changed });
  });
});

const unfinished = async (app: App) => {
  await comment(app.user, "line 1", "Done one");
  await app.user.click(number("line 2"));
  await app.user.type(editor("line 2"), "Half a");
};

const stillThere = async (app: App) => {
  expect((await commentRows(app.user, 1))[0]?.text).toBe("Done one");
  if (!pane()) await app.user.click(toggle());
  // It opens on the unfinished comment's file.
  await diff("src/save.ts");
  expect(editor("line 2").value).toBe("Half a");
};

describe("nothing is lost while the user is elsewhere", () => {
  it("keeps both with the pane closed and opened", async () => {
    const app = await linesOpen();
    await unfinished(app);
    await app.user.click(toggle());
    expect(pane()).toBeNull();
    await stillThere(app);
  });

  it("keeps them with their chat: another has none of its own", async () => {
    const app = await linesOpen();
    await unfinished(app);
    await app.chats.bridge.start(PROJECT.dir, "developer");
    app.chats.retitle("chat-2", "Other", "draft");
    await app.user.click(await screen.findByRole("button", { name: /^Other/ }));
    await findChat("Developer");
    expect(noChip()).toBe(true);
    expect(noEditor()).toBe(true);
    await app.user.click(screen.getByRole("button", { name: /^Dev Lead/ }));
    await findChat("Dev Lead");
    await stillThere(app);
  });

  it("keeps them while another project is open", async () => {
    const website = { dir: "/home/me/website", name: "website" };
    const app = await linesOpen({ projects: [PROJECT, website] });
    await unfinished(app);
    const go = async (name: string) => {
      await app.user.click(screen.getByRole("button", { name: /^Switch project: / }));
      await app.user.click(screen.getByRole("menuitemradio", { name }));
    };
    await go("website");
    await waitFor(() => expect(screen.queryByRole("region", { name: "Dev Lead" })).toBeNull());
    await go("manager");
    await app.user.click(await screen.findByRole("button", { name: /^Dev Lead/ }));
    await findChat("Dev Lead");
    await stillThere(app);
  });

  it("shows a comment on a file left since when its row is chosen again", async () => {
    const app = await linesOpen();
    await comment(app.user, "line 1", "Done one");
    await app.user.click(row("b.ts"));
    const other = await diff("b.ts");
    expect(within(other).queryByText("Done one")).toBeNull();
    await app.user.click(row("save.ts"));
    expect(within(await diff("src/save.ts")).getByText("Done one")).toBeTruthy();
  });
});
