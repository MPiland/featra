/**
 * Reads every copy of every card (ADR 0016): main, each feature branch and each worktree. A location checked out in
 * a working tree is read from disk, so edits show at once; one that isn't is read from git. Git's part can be kept
 * for the next scan. Deciding which copy counts is work-format's job (`branchStateOf`, `resolveCopies`).
 */
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  branchStateOf,
  CANCELLED,
  CARDS_DIR,
  CONFIG_FILE,
  configOverrides,
  copyKey,
  DEFAULT_CONFIG,
  errorMessage,
  FEATRA_DIR,
  featureIdOfBranch,
  idFromFileName,
  isRecord,
  parseCard,
  parseConfig,
  type BranchState,
  type CardCopy,
  type OwnerLocation,
  type ProjectConfig,
} from "@featra/work-format";
import type { CardIndex } from "./card-index.ts";
import type { FeatureReverts } from "./feature-reverted.ts";
import { isMissing } from "./folder-missing.ts";
import { besideRemovals, type KeptCards } from "./kept-cards.ts";
import type { BranchInfo, RepoGit, RepoPaths, WorktreeInfo } from "./repo-git.ts";
import { samePath } from "./same-path.ts";

export interface Collected {
  paths: RepoPaths;
  config: ProjectConfig;
  copies: CardCopy[];
  /**
   * Which branch and worktree each card has. It goes by the cards that `lacking` names too, as a story may have only its
   * card to say which worktree is its own: that owner then has no copy, and no older one is taken for it (BUG-157).
   */
  state: BranchState;
  /** The working-tree folder of each checked-out location, by `copyKey(location, "")`. */
  roots: Map<string, string>;
  /**
   * The commit each location's cards were read from, by `locationKey`: a checkout's HEAD, or a branch's tip. A write by
   * plumbing expects its branch still there (STORY-13 review), so a scan gone stale can't overwrite what it didn't see.
   */
  heads: Map<string, string | null>;
  /** What HEAD has for each working-tree copy, by `copyKey(location, path)`; null when HEAD has no such file. */
  headTexts: Map<string, string | null>;
  problems: string[];
  /** The cards, by `copyKey`, that each checked-out location's HEAD has and its folder doesn't. */
  lacking: string[];
  /**
   * The worktrees, by `locationKey`, whose folder has none of the cards its HEAD has (BUG-157). Git deletes a removed
   * worktree's files first and forgets it last, so it is on its way out, or its folder is `missing`: its owner didn't
   * delete them all. One card missing among others was deleted.
   */
  lost: Map<string, { folder: string; missing: boolean }>;
  /** `copies` with the cards of `lost` as those HEADs have them, which are only shown. */
  shown: CardCopy[];
  /** What git said, for the next rescan to reuse. */
  git: GitState;
}

export const locationKey = (loc: OwnerLocation) => copyKey(loc, "");

const normalized = (text: string) => text.replace(/\r\n/g, "\n");
const missing = (err: unknown) => isRecord(err) && (err.code === "ENOENT" || err.code === "ENOTDIR");

const isDir = (path: string) =>
  stat(path).then(
    (s) => s.isDirectory(),
    () => false,
  );

function parsed(location: OwnerLocation, path: string, text: string, workingTree: boolean, edited: boolean): CardCopy {
  try {
    return { location, path, text, card: parseCard(text, path), error: null, workingTree, edited };
  } catch (err) {
    return { location, path, text, card: null, error: errorMessage(err), workingTree, edited };
  }
}

/**
 * The project's config over `defaults` (the keys its file leaves out), and whether its file names a base branch (else
 * the repository's default is used).
 */
async function readConfig(
  top: string,
  problems: string[],
  defaults: ProjectConfig,
): Promise<{ config: ProjectConfig; baseSet: boolean }> {
  try {
    const text = await readFile(join(top, ...CONFIG_FILE.split("/")), "utf8");
    return { config: parseConfig(text, defaults), baseSet: configOverrides(text).baseBranch !== undefined };
  } catch (err) {
    if (!missing(err)) problems.push(`Can't read ${CONFIG_FILE}: ${errorMessage(err)}`);
    return { config: defaults, baseSet: false };
  }
}

export interface CollectDeps {
  git: RepoGit;
  index: (paths: RepoPaths) => CardIndex;
  /** What a key the project's config leaves out is: Featra's own defaults unless the scanner says otherwise. */
  defaults?: ProjectConfig;
  /** Told the repository's paths once known, before git is asked anything else (BUG-44). */
  onPaths?: (paths: RepoPaths) => void | Promise<void>;
  /** Tells whether the base reverted a feature (BUG-124); without it, none counts as reverted. */
  reverts?: Pick<FeatureReverts, "here"> | undefined;
}

