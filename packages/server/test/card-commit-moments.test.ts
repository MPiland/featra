/**
 * BUG-99: a card committed where its branch is checked out is always Featra's own text, whatever happens to the file
 * between the write and the commit. Real git, worktrees and scanner; the disk is changed just before one of the gits
 * Featra runs (git-moments.ts), never by timing.
 */
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { serializeCard } from "@featra/work-format";
import { commitWorld, PATH } from "./card-commit-world.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";
import type { Moment } from "./git-moments.ts";

const FIRST: Moment = "the first git after the write";
/** The gits of a write that build its commit, and those that then put it in place: the last one moves the branch. */
const BUILDS: [string, Moment][] = [
  ["its tree is written", (args) => args[0] === "write-tree"],
  ["the commit is made", (args) => args[0] === "commit-tree"],
];
const PLACES: [string, Moment][] = [
  ["the checkout's index takes the card", (args, env) => args[0] === "update-index" && !env["GIT_INDEX_FILE"]],
  ["the branch moves", (args) => args[0] === "update-ref"],
];

withoutInheritedGitConfig();

const w = commitWorld();
const { git, tip, status, file, write, writeWith, hook, committed } = w;

/** Why the write was refused, which left the branch where it was. */
function refusal(said: string | null): string {
  expect(tip()).toBe(w.old);
  return said ?? "it was committed";
}

const deleteCard = () => rmSync(file());
const remove = () => void w.repo.git(w.repo.main, "worktree", "remove", "--force", w.side);

describe("a card's file that goes between the write and the commit (BUG-99)", () => {
  it("isn't deleted from the branch: the write is refused", async () => {
    expect(refusal(await writeWith(FIRST, deleteCard))).toContain("was deleted meanwhile");
    expect(existsSync(file())).toBe(false);
  });

  it.each(BUILDS)(
    "isn't deleted from the branch when it goes before %s: the write is refused",
    async (_name, moment) => {
      expect(refusal(await writeWith(moment, deleteCard))).toContain("was deleted meanwhile");
    },
  );

  it.each(PLACES)("is on the branch as Featra wrote it when it goes before %s", async (_name, moment) => {
    expect(await writeWith(moment, deleteCard)).toBeNull();
    expect(git("diff", "--name-status", w.old, "HEAD")).toBe(`M\t${PATH}`);
    expect(committed()).toBe(w.text);
  });

  it("isn't deleted from the branch when its worktree is half removed, all but its .git file", async () => {
    const end = await writeWith(FIRST, () => {
      for (const name of readdirSync(w.side)) if (name !== ".git") rmSync(join(w.side, name), { recursive: true });
    });
    expect(refusal(end)).toContain("was deleted meanwhile");
    expect(readdirSync(w.side)).toEqual([".git"]);
  });
});

describe("the worktree removed by git while Featra commits a card in it (BUG-99)", () => {
  it("refuses the write, says the folder is gone, and leaves the branch where it was", async () => {
    expect(refusal(await writeWith(FIRST, remove))).toContain("is gone");
    expect(existsSync(w.side)).toBe(false);
  });

  it.each([...BUILDS, ...PLACES])("refuses it when the worktree goes before %s", async (_name, moment) => {
    expect(refusal(await writeWith(moment, remove))).toContain("is gone");
    expect(existsSync(w.side)).toBe(false);
  });
});

describe("a worktree git is halfway through removing (BUG-99)", () => {
  it.each([
    ["its .git file", () => join(w.side, ".git")],
    ["what git keeps of it", () => git("rev-parse", "--absolute-git-dir")],
  ])("refuses the write and says the folder is no longer the project's, without %s", async (_name, part) => {
    const gone = part();
    const said = await writeWith(FIRST, () => rmSync(gone, { recursive: true }));
    expect(refusal(said)).toBe(`${w.side} is no longer one of the project's folders.`);
  });
});

describe("another program that changes the card in between (BUG-99)", () => {
  const THEIRS = "someone else's text\n";
  const overwrite = () => writeFileSync(file(), THEIRS);

  it.each([["the first git", FIRST] as [string, Moment], ...BUILDS, ...PLACES])(
    "is never committed as Featra's, and keeps its text on disk, when it writes before %s",
    async (_name, moment) => {
      expect(await writeWith(moment, overwrite)).toBeNull();
      expect(committed()).toBe(w.text);
      expect(readFileSync(file(), "utf8")).toBe(THEIRS);
      expect(status()).toBe(`M ${PATH}`);
    },
  );

  it("is told to the log, as its version is left uncommitted", async () => {
    expect(await writeWith((args) => args[0] === "update-ref", overwrite)).toBeNull();
    expect(w.logged).toEqual([expect.stringContaining(`${PATH} in ${w.side} was changed by`)]);
  });

  it("keeps its text, and the refusal says so, when a hook then refuses the commit", async () => {
    hook("pre-commit", "echo 'hook says no' >&2\nexit 1");
    const end = await writeWith(FIRST, overwrite);
    expect(refusal(end)).toContain("hook says no");
    expect(end).toContain("Another program changed the card's file meanwhile, so it was left as it is.");
    expect(readFileSync(file(), "utf8")).toBe(THEIRS);
  });

  it("isn't written over when it wrote after Featra read the card: the write is refused", async () => {
    const edited = serializeCard({ ...w.look.card, title: "Renamed by hand" });
    expect(edited).not.toBe(readFileSync(file(), "utf8"));
    writeFileSync(file(), edited);
    expect(refusal(await write())).toContain("changed meanwhile");
    expect(readFileSync(file(), "utf8")).toBe(edited);
  });
});
