import { describe, expect, it } from "vitest";
import { normalizeFilePatch, normalizeFolderChanges } from "../src/folder-changes-read.ts";
import { FOLDER_CHANGES_COPY, type FilePatch, type FolderChanges } from "../src/folder-changes.ts";
import { shownCode } from "../src/hidden-characters.ts";

/** What arrives after the socket. */
const sent = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe("normalizeFolderChanges", () => {
  it("keeps what the server sends", () => {
    const changes: FolderChanges = {
      state: "files",
      scope: { kind: "story", branch: "feature/1" },
      base: "abc",
      files: [
        { path: "a.ts", status: "modified", added: 2, removed: 1, unshown: null, mark: "1:2" },
        { path: "b.png", status: "added", added: null, removed: null, unshown: "binary", mark: "3" },
      ],
      total: { files: 9, added: 2, removed: 1 },
    };
    expect(normalizeFolderChanges(sent(changes))).toEqual(changes);
    expect(normalizeFolderChanges({ state: "waiting" })).toEqual({ state: "waiting" });
    expect(normalizeFolderChanges({ state: "unreadable", reason: "busy" })).toEqual({
      state: "unreadable",
      reason: "busy",
    });
  });

  it("reads anything else as unreadable, and drops a file that isn't one", () => {
    for (const raw of [null, "x", [], {}, { state: "other" }])
      expect(normalizeFolderChanges(raw)).toEqual({ state: "unreadable", reason: "" });
    const files = [{ path: "" }, 3, { path: "a", status: "odd" }, { path: "b", status: "added", added: -1 }];
    expect(normalizeFolderChanges({ state: "files", files })).toEqual({
      state: "files",
      scope: { kind: "project" },
      base: "",
      files: [{ path: "b", status: "added", added: null, removed: null, unshown: null, mark: "" }],
      total: { files: 1, added: 0, removed: 0 },
    });
  });
});

describe("normalizeFilePatch", () => {
  it("keeps what the server sends", () => {
    const patch: FilePatch = {
      state: "lines",
      rounds: [[{ heading: "save()", lines: [{ kind: "added", text: "x", old: null, new: 1, noEnd: true }] }]],
    };
    expect(normalizeFilePatch(sent(patch))).toEqual(patch);
    for (const state of ["binary", "large", "none"]) expect(normalizeFilePatch({ state })).toEqual({ state });
  });

  it("refuses anything else, and drops a line that isn't one", () => {
    for (const raw of [null, {}, { state: "odd" }]) expect(normalizeFilePatch(raw)).toBeNull();
    expect(normalizeFilePatch({ state: "lines", rounds: [[{ lines: [{ kind: "odd" }, 1] }, 2], 3] })).toEqual({
      state: "lines",
      rounds: [[{ heading: "", lines: [] }], []],
    });
  });
});

describe("what the list leaves out", () => {
  it("keeps the new files nobody counted, a file that can't be read and the repositories inside", () => {
    const changes: FolderChanges = {
      state: "files",
      scope: { kind: "project" },
      base: "abc",
      files: [{ path: "a.ts", status: "added", added: null, removed: null, unshown: "unread", mark: "" }],
      total: { files: 3000, added: 2, removed: 1, uncounted: 12 },
      inner: { count: 9, paths: ["app/one", "app/two"] },
    };
    expect(normalizeFolderChanges(sent(changes))).toEqual(changes);
    expect(normalizeFilePatch({ state: "unread" })).toEqual({ state: "unread" });
  });

  it("drops what isn't one", () => {
    for (const inner of [3, {}, { count: 2, paths: [] }, { count: 2, paths: [1, ""] }])
      expect(normalizeFolderChanges({ state: "files", inner, total: { uncounted: -1 } })).toEqual({
        state: "files",
        scope: { kind: "project" },
        base: "",
        files: [],
        total: { files: 0, added: 0, removed: 0 },
      });
  });

  it("says it in words", () => {
    const { inner, uncounted } = FOLDER_CHANGES_COPY;
    expect(inner({ count: 1, paths: ["app"] })).toBe("Not listed, as it is a repository of its own: app.");
    expect(inner({ count: 1200, paths: ["a", "b"] })).toBe(
      "Not listed, as they are repositories of their own: a, b and 1,198 more.",
    );
    expect(uncounted(1)).toBe("The totals leave out the lines of 1 new file among them.");
    expect(uncounted(3000)).toBe("The totals leave out the lines of 3,000 new files among them.");
  });
});

it("names a character that would reorder a line instead of obeying it", () => {
  expect(shownCode("a\u202Eb\u2066c")).toBe("a[U+202E]b[U+2066]c");
  expect(shownCode("plain é 漢")).toBe("plain é 漢");
});
