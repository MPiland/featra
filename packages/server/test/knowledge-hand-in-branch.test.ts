/**
 * STORY-97 re-review: a bug hands in too. Featra starts only stories in worktrees, so a bug filed on a feature has no
 * checkout of its own: its hand-in is one commit on the feature's branch, the files and the card or nothing, and no
 * working copy (the user's folder, a feature's checkout, a story's worktree) changes. A real git repository with a
 * started feature, a bug filed through the window socket as Work files one, the real agent socket, card lane and
 * work-format rules; only the Agent SDK and the clock are faked.
 */
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handInOf, parseCard } from "@featra/work-format";
import { HAND_IN_ERRORS, handInMessage } from "../src/knowledge-hand-in.ts";
import { card } from "./card-repo.ts";
import { storyWorld, type Client, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let lead: Client;
let bug: string;
let feature: string;
const text = (tree: string, file: string) => readFile(join(tree, file), "utf8").catch(() => null);
const git = (...args: string[]) => w.repo.git(w.repo.main, ...args).trim();
/** Every working copy of the repository: the user's folder first, then each worktree. */
const copies = () =>
  git("worktree", "list", "--porcelain")
    .split("\n")
    .flatMap((l) => (l.startsWith("worktree ") ? [l.slice("worktree ".length)] : []));
/** The bug's card on the feature's branch. */
const bugCard = () => {
  const name = git("ls-tree", "--name-only", `${feature}:.featra/cards`)
    .split("\n")
    .find((n) => n.startsWith(`${bug}-`));
  return parseCard(git("show", `${feature}:.featra/cards/${name ?? ""}`));
};

async function handIn(agent: Client, params: Record<string, unknown>) {
  const id = Math.floor(Math.random() * 1e9);
  agent.socket.send({ id, method: "knowledge.handIn", params });
  return agent.socket.next((f) => f.id === id);
}
const NOTE = { kind: "note", topic: "Focus", note: "The composer takes focus back after a send." } as const;
const DECISION = { kind: "decision", decision: "Refocus after a send", why: "Typing goes on.", rejected: [] } as const;

beforeAll(async () => {
  w = await storyWorld({ drafted: true, config: "knowledge: edit\n" });
  lead = await w.agentOf(w.drafter);
  // A story started, so a worktree is there to stay untouched as well.
  await w.spawnAs({ agent: lead }, "STORY-5");
  const filed = await w.window.ask("bug.file", {
    dir: w.dir,
    title: "Lost focus",
    description: "",
    cause: "FEAT-2",
    placement: "feature:FEAT-2",
  });
  bug = (filed.result as { id: string }).id;
  feature = git("for-each-ref", "--format=%(refname:short)", "refs/heads/feature/").split("\n")[0]!;
});
afterAll(() => w.close());

describe("a bug with no worktree of its own", () => {
  it("hands in by one commit on its feature's branch, with the files and the card, and no checkout changes", async () => {
    const tip = git("rev-parse", feature);
    const status = copies().map((c) => w.repo.git(c, "status", "--porcelain"));
    expect(copies().length).toBeGreaterThan(1);
    expect(await handIn(lead, { card: bug, changes: [NOTE, DECISION] })).toMatchObject({
      ok: true,
      result: { card: bug, state: "written", files: ["NOTES.md", "decisions.md"], kept: 2, already: [] },
    });
    expect(git("rev-parse", `${feature}~1`)).toBe(tip);
    expect(git("log", "-1", "--format=%s", feature)).toBe(handInMessage(bug));
    expect(git("show", `${feature}:NOTES.md`)).toContain("- **Focus** — The composer takes focus back after a send.");
    expect(git("show", `${feature}:decisions.md`)).toContain("Refocus after a send");
    expect(handInOf(bugCard())?.written.map((c) => c.change)).toEqual([NOTE, DECISION]);
    for (const copy of copies()) expect((await text(copy, "NOTES.md")) ?? "").not.toContain("Focus");
    expect(copies().map((c) => w.repo.git(c, "status", "--porcelain"))).toEqual(status);
  });

  it("is refused while its branch is checked out, and nothing changes there or on the branch", async () => {
    const home = git("branch", "--show-current");
    const tip = git("rev-parse", feature);
    const note = { kind: "note", topic: "Checked out", note: "Nowhere to go." };
    w.repo.git(w.repo.main, "checkout", feature);
    try {
      const status = git("status", "--porcelain");
      const answered = await handIn(lead, { card: bug, changes: [note] });
      // A bug is never started in a worktree, so it is offered only switching that folder (STORY-97 final review).
      expect(answered).toMatchObject({ ok: false, error: HAND_IN_ERRORS.bugCheckedOut(bug, feature, w.repo.main) });
      expect(HAND_IN_ERRORS.bugCheckedOut(bug, feature, w.repo.main)).not.toContain("worktree");
      expect(git("rev-parse", feature)).toBe(tip);
      expect(git("status", "--porcelain")).toBe(status);
      for (const copy of copies()) expect((await text(copy, "NOTES.md")) ?? "").not.toContain("Checked out");
    } finally {
      w.repo.git(w.repo.main, "checkout", "--force", home);
      await writeFile(join(w.dir, ".featra", "config.yaml"), "version: 1\nknowledge: edit\n");
      await rm(join(w.repo.main, "NOTES.md"), { force: true });
    }
  });

  it("under Propose edits commits only the card, the list waiting on it", async () => {
    await writeFile(join(w.dir, ".featra", "config.yaml"), "version: 1\nknowledge: propose\n");
    const notes = git("show", `${feature}:NOTES.md`);
    const later = { kind: "note", topic: "Later", note: "Waits for review." } as const;
    expect(await handIn(lead, { card: bug, changes: [later] })).toMatchObject({
      ok: true,
      result: { state: "pending", files: [], kept: 1 },
    });
    expect(git("show", `${feature}:NOTES.md`)).toBe(notes);
    expect(git("diff", "--name-only", `${feature}~1`, feature).split("\n")).toEqual([
      expect.stringMatching(new RegExp(`^\\.featra/cards/${bug}-`)),
    ]);
    expect(handInOf(bugCard())?.pending.map((c) => c.change)).toEqual([later]);
  });

  // STORY-97 final review: a folder of the commit that is a link (docs, mode 120000) can't be followed without a
  // checkout, and writing under it would replace the link: the hand-in is refused as a link, not with git's error.
  it("is refused when a folder it would write under is a link in the commit, and the branch doesn't move", async () => {
    await writeFile(join(w.dir, ".featra", "config.yaml"), "version: 1\nknowledge: edit\n");
    const tmp = join(w.repo.root, "link-commit");
    git("worktree", "add", "-q", "--detach", tmp, feature);
    const t = (...args: string[]) => w.repo.git(tmp, ...args).trim();
    await writeFile(join(tmp, "target.txt"), "../elsewhere");
    t("rm", "-r", "-q", "--cached", "--ignore-unmatch", "docs");
    t("update-index", "--add", "--cacheinfo", `120000,${t("hash-object", "-w", "target.txt")},docs`);
    t("commit", "-q", "-m", "docs is a link");
    git("update-ref", `refs/heads/${feature}`, t("rev-parse", "HEAD"));
    git("worktree", "remove", "--force", tmp);
    const tip = git("rev-parse", feature);
    expect(git("ls-tree", feature, "docs")).toMatch(/^120000 blob /);

    const adr = { kind: "adr", title: "Hand-ins", context: "C.", decision: "D.", consequences: "E." };
    expect(await handIn(lead, { card: bug, changes: [adr] })).toMatchObject({
      ok: false,
      error: HAND_IN_ERRORS.outside("docs"),
    });
    expect(git("rev-parse", feature)).toBe(tip);
  });

  // STORY-97 final review: a bug on the base branch, which the project's own folder has checked out, has nowhere to
  // go: that folder isn't switched away for a hand-in, and a bug has no worktree. It is refused plainly, saying why.
  it("on the base branch checked out in the project's folder is refused plainly, and nothing changes", async () => {
    // A feature the lead drafted and nobody has started yet: its cards, the bug's too, live on main.
    await w.repo.write(w.repo.main, {
      ...card("FEAT-3", "feature", null, "approved"),
      extra: { "drafted-by": w.drafter },
    });
    await w.repo.write(w.repo.main, card("BUG-90", "bug", "FEAT-3", "New"));
    w.repo.commit(w.repo.main, "a bug on main");
    const tip = git("rev-parse", "main");
    const status = git("status", "--porcelain");
    const answered = await handIn(lead, { card: "BUG-90", changes: [NOTE] });
    expect(answered).toMatchObject({ ok: false, error: HAND_IN_ERRORS.bugOnBase("BUG-90", "main") });
    expect(HAND_IN_ERRORS.bugOnBase("BUG-90", "main")).not.toMatch(/Switch|start BUG-90/);
    expect(git("rev-parse", "main")).toBe(tip);
    expect(git("status", "--porcelain")).toBe(status);
  });
});
