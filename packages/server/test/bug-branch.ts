/**
 * A bug's feature branch as the bug tests use it (STORY-100): the cards on it read from git, commits made on it where
 * nobody has it checked out, a bug filed through the window socket, and a card pane's watch. Shared by the bug
 * checks tests so each reads the branch the same way.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  bugChecksApply,
  evidenceState,
  parseCard,
  parseConfig,
  serializeCard,
  setStatus,
  type Card,
  type CardView,
} from "@featra/work-format";
import type { StoryWorld } from "./story-fixture.ts";

export function bugBranch(w: StoryWorld) {
  const git = (...args: string[]) => w.repo.git(w.repo.main, ...args).trim();
  const feature = git("for-each-ref", "--format=%(refname:short)", "refs/heads/feature/").split("\n")[0]!;

  /** The names of the card files on the feature's branch. */
  const cardNames = () => git("ls-tree", "--name-only", `${feature}:.featra/cards`).split("\n");
  /** The card file of card `id` on the feature's branch. */
  const fileOf = (id: string) => `.featra/cards/${cardNames().find((n) => n.startsWith(`${id}-`)) ?? ""}`;
  const onBranch = (id: string) => parseCard(git("show", `${feature}:${fileOf(id)}`));

  /**
   * Commits `files` (and each card moved to its stage, or changed by `edit`) on the feature's branch, where nobody has
   * it checked out; returns the new tip.
   */
  async function commit(
    message: string,
    files: Record<string, string>,
    cards: { id: string; status: string; edit?: (card: Card) => Card }[] = [],
  ) {
    const moved = cards.map(({ id, status, edit = (c) => c }) => ({
      path: fileOf(id),
      card: edit(setStatus(onBranch(id), status, "dev-lead", "2026-11-10T12:00:00Z")),
    }));
    await w.repo.commitOn(
      feature,
      async (tree) => {
        for (const [name, text] of Object.entries(files)) await writeFile(join(tree, name), text);
        for (const { path, card } of moved) await writeFile(join(tree, path), serializeCard(card));
      },
      message,
    );
    return git("rev-parse", feature);
  }

  async function fileBug(title: string) {
    const filed = await w.window.ask("bug.file", {
      dir: w.dir,
      title,
      description: "",
      cause: "FEAT-2",
      placement: "feature:FEAT-2",
    });
    if (filed.ok !== true) throw new Error(`The bug wasn't filed: ${JSON.stringify(filed)}`);
    return (filed.result as { id: string }).id;
  }

  /** The card pane's watch of card `id`: what it was last pushed. */
  async function paneOf(id: string) {
    const answered = await w.window.ask("card.watch", { dir: w.dir, id });
    const watch = answered.id as number;
    return () =>
      w.window.socket.frames
        .filter((f) => f.event === "card.view" && f.watch === watch)
        .map((f) => f.data as CardView)
        .at(-1) ?? (answered.result as CardView);
  }

  /** Featra reads the project again, as a file watcher would make it on a new commit. */
  const read = () => w.window.ask("checks.load", { dir: w.dir });

  /** The bugs on the feature's branch whose checks run, as the project's config says. */
  async function inReview() {
    const config = parseConfig(await readFile(join(w.dir, ".featra", "config.yaml"), "utf8"));
    return cardNames()
      .map((name) => parseCard(git("show", `${feature}:.featra/cards/${name}`)))
      .filter((card) => bugChecksApply(card, config))
      .map((card) => card.id);
  }

  /** Takes bugs out of review, by a commit of their cards alone, so later tests run only their own. */
  const park = (...ids: string[]) =>
    commit(
      "Park",
      {},
      ids.map((id) => ({ id, status: "In Progress" })),
    );

  /** Whether bug `id` is Verified for `head`. */
  const verifiedAt = (id: string, head: string) => {
    const ev = evidenceState(onBranch(id));
    return ev.verified && ev.checkedHead === head;
  };

  return { git, feature, fileOf, onBranch, commit, fileBug, paneOf, read, inReview, park, verifiedAt };
}

export type BugBranch = ReturnType<typeof bugBranch>;
