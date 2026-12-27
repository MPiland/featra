/**
 * Putting a stale copy back is seen by nobody halfway (BUG-95): git is held in the middle of writing the copy, by a
 * smudge filter that waits, and the project is scanned then. A real repository, git and scanner.
 */
import { existsSync } from "node:fs";
import { chmod, readFile, stat, writeFile } from "node:fs/promises";
import { beforeEach, describe, expect, it } from "vitest";
import { parseCard, serializeCard } from "@featra/work-format";
import { runGit } from "../src/git-run.ts";
import { card, cardPath, type CardRepo } from "./card-repo.ts";
import { base, CHANGED, edited, KEY, PATH, staleCopyWorld } from "./stale-copy-world.ts";

const world = staleCopyWorld();
const { file, status, staleKeys, whileGitWrites } = world;
const actionsWith = (git = runGit) => world.actions({ git });
let repo: CardRepo;
let tree: string;
beforeEach(() => {
  ({ repo, tree } = world);
});

describe.each(["apply", "discard"] as const)("%s, while git writes the copy", (action) => {
  it("leaves the copy in its folder and its flag on until it is back", async () => {
    await repo.write(repo.main, edited);
    const result = await whileGitWrites(
      () => actionsWith()[action](repo.main, KEY),
      async () => {
        expect(existsSync(file())).toBe(true);
        expect(await staleKeys()).toEqual([KEY]);
      },
    );
    expect(result).toEqual({ ok: true });
    expect(await repo.read(repo.main, "STORY-1")).toBe(repo.show(repo.main, "HEAD", "STORY-1"));
    expect(await staleKeys()).toEqual([]);
    expect(status()).toBe("");
  });

  it("keeps an edit the user makes meanwhile, and says so", async () => {
    await repo.write(repo.main, edited);
    const owner = await repo.read(tree, "STORY-1");
    const later = { ...edited, title: "Edited once more" };
    const result = await whileGitWrites(
      () => actionsWith()[action](repo.main, KEY),
      () => repo.write(repo.main, later),
    );
    expect(result).toEqual({ ok: false, error: `Can't ${action} the copy: ${CHANGED}` });
    expect(await repo.read(repo.main, "STORY-1")).toBe(serializeCard(later));
    expect(await repo.read(tree, "STORY-1")).toBe(owner);
    expect(status()).toBe(`M ${PATH}`);
  });
});

describe("what comes back", () => {
  it("is the committed version, whatever is staged, with the folder's line endings", async () => {
    repo.git(repo.main, "config", "core.autocrlf", "true");
    await repo.write(repo.main, { ...base, title: "Staged" });
    repo.git(repo.main, "add", PATH);
    await repo.write(repo.main, edited);
    expect(await actionsWith().discard(repo.main, KEY)).toEqual({ ok: true });
    expect(await repo.read(repo.main, "STORY-1")).toBe(
      repo.show(repo.main, "HEAD", "STORY-1").replaceAll("\n", "\r\n"),
    );
    expect(status()).toBe("");
  });

  it.skipIf(process.platform === "win32")("is executable when it is committed so", async () => {
    await chmod(file(), 0o755);
    repo.commit(repo.main, "executable");
    await repo.write(repo.main, edited);
    await chmod(file(), 0o644);
    expect(await actionsWith().discard(repo.main, KEY)).toEqual({ ok: true });
    expect((await stat(file())).mode & 0o111).toBe(0o111);
    expect(status()).toBe("");
  });

  it("is nothing for a copy never committed, unless the user edits it meanwhile", async () => {
    const mine = { ...card("STORY-9", "story", "FEAT-1", "Ready"), title: "New in main too" };
    const later = serializeCard({ ...mine, title: "Edited once more" });
    await repo.write(tree, card("STORY-9", "story", "FEAT-1", "Ready"));
    await repo.write(repo.main, mine);
    const path = repo.file(repo.main, "STORY-9");
    let edits = 1;
    const actions = actionsWith(async (command, dir, args, options) => {
      const run = await runGit(command, dir, args, options);
      if (args[0] === "rm" && edits-- > 0) await writeFile(path, later);
      return run;
    });
    const key = `main|${cardPath("STORY-9")}`;
    expect(await actions.discard(repo.main, key)).toEqual({ ok: false, error: `Can't discard the copy: ${CHANGED}` });
    expect(await readFile(path, "utf8")).toBe(later);
    expect(await actions.discard(repo.main, key)).toEqual({ ok: true });
    expect(existsSync(path)).toBe(false);
  });
});

it("changes neither file when git can't write the copy", async () => {
  await repo.write(repo.main, edited);
  const failing = actionsWith(async (command, dir, args, options) =>
    args.includes("restore") ? { code: 1, stdout: "", stderr: "fatal: no" } : runGit(command, dir, args, options),
  );
  expect(await failing.apply(repo.main, KEY)).toEqual({
    ok: false,
    error: "Can't apply the copy: Git couldn't do its part. It said: fatal: no",
  });
  expect(parseCard(await repo.read(tree, "STORY-1"))).toEqual(base);
  expect(await repo.read(repo.main, "STORY-1")).toBe(serializeCard(edited));
});
