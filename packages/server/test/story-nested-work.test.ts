/**
 * BUG-93, end to end on the server: a story merged, abandoned or taken back after a failed start while a repository or
 * another worktree inside its folder has work that exists nowhere else. The real merge, settle, abandon, start, scanner
 * and card lane, and real git; GitHub is the fake `gh` over a bare remote, and the chat manager and the clock are faked.
 */
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ABANDON_MESSAGES, CANCELLED, isMerged, parseCard, warningLines } from "@featra/work-format";
import { runGit } from "../src/git-run.ts";
import { REMOVE_NOTES } from "../src/merge-git.ts";
import { card } from "./card-repo.ts";
import { isRemoval } from "./held-folder.ts";
import { mergePuttingAside } from "./nested-site.ts";
import { comeBack, goWrong } from "./sign-in-trouble.ts";
import { abandonWorld, FEATURE_BRANCH, PR, STORY_BRANCH } from "./story-abandon-world.ts";
import { startStory2 } from "./story-start.ts";

const a = abandonWorld();
const { m } = a;
const { w } = m;

const push = () => w.repo.git(w.tree, "push", "-q", "origin", STORY_BRANCH);
const nested = (name: string) => join(w.tree, ".claude", name);
const kept = (folder: string, named: string) =>
  `The story's folder ${folder} is still there. It has work that may not be saved anywhere else: ${named}.`;
const branchesStay = [REMOVE_NOTES.branch(STORY_BRANCH), REMOVE_NOTES.remote(STORY_BRANCH)];

/** STORY-1 started, with `.claude/` ignored as Featra has it. */
async function start() {
  await a.start({ remote: true, noGh: true });
  await appendFile(join(w.repo.main, ".git", "info", "exclude"), ".claude/\n");
}

/** A repository of its own at `folder`, with one file. */
async function repository(folder: string) {
  await mkdir(folder, { recursive: true });
  w.repo.git(folder, "init", "-q");
  await writeFile(join(folder, "notes.txt"), "mine\n");
}

/** Another worktree of the project inside the story's folder, with one uncommitted file. */
async function worktree(folder: string) {
  w.repo.git(w.repo.main, "worktree", "add", "-q", "-b", "wip", folder);
  await writeFile(join(folder, "wip.txt"), "mine\n");
}

/** STORY-1's file changed, and put aside by a merge of its own that isn't finished, so git shows no change. */
async function putAside() {
  await writeFile(join(w.tree, "work.txt"), "changed\n");
  mergePuttingAside(w.repo, w.tree);
}
const OWN = "the story itself (unfinished merge or update)";

describe("a story whose own merge put its changes aside (BUG-98)", () => {
  // Changed on purpose: it merged and kept the folder, until the user decided that Merge is refused (2026-12-26).
  it("isn't merged when that was before", async () => {
    await start();
    await m.verified();
    w.repo.commit(w.tree, "its card");
    push();
    m.checked = m.tip(STORY_BRANCH);
    await putAside();
    await expect(m.merges.merge(w.repo.main, "STORY-1")).rejects.toThrow(
      "STORY-1 has an unfinished merge or update. Finish it first.",
    );
    expect(isMerged(parseCard(w.repo.show(w.repo.main, FEATURE_BRANCH, "STORY-1")))).toBe(false);
    expect(w.repo.git(w.tree, "show", "MERGE_AUTOSTASH:work.txt")).toBe("changed");
  });

  it("keeps the whole folder and both branches when a turn did that while it was merged", async () => {
    await start();
    await m.verified();
    w.repo.commit(w.tree, "its card");
    push();
    m.checked = m.tip(STORY_BRANCH);
    m.onRetire = putAside;
    await expect(m.merges.merge(w.repo.main, "STORY-1")).resolves.toEqual({
      remains: [kept(w.tree, OWN), ...branchesStay],
    });
    expect(isMerged(parseCard(w.repo.show(w.repo.main, FEATURE_BRANCH, "STORY-1")))).toBe(true);
    expect(w.repo.git(w.tree, "show", "MERGE_AUTOSTASH:work.txt")).toBe("changed");
  });

  it("says so before it is abandoned, asks again when it appeared since, and removes it once confirmed", async () => {
    await start();
    await m.verified();
    w.repo.commit(w.tree, "its card");
    const before = await a.check();
    await putAside();
    await expect(a.abandon(true, before.token)).rejects.toThrow(ABANDON_MESSAGES.changed("STORY-1"));
    const warning = await a.check();
    expect(warningLines(warning).risks).toContain(`Work in its folder that may not be saved anywhere else: ${OWN}`);
    await expect(a.abandon(true, warning.token)).resolves.toMatchObject({ remains: [] });
    expect(a.treeExists()).toBe(false);
  });
});

