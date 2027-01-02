/** STORY-26: files that try to hide what changed in them, patches that don't add up, and characters nobody sees. */
import { describe, expect, it } from "vitest";
import {
  changedEndings,
  gitPatch,
  newFileHunks,
  parsePatch,
  placeOf,
  shownCode,
  shownLine,
  type FilePatch,
} from "../src/index.ts";

/** What ends a line to JavaScript, or to a terminal, but not to git. */
const ENDS = ["\r", "\u2028", "\u2029", "\u0085", "\v", "\f"];
const changes = (p: FilePatch) =>
  p.state === "lines"
    ? p.rounds.flat().flatMap((h) => h.lines.map((l) => `${l.kind} ${l.old ?? "-"}:${l.new ?? "-"} ${l.text}`))
    : p.state;

describe("a line end that isn't one to git", () => {
  it.each(ENDS)("in the function git names keeps the hunk, with its numbers (%j)", (end) => {
    const patch = `@@ -1 +1 @@\n-a\n+b\n@@ -10,2 +10,2 @@ function x()${end}{\n same\n-old\n+new\n`;
    expect(changes(gitPatch([patch]))).toEqual([
      "removed 1:- a",
      "added -:1 b",
      "same 10:10 same",
      "removed 11:- old",
      "added -:11 new",
    ]);
    expect(changes(gitPatch([`@@ -4 +4 @@ x${end}`.concat("\n-old\n+new\n")]))).toEqual([
      "removed 4:- old",
      "added -:4 new",
    ]);
  });

  it.each(ENDS)("inside a line stays in it (%j)", (end) => {
    const text = `a${end}@@ -1 +1 @@${end}b`;
    expect(changes(gitPatch([`@@ -1 +1 @@\n-${text}\n+x\n`]))).toEqual([`removed 1:- ${text}`, "added -:1 x"]);
    expect(newFileHunks(`${text}\n`)[0]?.lines).toHaveLength(1);
  });

  it("in a binary file's name still says the file is binary", () => {
    expect(gitPatch(["diff --git a/x b/x\nBinary files a/x\u2028y and b/x\u2028y differ\n"])).toEqual({
      state: "binary",
    });
  });
});

describe("a patch that doesn't add up", () => {
  it.each([
    ["ends early", "@@ -1,2 +1,2 @@\n same\n-old\n"],
    ["has a line too many", "@@ -1 +1 @@\n-old\n+new\n+more\n"],
    ["has more of one side than it says", "@@ -1,2 +1 @@\n+one\n+two\n-x\n-y\n"],
    ["has a line that is none", "@@ -1,2 +1,2 @@\n same\n?odd\n-old\n+new\n"],
    ["has a header nobody can read", "@@ -1 +1 @@\n-a\n+b\n@@ -x +y @@\n-c\n+d\n"],
  ])("can't be read when it %s, and is never said to have no lines", (_why, patch) => {
    expect(gitPatch([patch])).toEqual({ state: "unread" });
    expect(() => parsePatch(patch)).toThrow(/line|header/);
  });

  it("is read with lines that look like git's own", () => {
    expect(changes(gitPatch(["@@ -1,2 +1,2 @@\n--- a/x\n-diff --git a/x b/x\n+++ b/x\n+@@ -9 +9 @@\n"]))).toEqual([
      "removed 1:- -- a/x",
      "removed 2:- diff --git a/x b/x",
      "added -:1 ++ b/x",
      "added -:2 @@ -9 +9 @@",
    ]);
  });

  it("is read where git leaves the space of an empty line out", () => {
    expect(changes(gitPatch(["@@ -1,3 +1,3 @@\n a\n\n-b\n+c\n"]))).toEqual([
      "same 1:1 a",
      "same 2:2 ",
      "removed 3:- b",
      "added -:3 c",
    ]);
  });
});

describe("placeOf, when the line itself changed too", () => {
  const before = Array.from({ length: 200 }, (_, i) => `L${i + 1}`);
  const edited = [...before.slice(0, 99), "edited", ...before.slice(100)];
  const added = Array.from({ length: 50 }, (_, i) => `new ${i}`);

  it("goes on with the lines around it, wherever they went", () => {
    expect(placeOf(before, 99, [...added, ...edited])).toBe(149);
    expect(placeOf(before, 99, [...edited.slice(0, 99), ...added, ...edited.slice(99)])).toBe(149);
    expect(placeOf(before, 99, edited)).toBe(99);
    // The end changed as well, so nothing but the lines near it says where it is.
    expect(placeOf(before, 99, [...added, ...edited, "end"])).toBe(149);
  });

  it("goes to what follows when the lines around it are gone too", () => {
    expect(placeOf(before, 99, [...added, ...before.slice(0, 80), ...before.slice(150)])).toBe(130);
    expect(placeOf(before, 199, [...added, ...before.slice(0, 180)])).toBe(229);
  });

  it("isn't led away by a line that is there many times", () => {
    const code = before.flatMap((l) => [l, "}"]);
    const at = code.indexOf("L100");
    const after = [...added, "}", ...code.map((l) => (l === "L100" ? "edited" : l)), "end"];
    expect(after[placeOf(code, at, after)]).toBe("edited");
  });
});

describe("characters nobody sees", () => {
  it("are named", () => {
    const hidden = ["\u200b", "\ufeff", "\u061c", "\u200e", "\u202e", "\u2066", "\u2060", "\u2028", "\u00ad", "\u0007"];
    for (const ch of hidden)
      expect(shownCode(`a${ch}b`)).toBe(`a[U+${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}]b`);
    expect(shownCode("a\rb")).toBe("a[U+000D]b");
    expect(shownCode("a\u{e0041}b")).toBe("a[U+E0041]b");
    expect(shownCode("a\u034fb\u{e0100}c\u{e01ef}d")).toBe("a[U+034F]b[U+E0100]c[U+E01EF]d");
    expect(shownCode("\u2764\ufe0f \u{e01f0}")).toBe("\u2764\ufe0f \u{e01f0}");
    expect(shownCode("\ta \u{1F469}\u200d\u{1F4BB} \u0645\u06cc\u200c\u062e")).toBe(
      "\ta \u{1F469}\u200d\u{1F4BB} \u0645\u06cc\u200c\u062e",
    );
  });

  it("leave a Windows line end alone, unless the file's changes mix line ends", () => {
    expect(shownLine("a\r", false)).toBe("a");
    expect(shownLine("a\r", true)).toBe("a[U+000D]");
    expect(shownLine("a\r\r", false)).toBe("a[U+000D]");
  });
});

const of = (patch: string) => changedEndings([parsePatch(patch)]);

describe("changedEndings", () => {
  it("tells a file whose line ends alone changed", () => {
    expect(of("@@ -1,2 +1,2 @@\n-a\n-b\n+a\r\n+b\r\n")).toEqual({ mixed: true, only: true });
    expect(of("@@ -1,2 +1,2 @@\n-a\r\n-b\n+a\n+b\r\n")).toEqual({ mixed: true, only: true });
  });
  it("tells it from one whose words changed too, or alone", () => {
    expect(of("@@ -1,2 +1,2 @@\n-a\n-b\n+a\r\n+B\r\n")).toEqual({ mixed: true, only: false });
    expect(of("@@ -1 +1 @@\n-a\r\n+b\r\n")).toEqual({ mixed: false, only: false });
    expect(of("@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+a\n")).toEqual({ mixed: false, only: false });
  });
});
