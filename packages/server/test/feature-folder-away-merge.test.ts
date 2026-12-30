/**
 * BUG-125: a story merges on GitHub into a feature whose own folder is missing, so its card can't be saved there. The
 * user is told the command that has git forget the folder, as it is theirs to run; the Dev Lead, who has a shell, is
 * told to ask them. The real merge, auto-merge, settle, watches and git on a real repository; only the chats, GitHub
 * and the clock are faked.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isMerged, notMergedOf, parseCard, type ContainerStatus } from "@featra/work-format";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { MINUTE } from "./manual-clock.ts";
import { mergeOutside } from "./merge-outside.ts";
import { bringBack, missing, missingForAgent, move } from "./missing-folder.ts";
import { FEATURE_BRANCH, LEAD } from "./story-merge-world.ts";

const { m, w, autoMerge, proven, onFeature, settled, stopAll } = autoMergeWorld();
afterEach(stopAll);
const ID = "STORY-1";

/** STORY-1, ready to merge on GitHub, and its feature checked out in a folder of its own; `lose` deletes that folder. */
async function apart() {
  await m.start();
  await proven();
  const folder = join(w.repo.root, "away");
  w.repo.git(w.repo.main, "worktree", "add", "-q", folder, FEATURE_BRANCH);
  await w.settle();
  return { folder, lose: () => rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }) };
}

/** Deletes the folder while the merge runs. */
const loseMidMerge = (lose: () => Promise<void>) => {
  m.onRetire = async () => {
    m.onRetire = undefined;
    await lose();
  };
};

describe("a story merged into a feature whose folder is missing", () => {
  it("tells the user the command", async () => {
    const { folder, lose } = await apart();
    loseMidMerge(lose);
    const { remains } = await m.merges.merge(w.repo.main, ID);
    expect(remains).toEqual([missing(folder)]);
    expect(isMerged(onFeature())).toBe(false);
  });

  it("tells the Dev Lead who asked for the merge to ask the user", async () => {
    const { folder, lose } = await apart();
    loseMidMerge(lose);
    await m.requests.request(w.repo.main, { story: ID }, LEAD);
    m.answer(true);
    const summary = `${FEATURE_BRANCH}. ${missingForAgent(folder)}`;
    expect(await m.noticed(1)).toEqual([{ chat: LEAD, notice: { story: ID, outcome: "merged", summary } }]);
  });

  it("tells the Dev Lead of a story that merged on its own to ask the user", async () => {
    const { folder, lose } = await apart();
    loseMidMerge(lose);
    await settled(autoMerge());
    const summary = `${FEATURE_BRANCH}, on its own. ${missingForAgent(folder)}`;
    expect(m.notices).toEqual([{ chat: LEAD, notice: { story: ID, outcome: "merged", summary } }]);
  });
});

const aside = () => join(w.repo.root, "aside");
const waiting = (folder: string) => {
  const summary = `${FEATURE_BRANCH}, on its own. ${missingForAgent(folder)}`;
  return { chat: LEAD, notice: { story: ID, outcome: "not merged", summary } };
};
const outcomes = () => m.notices.map((n) => n.notice.outcome);
/** Auto-merge's tries over a few rounds of its timer. */
async function tries(auto: ReturnType<typeof autoMerge>) {
  for (let i = 0; i < 3; i++) {
    await settled(auto);
    w.clock.advance(2 * MINUTE);
  }
  await settled(auto);
}

describe("a story that would merge on its own while its feature's folder is missing (BUG-126)", () => {
  it.each([
    ["on GitHub", true, ["OPEN"]],
    ["on this computer", false, []],
  ])("waits, tells the Dev Lead once, and merges once the folder is back: %s", async (_, remote, prs) => {
    await m.start({ remote });
    const folder = join(w.repo.root, "away");
    w.repo.git(w.repo.main, "worktree", "add", "-q", folder, FEATURE_BRANCH);
    await w.settle();
    await move(folder, aside());
    // It gets ready only then, so auto-merge never saw it ready with the folder there.
    const auto = autoMerge();
    await settled(auto);
    await proven();
    await tries(auto);
    expect(m.notices).toEqual([waiting(folder)]);
    expect(notMergedOf(await w.read())).toBeNull();
    expect((await w.gh.load()).prs.map((pr) => pr.state)).toEqual(prs);

    await bringBack(aside(), folder);
    await tries(auto);
    expect(isMerged(onFeature())).toBe(true);
    expect(outcomes()).toEqual(["not merged", "merged"]);
  });

  it("isn't said to be not merged when it did merge while the folder went missing", async () => {
    const { lose } = await apart();
    loseMidMerge(lose);
    const data = await mkdtemp(join(w.repo.root, "data-"));
    const auto = autoMerge(undefined, data);
    await tries(auto);
    expect(outcomes()).toEqual(["merged"]);
    auto.close();
    await tries(autoMerge(undefined, data));
    expect(outcomes()).not.toContain("not merged");
    expect(outcomes()).toEqual(["merged"]);
  });

  it("isn't said to be not merged when its PR was merged on GitHub meanwhile", async () => {
    const { lose } = await apart();
    await lose();
    mergeOutside(w.repo, w.remote);
    await w.gh.change((s) => void (s.prs[0]!.state = "MERGED"));
    expect(m.treeExists()).toBe(true);
    await tries(autoMerge());
    expect(outcomes()).toEqual(["merged"]);
    expect(isMerged(onFeature())).toBe(false);
  });

  it("is said once to be merged on GitHub, not on its own, however often Featra starts again", async () => {
    const { folder, lose } = await apart();
    await lose();
    mergeOutside(w.repo, w.remote);
    await w.gh.change((s) => void (s.prs[0]!.state = "MERGED"));
    const data = await mkdtemp(join(w.repo.root, "data-"));
    for (let start = 0; start < 3; start++) {
      const auto = autoMerge(undefined, data);
      await tries(auto);
      auto.close();
    }
    const summary = `${FEATURE_BRANCH}, on GitHub. ${missingForAgent(folder)}`;
    expect(m.notices).toEqual([{ chat: LEAD, notice: { story: ID, outcome: "merged", summary } }]);
  });

  it.each<ContainerStatus>(["cancelled", "done"])(
    "isn't tried when the feature was committed as %s",
    async (status) => {
      const { folder, lose } = await apart();
      await w.repo.write(folder, { ...parseCard(await w.repo.read(folder, "FEAT-1")), status });
      w.repo.commit(folder, "ended");
      await lose();
      await w.settle();
      const asked: string[] = [];
      const auto = autoMerge((dir, id, options) => {
        asked.push(id);
        return m.merges.merge(dir, id, options);
      });
      await tries(auto);
      expect({ asked, notices: m.notices, logs: m.logs }).toEqual({ asked: [], notices: [], logs: [] });
    },
  );
});
