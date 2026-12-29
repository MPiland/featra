/**
 * BUG-124: Create PR for a feature that main reverted after its merge. One commit on the branch brings the whole
 * feature back beside what main got since, and a new PR opens; only on the user's click, and nothing merges by itself
 * after it. What is in the way is in feature-rejoin-stopped.test.ts. Real feature end, PRs, merge, poller,
 * scanner and git over a bare remote; GitHub, the chats and the clock are faked (feature-end-world.ts).
 */
import { describe, expect, it } from "vitest";
import { evidenceState, FEATURE_END_MESSAGES, parseCard, serializeCard } from "@featra/work-format";
import { card, cardPath } from "./card-repo.ts";
import { FEATURE_BRANCH, featureWorld } from "./feature-end-world.ts";
import { ID, PR2, revertedWorld } from "./feature-reverted-world.ts";
import { passUat } from "./feature-uat-passed.ts";

const w = featureWorld();
const r = revertedWorld(w);
const m = FEATURE_END_MESSAGES;
const { blocked } = r;
const there = (branch: string) => w.remoteGit("rev-parse", branch);
describe("Create PR for a feature main reverted", () => {
  // What it brings back of each shape is in revert-rejoin.test.ts; a squash is the one no merge commit names.
  it("brings the whole feature back beside main's own work, squash-merged", async () => {
    await r.begin();
    const old = w.tip(FEATURE_BRANCH);
    const merge = await r.squashedOnGithub();
    r.commitOnGithub("main.txt", "main's own\n");
    r.revertOnGithub(merge);
    await w.poll();
    await r.createPr();
    expect(w.onFeature().pr).toBe(PR2);
    expect(evidenceState(w.onFeature()).accepted).toBe(true);
    expect(r.git("merge-base", old, FEATURE_BRANCH)).toBe(old);
    expect(r.git("merge-base", there("main"), FEATURE_BRANCH)).toBe(there("main"));
    expect(r.files(w.remote, FEATURE_BRANCH)).toEqual(["feature.txt", "main.txt", "more.txt"]);

    // Accepted and all checks passed, and still only the user's click merges it.
    await r.pass();
    await w.poll();
    await w.restart();
    await w.poll();
    r.stillOpen();
    expect(await w.callsOf("pr merge")).toEqual([]);
    expect(w.features.mergeState(r.dir(), ID)).toMatchObject({ mergeable: true, blocked: null });
    await r.merge();
    expect(w.onMain().status).toBe("done");
    expect(r.files(r.dir(), "main")).toEqual(["feature.txt", "main.txt", "more.txt"]);
    expect(r.told()).toHaveLength(1);
  });

  it("doesn't merge a feature accepted at UAT by itself either", async () => {
    await w.start({ gh: { prs: [], next: 1 }, checks: "ci", yaml: "uat: true\n" });
    await passUat(w);
    await w.settle();
    await r.reverted();
    await r.createPr();
    await r.pass();
    await w.poll();
    await w.poll();
    r.stillOpen();
    expect(await w.callsOf("pr merge")).toEqual([]);
    await r.merge();
    expect(w.onMain().status).toBe("done");
  });

  it("takes no other card back that main changed since, and keeps the feature's own", async () => {
    await r.begin();
    // The branch has old copies of both: another feature's card, and its own story's as it finished it.
    const story = card("STORY-1", "story", "FEAT-1", "Done", { title: "As the branch has it" });
    await w.commitOn(FEATURE_BRANCH, cardPath("STORY-1"), serializeCard(story));
    await w.commitOn(FEATURE_BRANCH, cardPath("FEAT-9"), serializeCard(card("FEAT-9", "feature", null, "draft")));
    await w.poll();
    const merge = await w.mergedOnGithub();
    const other = serializeCard(card("FEAT-9", "feature", null, "approved", { title: "Changed on main" }));
    r.commitOnGithub(cardPath("FEAT-9"), other);
    // Main has the story's card by another file name as well: the branch keeps one card of it.
    const renamed = cardPath("STORY-1").replace(/\.md$/, "-renamed.md");
    r.commitOnGithub(renamed, serializeCard({ ...story, title: "As main has it" }));
    r.onGithubMain(w.remoteGit("merge-tree", "--write-tree", "main", "main").split("\n")[0]!, "Nothing");
    // The revert takes out the work, and main keeps the card it changed.
    w.repo.git(r.dir(), "fetch", "-q", w.remote, "+refs/heads/main:refs/heads/theirs");
    await w.repo.commitOn(
      "theirs",
      (tree) => {
        w.repo.git(tree, "rm", "-q", "feature.txt", "more.txt");
        return Promise.resolve();
      },
      `Revert\n\nThis reverts commit ${merge}.`,
    );
    r.git("push", "-q", w.remote, "theirs:main");
    await w.poll();
    await r.createPr();
    expect(w.repo.show(r.dir(), FEATURE_BRANCH, "FEAT-9")).toBe(other);
    expect(parseCard(w.repo.show(r.dir(), FEATURE_BRANCH, "STORY-1")).title).toBe("As the branch has it");
    const cards = r.git("ls-tree", "-r", "--name-only", FEATURE_BRANCH, "--", ".featra/cards/").split("\n");
    expect(cards.filter((path) => path.includes("STORY-1"))).toEqual([cardPath("STORY-1")]);
    expect(r.files(r.dir(), FEATURE_BRANCH)).toEqual(["feature.txt", "more.txt"]);
  });
});

/** The Dev Lead takes the feature's changes out on its branch. */
const takeOut = () =>
  w.repo.commitOn(
    FEATURE_BRANCH,
    (tree) => {
      w.repo.git(tree, "rm", "-q", "feature.txt", "more.txt");
      return Promise.resolve();
    },
    "Take the changes out",
  );

describe("main is right as it is", () => {
  it("isn't taken as Done by itself when its branch has none of the changes", async () => {
    await r.begin();
    await r.reverted();
    await takeOut();
    await w.poll();
    r.stillOpen();
    expect(blocked()).toBe(m.reverted("main", false, true));
  });

  it("is Done by the new PR, with main's files as they are, once the user merges it", async () => {
    await r.begin();
    await r.reverted();
    await r.createPr();
    await takeOut();
    await w.poll();
    await r.pass();
    await w.poll();
    r.stillOpen();
    await r.merge();
    expect(w.onMain().status).toBe("done");
    expect(r.files(r.dir(), "main")).toEqual([]);
  });
});
