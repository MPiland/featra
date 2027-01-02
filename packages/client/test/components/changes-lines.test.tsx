/**
 * STORY-26: a changed file's lines in the Changes pane, and how they follow the agent. The real App over a fake host,
 * the lines read by the real parser.
 */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FOLDER_CHANGES_COPY as COPY } from "@featra/work-format/folder-changes";
import { changed, listed, newFile, patchOf } from "../changes-fake.ts";
import { chatOpen, diff, files, findPane, row, shownLines, toggle } from "./changes-steps.tsx";

afterEach(cleanup);

const PATCH = `@@ -1,3 +1,3 @@ function save()
 one
-two
+2
 three
`;

describe("AC4: a file's changes, line by line", () => {
  let app: Awaited<ReturnType<typeof chatOpen>>;
  beforeEach(async () => {
    app = await chatOpen();
    app.chats.changes.push(
      "chat-1",
      listed([
        changed("a.ts"),
        changed("b.png", { unshown: "binary", added: null, removed: null }),
        changed("c.txt", { unshown: "large", added: null, removed: null }),
        changed("d.txt"),
      ]),
    );
    app.chats.changes.patch("a.ts", patchOf(PATCH));
    await app.user.click(toggle());
    await findPane();
  });

  it("shows each line with its number and side, and lets the keyboard scroll them", async () => {
    expect(screen.getByText(COPY.choose)).toBeTruthy();
    await app.user.click(row("a.ts"));
    const region = await diff("a.ts");
    expect(shownLines(region)).toEqual(["new 1 same one", "old 2 removed two", "new 2 added 2", "new 3 same three"]);
    expect(within(region).getByText("Line 1 · function save()")).toBeTruthy();
    expect(within(region).getByText("Added:")).toBeTruthy();
    expect(within(region).getByText("Removed:")).toBeTruthy();
    expect(region.tabIndex).toBe(0);
    expect(screen.queryByText(COPY.choose)).toBeNull();
  });

  it("says a binary or very large file instead, one with no lines too", async () => {
    await app.user.click(row("b.png"));
    expect(screen.getByText(COPY.binary)).toBeTruthy();
    await app.user.click(row("c.txt"));
    expect(screen.getByText(COPY.large)).toBeTruthy();
    expect(app.calls.filter((c) => c.startsWith("changes.file"))).toEqual([]);
    await app.user.click(row("d.txt"));
    expect(await screen.findByText(COPY.none)).toBeTruthy();
    // A file the list can count, whose lines are still too many.
    app.chats.changes.patch("a.ts", { state: "large" });
    await app.user.click(row("a.ts"));
    expect(await screen.findByText(COPY.large)).toBeTruthy();
  });

  it("shows a file's text as text, with a character that would reorder it named", async () => {
    app.chats.changes.patch("d.txt", newFile('<img src=x onerror="alert(1)">\nif (a\u202E) {'));
    await app.user.click(row("d.txt"));
    const region = await diff("d.txt");
    expect(region.querySelector("img")).toBeNull();
    expect(shownLines(region)).toEqual(['new 1 added <img src=x onerror="alert(1)">', "new 2 added if (a[U+202E]) {"]);
    expect(within(region).getByText(COPY.noEnd)).toBeTruthy();
  });

  it("says why a file can't be read, and tries again", async () => {
    app.chats.changes.patch("a.ts", "The file is busy.");
    await app.user.click(row("a.ts"));
    expect((await screen.findByRole("alert")).textContent).toContain("Can't read the changes. The file is busy.");
    app.chats.changes.patch("a.ts", patchOf(PATCH));
    await app.user.click(screen.getByRole("button", { name: COPY.retry }));
    await diff("a.ts");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("AC6: shows each time a story was merged", async () => {
    app.chats.changes.patch("a.ts", patchOf(PATCH, "@@ -9 +9 @@\n-x\n+y\n"));
    await app.user.click(row("a.ts"));
    const region = await diff("a.ts");
    expect(within(region).getByText("Merge 1 of 2")).toBeTruthy();
    expect(within(region).getByText("Merge 2 of 2")).toBeTruthy();
    expect(shownLines(region)).toHaveLength(6);
  });
});

const text = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `line ${i + from}`);

describe("AC5: following the agent", () => {
  /** jsdom has no layout: each line is 20 px high, one under the other. */
  const LINE = 20;
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(LINE);
    vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
      return [...document.querySelectorAll(".diff-line")].indexOf(this) * LINE;
    });
  });
  afterEach(() => vi.restoreAllMocks());

  const topLine = (region: HTMLElement) => shownLines(region)[Math.floor(region.scrollTop / LINE)];

  it("updates the list and the chosen file's lines, and keeps the file and the line at the top", async () => {
    const app = await chatOpen();
    const push = (mark: string, more: string[] = []) =>
      app.chats.changes.push("chat-1", listed([changed("a.txt", { mark }), ...more.map((p) => changed(p))]));
    push("1");
    app.chats.changes.patch("a.txt", newFile(text(50).join("\n")));
    await app.user.click(toggle());
    await findPane();
    await app.user.click(row("a.txt"));
    const region = await diff("a.txt");
    region.scrollTop = 30 * LINE + 5;
    region.dispatchEvent(new Event("scroll"));
    expect(topLine(region)).toBe("new 31 added line 30");

    // The agent adds five lines above, and another file.
    app.chats.changes.patch("a.txt", newFile([...text(5, 900), ...text(50)].join("\n")));
    push("2", ["b.txt"]);
    await waitFor(() => expect(shownLines(region)).toHaveLength(55));
    expect(files()).toHaveLength(2);
    expect(row("a.txt").getAttribute("aria-current")).toBe("true");
    expect(topLine(region)).toBe("new 36 added line 30");
    expect(region.scrollTop % LINE).toBe(5);

    // Another file changes: this one isn't read again.
    const asked = app.calls.filter((c) => c === "changes.file:chat-1:a.txt").length;
    push("2", ["b.txt", "c.txt"]);
    expect(app.calls.filter((c) => c === "changes.file:chat-1:a.txt")).toHaveLength(asked);
  });

  it("shows the lines of a file that changes faster than it is read, and never goes back to older ones", async () => {
    const app = await chatOpen();
    app.chats.changes.push("chat-1", listed([changed("a.txt", { mark: "1" })]));
    app.chats.changes.patch("a.txt", newFile("one"));
    await app.user.click(toggle());
    await findPane();
    const first = app.chats.changes.hold();
    await app.user.click(row("a.txt"));
    const second = app.chats.changes.hold();
    app.chats.changes.patch("a.txt", newFile("two"));
    app.chats.changes.push("chat-1", listed([changed("a.txt", { mark: "2" })]));
    await first();
    expect(shownLines(await diff("a.txt"))).toEqual(["new 1 added one"]);
    const third = app.chats.changes.hold();
    app.chats.changes.patch("a.txt", newFile("three"));
    app.chats.changes.push("chat-1", listed([changed("a.txt", { mark: "3" })]));
    await third();
    expect(shownLines(await diff("a.txt"))).toEqual(["new 1 added three"]);
    await second();
    expect(shownLines(await diff("a.txt"))).toEqual(["new 1 added three"]);
  });

  it("shows new lines at the top while the reader is at the top", async () => {
    const app = await chatOpen();
    app.chats.changes.push("chat-1", listed([changed("a.txt", { mark: "1" })]));
    app.chats.changes.patch("a.txt", newFile(text(9).join("\n")));
    await app.user.click(toggle());
    await findPane();
    await app.user.click(row("a.txt"));
    const region = await diff("a.txt");
    app.chats.changes.patch("a.txt", newFile(["first", ...text(9)].join("\n")));
    app.chats.changes.push("chat-1", listed([changed("a.txt", { mark: "2" })]));
    await waitFor(() => expect(shownLines(region)).toHaveLength(10));
    expect(region.scrollTop).toBe(0);
  });

  it("keeps a chosen file that has no changes now, and shows it again when it has", async () => {
    const app = await chatOpen();
    app.chats.changes.push("chat-1", listed([changed("a.txt"), changed("b.txt")]));
    app.chats.changes.patch("a.txt", newFile("x"));
    await app.user.click(toggle());
    await findPane();
    await app.user.click(row("a.txt"));
    await diff("a.txt");
    app.chats.changes.push("chat-1", listed([changed("b.txt")]));
    expect(screen.getByText(COPY.gone)).toBeTruthy();
    expect(screen.queryByRole("region", { name: COPY.patch("a.txt") })).toBeNull();
    app.chats.changes.push("chat-1", listed([changed("a.txt", { mark: "9" }), changed("b.txt")]));
    await diff("a.txt");
    expect(screen.queryByText(COPY.gone)).toBeNull();
  });
});
