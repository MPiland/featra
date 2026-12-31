/**
 * A story accepted and merged on GitHub in the merge world (BUG-131, BUG-133): STORY-1 with its PR open and CI's checks
 * of it as `gh` tells them, the user's real Accept, and someone's merge of the PR in the bare remote.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  changeId,
  featureItemsRefusal,
  nextHandIn,
  parseCard,
  withHandIn,
  type Card,
  type KnowledgeChange,
} from "@featra/work-format";
import { createStoryAcceptance, type StoryAcceptanceDeps } from "../src/story-acceptance.ts";
import { checkRun } from "./fake-gh.ts";
import { MERGES, type MergeKind } from "./merge-outside.ts";
import { FEATURE_BRANCH, STORY_BRANCH, type MergeWorld } from "./story-merge-world.ts";
import { storyCard } from "./story-prs-world.ts";

export const PASS = [checkRun("SUCCESS")];
export const FAIL = [checkRun("FAILURE")];
export const RUNNING = [{ ...checkRun("SUCCESS"), status: "IN_PROGRESS", conclusion: "" }];
export const OFFLINE = "error connecting to api.github.com";
export const NOTE = { kind: "note", topic: "Focus", note: "The composer takes focus back." } satisfies KnowledgeChange;
/** The user's review that keeps `NOTE`. */
export const KEEP_NOTE = [{ id: changeId(NOTE), keep: true }];

export function acceptedWorld(m: MergeWorld) {
  const { w } = m;
  const nextPoll = async () => {
    w.clock.advance(120_000);
    await w.settle();
    await w.settle();
  };
  /** The user's Accept, whose card reaches the disk by `write`, else as the server writes it. */
  const accept = async (review?: unknown, write?: StoryAcceptanceDeps["write"]) => {
    const acceptance = createStoryAcceptance({
      scan: w.watches.scan,
      now: w.clock.now,
      chats: { storySession: () => null, open: async () => {}, send: () => {} },
      pushAgain: (dir, id) => w.prs.pushAgain(dir, id),
      prHead: (dir, id, url) => w.prs.headOf(dir, id, url),
      ...(write ? { write } : {}),
    });
    await acceptance.accept(w.repo.main, "STORY-1", review);
    await w.settle();
    await w.settle();
  };
  /** CI's checks of the commit STORY-1's branch is at. */
  const checksAre = (checks: unknown[], head = m.tip(STORY_BRANCH)) =>
    w.gh.change((s) => void (s.prs[0]!.checksAt = { ...s.prs[0]!.checksAt, [head]: checks }));
  /** STORY-1 with committed work of its own, in progress. */
  async function working(test: string | null = null) {
    await w.repo.write(w.tree, storyCard("In Progress", { acs: [{ text: "It opens", done: false, test }] }));
    await writeFile(join(w.tree, "work.txt"), "story\n");
    w.repo.commit(w.tree, "work");
    await writeFile(join(w.tree, "more.txt"), "story\n");
    w.repo.commit(w.tree, "more work");
  }

  const onFeature = () => parseCard(w.repo.show(w.repo.main, FEATURE_BRANCH, "STORY-1"));

  return {
    nextPoll,
    accept,
    checksAre,
    working,
    /** STORY-1 with work of its own, its PR open in review with `checks` read, then moved to Acceptance. */
    inAcceptance: async (checks: unknown[], yaml = "", test: string | null = null) => {
      await m.start({ yaml: `checksWhere: ci\n${yaml}` });
      await working(test);
      await w.moveOn("In Review");
      await checksAre(checks);
      await nextPoll();
      await w.moveOn("Acceptance");
    },
    /** Someone merges STORY-1's PR on GitHub, as `kind`, which says with which commit when `named`; the head it was merged at. */
    mergedOnGithub: async (kind: MergeKind = "merge", named = false) => {
      const headSha = w.repo.git(w.remote, "rev-parse", STORY_BRANCH).trim();
      MERGES[kind](w.repo.git, w.remote);
      const mergeSha = named ? w.repo.git(w.remote, "rev-parse", FEATURE_BRANCH).trim() : undefined;
      await w.gh.change((s) => void Object.assign(s.prs[0]!, { state: "MERGED", headSha, mergeSha }));
      return headSha;
    },
    /** What STORY-1's session learned (`NOTE`) waits for the user's Accept. */
    knowledgeWaits: async () => {
      const pending = [{ id: changeId(NOTE), change: NOTE, markers: [], removed: [] }];
      await w.repo.write(w.tree, withHandIn(await w.read(), nextHandIn(null, "pending", pending)));
    },
    /** STORY-1's folder is locked, so git keeps it after the merge. */
    lockFolder: () => void w.repo.git(w.repo.main, "worktree", "lock", w.tree),
    /** The user removes the folder that outlived the merge. */
    removeFolder: async () => {
      w.repo.git(w.repo.main, "worktree", "unlock", w.tree);
      w.repo.git(w.repo.main, "worktree", "remove", "--force", w.tree);
      await w.settle();
    },
    /** FEAT-1's branch checked out in a folder of its own. */
    featureFolder: () => {
      const tree = join(w.repo.root, "feature");
      w.repo.git(w.repo.main, "worktree", "add", "-q", tree, FEATURE_BRANCH);
      return tree;
    },
    onFeature,
    /** `change` of the card committed on the feature's branch, by hand. */
    committed: async (change: (card: Card) => Card) => {
      await w.repo.commitOn(FEATURE_BRANCH, (tree) => w.repo.write(tree, change(onFeature())), "Edit the card");
      await w.settle();
    },
    /** Why FEAT-1 isn't finished, as Approve says it; null once it can be approved. */
    unfinished: async () => {
      const scan = (await w.watches.scan(w.repo.main))!;
      const cards = scan.resolution.cards.map((c) => c.card);
      return featureItemsRefusal("FEAT-1", cards, scan.collected.config);
    },
  };
}
