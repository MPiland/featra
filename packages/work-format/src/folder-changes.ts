/**
 * What a chat's folder changed, as the Changes pane shows it (STORY-26, ADR 0078): the list with its counts, and one
 * file's changed lines. The server reads it from git; the pane only draws it. Pure, with the pane's words beside it.
 */

export type FileStatus = "added" | "modified" | "deleted";

/** Why a file's lines can't be counted or shown: it isn't text, it is too large to read here, or it can't be read. */
export type Unshown = "binary" | "large" | "unread";

export interface ChangedFile {
  /** From the folder's root, with `/`. */
  path: string;
  status: FileStatus;
  /** Lines added and removed; null when git can't count them (`unshown` says why). */
  added: number | null;
  removed: number | null;
  unshown: Unshown | null;
  /** Differs whenever the file on disk may have changed, so an edit that keeps the counts is still seen. */
  mark: string;
}

/** What the changes are compared with. */
export type ChangesScope =
  /** A story's folder, since it left `branch`. */
  | { kind: "story"; branch: string }
  /** What a merged story brought into `branch`. */
  | { kind: "merged"; branch: string }
  /** The project folder, which other chats use too: what isn't committed. */
  | { kind: "project" };

export interface ChangesTotals {
  files: number;
  added: number;
  removed: number;
  /** Files past the list's limit that nobody counted the lines of; left out when there are none. */
  uncounted?: number;
}

/** Folders in this one that are repositories of their own, whose files aren't listed: how many, and the first few. */
export interface InnerRepos {
  count: number;
  paths: string[];
}

export type FolderChanges =
  | {
      state: "files";
      scope: ChangesScope;
      /** The commit the files are compared with, or the merges they came from. */
      base: string;
      files: ChangedFile[];
      /** Every changed file counts here, those past the list's limit too; a file git can't count adds no lines. */
      total: ChangesTotals;
      /** Left out when there are none. */
      inner?: InnerRepos;
    }
  /** A story whose folder isn't made yet. */
  | { state: "waiting" }
  | { state: "unreadable"; reason: string };

export type LineKind = "same" | "added" | "removed";

/**
 * One line of a file's changes. Its numbers, with the file's path, are its identity: a removed line has only its old
 * number, an added one only its new, and a line both have, both.
 */
export interface PatchLine {
  kind: LineKind;
  text: string;
  old: number | null;
  new: number | null;
  /** It is the last line and the file doesn't end in a new line. */
  noEnd?: true;
}

export interface PatchHunk {
  /** The part of the file it is in, as git names it ("function save()"); empty when it names none. */
  heading: string;
  lines: PatchLine[];
}

export type FilePatch =
  /** One set of hunks for each time a merged story was merged, oldest first; else one. */
  | { state: "lines"; rounds: PatchHunk[][] }
  | { state: Unshown }
  /** Nothing to show line by line: an empty file, or only its permissions changed. */
  | { state: "none" };

/** How much the pane takes: more is counted, or said to be too large, and never sent. */
export const FOLDER_CHANGES_LIMITS = {
  files: 2000,
  /** How many of the repositories inside the folder are named. */
  inner: 5,
  /** The largest new file whose lines are read, in bytes. */
  file: 2 * 1024 * 1024,
  /** The largest patch shown: its lines, and its characters. */
  patchLines: 5000,
  patchText: 500_000,
} as const;

/** How the folder is followed while the pane is open. */
export const FOLLOWING = {
  /** The wait after a read that found a change; it grows by as much for each that finds none, up to `most` times. */
  ms: 1000,
  most: 5,
  /** The wait is at least this many times what the read took, so reading takes at most a fifth of the time. */
  rest: 4,
} as const;

const files = (n: number) => (n === 1 ? "1 file" : `${n.toLocaleString("en-US")} files`);
const lines = (n: number) => (n === 1 ? "1 line" : `${n.toLocaleString("en-US")} lines`);
const STATUS: Record<FileStatus, string> = { added: "New", modified: "Changed", deleted: "Deleted" };
const LETTER: Record<FileStatus, string> = { added: "A", modified: "M", deleted: "D" };

export const FOLDER_CHANGES_COPY = {
  title: "Changes",
  close: "Close changes",
  resize: "Resize the changes",
  loading: "Reading the changes…",
  retrying: "Can't reach the changes. Trying again…",
  scope: (scope: ChangesScope): string => {
    if (scope.kind === "story") return `Since it left ${scope.branch}`;
    return scope.kind === "merged" ? `Merged into ${scope.branch}` : "Not committed";
  },
  /** Why a project chat's list may hold work that isn't this chat's. */
  shared: "Other chats may use this folder too, so some changes may not be from this chat.",
  files,
  added: (n: number) => `${lines(n)} added`,
  removed: (n: number) => `${lines(n)} removed`,
  status: (status: FileStatus) => STATUS[status],
  letter: (status: FileStatus) => LETTER[status],
  list: "Changed files",
  more: (n: number) => `${files(n)} more ${n === 1 ? "isn't" : "aren't"} listed.`,
  uncounted: (n: number) =>
    `The totals leave out the lines of ${n === 1 ? "1 new file" : `${n.toLocaleString("en-US")} new files`} among them.`,
  inner: ({ count, paths }: InnerRepos) =>
    `Not listed, as ${count === 1 ? "it is a repository of its own" : "they are repositories of their own"}: ${paths.join(", ")}${count > paths.length ? ` and ${(count - paths.length).toLocaleString("en-US")} more` : ""}.`,
  waiting: "This story's folder isn't made yet. Its changes show here once its agent starts.",
  empty: {
    story: "Nothing has changed since the story left its feature's branch.",
    merged: "The merge changed no files.",
    project: "Nothing to commit in the project folder.",
  } satisfies Record<ChangesScope["kind"], string>,
  unreadable: "Can't read the changes.",
  choose: "Choose a file to see its changes.",
  patch: (path: string) => `Changes in ${path}`,
  unshown: { binary: "Binary file", large: "Too large", unread: "Can't be read" } satisfies Record<Unshown, string>,
  binary: "This is a binary file, so there are no lines to show.",
  large: "This file's changes are too large to show here.",
  unread: "This file can't be read, so its changes can't be shown.",
  none: "This file has no changed lines.",
  endings: "Only the line endings changed.",
  gone: "This file has no changes now.",
  retry: "Try again",
  /** Where a part of a file starts. */
  line: (n: number) => `Line ${n.toLocaleString("en-US")}`,
  round: (n: number, of: number) => `Merge ${n} of ${of}`,
  noEnd: "No new line at the end of the file",
  side: { same: "", added: "Added", removed: "Removed" } satisfies Record<LineKind, string>,
} as const;

/** Why a folder's changes can't be read, where Featra knows it. */
export const FOLDER_CHANGES_MESSAGES = {
  noRepo: "The project folder isn't in a git repository, so there's nothing to compare.",
  noFolder: "The story has no folder yet.",
  folderGone: "The story's folder is gone.",
  offBranch: "No folder is on the story's branch now.",
  noStory: "The story's card can't be found.",
  noMerge: (branch: string) => `Can't find the story's merge in ${branch}.`,
  apart: (branch: string) => `The story and ${branch} have no commit in common.`,
} as const;
