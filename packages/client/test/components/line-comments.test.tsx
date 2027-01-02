/**
 * STORY-101 (the user's side): choosing changed lines with the mouse or the keyboard, and writing, adding and
 * cancelling a comment on them. The real App over a fake host; the lines are read by the real parser.
 */
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { COMMENT_LIMITS, LINE_COMMENT_COPY as COPY } from "@featra/work-format/line-comments";
import { changed, listed, newFile } from "../changes-fake.ts";
import { diff, pane, row } from "./changes-steps.tsx";
import {
  button,
  CHAT,
  comment,
  commentChip,
  commentRows,
  editor,
  linesOpen,
  noChip,
  noEditor,
  number,
  type App,
} from "./line-comment-steps.tsx";

afterEach(cleanup);

let app: App;
beforeEach(async () => {
  app = await linesOpen();
});

const picked = () =>
  [...document.querySelectorAll<HTMLElement>('.diff-line[data-picked="true"]')].map(
    (l) => `${l.dataset.side} ${l.dataset.line}`,
  );

describe("AC1: commenting with the mouse", () => {
  it("comments on one line: it shows under the line, and in the message box with the file and line", async () => {
    await app.user.click(number("line 2"));
    expect(document.activeElement).toBe(editor("line 2"));
    expect(picked()).toEqual(["new 2"]);
    await app.user.type(editor("line 2"), "Why a number?");
    await app.user.click(button(COPY.add));

    expect(noEditor()).toBe(true);
    expect(document.activeElement).toBe(number("line 2"));
    expect(screen.getByText(COPY.added)).toBeTruthy();
    const under = number("line 2").closest(".diff-line")?.nextElementSibling;
    expect(under?.textContent).toContain("Why a number?");
    expect(await commentRows(app.user, 1)).toEqual([
      { where: "save.ts 2", text: "Why a number?", code: "2", said: null },
    ]);
  });

  it("takes the lines dragged over, either way, and names old and new ones", async () => {
    await app.user.pointer([
      { keys: "[MouseLeft>]", target: number("line 2") },
      { target: number("old line 2") },
      { keys: "[/MouseLeft]" },
    ]);
    expect(editor("old line 2, new line 2")).toBeTruthy();
    expect(picked()).toEqual(["old 2", "new 2"]);
  });

  it("takes more lines with Shift, and keeps what is written", async () => {
    await app.user.click(number("line 1"));
    await app.user.type(editor("line 1"), "All of it");
    await app.user.keyboard("{Shift>}");
    await app.user.click(number("line 3"));
    await app.user.keyboard("{/Shift}");
    expect(editor("old line 2, new lines 1–3").value).toBe("All of it");
    expect(noChip()).toBe(true);
  });
});

const stops = () => within(screen.getByRole("region", { name: /save\.ts/ })).getAllByRole("button");

describe("AC1: commenting with the keyboard", () => {
  it("has one stop for the numbers: arrows, Home and End move, Enter and Space comment on the line", async () => {
    expect(stops().map((b) => b.tabIndex)).toEqual([0, -1, -1, -1]);
    number("line 1").focus();
    await app.user.keyboard("{ArrowDown}{ArrowDown}");
    expect(document.activeElement).toBe(number("line 2"));
    expect(stops().map((b) => b.tabIndex)).toEqual([-1, -1, 0, -1]);
    await app.user.keyboard("{End}{ArrowDown}");
    expect(document.activeElement).toBe(number("line 3"));
    await app.user.keyboard("{Home}{Enter}");
    expect(document.activeElement).toBe(editor("line 1"));
    await app.user.keyboard("{Escape}");
    expect(document.activeElement).toBe(number("line 1"));
    await app.user.keyboard("{ArrowDown} ");
    expect(document.activeElement).toBe(editor("old line 2"));
  });

  it("takes a range with Shift and the arrows, lets it go with Escape, and adds with Ctrl+Enter", async () => {
    number("line 1").focus();
    await app.user.keyboard("{Shift>}{ArrowDown}{ArrowDown}{/Shift}");
    expect(picked()).toEqual(["new 1", "old 2", "new 2"]);
    expect(number("line 2").getAttribute("aria-pressed")).toBe("true");
    await app.user.keyboard("{Escape}");
    expect(picked()).toEqual([]);
    expect(pane()).not.toBeNull();
    await app.user.keyboard("{Shift>}{ArrowDown}{/Shift}{Enter}");
    expect(document.activeElement).toBe(editor("lines 2–3"));
    await app.user.keyboard("Both{Control>}{Enter}{/Control}");
    expect(document.activeElement).toBe(number("line 3"));
    expect((await commentRows(app.user, 1))[0]).toMatchObject({ where: "save.ts 2–3", code: "2\nthree" });
  });
});

