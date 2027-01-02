/**
 * A card pane and a review screen open while their feature's worktree loses its files (BUG-157): they keep what they
 * said and offer nothing, through the API as the window asks it. Real watches, scanner, git, diffs, design review and
 * proof. Only the platform is faked: the chats, the dev server's settings and what GitHub said of a PR.
 */
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { FEATURE_END_MESSAGES, type CardView, type FeatureReview } from "@featra/work-format";
import { createWatchApi } from "../src/api-watch.ts";
import type { Connection } from "../src/api.ts";
import { createBrowserPreview } from "../src/browser-preview.ts";
import { createCardLane } from "../src/card-lane.ts";
import { createDesignReviews } from "../src/design-reviews.ts";
import { filesMissing, folderMissing } from "../src/folder-missing.ts";
import { createProofCapture } from "../src/proof-capture.ts";
import { createReviewDiffs } from "../src/review-diffs.ts";
import { card, cardPath } from "./card-repo.ts";
import { BRANCH, lostWorktree, offered } from "./lost-worktree.ts";

const w = lostWorktree();
const SHOT = ".featra/evidence/FEAT-1/STORY-2/ac1-page.png";
/** STORY-2's own branch, which has no worktree yet. */
const MINE = "story/2-new";
const NOTE = "No dev server is set.";
const SHOWN = ["On its branch: STORY-1,STORY-2"];
const never = () => {
  throw new Error("Nothing writes or runs here.");
};
let decorated: string[];

/** What the window gets for card or feature `id`, once what the server reads in the background is in. */
async function open() {
  const watches = await w.watching("own", SHOWN);
  const scan = watches.shown;
  const settings = { command: async () => ({ ok: false as const, note: NOTE }) };
  const proof = createProofCapture({
    scan,
    lane: createCardLane(),
    servers: { start: never },
    capture: never,
    settings,
  });
  const browser = createBrowserPreview({ scan, git: never, servers: never, settings } as never);
  const chats = { storySession: () => null } as never;
  const design = createDesignReviews({ scan, now: () => new Date(0), chats });
  const diffs = createReviewDiffs({ changed: watches.repush, log: () => {} });
  const api = createWatchApi({
    watches,
    allowed: { has: () => true },
    checks: { checksFor: () => undefined },
    prs: { prState: () => ({ status: null, create: true, opening: false }) as never, decorate: (_dir, list) => list },
    diffs,
    proof: { decorate: (...args) => browser.decorate(args[0], args[1], proof.decorate(...args)) },
    design,
    markDone: {
      decorate: (_dir, _scan, view) => {
        decorated.push(view?.id ?? "");
        return view;
      },
    },
    card: (params) => [w.repo.main, params as string],
  });
  await proof.attach(w.repo.main, "STORY-2");
  const connection: Connection = { push: () => {}, keep: (_watch, stop) => stop(), unwatch: () => false };
  const ask = (method: "card.watch" | "review.watch", id: string) => api(method, id, 1, connection);
  return {
    lose: async (how: () => Promise<void>) => {
      await how();
      await watches.scan(w.repo.main);
      decorated = [];
    },
    pane: async (id: string) => (await ask("card.watch", id)) as CardView,
    review: async () => {
      await ask("review.watch", "FEAT-1");
      await diffs.idle();
      return (await ask("review.watch", "FEAT-1")) as FeatureReview;
    },
  };
}

beforeEach(async () => {
  decorated = [];
  await writeFile(join(w.repo.main, ".featra", "config.yaml"), "version: 1\nproof: both\n");
  const acs = [{ text: "Settings show it", done: true, test: null, page: "/settings", evidence: SHOT }];
  await w.repo.write(
    w.side,
    card("STORY-2", "story", "FEAT-1", "In Review", { title: "New there", acs, branch: MINE }),
  );
  await writeFile(join(w.side, "a.ts"), "one\ntwo\n");
  w.repo.commit(w.side, "add STORY-2");
  w.repo.git(w.side, "checkout", "-q", "-b", MINE);
  await writeFile(join(w.side, "b.ts"), "three\n");
  w.repo.commit(w.side, "work on STORY-2");
  w.repo.git(w.side, "checkout", "-q", BRANCH);
});