describe("merging a story with other work inside its folder", () => {
  it("merges, keeps the whole folder and both branches, and says what it holds (AC1, AC2)", async () => {
    await start();
    await m.verified();
    push();
    await worktree(nested("tree"));
    await repository(nested("own"));
    await expect(m.merges.merge(w.repo.main, "STORY-1")).resolves.toEqual({
      remains: [kept(w.tree, ".claude/own (1 file), .claude/tree (1 file)"), ...branchesStay],
    });
    expect(isMerged(parseCard(w.repo.show(w.repo.main, FEATURE_BRANCH, "STORY-1")))).toBe(true);
    expect(await readFile(join(nested("tree"), "wip.txt"), "utf8")).toBe("mine\n");
    expect(await readFile(join(nested("own"), "notes.txt"), "utf8")).toBe("mine\n");
    expect(await readFile(join(w.tree, "work.txt"), "utf8")).toBe("story\n");
    expect(m.hasBranch(STORY_BRANCH)).toBe(true);
  });

  it("keeps the folder for a file written in the story while it looked inside", async () => {
    await start();
    await m.verified();
    push();
    w.repo.git(w.repo.main, "worktree", "add", "-q", "-b", "wip", nested("tree"));
    let removals = 0;
    m.gitRun = async (...args) => {
      const git = args[2];
      if (git.includes("--git-dir") && git.includes("config")) await writeFile(join(w.tree, "late.txt"), "mine\n");
      if (isRemoval(git)) removals++;
      return runGit(...args);
    };
    await expect(m.merges.merge(w.repo.main, "STORY-1")).resolves.toEqual({
      remains: [REMOVE_NOTES.kept(w.tree), ...branchesStay],
    });
    expect(removals).toBe(0);
    expect(await readFile(join(w.tree, "late.txt"), "utf8")).toBe("mine\n");
  });

  it("removes the folder and what is in it when that has nothing unsaved", async () => {
    await start();
    await m.verified();
    push();
    w.repo.git(w.repo.main, "worktree", "add", "-q", "-b", "wip", nested("tree"));
    await expect(m.merges.merge(w.repo.main, "STORY-1")).resolves.toEqual({ remains: [] });
    expect(m.treeExists()).toBe(false);
    expect(m.hasBranch("wip")).toBe(true);
  });
});

describe("abandoning a story with other work inside its folder", () => {
  it.each([
    ["kept as Cancelled", true],
    ["discarded", false],
  ])("says what will be lost, and removes it once confirmed, %s", async (_, keep) => {
    await start();
    await worktree(nested("tree"));
    const warning = await a.check();
    expect(warningLines(warning).risks).toContain(
      "Work in its folder that may not be saved anywhere else: .claude/tree (1 file)",
    );
    await expect(a.abandon(keep, warning.token)).resolves.toMatchObject({ remains: [] });
    expect(a.treeExists()).toBe(false);
    expect(a.cardOn(FEATURE_BRANCH)?.status).toBe(keep ? CANCELLED : undefined);
  });

  it("asks again when it appeared or changed since", async () => {
    await start();
    const before = await a.check();
    await repository(nested("own"));
    await expect(a.abandon(true, before.token)).rejects.toThrow(ABANDON_MESSAGES.changed("STORY-1"));
    const shown = await a.check();
    await writeFile(join(nested("own"), "more.txt"), "mine\n");
    await expect(a.abandon(true, shown.token)).rejects.toThrow(ABANDON_MESSAGES.changed("STORY-1"));
    expect(await readFile(join(nested("own"), "notes.txt"), "utf8")).toBe("mine\n");
  });

  it("keeps the folder for work that appears after the last look the user's answer is checked against", async () => {
    await start();
    push();
    const { token } = await a.check();
    // Once the card is written, the only worktree list left before the removal is the removal's own first question.
    let written = false;
    let made = false;
    let removals = 0;
    m.gitRun = async (...args) => {
      const git = args[2];
      if (written && !made && git[0] === "worktree" && git[1] === "list") {
        made = true;
        await repository(nested("own"));
      }
      if (isRemoval(git)) removals++;
      const r = await runGit(...args);
      if (git.includes("update-ref") || git.includes("commit")) written = true;
      return r;
    };
    await expect(a.abandon(true, token)).resolves.toMatchObject({
      remains: [kept(w.tree, ".claude/own (1 file)"), ...branchesStay],
    });
    expect({ made, removals }).toEqual({ made: true, removals: 0 });
    expect(await readFile(join(nested("own"), "notes.txt"), "utf8")).toBe("mine\n");
  });
});

