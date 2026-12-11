/**
 * The copy of the project a hand-in reads its knowledge files from (STORY-97, ADR 0067): a card's own worktree on
 * disk, or, for a card with none, the commit of its branch the scan read. Each file is found by its own name whatever
 * its case (context.md stays context.md), the ADR folder too (Docs/ADR stays Docs/ADR).
 */
import {
  ADR_DIR,
  ADR_INDEX,
  adrTitle,
  isEntryFile,
  readKnowledgeTexts,
  type AdrFile,
  type EntryFile,
  type KnowledgeTexts,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { fileIn } from "./card-actions.ts";
import type { MergeGit } from "./merge-git.ts";

/** A copy's files: "/" separated paths from its top, "" for the top itself. */
export interface KnowledgeCopy {
  /** The names in a folder, none when it isn't there. */
  list: (dir: string) => Promise<string[]>;
  /** A file's text, null when it isn't there. */
  read: (path: string) => Promise<string | null>;
  /** Refuses writing `path`, when this copy can't take it: a commit's tree where it or a folder above it is a link. */
  guard?: (path: string) => Promise<void>;
}

/** What a hand-in reads of a copy. */
export interface KnowledgeRead {
  files: KnowledgeTexts;
  adrs: AdrFile[];
  /** The ADR index's text, null when there is none. */
  index: string | null;
  /**
   * Where a path the plan names (`docs/adr/…` or an entry file) is in this copy, and its text when read (null for a
   * file that isn't there).
   */
  place: (path: string) => { path: string; base: string | null };
}

/** `want` as `names` has it, whatever its case, else as it is. */
const named = (names: readonly string[], want: string) =>
  names.includes(want) ? want : (names.find((n) => n.toLowerCase() === want.toLowerCase()) ?? want);

/** Reads the knowledge files of `copy`: the entry files, the ADRs by their titles, and the ADR index. */
export async function readKnowledge(copy: KnowledgeCopy): Promise<KnowledgeRead> {
  const top = await copy.list("");
  const names = (file: EntryFile) => named(top, file);
  const files = await readKnowledgeTexts((f) => copy.read(names(f)));
  const [docs = "", adr = ""] = ADR_DIR.split("/");
  const docsName = named(top, docs);
  const dir = `${docsName}/${named(await copy.list(docsName), adr)}`;
  const listed = await copy.list(dir);
  const indexName = named(listed, ADR_INDEX);
  const adrs = await Promise.all(
    listed
      .filter((n) => /^\d{4}-.*\.md$/i.test(n))
      .map(async (name) => {
        const text = await copy.read(`${dir}/${name}`).catch(() => null);
        return { name, title: text === null ? null : adrTitle(text) };
      }),
  );
  const index = await copy.read(`${dir}/${indexName}`).catch(() => null);
  const place = (path: string) => {
    if (isEntryFile(path)) return { path: names(path), base: files[path] };
    const name = path.slice(ADR_DIR.length + 1);
    return name === ADR_INDEX ? { path: `${dir}/${indexName}`, base: index } : { path: `${dir}/${name}`, base: null };
  };
  return { files, adrs, index, place };
}

/** The worktree at `root`, through `read` (the disk the hand-in writes) and `list`. */
export function diskCopy(
  root: string,
  read: (file: string) => Promise<string | null>,
  list: (dir: string) => Promise<string[]>,
): KnowledgeCopy {
  return { list: (dir) => list(dir === "" ? root : fileIn(root, dir)), read: (path) => read(fileIn(root, path)) };
}

/** A git symbolic link's mode: a hand-in never writes one, nor reads through one in a commit. */
const LINK_MODE = "120000";

/**
 * The tree of `commit` in the repository at `top`. A knowledge file that is a link, or is in a folder that is one, is
 * refused with `outside`, as writing it would replace the link, and what it points to can't be read without a checkout.
 */
export function treeCopy(git: MergeGit, top: string, commit: string, outside: (name: string) => string): KnowledgeCopy {
  /** The tree's entries in `dir`, by name: mode and object. */
  async function entries(dir: string) {
    const r = await git.git(top, ["ls-tree", "-z", commit, "--", dir === "" ? "." : `${dir}/`]);
    if (r.code !== 0) return new Map<string, { mode: string; object: string }>();
    return new Map(
      r.stdout
        .split("\0")
        .filter(Boolean)
        .map((line) => {
          const [info = "", path = ""] = line.split("\t");
          const [mode = "", , object = ""] = info.split(" ");
          return [path.split("/").at(-1) ?? path, { mode, object }] as const;
        }),
    );
  }
  /** Refuses `path` with `outside`, naming the link, when it or a folder above it is a link in the tree. */
  async function guard(path: string) {
    const parts = path.split("/");
    for (let i = 0; i < parts.length; i++) {
      const entry = (await entries(parts.slice(0, i).join("/"))).get(parts[i] ?? "");
      if (!entry) return;
      if (entry.mode === LINK_MODE) throw new ApiError(outside(parts.slice(0, i + 1).join("/")));
    }
  }
  return {
    list: async (dir) => [...(await entries(dir)).keys()],
    guard,
    async read(path) {
      await guard(path);
      const slash = path.lastIndexOf("/");
      const entry = (await entries(slash < 0 ? "" : path.slice(0, slash))).get(path.slice(slash + 1));
      if (!entry) return null;
      return (await git.must(top, ["cat-file", "blob", entry.object])).stdout;
    },
  };
}
