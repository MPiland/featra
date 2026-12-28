/**
 * A finished feature's PR to the base branch (STORY-14, STORY-70, ADR 0037), through the same `gh` and git steps a story's PR
 * takes (github-prs.ts): the feature branch is pushed, never forced, and its open PR into the base is adopted or one is
 * opened. The PR is recorded on the feature's card by `system`. Why a try failed shows on the card, and Create PR
 * tries again. A PR merged into another branch than the base is replaced by another one, only on that click (BUG-113).
 */
import {
  GITHUB_COPY,
  prContent,
  serializeCard,
  setPr,
  toIso,
  uatMerges,
  type CardPr,
  type PrStatus,
} from "@featra/work-format";
import { readGithubRemote } from "./github-detect.ts";
import {
  createPr,
  openPrFor,
  pushStory,
  readPrAt,
  thrownNote,
  PR_NOTES,
  type FoundPr,
  type GithubPrDeps,
} from "./github-prs.ts";
import type { CardLane } from "./card-lane.ts";
import { landingOf, type Landing } from "./feature-landing.ts";
import { commitFeature, lookAt, writeFeature, type FeatureLook } from "./feature-look.ts";
import { runGit } from "./git-run.ts";
import type { MergeGit } from "./merge-git.ts";
import type { Scan } from "./work-scan.ts";

export interface FeaturePrDeps extends GithubPrDeps {
  scan: (dir: string) => Promise<Scan | null>;
  git: MergeGit;
  lane: CardLane;
  now: () => Date;
}

/** What the card pane needs of a feature to show its PR. */
export interface PrShown {
  /** Accepted, or every story and bug under it Done or Cancelled (STORY-70): Create PR applies. */
  finished: boolean;
  pr: string | null;
  usable: boolean;
}

const keyOf = (dir: string, id: string) => `${dir}\0${id}`;

export const prMessage = (id: string) => `${id}: PR opened`;

