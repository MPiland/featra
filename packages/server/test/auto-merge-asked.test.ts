/**
 * Who the Dev Lead is told merged a story's PR when it is told again after a restart (BUG-143): Featra, which asked
 * GitHub to, though GitHub has it merged by then. The real auto-merge, merge, settle, scanner and watches, and real git
 * and files; the chat manager, GitHub and the clock are faked.
 */
import { mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SETTLE_NOTES } from "../src/merge-settle.ts";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { MINUTE } from "./manual-clock.ts";
import { mergeOutside } from "./merge-outside.ts";
import { bringBack, missingForAgent, move } from "./missing-folder.ts";
import { FEATURE_BRANCH } from "./story-merge-world.ts";

const { m, w, autoMerge, proven, settled, stopAll } = autoMergeWorld();
afterEach(stopAll);

it("says that a story merged on its own also after a restart, when something else is left behind", async () => {
  await m.start();
  await proven("In Review", "src.txt");
  const folder = join(w.repo.root, "away");
  const aside = join(w.repo.root, "aside");
  w.repo.git(w.repo.main, "worktree", "add", "-q", folder, FEATURE_BRANCH);
  await w.settle();
  m.onRetire = async () => {
    m.onRetire = undefined;
    await move(folder, aside);
  };
  const data = await mkdtemp(join(w.repo.root, "data-"));
  const auto = autoMerge(undefined, data);
  await settled(auto);
  auto.close();
  await auto.idle();

  // Now the user's own file is in the way of the story's in the feature's folder.
  await bringBack(aside, folder);
  await writeFile(join(folder, "src.txt"), "mine\n");
  const again = autoMerge(undefined, data);
  await settled(again);
  w.clock.advance(2 * MINUTE);
  await settled(again);
  expect(m.notices.map((n) => n.notice.summary)).toEqual([
    `${FEATURE_BRANCH}, on its own. ${missingForAgent(folder)}`,
    `${FEATURE_BRANCH}, on its own. ${SETTLE_NOTES.feature(FEATURE_BRANCH)}`,
  ]);
});

describe("a story that the user merges by hand after GitHub failed to, Featra closing before its card says so", () => {
  const refused = "X Pull request acme/app#1 is not mergeable: the base branch policy prohibits the merge.";
  it.each([
    ["on GitHub, once GitHub refused it", refused, `${FEATURE_BRANCH}, on GitHub.`],
    ["on GitHub, once its branch had moved", "GraphQL: Head branch was modified.", `${FEATURE_BRANCH}, on GitHub.`],
    // GitHub may have merged it: this is the limit in ADR 0034.
    ["on its own, as GitHub gave no answer", "error connecting to api.github.com", `${FEATURE_BRANCH}, on its own.`],
    [
      "on its own, as GitHub broke off",
      "GraphQL: Something went wrong while executing your query.",
      `${FEATURE_BRANCH}, on its own.`,
    ],
    [
      "on its own, as GitHub was merging it already",
      "GraphQL: Merge already in progress (mergePullRequest)",
      `${FEATURE_BRANCH}, on its own.`,
    ],
  ])("is told as merged %s", async (_how, mergeFails, summary) => {
    await m.start({ gh: { mergeFails } });
    await proven();
    const data = await mkdtemp(join(w.repo.root, "data-"));
    const auto = autoMerge(undefined, data, undefined, async () => {
      throw new Error("Featra is closing.");
    });
    await settled(auto);
    auto.close();
    await auto.idle();
    m.notices.length = 0;

    mergeOutside(w.repo, w.remote);
    await w.gh.change((s) => void (s.prs[0]!.state = "MERGED"));
    await settled(autoMerge(undefined, data));
    expect(m.notices.map((n) => n.notice)).toMatchObject([{ story: "STORY-1", outcome: "merged" }]);
    expect(m.notices[0]!.notice.summary.startsWith(summary), m.notices[0]!.notice.summary).toBe(true);
  });
});
