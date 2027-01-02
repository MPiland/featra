/**
 * STORY-26: what the Changes pane says when it can't show everything, or when a change can't be seen. The real App over
 * a fake host, the lines read by the real parser.
 */
import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FOLDER_CHANGES_COPY as COPY, type FolderChanges } from "@featra/work-format/folder-changes";
import { changed, listed, patchOf } from "../changes-fake.ts";
import { chatOpen, diff, files, findPane, row, shownLines, toggle } from "./changes-steps.tsx";

afterEach(cleanup);

async function open(changes: FolderChanges) {
  const app = await chatOpen();
  app.chats.changes.push("chat-1", changes);
  await app.user.click(toggle());
  return { ...app, pane: await findPane() };
}
type Files = Extract<FolderChanges, { state: "files" }>;
const withTotal = (over: Partial<Files["total"]>, rest: Partial<Files> = {}): FolderChanges => {
  const c = listed([changed("a.txt")]) as Files;
  return { ...c, ...rest, total: { ...c.total, ...over } };
};

describe("AC4: changes that are hard to see", () => {
  it("says a file can't be read, in the list and in its place, and never that it has no changed lines", async () => {
    const app = await open(
      listed([changed("locked.txt", { unshown: "unread", added: null, removed: null }), changed("b.txt")]),
    );
    expect(row("locked.txt").textContent).toContain(COPY.unshown.unread);
    expect(row("locked.txt").textContent).not.toContain("+0");
    await app.user.click(row("locked.txt"));
    expect(screen.getByText(COPY.unread)).toBeTruthy();
    // One that could be counted, but whose lines can't be told.
    app.chats.changes.patch("b.txt", { state: "unread" });
    await app.user.click(row("b.txt"));
    expect(await screen.findByText(COPY.unread)).toBeTruthy();
    expect(screen.queryByText(COPY.none)).toBeNull();
  });

  it("says when only the line endings changed, and shows which are Windows'", async () => {
    const app = await open(listed([changed("a.txt"), changed("b.txt")]));
    app.chats.changes.patch("a.txt", patchOf("@@ -1,2 +1,2 @@\n-one\n-two\n+one\r\n+two\r\n"));
    app.chats.changes.patch("b.txt", patchOf("@@ -1,2 +1,2 @@\n one\r\n-two\r\n+2\r\n"));
    await app.user.click(row("a.txt"));
    expect(shownLines(await diff("a.txt"))).toEqual([
      "old 1 removed one",
      "old 2 removed two",
      "new 1 added one[U+000D]",
      "new 2 added two[U+000D]",
    ]);
    expect(screen.getByText(COPY.endings)).toBeTruthy();
    // A file that has them throughout reads as any other.
    await app.user.click(row("b.txt"));
    expect(shownLines(await diff("b.txt"))).toEqual(["new 1 same one", "old 2 removed two", "new 2 added 2"]);
    expect(screen.queryByText(COPY.endings)).toBeNull();
  });

  it("names characters that can't be seen, in lines and in names", async () => {
    const app = await open(listed([changed("a\u200b.txt")]));
    app.chats.changes.patch("a\u200b.txt", patchOf("@@ -1 +1 @@\n-ab\n+a\u200bb\ufeff\u061c\rc\n"));
    expect(files()[0]).toContain("a[U+200B].txt");
    await app.user.click(row("a"));
    const region = await diff("a[U+200B].txt");
    expect(shownLines(region)[1]).toBe("new 1 added a[U+200B]b[U+FEFF][U+061C][U+000D]c");
  });
});

describe("AC2: what the list leaves out", () => {
  it("says which files past the limit the totals don't count", async () => {
    const { pane } = await open(withTotal({ files: 11, uncounted: 4 }));
    expect(pane.textContent).toContain(COPY.more(10));
    expect(pane.textContent).toContain(COPY.uncounted(4));
  });

  it("names repositories inside the folder, also when nothing else changed", async () => {
    const inner = { count: 7, paths: ["app/\u202Eone", "two"] };
    const app = await open(withTotal({}, { inner }));
    const said = COPY.inner({ count: 7, paths: ["app/[U+202E]one", "two"] });
    expect(app.pane.textContent).toContain(said);
    app.chats.changes.push("chat-1", { ...(listed([]) as Files), inner });
    expect(app.pane.textContent).toContain(said);
    expect(app.pane.textContent).toContain(COPY.empty.story);
  });
});
