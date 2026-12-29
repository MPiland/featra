/**
 * BUG-134: starting a feature or a story tells git, in the clone's own `info/exclude`, to leave out the temporary file
 * Featra saves through, so an agent's `git add -A` never commits it. The real starts and scanner on real repositories;
 * only the chat manager and the clock are faked.
 */
import { readFile, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { TEMP_FILES, tempFor } from "../src/atomic-write.ts";
import { card } from "./card-repo.ts";
import { BRANCH, startFixture } from "./feature-start-fixture.ts";
import { mergeWorld } from "./story-merge-world.ts";
import { startStory2 } from "./story-start.ts";

const excludeOf = (main: string) => join(main, ".git", "info", "exclude");
const linesOf = async (main: string) => (await readFile(excludeOf(main), "utf8")).split("\n").filter(Boolean);
/** The user's own lines, one of them wider than Featra's. */
const MINE = ["# mine", "/notes/", ".*.featra-tmp"];
const writeMine = (main: string) => writeFile(excludeOf(main), `${MINE.join("\n")}\n`);
/**
 * Has a file where the `info` folder goes, so `info/exclude` can't be written, whoever runs this (root too). Git takes it
 * as having none, and works on; one it finds but can't read, such as a folder, makes git itself fail on Linux.
 */
async function block(main: string) {
  await rm(dirname(excludeOf(main)), { recursive: true, force: true });
  await writeFile(dirname(excludeOf(main)), "");
}
const LOGGED = /^Git couldn't be told to leave out Featra's temporary files: \S/;

describe("starting a feature", () => {
  const { f, s, branches, approved } = startFixture();
  const main = () => f.repo.main;

  it("adds the one line, after the user's, which stay", async () => {
    const feature = await approved();
    await writeMine(main());
    await s.starts.start(main(), feature, "user");
    expect(await linesOf(main())).toEqual([...MINE, TEMP_FILES]);
  });

  it("goes on when the file can't be written, and logs why", async () => {
    const feature = await approved();
    await block(main());
    await expect(s.starts.start(main(), feature, "user")).resolves.toEqual({ branch: BRANCH });
    expect(branches()).toContain(BRANCH);
    expect(s.logged).toEqual([expect.stringMatching(LOGGED)]);
  });
});

describe("starting a story", () => {
  const m = mergeWorld();
  const { w } = m;
  const start = async () => {
    await m.start({ remote: false });
    await w.repo.write(w.repo.main, card("STORY-2", "story", "FEAT-1", "Ready"));
    await w.settle();
  };

  it("adds the line once, so an agent's add of everything leaves the temporary file out", async () => {
    await start();
    await writeFile(excludeOf(w.repo.main), `/notes/\n${TEMP_FILES}\n`);
    const { cwd } = await startStory2(w);
    expect(await linesOf(w.repo.main)).toEqual(["/notes/", TEMP_FILES, ".claude/"]);
    const temp = tempFor(join(cwd, "card.md"));
    await writeFile(temp, "half\n");
    await writeFile(join(cwd, ".notes.featra-tmp"), "mine\n");
    w.repo.git(cwd, "add", "-A");
    const staged = w.repo.git(cwd, "diff", "--cached", "--name-only");
    expect(staged).toContain(".notes.featra-tmp");
    expect(staged).not.toContain(basename(temp));
  });

  it("adds it in a clone that hasn't got it", async () => {
    await start();
    await writeMine(w.repo.main);
    await startStory2(w);
    expect(await linesOf(w.repo.main)).toEqual([...MINE, ".claude/", TEMP_FILES]);
  });
});