describe("a feature with an unfinished story whose own folder is missing", () => {
  it("has no Approve to click, and says which folder", async () => {
    const own = join(w.repo.root, "own");
    w.repo.git(w.repo.main, "worktree", "add", "-q", own, MINE);
    await w.repo.write(w.side, card("STORY-1", "story", "FEAT-1", "Done"));
    const window = await open();
    expect((await window.review()).approval?.reason).toBe(FEATURE_END_MESSAGES.unfinished("FEAT-1", 1));
    await window.lose(() => rm(own, { recursive: true, force: true }));
    const why = FEATURE_END_MESSAGES.cantRead("STORY-2", folderMissing(own, w.repo.main));
    expect((await window.review()).approval).toMatchObject({ step: "approve", ready: false, reason: why });
    const rows = (await w.scanner.list(w.repo.main)).epics.flatMap((e) => e.features);
    expect(rows.find((f) => f.id === "FEAT-1")?.ending).toBeUndefined();
  });
});

describe("a card whose own file can't be read", () => {
  it("offers nothing in its pane, not even a preview", async () => {
    const window = await open();
    expect(offered(await window.pane("STORY-1"))).toEqual(expect.arrayContaining(["preview", "browser"]));
    await window.lose(async () => {
      for (const id of ["FEAT-1", "STORY-1"]) await writeFile(w.repo.file(w.side, id), "---\nid: [\n");
    });
    for (const id of ["FEAT-1", "STORY-1"]) {
      const shown = await window.pane(id);
      expect(shown.unread).toBe(true);
      expect(offered(shown)).toEqual([]);
    }
  });
});

describe.each([
  ["whose folder is missing", w.loseFolder, () => folderMissing(w.side, w.repo.main)],
  ["whose files are gone", w.loseFiles, () => filesMissing(w.side, cardPath("FEAT-1")).message],
] as const)("a feature open in the window %s", (_how, how, words) => {
  it("keeps its review screen, read-only, with its stories, proof and diff, and says why", async () => {
    const window = await open();
    const before = await window.review();
    expect(before.approval).not.toBeNull();
    expect(before.diff).toMatchObject({ files: 3 });
    expect(before.stories.find((s) => s.view.id === "STORY-2")?.diff).toMatchObject({ files: 1, added: 1 });

    await window.lose(how);
    const after = await window.review();
    expect(after.feature).toMatchObject({ unread: true, readOnly: words() });
    expect(after.approval).toBeNull();
    expect(after.diff).toEqual(before.diff);
    expect(after.stories.map((s) => [s.view.id, s.view.status, s.diff])).toEqual(
      before.stories.map((s) => [s.view.id, s.view.status, s.diff]),
    );
    expect(after.stories.map((s) => s.view.acs)).toEqual(before.stories.map((s) => s.view.acs));
    expect(after.progress).toEqual(before.progress);
    expect([after.feature, ...after.stories.map((s) => s.view)].flatMap(offered)).toEqual([]);
  });

  it("keeps what its panes said: its stories, and a story's design review and proof notes, with nothing to do", async () => {
    const window = await open();
    const story = await window.pane("STORY-2");
    const feature = await window.pane("FEAT-1");
    expect(story.designReview).toMatchObject({ status: "waiting", shots: [SHOT] });
    expect(story.acs[0]?.proofNote?.note).toBe(NOTE);
    expect(offered(story)).toEqual(expect.arrayContaining(["preview", "browser", "createPr"]));
    expect(offered(feature)).toContain("browser");
    expect(decorated).toEqual(["STORY-2", "FEAT-1"]);

    await window.lose(how);
    const lost = await window.pane("STORY-2");
    expect(lost).toMatchObject({ unread: true, designReview: story.designReview, acs: story.acs });
    expect(offered(lost)).toEqual([]);
    const gone = await window.pane("FEAT-1");
    expect(gone.stories).toEqual(feature.stories);
    expect(offered(gone)).toEqual([]);
    // Mark done anyway is only an offer.
    expect(decorated).toEqual([]);
  });
});