/** STORY-1 with its PR open and unsaved work inside its folder. */
async function withPr() {
  await a.start();
  await appendFile(join(w.repo.main, ".git", "info", "exclude"), ".claude/\n");
  await m.verified();
  await repository(nested("own"));
}
/** `gh` fails, for a reason Featra can't tell. */
async function untilUnknown() {
  await goWrong("erroring", w.gh, w.detection);
  w.clock.advance(61_000);
}
async function untilKnown() {
  await comeBack(w.gh, w.detection);
  w.clock.advance(15_000);
  await w.settle();
}
const mine = () => readFile(join(nested("own"), "notes.txt"), "utf8");

describe("a story with other work inside its folder while GitHub can't be checked (BUG-92)", () => {
  it("merges and removes nothing, then merges the PR and keeps the folder", async () => {
    await withPr();
    await untilUnknown();
    const base = m.tip(FEATURE_BRANCH);
    const merge = () => m.merges.merge(w.repo.main, "STORY-1");
    await expect(merge()).rejects.toThrow("Couldn't check GitHub. Try again.");
    expect(m.tip(FEATURE_BRANCH)).toBe(base);
    expect(await mine()).toBe("mine\n");
    await untilKnown();
    const { remains } = await merge();
    expect(remains).toContain(kept(w.tree, ".claude/own (1 file)"));
    expect(await w.callsOf("pr merge")).toHaveLength(1);
    expect(await mine()).toBe("mine\n");
    expect(m.hasBranch(STORY_BRANCH)).toBe(true);
  });

  it("isn't abandoned, then lists the work and closes the PR once confirmed", async () => {
    await withPr();
    const before = await a.check();
    expect(before).toMatchObject({ nested: [".claude/own (1 file)"], pr: PR });
    await untilUnknown();
    await expect(a.abandon(true, before.token)).rejects.toThrow(ABANDON_MESSAGES.noPr("STORY-1"));
    expect(await mine()).toBe("mine\n");
    expect((await w.gh.load()).prs[0]?.state).toBe("OPEN");
    await untilKnown();
    await a.abandon(true, (await a.check()).token);
    expect((await w.gh.load()).prs[0]?.state).toBe("CLOSED");
    expect(a.treeExists()).toBe(false);
  });
});

describe("a story whose start is taken back", () => {
  it("keeps the folder when something put unsaved work in it, with its branch", async () => {
    await a.start({ remote: false });
    await w.repo.write(w.repo.main, card("STORY-2", "story", "FEAT-1", "Ready"));
    await w.settle();
    const made = await startStory2(w);
    await repository(join(made.cwd, ".claude", "own"));
    const notes = await made.undo();
    expect(notes[0]).toBe(kept(made.cwd, ".claude/own (1 file)"));
    expect(notes).toHaveLength(2);
    expect(notes[1]).toMatch(/featra\/story-2/);
    expect(w.repo.git(w.repo.main, "branch", "--list", "featra/story-2*").trim()).not.toBe("");
    expect(await readFile(join(made.cwd, ".claude", "own", "notes.txt"), "utf8")).toBe("mine\n");
  });
});
