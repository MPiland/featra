/**
 * Abandoning a story in the middle of a rebase or a search (BUG-98): what its folder has is shown first, what is new
 * there after the last look keeps it, and it goes once confirmed. A start that is taken back is here too. The real
 * abandon, start, scanner and watches, and real git; the chat manager and the clock are faked.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ABANDON_MESSAGES, parseCard, warningLines } from "@featra/work-format";
import { runGit } from "../src/git-run.ts";
import { REMOVE_NOTES } from "../src/merge-git.ts";
import { card, cardPath } from "./card-repo.ts";
import { mergePuttingAside } from "./nested-site.ts";
import { abandonWorld, FEATURE_BRANCH, STORY_BRANCH } from "./story-abandon-world.ts";
import { storyCard } from "./story-prs-world.ts";
import { startStory2 } from "./story-start.ts";
import { rebaseInSearch, stops } from "./unfinished-states.ts";

const OWN = "the story itself (unfinished merge or update)";

describe("abandoning a story in the middle of a rebase", () => {
  const a = abandonWorld();
  const { m } = a;
  const { w } = m;

  async function rebasing() {
    await a.start({ remote: false });
    await m.verified();
    w.repo.commit(w.tree, "its card");
    await writeFile(join(w.tree, "work.txt"), "changed\n");
    stops(m, "rebase", "-q", "--autostash", "--force-rebase", "-x", "false", "HEAD~1");
    await writeFile(join(w.tree, "new.txt"), "mine\n");
  }

  it("says what its folder has, asks again when that changed, and removes it once confirmed", async () => {
    await rebasing();
    const first = await a.check();
    expect(first).toMatchObject({ files: ["new.txt"], nested: [OWN], branch: STORY_BRANCH });
    await a.commitInTree("new.txt", "made while rebasing");
    await expect(a.abandon(true, first.token)).rejects.toThrow(ABANDON_MESSAGES.changed("STORY-1"));
    expect(a.treeExists()).toBe(true);
    const warning = await a.check();
    expect(warning.unpushed.join("\n")).toMatch(/made while rebasing/);
    expect(warningLines(warning).risks).toContain(`Work in its folder that may not be saved anywhere else: ${OWN}`);
    await expect(a.abandon(true, warning.token)).resolves.toMatchObject({ remains: [] });
    expect({ folder: a.treeExists(), branch: m.hasBranch(STORY_BRANCH) }).toEqual({ folder: false, branch: false });
    expect(a.cardOn(FEATURE_BRANCH)?.status).toBe("Cancelled");
  });

  it("lists its card when that was changed there, which is kept nowhere else", async () => {
    await rebasing();
    await w.repo.write(w.tree, storyCard("In Review", { title: "Changed while rebasing" }));
    expect((await a.check()).files.toSorted()).toEqual([cardPath("STORY-1"), "new.txt"]);
  });

  it("asks again when only a commit was made since the warning", async () => {
    await rebasing();
    const { token } = await a.check();
    w.repo.git(w.tree, "commit", "-q", "--allow-empty", "-m", "no file changed");
    await expect(a.abandon(true, token)).rejects.toThrow(ABANDON_MESSAGES.changed("STORY-1"));
    expect(a.treeExists()).toBe(true);
  });

  it("keeps the folder when a commit is made there after the last look", async () => {
    await rebasing();
    const { token } = await a.check();
    m.onRetire = () => a.commitInTree("late.txt", "made late");
    await expect(a.abandon(true, token)).resolves.toMatchObject({
      remains: [
        `The story's folder ${w.tree} has new commits, so it's still there.`,
        REMOVE_NOTES.branch(STORY_BRANCH),
      ],
    });
    expect({ folder: a.treeExists(), branch: m.hasBranch(STORY_BRANCH) }).toEqual({ folder: true, branch: true });
    expect(w.repo.git(w.tree, "log", "-1", "--format=%s").trim()).toBe("made late");
  });

  it("keeps the folder when the commits there can't be read any more", async () => {
    await rebasing();
    const { token } = await a.check();
    m.onRetire = async () => {
      m.gitRun = async (...args) =>
        args[2][0] === "log" && args[1] === w.tree ? { code: 128, stdout: "", stderr: "fatal: no" } : runGit(...args);
    };
    await expect(a.abandon(true, token)).resolves.toMatchObject({
      remains: [REMOVE_NOTES.folder(w.tree), REMOVE_NOTES.branch(STORY_BRANCH)],
    });
    expect(a.treeExists()).toBe(true);
  });

  it("finds the folder of a rebase begun in a search, and takes it too", async () => {
    await a.start({ remote: false });
    w.repo.commit(w.tree, "its card");
    await a.commitInTree("one.txt", "one");
    await a.commitInTree("two.txt", "two");
    rebaseInSearch(m);
    const warning = await a.check();
    expect(warning).toMatchObject({ nested: [OWN], branch: STORY_BRANCH });
    await expect(a.abandon(true, warning.token)).resolves.toMatchObject({ remains: [] });
    expect({ folder: a.treeExists(), branch: m.hasBranch(STORY_BRANCH) }).toEqual({ folder: false, branch: false });
  });

  it("keeps the folder and the branch, and says so, when git can't remove it", async () => {
    await rebasing();
    const { token } = await a.check();
    m.gitRun = async (...args) => {
      if (args[2].includes("remove")) return { code: 128, stdout: "", stderr: "fatal: no" };
      return runGit(...args);
    };
    await expect(a.abandon(true, token)).resolves.toMatchObject({
      remains: [REMOVE_NOTES.folder(w.tree), REMOVE_NOTES.branch(STORY_BRANCH)],
    });
    expect({ folder: a.treeExists(), branch: m.hasBranch(STORY_BRANCH) }).toEqual({ folder: true, branch: true });
  });

  it("takes a folder in the middle of a search with it too", async () => {
    await a.start({ remote: false });
    await a.commitInTree("one.txt", "one");
    await a.commitInTree("two.txt", "two");
    w.repo.git(w.tree, "bisect", "start", "HEAD", "HEAD~2");
    await expect(a.abandon(true, (await a.check()).token)).resolves.toMatchObject({ remains: [] });
    expect({ folder: a.treeExists(), branch: m.hasBranch(STORY_BRANCH) }).toEqual({ folder: false, branch: false });
  });

  it("keeps the folder of a start that is taken back in the middle of a merge", async () => {
    await a.start({ remote: false });
    await w.repo.write(w.repo.main, card("STORY-2", "story", "FEAT-1", "Ready"));
    await w.settle();
    const made = await startStory2(w);
    w.repo.commit(made.cwd, "begun");
    await writeFile(join(made.cwd, "feature.txt"), "changed\n");
    mergePuttingAside(w.repo, made.cwd);
    const notes = await made.undo();
    expect(notes[0]).toBe(
      `The story's folder ${made.cwd} is still there. It has work that may not be saved anywhere else: ${OWN}.`,
    );
    expect(notes[1]).toMatch(/featra\/story-2/);
    expect(w.repo.git(made.cwd, "show", "MERGE_AUTOSTASH:feature.txt")).toBe("changed");
    expect(parseCard(await w.repo.read(made.cwd, "STORY-2")).id).toBe("STORY-2");
  });
});
