/**
 * A story whose folder or files are missing is still one of its feature's (BUG-157): Create PR keeps its card, its chat
 * still tells who leads the feature, and a bug filed after it gets the next place. Real services, scanner and git; GitHub,
 * the chats and the clock are faked (feature-end-world.ts).
 */
import { rm } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { serializeCard } from "@featra/work-format";
import { createBugFiling } from "../src/bug-filing.ts";
import { leadOf } from "../src/feature-lead.ts";
import { lookAt } from "../src/feature-look.ts";
import { createMergeGit } from "../src/merge-git.ts";
import { card, cardPath } from "./card-repo.ts";
import { FEATURE_BRANCH, featureWorld } from "./feature-end-world.ts";
import { revertedWorld } from "./feature-reverted-world.ts";
import { ID, LOST, ownTree } from "./lost-story.ts";

const w = featureWorld();
const r = revertedWorld(w);

const developers = () => [{ id: "dev-2", role: { id: "developer" }, story: { id: ID, parent: "lead-1" } }] as never;

it("files a bug under an ID of its own while the folder of the last one is missing", async () => {
  await w.start({ remote: false });
  const tree = w.repo.worktree("bug/1-blank", "own", FEATURE_BRANCH);
  await w.repo.write(tree, card("BUG-1", "bug", "FEAT-1", "In Progress", { branch: "bug/1-blank" }));
  w.repo.commit(tree, "BUG-1");
  await rm(tree, { recursive: true, force: true });
  await w.settle();
  const bugs = createBugFiling({ scan: w.watches.scan, now: w.clock.now });
  const report = { title: "Twice", description: "Saves twice.", cause: null };
  expect(await bugs.file(r.dir(), report, "feature:FEAT-1", "user")).toMatchObject({ kind: "card", id: "BUG-2" });
});

describe.each(LOST)("a story whose %s is missing, on %s", (way, branch) => {
  it("keeps its card on the feature's branch when Create PR brings the feature back", async () => {
    await r.begin();
    const mine = serializeCard(card(ID, "story", "FEAT-1", "In Progress", { title: "As the branch has it", branch }));
    await w.commitOn(FEATURE_BRANCH, cardPath(ID), mine);
    await w.poll();
    const story = await ownTree(w.repo, FEATURE_BRANCH, branch, "In Progress");
    await story.lose(way);
    await r.reverted();
    r.commitOnGithub(cardPath(ID), serializeCard(card(ID, "story", "FEAT-1", "Ready", { title: "As main has it" })));
    await w.poll();
    await r.createPr();
    expect(w.repo.show(r.dir(), FEATURE_BRANCH, ID)).toBe(mine);
  });

  const lost = async () => {
    await w.start({ remote: false });
    const story = await ownTree(w.repo, FEATURE_BRANCH, branch, "In Progress", { order: 7 });
    await story.lose(way);
    await w.settle();
    return story;
  };

  it("still says who leads the feature", async () => {
    await lost();
    const scan = await w.watches.scan(r.dir());
    const look = (await lookAt(createMergeGit(), scan, "FEAT-1"))!;
    expect(leadOf({ list: developers }, r.dir(), look)).toBe("lead-1");
  });

  it("has its place in the order of a bug filed after it", async () => {
    await lost();
    const bugs = createBugFiling({ scan: w.watches.scan, now: w.clock.now });
    const { id } = await bugs.file(
      r.dir(),
      { title: "Twice", description: "Saves twice.", cause: null },
      "feature:FEAT-1",
      "user",
    );
    const filed = (await w.watches.scan(r.dir()))!.resolution.cards.find((c) => c.card.id === id);
    expect(filed?.card.order).toBe(8);
  });

  it("is named, with what is missing, when a bug is said to come from it", async () => {
    const story = await lost();
    const bugs = createBugFiling({ scan: w.watches.scan, now: w.clock.now });
    const err = await bugs.propose(r.dir(), ID).catch((e: unknown) => e);
    expect((err as Error).message).toBe(story.why(way).replace(`${ID} can't be read. `, ""));
  });
});