export function createFeaturePrs(deps: FeaturePrDeps) {
  const { scan: scanDir, git, lane, now } = deps;
  /** Each feature's PR as last read, and the branch it was merged into in place of the base (BUG-113). */
  const read = new Map<string, { url: string; status: PrStatus; elsewhere?: string }>();
  const notes = new Map<string, string>();
  const opening = new Set<string>();

  /**
   * Pushes the feature's branch, never forced, and adopts or opens its PR into the base; the PR, or why not. When Featra
   * does so by itself (`own`), a branch that was on GitHub and isn't now isn't sent again (BUG-109).
   */
  async function openFor(dir: string, look: FeatureLook, own: boolean): Promise<FoundPr | string> {
    const remote = await readGithubRemote(dir, deps.gitCommand);
    if (remote === undefined) return PR_NOTES.remotes;
    if (!remote) return GITHUB_COPY.noRemote;
    const pushed = await pushStory(look.top, remote, look.base, look.branch, deps, {
      keepGone: own ? [look.base, look.branch] : [],
      feature: true,
    });
    if (pushed !== null) return pushed;
    const pr =
      (await openPrFor(dir, { head: look.branch, base: look.base, repo: remote.repo }, deps)) ??
      (await createPr(dir, { base: look.base, head: look.branch, ...prContent(look.card) }, deps));
    if (typeof pr !== "string") read.set(keyOf(dir, look.card.id), { url: pr.url, status: pr.status });
    return pr;
  }

  /**
   * Opens feature `id`'s PR as `look` has it, by itself (`own`) or on the user's click, showing Opening meanwhile; its
   * URL, or null with why on the card.
   */
  async function open(dir: string, look: FeatureLook, own: boolean): Promise<string | null> {
    const key = keyOf(dir, look.card.id);
    opening.add(key);
    notes.delete(key);
    let pr: FoundPr | string;
    try {
      pr = await openFor(dir, look, own);
    } catch (err) {
      pr = thrownNote(PR_NOTES.open, err, look.card.id, deps.log);
    }
    opening.delete(key);
    if (typeof pr === "string") notes.set(key, pr);
    return typeof pr === "string" ? null : pr.url;
  }

  /**
   * Records `url` as feature `id`'s PR, read fresh in the lane, unless it has another one than `replaces`: that one
   * stands. False when the feature's branch can't be read, so nothing was recorded.
   */
  const record = (dir: string, id: string, url: string, replaces: string | null = null) =>
    lane.exclusive(async () => {
      const look = await lookAt(git, await scanDir(dir), id);
      if (!look) return false;
      if (look.card.pr && look.card.pr !== url && look.card.pr !== replaces) return true;
      const next = setPr(look.card, url, "system", toIso(now()));
      // A feature accepted at UAT merges without the user: its card can't be left changed in a checkout (ADR 0063).
      const write = uatMerges(look.card) ? commitFeature : writeFeature;
      if (next !== look.card) await write(git, look, serializeCard(next), prMessage(id));
      return true;
    });

  /** The PR at `url` as GitHub has it now, kept for the card; null when `gh` couldn't read it. */
  async function readNow(dir: string, id: string, url: string): Promise<FoundPr | null> {
    const pr = await readPrAt(dir, url, deps);
    const elsewhere = elsewhereOf(dir, id, url);
    if (pr) read.set(keyOf(dir, id), { url, status: pr.status, ...(elsewhere ? { elsewhere } : {}) });
    return pr;
  }

  /**
   * Whether Featra may open the PR of the feature `look` has by itself: no try failed yet, or it failed for a branch
   * that was gone from GitHub and is there again (BUG-109).
   */
  async function mayOpen(dir: string, look: FeatureLook): Promise<boolean> {
    const note = notes.get(keyOf(dir, look.card.id));
    if (note === undefined) return true;
    const branch = [look.base, look.branch].find((name) => note === PR_NOTES.gone(name));
    const remote = branch === undefined ? null : await readGithubRemote(dir, deps.gitCommand);
    if (!remote) return false;
    const args = ["ls-remote", "--exit-code", remote.name, `refs/heads/${branch}`];
    return runGit(deps.gitCommand ?? "git", look.top, args).then(
      (r) => r.code === 0,
      () => false,
    );
  }

  /** The branch feature `id`'s PR at `url` was merged into in place of the base, as last judged. */
  function elsewhereOf(dir: string, id: string, url: string | null): string | undefined {
    const last = read.get(keyOf(dir, id));
    return last && last.url === url ? last.elsewhere : undefined;
  }

  /** Where feature `look`'s PR, just read as `pr`, stands for its base; kept for the card when it went elsewhere. */
  async function landing(dir: string, look: FeatureLook, remote: string, pr: FoundPr): Promise<Landing> {
    const at = await landingOf(git, look, remote, pr);
    // Not known: what the card says stays.
    if (at.pr === "unread") return at;
    const into = at.pr === "elsewhere" ? { elsewhere: at.into } : {};
    read.set(keyOf(dir, look.card.id), { url: pr.url, status: pr.status, ...into });
    return at;
  }

  return {
    open,
    mayOpen,
    record,
    readNow,
    landing,
    elsewhereOf,

    /** Why the last try to open feature `id`'s PR failed, else null. */
    noteOf: (dir: string, id: string) => notes.get(keyOf(dir, id)) ?? null,

    /** What the card pane shows of feature `id`'s PR: its state, Create PR, Opening, or why it couldn't open. */
    state(dir: string, id: string, shown: PrShown): CardPr | undefined {
      const key = keyOf(dir, id);
      const last = read.get(key);
      const status = shown.pr && last?.url === shown.pr ? last.status : null;
      const isOpening = opening.has(key);
      const elsewhere = elsewhereOf(dir, id, shown.pr);
      const lacks = !shown.pr || elsewhere !== undefined;
      const create = shown.usable && shown.finished && lacks && !isOpening;
      const note = lacks ? (notes.get(key) ?? null) : null;
      if (!status && !create && !isOpening && !note) return undefined;
      return { status, create, opening: isOpening, note, ...(elsewhere ? { elsewhere } : {}) };
    },

    forget(dir: string) {
      for (const map of [read, notes])
        for (const key of map.keys()) if (key.startsWith(keyOf(dir, ""))) map.delete(key);
    },
  };
}

export type FeaturePrs = ReturnType<typeof createFeaturePrs>;
