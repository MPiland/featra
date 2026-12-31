/**
 * A finished feature's PR to the base branch (STORY-14, STORY-70, ADR 0037), through the same `gh` and git steps a story's PR
 * takes (github-prs.ts): the feature branch is pushed, never forced, and its open PR into the base is adopted or one is
 * opened. The PR is recorded on the feature's card by `system`. Why a try failed shows on the card, and Create PR
 * tries again. A PR merged into another branch than the base (BUG-113), or that the base reverted since (BUG-124), is
 * replaced by another one, only on that click.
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
import type { FeatureReverts, MergedInto } from "./feature-reverted.ts";
import { commitFeature, lookAtLanded, writeFeature, type FeatureLook } from "./feature-look.ts";
import { runGit } from "./git-run.ts";
import type { MergeGit } from "./merge-git.ts";
import { REFUSED_COPY } from "./remote-refusal.ts";
import type { Reverted } from "./revert-judge.ts";
import type { Scan } from "./work-scan.ts";

export interface FeaturePrDeps extends GithubPrDeps {
  scan: (dir: string) => Promise<Scan | null>;
  git: MergeGit;
  reverts: FeatureReverts;
  lane: CardLane;
  now: () => Date;
}

/** What the card pane needs of a feature to show its PR. */
export interface PrShown {
  /** Accepted, or every story and bug under it Done or Cancelled (STORY-70): Create PR applies. */
  finished: boolean;
  pr: string | null;
  /** GitHub is usable, and a new PR would have something in it. */
  usable: boolean;
}

/** A feature's PR as last read. */
interface LastRead {
  url: string;
  status: PrStatus;
  /** The branch it was merged into in place of the base (BUG-113). */
  elsewhere?: string;
  /** Its commits, once it was merged into the base. */
  merged?: MergedInto | null;
}

const keyOf = (dir: string, id: string) => `${dir}\0${id}`;

export const prMessage = (id: string) => `${id}: PR opened`;

export function createFeaturePrs(deps: FeaturePrDeps) {
  const { scan: scanDir, git, lane, now, reverts } = deps;
  /** Each feature's PR as last read, and what the card says of where it went. */
  const read = new Map<string, LastRead>();
  /** How the base reverted each feature, as last read, with or without a PR (BUG-124). */
  const gone = new Map<string, Reverted>();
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
      (await createPr(
        dir,
        { base: look.base, head: look.branch, ...prContent(look.card) },
        deps,
        REFUSED_COPY.nothing,
      ));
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
      const look = await lookAtLanded(git, await scanDir(dir), id);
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
    if (pr) read.set(keyOf(dir, id), { ...lastOf(dir, id, url), url, status: pr.status });
    return pr;
  }

  /**
   * Whether Featra may open the PR of the feature `look` has by itself: no try failed yet, or it failed for a branch
   * that was gone from GitHub and is there again (BUG-109). Never one that was merged before (BUG-124).
   */
  async function mayOpen(dir: string, look: FeatureLook): Promise<boolean> {
    const note = notes.get(keyOf(dir, look.card.id));
    const branch = [look.base, look.branch].find((name) => note === PR_NOTES.gone(name));
    if (note !== undefined && branch === undefined) return false;
    const remote = await readGithubRemote(dir, deps.gitCommand);
    if (await reverts.sentBefore(look, remote?.name ?? null)) return false;
    if (note === undefined) return true;
    if (!remote) return false;
    const args = ["ls-remote", "--exit-code", remote.name, `refs/heads/${branch}`];
    return runGit(deps.gitCommand ?? "git", look.top, args).then(
      (r) => r.code === 0,
      () => false,
    );
  }

  /** What was last read of feature `id`'s PR at `url`. */
  function lastOf(dir: string, id: string, url: string | null): LastRead | undefined {
    const last = read.get(keyOf(dir, id));
    return last?.url === url ? last : undefined;
  }

  /** The branch feature `id`'s PR at `url` was merged into in place of the base, as last judged. */
  const elsewhereOf = (dir: string, id: string, url: string | null) => lastOf(dir, id, url)?.elsewhere;

  /** The commits of feature `look`'s PR, once it was read as merged into the base; else null. */
  const mergedAs = (dir: string, { card }: FeatureLook) => lastOf(dir, card.id, card.pr)?.merged ?? null;

  // With what Create PR brought back taken out, its new PR is there: only the merge says so.
  const keepGone = (dir: string, { card }: FeatureLook, by: Reverted | null) =>
    by && !by.undone ? gone.set(keyOf(dir, card.id), by) : gone.delete(keyOf(dir, card.id));

  /** Where feature `look`'s PR, just read as `pr`, stands for its base; kept for the card when it went elsewhere. */
  async function landing(dir: string, look: FeatureLook, remote: string, pr: FoundPr): Promise<Landing> {
    const { head, base, merge } = pr;
    const merged = pr.status.state === "merged" && base === look.base && head !== null ? { head, merge } : null;
    const at = await reverts.landing(look, remote, merged, await landingOf(git, look, remote, pr));
    // Not known: what the card says stays.
    if (at.pr === "unread") return at;
    const into = at.pr === "elsewhere" ? { elsewhere: at.into } : {};
    read.set(keyOf(dir, look.card.id), { url: pr.url, status: pr.status, merged, ...into });
    keepGone(dir, look, at.pr === "reverted" ? at : null);
    return at;
  }

  /**
   * How feature `look`'s base, here or as last fetched from `remote`, reverted it; null when it didn't. Reads no
   * GitHub, so also for a feature with no PR.
   */
  async function reverted(dir: string, look: FeatureLook, remote: string | null): Promise<Reverted | null> {
    const by = await reverts.of(look, remote, mergedAs(dir, look));
    keepGone(dir, look, by);
    return by;
  }

  /** Feature `look`'s new PR is on its card, with the work that `commit` brought back: it isn't reverted any more. */
  async function sentAgain(dir: string, look: FeatureLook, commit: string): Promise<void> {
    await reverts.sent(look, commit);
    keepGone(dir, look, null);
  }

  return {
    open,
    mayOpen,
    sentAgain,
    record,
    readNow,
    landing,
    reverted,
    mergedAs,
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
      const by = gone.get(key);
      const lacks = !shown.pr || elsewhere !== undefined || by !== undefined;
      const create = shown.usable && shown.finished && lacks && !by?.unsure && !isOpening;
      const note = lacks ? (notes.get(key) ?? null) : null;
      if (!status && !create && !isOpening && !note && !by) return undefined;
      const went = {
        ...(elsewhere ? { elsewhere } : {}),
        ...(by ? { reverted: by.seems ? ("seems" as const) : ("sure" as const) } : {}),
      };
      return { status, create, opening: isOpening, note, ...went };
    },

    forget(dir: string) {
      for (const map of [read, notes, gone])
        for (const key of map.keys()) if (key.startsWith(keyOf(dir, ""))) map.delete(key);
    },
  };
}

export type FeaturePrs = ReturnType<typeof createFeaturePrs>;
