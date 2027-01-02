/** STORY-26: reading git's words on changed files, a line's identity, and where a view stays when a file changes. */
import { describe, expect, it } from "vitest";
import {
  FOLDER_CHANGES_LIMITS,
  gitPatch,
  filePatch,
  lineCount,
  lineSide,
  looksBinary,
  newFileHunks,
  parsePatch,
  parseRawNumstat,
  placeOf,
  shownCode,
} from "../src/index.ts";

const OID = "5742e7de39ec79de69c788eb31d658db94a5219e";
const ZERO = "0".repeat(40);
const raw = (letter: string, path: string, from = "100644", to = "100644") =>
  `:${from} ${to} ${OID} ${ZERO} ${letter}\0${path}\0`;
const stat = (added: number | "-", removed: number | "-", path: string) => `${added}\t${removed}\t${path}\0`;

describe("parseRawNumstat", () => {
  it("lists each file once with its status and lines", () => {
    const out =
      raw("M", "a b.txt") +
      raw("A", "new.ts") +
      raw("D", "old.ts") +
      raw("M", "logo.png") +
      stat(4, 2, "a b.txt") +
      stat(3, 0, "new.ts") +
      stat(0, 9, "old.ts") +
      stat("-", "-", "logo.png");
    expect(parseRawNumstat(out)).toEqual([
      { path: "a b.txt", status: "modified", added: 4, removed: 2 },
      { path: "new.ts", status: "added", added: 3, removed: 0 },
      { path: "old.ts", status: "deleted", added: 0, removed: 9 },
      { path: "logo.png", status: "modified", added: null, removed: null },
    ]);
  });

  it("leaves out a file that was only touched, and keeps one whose permissions changed", () => {
    expect(parseRawNumstat(raw("M", "same.txt") + raw("M", "run.sh", "100644", "100755"))).toEqual([
      { path: "run.sh", status: "modified", added: 0, removed: 0 },
    ]);
  });

  it("keeps a new empty file, and a file in conflict once", () => {
    const out =
      raw("A", "empty") + raw("U", "both.txt") + raw("M", "both.txt") + stat(0, 0, "empty") + stat(4, 0, "both.txt");
    expect(parseRawNumstat(out)).toEqual([
      { path: "empty", status: "added", added: 0, removed: 0 },
      { path: "both.txt", status: "modified", added: 4, removed: 0 },
    ]);
  });

  it("takes any character a path may have", () => {
    const path = 'döcs/\t:100644 100644 odd\n"name".md';
    expect(parseRawNumstat(raw("M", path) + stat(1, 1, path)).map((e) => e.path)).toEqual([path]);
  });
});

const PATCH = `diff --git a/a.ts b/a.ts
index 5742e7d..4a2bbf4 100644
--- a/a.ts
+++ b/a.ts
@@ -3,3 +3,4 @@ function save() {
 keep
-old
+++ new
+more
 end
@@ -20 +21 @@
-last
\\ No newline at end of file
+last
`;

describe("parsePatch", () => {
  it("numbers each line on its own side", () => {
    const [first, second] = parsePatch(PATCH);
    expect(first).toEqual({
      heading: "function save() {",
      lines: [
        { kind: "same", text: "keep", old: 3, new: 3 },
        { kind: "removed", text: "old", old: 4, new: null },
        { kind: "added", text: "++ new", old: null, new: 4 },
        { kind: "added", text: "more", old: null, new: 5 },
        { kind: "same", text: "end", old: 5, new: 6 },
      ],
    });
    expect(second?.lines).toEqual([
      { kind: "removed", text: "last", old: 20, new: null, noEnd: true },
      { kind: "added", text: "last", old: null, new: 21 },
    ]);
  });

  it("knows a line by its side and number", () => {
    expect(parsePatch(PATCH).flatMap((h) => h.lines.map(lineSide))).toEqual([
      { side: "new", line: 3 },
      { side: "old", line: 4 },
      { side: "new", line: 4 },
      { side: "new", line: 5 },
      { side: "new", line: 6 },
      { side: "old", line: 20 },
      { side: "new", line: 21 },
    ]);
  });

  it("keeps an empty line of the file, and drops the names of a second patch", () => {
    const type = `@@ -1 +0,0 @@\n-link\ndiff --git a/x b/x\nnew file mode 100644\n--- /dev/null\n+++ b/x\n@@ -0,0 +1,2 @@\n+one\n+\n`;
    expect(parsePatch(type).map((h) => h.lines.map((l) => l.text))).toEqual([["link"], ["one", ""]]);
  });
});