describe("cancelling, and text that isn't finished", () => {
  it("closes an empty one at once, and can't add it", async () => {
    await app.user.click(number("line 2"));
    expect(button(COPY.add).disabled).toBe(true);
    await app.user.type(editor("line 2"), "  {Control>}{Enter}{/Control}");
    expect(noChip()).toBe(true);
    await app.user.click(button(COPY.cancel));
    expect(noEditor()).toBe(true);
    expect(pane()).not.toBeNull();
  });

  it("asks before text goes: Keep writing has focus and goes back to it, Discard lets it go", async () => {
    await app.user.click(number("line 2"));
    await app.user.type(editor("line 2"), "Half a");
    await app.user.keyboard("{Escape}");
    expect(screen.getByRole("alert").textContent).toBe(COPY.ask("src/save.ts, line 2"));
    expect(document.activeElement).toBe(button(COPY.keep));
    await app.user.keyboard("{Escape}");
    expect(document.activeElement).toBe(editor("line 2"));
    expect(editor("line 2").value).toBe("Half a");
    await app.user.click(button(COPY.cancel));
    await app.user.click(button(COPY.discard));
    expect(noEditor()).toBe(true);
    expect(document.activeElement).toBe(number("line 2"));
  });

  it("asks before another line takes its place, in another file too, and shows it again when kept", async () => {
    await app.user.click(number("line 2"));
    await app.user.type(editor("line 2"), "Half a");
    await app.user.click(row("b.ts"));
    await diff("b.ts");
    expect(noEditor()).toBe(true);
    await app.user.click(number("line 3"));
    expect(screen.getByRole("alert").textContent).toBe(COPY.ask("src/save.ts, line 2"));
    await app.user.click(button(COPY.keep));
    await diff("src/save.ts");
    expect(editor("line 2").value).toBe("Half a");
    expect(document.activeElement).toBe(editor("line 2"));

    await app.user.click(row("b.ts"));
    await diff("b.ts");
    await app.user.click(number("line 3"));
    await app.user.click(button(COPY.discard));
    expect(editor("line 3").value).toBe("");
    expect(document.activeElement).toBe(editor("line 3"));
  });
});

describe("AC2: comments collect, and change until they are sent", () => {
  it("edits and deletes them at their lines and in the message box, each with somewhere for focus to go", async () => {
    await comment(app.user, "line 1", "First");
    await comment(app.user, "line 2", "Second");
    expect(app.calls.some((c) => c.startsWith("chat.send"))).toBe(false);
    const lines = within(await diff("src/save.ts"));

    await app.user.click(lines.getByRole("button", { name: COPY.edit(2) }));
    await app.user.type(lines.getByRole("textbox", { name: COPY.field(2) }), ", better");
    await app.user.keyboard("{Escape}");
    expect(document.activeElement).toBe(lines.getByRole("button", { name: COPY.edit(2) }));
    expect(pane()).not.toBeNull();
    expect((await commentRows(app.user, 2)).map((r) => r.text)).toEqual(["First", "Second, better"]);

    const box = within(screen.getByRole("group", { name: COPY.comments }));
    await app.user.click(box.getByRole("button", { name: COPY.remove(1) }));
    expect((await commentRows(app.user, 1)).map((r) => r.text)).toEqual(["Second, better"]);
    expect(lines.queryByText("First")).toBeNull();

    await app.user.click(lines.getByRole("button", { name: COPY.remove(1) }));
    expect(noChip()).toBe(true);
    expect(document.activeElement).toBe(number("line 2"));
  });

  it("removes them all from the message box", async () => {
    await comment(app.user, "line 1", "First");
    await comment(app.user, "line 2", "Second");
    await app.user.click(button(COPY.clear));
    expect(noChip()).toBe(true);
    expect(screen.queryByText("Second")).toBeNull();
  });
});

describe("limits, said when they are reached", () => {
  it("takes no more lines than a comment holds", async () => {
    const many = COMMENT_LIMITS.lines + 1;
    app.chats.changes.patch("long.ts", newFile(`${Array.from({ length: many }, (_, i) => `row ${i}`).join("\n")}\n`));
    app.chats.changes.push(CHAT, listed([changed("long.ts", { status: "added" })]));
    await app.user.click(row("long.ts"));
    await diff("long.ts");
    number("line 1").focus();
    await app.user.keyboard("{Shift>}{End}{Enter}{/Shift}");
    expect(screen.getByText(COPY.tooLong)).toBeTruthy();
    expect(noEditor()).toBe(true);
    await app.user.keyboard("{Shift>}{ArrowUp}{/Shift}{Enter}");
    expect(editor(`lines 1–${COMMENT_LIMITS.lines}`)).toBeTruthy();
  });

  it("takes no more comments than a message does", async () => {
    const first = number("line 1");
    for (let i = 0; i < COMMENT_LIMITS.comments; i++) {
      fireEvent.click(first);
      // The editor, which has focus: finding it by its role each time is slow.
      fireEvent.change(document.activeElement!, { target: { value: `Note ${i}` } });
      fireEvent.keyDown(document.activeElement!, { key: "Enter", ctrlKey: true });
    }
    expect(commentChip(COMMENT_LIMITS.comments)).toBeTruthy();
    await app.user.click(number("line 2"));
    expect(screen.getByText(COPY.full)).toBeTruthy();
    expect(noEditor()).toBe(true);
  });
});
