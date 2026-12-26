/**
 * BUG-99: what happens to a checkout while Featra reads it, before it writes the card, and the guards that keep the
 * user's index theirs. Real git, worktrees and scanner; the disk is changed between two of the gits Featra runs
 * (git-moments.ts), never by timing.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { serializeCard } from "@featra/work-format";
import { BRANCH, commitWorld, PATH } from "./card-commit-world.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";
import { onceRead, type Moment } from "./git-moments.ts";

withoutInheritedGitConfig();

const w = commitWorld();
const { git, tip, status, file, read, write, writeWith, committed } = w;
const INDEXED: Moment = (args, env) => args[0] === "update-index" && !env["GIT_INDEX_FILE"];
const mainIndex = () => w.repo.git(w.repo.main, "ls-files", "-s");

/** Writes the card with `act` once Featra has read the checkout; why it was refused, with the branch where it was. */
async function refusedOnceRead(act: () => void): Promise<string> {
  const at = onceRead(act);
  const said = await write(at.run);
  expect(at.fired).toBe(true);
  expect(tip()).toBe(w.old);
  return said ?? "it was committed";
}

/** A branch `elsewhere` whose card is `text`, or that has none. */
function elsewhere(text: string | null) {
  git("switch", "-q", "-c", "elsewhere");
  if (text === null) git("rm", "-q", PATH);
  else writeFileSync(file(), text);
  git("commit", "-qam", "elsewhere");
  git("switch", "-q", BRANCH);
}

/** The branch in a worktree inside the project's own folder, where a git that finds no `.git` finds the project's. */
async function nested() {
  w.repo.git(w.repo.main, "worktree", "remove", "--force", w.side);
  w.side = join(w.repo.main, "trees", "side");
  w.repo.git(w.repo.main, "worktree", "add", "-q", w.side, BRANCH);
  await read();
}

const loseGit = () => rmSync(join(w.side, ".git"));

describe("a card that changes while Featra reads its checkout (BUG-99)", () => {
  it("isn't written over: the write is refused, and the edit stays", async () => {
    const edited = serializeCard({ ...w.look.card, title: "Renamed by hand" });
    expect(await refusedOnceRead(() => writeFileSync(file(), edited))).toBe("The card changed meanwhile. Try again.");
    expect(readFileSync(file(), "utf8")).toBe(edited);
  });

  it("isn't put back when it is deleted: the write is refused", async () => {
    expect(await refusedOnceRead(() => rmSync(file()))).toContain("was deleted meanwhile");
    expect(existsSync(file())).toBe(false);
  });
});

describe("a checkout that switches to another branch while Featra reads it (BUG-99)", () => {
  it.each([
    ["has no such card", null],
    ["has another card there", "someone else's text\n"],
  ])("refuses the write and leaves the other branch clean when it %s", async (_name, text) => {
    elsewhere(text);
    const said = await refusedOnceRead(() => void git("switch", "-q", "elsewhere"));
    expect(said).toContain(`isn't on ${BRANCH} any more`);
    expect(status()).toBe("");
    expect(existsSync(file()) ? readFileSync(file(), "utf8") : null).toBe(text);
  });
});

describe("the user's index (BUG-99)", () => {
  it("keeps the card they stage in a merge begun before the index takes Featra's", async () => {
    git("switch", "-q", "-c", "theirs");
    writeFileSync(join(w.side, "other.txt"), "theirs\n");
    git("commit", "-qam", "theirs");
    git("switch", "-q", BRANCH);
    writeFileSync(join(w.side, "other.txt"), "ours\n");
    git("commit", "-qam", "ours");
    await read();
    let staged = "";
    const said = await writeWith(
      (args) => args[0] === "commit-tree",
      () => {
        expect(() => git("merge", "theirs")).toThrow("Command failed");
        writeFileSync(file(), "resolved by hand\n");
        git("add", PATH);
        staged = git("ls-files", "-s");
      },
    );
    expect(said).toContain("in the middle of a merge");
    expect(tip()).toBe(w.old);
    expect(git("ls-files", "-s")).toBe(staged);
    expect(git("show", `:${PATH}`)).toBe("resolved by hand");
  });

  it("isn't the project folder's when a worktree inside it loses its .git", async () => {
    await nested();
    const before = mainIndex();
    expect(await writeWith(INDEXED, loseGit)).toBeNull();
    expect(mainIndex()).toBe(before);
    expect(committed()).toBe(w.text);
  });

  it("isn't the project folder's then either when the branch has the card already", async () => {
    await nested();
    expect(await write()).toBeNull();
    const has = w.text;
    writeFileSync(file(), `${has}\n\n`);
    await read();
    w.text = has;
    const before = mainIndex();
    expect(await writeWith(INDEXED, loseGit)).toBeNull();
    expect(mainIndex()).toBe(before);
    expect(tip()).toBe(w.old);
  });
});
