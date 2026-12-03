/**
 * STORY-84 AC2, AC4: how attached files are laid out, read from the app's real stylesheets (jsdom does no layout). In
 * the composer the chips wrap in a row above the text and a long name is cut, never the chip's Remove; in the thread an
 * image is a fixed thumbnail that says it opens larger, and the larger one fits the window.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { declarations, readSheets, STYLES_DIR } from "./styles-lint.ts";

const all = readSheets().flatMap(declarations);

/** What the rule for exactly `selector` in `file` declares, by property. */
function rule(file: string, selector: string): Record<string, string> {
  const found = all.filter((d) => d.file === file && d.selector === selector);
  if (!found.length) throw new Error(`${file} has no rule for ${selector}`);
  return Object.fromEntries(found.map((d) => [d.prop, d.value]));
}

describe("AC2: attachment chips in the composer", () => {
  it("is loaded by the app", () => {
    expect(readFileSync(join(STYLES_DIR, "index.css"), "utf8")).toContain('@import "./attachments.css";');
  });

  it("lays the chips out in a row that wraps, as a plain list", () => {
    expect(rule("attachments.css", ".composer-files")).toMatchObject({
      display: "flex",
      "flex-wrap": "wrap",
      "list-style": "none",
    });
  });

  it("cuts a long name with an ellipsis inside a chip of bounded width, its icon kept", () => {
    expect(rule("attachments.css", ".file-chip")).toMatchObject({ display: "inline-flex", "max-width": "240px" });
    expect(rule("attachments.css", ".file-chip-name")).toMatchObject({
      "min-width": "0",
      overflow: "hidden",
      "text-overflow": "ellipsis",
      "white-space": "nowrap",
    });
    expect(rule("attachments.css", ".file-chip img")).toMatchObject({
      flex: "none",
      width: "24px",
      height: "24px",
      "object-fit": "cover",
    });
    expect(rule("attachments.css", ".file-chip svg.i")).toMatchObject({ flex: "none" });
  });
});

describe("AC4: attachments in the thread", () => {
  it("shows an image as a fixed thumbnail that says it opens larger", () => {
    expect(rule("attachments.css", ".sent-image")).toMatchObject({ cursor: "zoom-in" });
    expect(rule("attachments.css", ".sent-image img")).toMatchObject({
      width: "120px",
      height: "80px",
      "object-fit": "cover",
    });
  });

  it("lines the files up at the message's end, as the message is", () => {
    expect(rule("attachments.css", ".chat-user-files")).toMatchObject({
      display: "flex",
      "flex-wrap": "wrap",
      "justify-content": "flex-end",
    });
  });

  it("keeps the bubble of a message with files as wide as one without, the files lined up under it", () => {
    // The message's own max-width is a share of what holds it: the column for a plain message, so the box that holds
    // a message with files spans the column too, and sizes the bubble by nothing it holds.
    const bubble = rule("chat-reply.css", ".chat-msg.user");
    expect(bubble["max-width"]).toBe("85%");
    const box = rule("annotation-chip.css", ".chat-user");
    expect(box).toMatchObject({ display: "flex", "flex-direction": "column", "align-items": "flex-end" });
    expect(box["align-self"]).toBe("stretch");
    expect(box["max-width"]).toBeUndefined();
    expect(box.width).toBeUndefined();
    for (const [file, row] of [
      ["attachments.css", ".chat-user-files"],
      ["annotation-chip.css", ".chat-user-shots"],
    ] as const)
      expect(rule(file, row)["max-width"]).toBe(bubble["max-width"]);
  });

  it("fits the larger image to the window, whole", () => {
    expect(rule("dialog.css", ".image-full")).toMatchObject({
      "max-width": "100%",
      "max-height": "calc(100vh - 180px)",
      "object-fit": "contain",
    });
  });
});
