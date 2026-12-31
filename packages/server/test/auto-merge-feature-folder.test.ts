/**
 * A story that would merge on its own while its feature's folder is there but emptied (BUG-142), or missing with a
 * feature card that can't be read (BUG-143): the Dev Lead is told once, also over restarts. The real auto-merge, merge,
 * scanner and watches, and real git and files; the chat manager, GitHub and the clock are faked.
 */
import { cp, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isMerged, notMergedOf, parseCard, type ContainerStatus } from "@featra/work-format";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { cardPath } from "./card-repo.ts";
import { MINUTE } from "./manual-clock.ts";
import { bringBack, missingForAgent, move } from "./missing-folder.ts";
import { FEATURE_BRANCH, LEAD } from "./story-merge-world.ts";

const { m, w, autoMerge, proven, onFeature, settled, stopAll } = autoMergeWorld();
afterEach(stopAll);
const GONE = { recursive: true, force: true, maxRetries: 20, retryDelay: 100 };
const CARD = cardPath("FEAT-1");
const aside = () => join(w.repo.root, "aside");
const folder = () => join(w.repo.root, "away");
const emptied = () =>
  `The folder ${folder()} is missing files from its last commit, such as ${CARD}. Ask the user to put them back.`;
const unreadable = () =>
  `${missingForAgent(folder())} FEAT-1's card in it, ${CARD}, can't be read either: ask them to fix it.`;
const waiting = (why: string) => ({
  chat: LEAD,
  notice: { story: "STORY-1", outcome: "not merged", summary: `${FEATURE_BRANCH}, on its own. ${why}` },
});
const outcomes = () => m.notices.map((n) => n.notice.outcome);

/** STORY-1, ready to merge, and its feature checked out in a folder of its own. */
async function apart(remote = false) {
  await m.start({ remote });
  w.repo.git(w.repo.main, "worktree", "add", "-q", folder(), FEATURE_BRANCH);
  await proven();
}
/** Deletes everything in the feature's folder but `.git`, with a copy of it aside. */
async function empty() {
  await cp(folder(), aside(), { recursive: true });
  for (const name of await readdir(folder())) if (name !== ".git") await rm(join(folder(), name), GONE);
  await w.settle();
}
/** Puts back what `empty` deleted. */
async function putBack() {
  for (const name of await readdir(aside()))
    if (name !== ".git") await cp(join(aside(), name), join(folder(), name), { recursive: true });
}
/** The feature's card as `text`, committed on its branch. */
async function commitCard(text: string) {
  await writeFile(join(folder(), CARD), text);
  w.repo.commit(folder(), "the feature's card");
  await w.settle();
}
const inStatus = async (status: ContainerStatus) =>
  w.repo.write(folder(), { ...parseCard(await w.repo.read(folder(), "FEAT-1")), status });
/** Auto-merge's tries over a few rounds of its timer. */
async function tries(auto: ReturnType<typeof autoMerge>) {
  for (let i = 0; i < 3; i++) {
    await settled(auto);
    w.clock.advance(2 * MINUTE);
  }
  await settled(auto);
}
/** Featra started `times` times, each running a while; the last one still runs. */
async function starts(times: number) {
  const data = await mkdtemp(join(w.repo.root, "data-"));
  for (let start = 1; ; start++) {
    const auto = autoMerge(undefined, data);
    await tries(auto);
    if (start === times) return auto;
    auto.close();
    await auto.idle();
  }
}

describe("a story whose feature's folder is emptied", () => {
  it.each([
    ["on GitHub", true],
    ["on this computer", false],
  ])("waits, tells the Dev Lead once, and merges once the files are back: %s", async (_, remote) => {
    await apart(remote);
    await empty();
    const auto = await starts(2);
    expect(m.notices).toEqual([waiting(emptied())]);
    expect(notMergedOf(await w.read())).toBeNull();
    expect(m.logs[0]).toBe(
      `STORY-1 didn't merge on its own: The folder ${folder()} is missing files from its last commit. Trying again.`,
    );
    expect(isMerged(onFeature())).toBe(false);
    await putBack();
    await tries(auto);
    expect(isMerged(onFeature()), m.logs.join("\n")).toBe(true);
    expect(outcomes()).toEqual(["not merged", "merged"]);
  });

  it.each<ContainerStatus>(["cancelled", "done"])(
    "isn't tried when the feature was committed as %s",
    async (status) => {
      await apart();
      await inStatus(status);
      w.repo.commit(folder(), "ended");
      await empty();
      await starts(1);
      expect({ notices: m.notices, logs: m.logs }).toEqual({ notices: [], logs: [] });
    },
  );
});

describe("a story whose feature's folder is missing", () => {
  it("is told of once, however often Featra starts again", async () => {
    await apart();
    await move(folder(), aside());
    await starts(3);
    expect(m.notices).toEqual([waiting(missingForAgent(folder()))]);
  });

  it("names the feature's card too when that can't be read, once, and merges once both are right again", async () => {
    await apart();
    const text = await w.repo.read(folder(), "FEAT-1");
    await commitCard("---\nid: FEAT-1\nstatus: [\n---\n");
    await move(folder(), aside());
    const auto = await starts(2);
    expect(m.notices).toEqual([waiting(unreadable())]);
    expect(isMerged(onFeature())).toBe(false);
    await bringBack(aside(), folder());
    await commitCard(text);
    await tries(auto);
    expect(isMerged(onFeature()), m.logs.join("\n")).toBe(true);
    expect(outcomes()).toEqual(["not merged", "merged"]);
  });

  it("says nothing when its card can't be read there, and main has it as cancelled", async () => {
    await apart();
    await commitCard("---\nid: FEAT-1\nstatus: [\n---\n");
    await move(folder(), aside());
    await w.repo.write(w.repo.main, { ...parseCard(await w.repo.read(w.repo.main, "FEAT-1")), status: "cancelled" });
    await starts(1);
    expect({ notices: m.notices, logs: m.logs }).toEqual({ notices: [], logs: [] });
  });
});