describe("a new file's lines", () => {
  it("are all added, with a missing last new line said", () => {
    expect(newFileHunks("a\nb")).toEqual([
      {
        heading: "",
        lines: [
          { kind: "added", text: "a", old: null, new: 1 },
          { kind: "added", text: "b", old: null, new: 2, noEnd: true },
        ],
      },
    ]);
    expect(newFileHunks("")).toEqual([]);
    expect(newFileHunks("a\n")[0]?.lines).toEqual([{ kind: "added", text: "a", old: null, new: 1 }]);
  });

  it("are counted as git counts them", () => {
    expect(["", "a", "a\n", "a\nb", "\n\n"].map(lineCount)).toEqual([0, 1, 1, 2, 2]);
  });

  it("aren't read in a file with a NUL near its start", () => {
    expect(looksBinary(new Uint8Array([80, 0, 1]))).toBe(true);
    expect(looksBinary(new TextEncoder().encode("plain"))).toBe(false);
  });
});

const rows = (n: number) => newFileHunks("x\n".repeat(n));

describe("filePatch", () => {
  it("says a binary file, one with no lines and one too large instead of lines", () => {
    expect(gitPatch(["diff --git a/x b/x\nindex 1..2\nBinary files a/x and b/x differ\n"])).toEqual({
      state: "binary",
    });
    expect(gitPatch(["diff --git a/x b/x\nold mode 100644\nnew mode 100755\n"])).toEqual({ state: "none" });
    expect(filePatch([rows(FOLDER_CHANGES_LIMITS.patchLines)]).state).toBe("lines");
    expect(filePatch([rows(FOLDER_CHANGES_LIMITS.patchLines + 1)])).toEqual({ state: "large" });
    expect(filePatch([newFileHunks("x".repeat(FOLDER_CHANGES_LIMITS.patchText + 1))])).toEqual({ state: "large" });
  });

  it("keeps the merges apart, and drops one that didn't touch the file", () => {
    const patch = gitPatch([PATCH, "", PATCH]);
    expect(patch.state === "lines" && patch.rounds.length).toBe(2);
  });

  it("reads a text line that only looks like git's binary note as text", () => {
    expect(gitPatch(["@@ -0,0 +1 @@\n+Binary files a and b differ\n"]).state).toBe("lines");
  });
});

describe("placeOf", () => {
  const before = ["a", "b", "c", "d", "e"];
  it("stays put when the change is below", () => {
    expect(placeOf(before, 2, ["a", "b", "c", "X", "d", "e"])).toBe(2);
  });
  it("moves with the lines when the change is above", () => {
    expect(placeOf(before, 2, ["X", "Y", "a", "b", "c", "d", "e"])).toBe(4);
    expect(placeOf(before, 2, ["b", "c", "d", "e"])).toBe(1);
  });
  it("finds the line when both sides of it changed", () => {
    expect(placeOf(before, 2, ["X", "a", "b", "c", "Y", "e"])).toBe(3);
  });
  it("takes the nearest place when the line is gone", () => {
    expect(placeOf(before, 2, ["a", "b", "X", "d", "Y"])).toBe(2);
    expect(placeOf(before, 4, ["X"])).toBe(0);
    expect(placeOf(before, 2, [])).toBe(0);
    expect(placeOf([], 0, before)).toBe(0);
  });
  it("takes the nearest of several lines with the same text", () => {
    expect(placeOf(["}", "a", "}", "b", "}"], 2, ["X", "}", "a", "}", "Y", "}"])).toBe(3);
  });
});

it("names a character that would reorder a line", () => {
  expect(shownCode("a\u202eb\u2066c")).toBe("a[U+202E]b[U+2066]c");
  expect(shownCode("שלום\ttab")).toBe("שלום\ttab");
});