/** One location to read: from disk with what its HEAD has, or the card files of a commit. */
type Source = { location: OwnerLocation; rev: string | null } & (
  | { tree: WorktreeInfo; inHead: Map<string, string> }
  | { files: { path: string; text: string }[] }
);

/**
 * What git told one scan. A rescan for a card edit alone reuses it and runs no git (ADR 0016); a change to refs,
 * HEAD or the worktrees, or another base branch in the config, reads it again.
 */
export interface GitState {
  paths: RepoPaths;
  baseBranch: string;
  /** Whether the base branch was found from the repository (no `baseBranch` in the config), not named by the user. */
  detected: boolean;
  trees: WorktreeInfo[];
  branches: BranchInfo[];
  sources: Source[];
}

async function readGit(paths: RepoPaths, baseBranch: string, { git, index, reverts }: CollectDeps): Promise<GitState> {
  const { top } = paths;
  const idx = index(paths);
  const [trees, branches] = await Promise.all([git.worktrees(top), git.branches(top, baseBranch)]);
  // Each location: from disk with its HEAD's cards, or from a branch's cards in git.
  const plan: { location: OwnerLocation; tree?: WorktreeInfo; rev: string | null }[] = [];
  const treeOf = (branch: string) => trees.find((t) => t.branch === branch);
  const base = treeOf(baseBranch);
  const baseTip = branches.find((b) => b.name === baseBranch);
  if (base) plan.push({ location: { kind: "main" }, tree: base, rev: base.head });
  else if (baseTip) plan.push({ location: { kind: "main" }, rev: baseTip.head });
  for (const b of branches) {
    if (!featureIdOfBranch(b.name)) continue;
    const tree = treeOf(b.name);
    plan.push({ location: { kind: "feature", branch: b.name }, tree, rev: tree ? tree.head : b.head });
  }
  for (const t of trees) {
    if (!t.branch || t.branch === baseBranch || featureIdOfBranch(t.branch)) continue;
    plan.push({ location: { kind: "worktree", branch: t.branch, path: t.path }, tree: t, rev: t.head });
  }

  const revs = [...new Set(plan.flatMap((p) => (p.rev ? [p.rev] : [])))];
  const committed = await git.committedCards(top, revs, (shas, load) => idx.blobs(shas, load));
  // A feature the base has, and doesn't have as Done: one it reverted is its branch's again, with the Accept (BUG-124).
  const onBase = (baseTip && committed.get(baseTip.head)) || [];
  const merged = reverts && baseTip ? branches.filter((b) => b.inBase && !treeOf(b.name)) : [];
  const askBase = async (b: BranchInfo) => {
    const id = featureIdOfBranch(b.name);
    const file = onBase.find((f) => idFromFileName(f.path.slice(CARDS_DIR.length + 1)) === id);
    const card = file && parsed({ kind: "main" }, file.path, file.text, false, false).card;
    if (!id || !baseTip || !card || card.status === "done" || card.status === CANCELLED) return;
    const at = { common: paths.common, top, id, branch: b.name, tip: b.head, path: file.path };
    if (await reverts?.here(at, baseTip.head)) b.inBase = false;
  };
  await Promise.all(merged.map(askBase));
  const sources = plan.map(({ location, tree, rev }): Source => {
    const files = (rev && committed.get(rev)) || [];
    return tree
      ? { location, rev, tree, inHead: new Map(files.map((f) => [f.path, f.text])) }
      : { location, rev, files };
  });
  return { paths, baseBranch, detected: false, trees, branches, sources };
}

/** The branches that the copies of each card name, by card ID. */
export function cardBranchesOf(copies: readonly CardCopy[]): Map<string, string[]> {
  const branches = new Map<string, string[]>();
  for (const { card } of copies) {
    if (card?.branch) branches.set(card.id, [...(branches.get(card.id) ?? []), card.branch]);
  }
  return branches;
}

/**
 * Every copy in the repository `dir` is in, or null when `dir` isn't a Featra project in git. With `reuse`, git's
 * part comes from that earlier scan, so only the files are read again.
 */
export const collect = (dir: string, deps: CollectDeps, reuse?: GitState): Promise<Collected | null> =>
  besideRemovals((kept) => collectBeside(kept, dir, deps, reuse));

async function collectBeside(
  kept: KeptCards,
  dir: string,
  deps: CollectDeps,
  reuse?: GitState,
): Promise<Collected | null> {
  const paths = reuse?.paths ?? (await deps.git.paths(dir));
  if (!paths || !(await isDir(join(paths.top, FEATRA_DIR)))) return null;
  await deps.onPaths?.(paths);
  const problems: string[] = [];
  const configRead = await readConfig(paths.top, problems, deps.defaults ?? DEFAULT_CONFIG);
  // The config's `baseBranch` wins; without one, the repository's default (origin/HEAD, main, master), found once and
  // kept for rescans that reuse git's part (ADR 0016).
  const found = configRead.baseSet
    ? configRead.config.baseBranch
    : ((reuse?.detected ? reuse.baseBranch : await deps.git.defaultBranch(paths.top)) ?? configRead.config.baseBranch);
  const config =
    found === configRead.config.baseBranch ? configRead.config : { ...configRead.config, baseBranch: found };
  const fresh = reuse?.baseBranch === config.baseBranch ? reuse : await readGit(paths, config.baseBranch, deps);
  const git = fresh.detected === !configRead.baseSet ? fresh : { ...fresh, detected: !configRead.baseSet };

  const roots = new Map<string, string>();
  const headTexts = new Map<string, string | null>();
  const lacking: string[] = [];
  const lost: Collected["lost"] = new Map();
  const absentCopies: CardCopy[] = [];
  const lostCopies: CardCopy[] = [];

  const fromDisk = async (location: OwnerLocation, tree: WorktreeInfo, inHead: Map<string, string>) => {
    roots.set(locationKey(location), tree.path);
    const fromTree = (path: string, text: string) => {
      const committed = inHead.get(path);
      headTexts.set(copyKey(location, path), committed ?? null);
      const edited = committed === undefined || normalized(committed) !== normalized(text);
      return parsed(location, path, text, true, edited);
    };
    const out: CardCopy[] = [];
    let names: string[] = [];
    try {
      names = (await readdir(join(tree.path, ...CARDS_DIR.split("/")))).filter((n) => n.endsWith(".md"));
    } catch (err) {
      if (!missing(err)) problems.push(`Can't read the cards in ${tree.path}: ${errorMessage(err)}`);
    }
    for (const name of names.toSorted()) {
      const path = `${CARDS_DIR}/${name}`;
      let text: string;
      try {
        text = await readFile(join(tree.path, ...path.split("/")), "utf8");
      } catch (err) {
        // A file there that can't be read (a writer has it open on Windows) is a copy that can't be shown, never one
        // the owner deleted (BUG-24).
        if (!missing(err)) {
          out.push({
            location,
            path,
            text: "",
            card: null,
            error: errorMessage(err),
            workingTree: true,
            edited: false,
          });
        }
        continue;
      }
      out.push(fromTree(path, text));
    }
    // Featra is removing this worktree: what went since is read as it was (BUG-112).
    for (const [name, text] of kept(tree.path)) {
      const path = `${CARDS_DIR}/${name}`;
      if (!out.some((c) => c.path === path)) out.push(fromTree(path, text));
    }
    const absent = [...inHead].filter(([path]) => !out.some((c) => c.path === path));
    lacking.push(...absent.map(([path]) => copyKey(location, path)));
    // The project's own folder is open here, so it isn't on its way out.
    const all = absent.length > 0 && absent.length === inHead.size && !samePath(tree.path, paths.top);
    const missingFolder = all && isMissing(tree.path);
    if (all) lost.set(locationKey(location), { folder: tree.path, missing: missingFolder });
    for (const [path, text] of absent) {
      const copy = parsed(location, path, text, false, false);
      if (out.some((c) => c.card && c.card.id === copy.card?.id)) continue;
      absentCopies.push(copy);
      if (all) lostCopies.push({ ...copy, lost: missingFolder ? "folder" : "files" });
    }
    return out;
  };

  const read = await Promise.all(
    git.sources.map((s) =>
      "files" in s
        ? Promise.resolve(s.files.map((f) => parsed(s.location, f.path, f.text, false, false)))
        : fromDisk(s.location, s.tree, s.inHead),
    ),
  );
  const copies = read.flat();
  const heads = new Map(git.sources.map((s) => [locationKey(s.location), s.rev]));

  const state = branchStateOf({
    baseBranch: config.baseBranch,
    worktrees: git.trees.map((t) => ({ path: t.path, branch: t.branch })),
    branches: git.branches,
    cardBranches: cardBranchesOf([...copies, ...absentCopies]),
  });
  const shown = [...copies, ...lostCopies];
  return { paths, config, copies, state, roots, heads, headTexts, problems, lacking, lost, shown, git };
}
