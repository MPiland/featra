/**
 * Putting a stale copy back is seen by nobody halfway (BUG-95): git is held in the middle of writing the copy, by a
 * smudge filter that waits, and the project is scanned then. A real repository, git and scanner.
 */
import { existsSync } from "node:fs";
import { appendFile, chmod, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { until } from "@featra/tooling/waits";
import { parseCard, serializeCard } from "@featra/work-format";
import { createCopyActions } from "../src/copy-actions.ts";
import { runGit } from "../src/git-run.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner } from "../src/work-scan.ts";
import { card, cardPath, cardRepo, type CardRepo } from "./card-repo.ts";

/** `path` for a shell. */
const sh = (path: string) => `'${path.replaceAll("\\", "/")}'`;
const PATH = cardPath("STORY-1");
const KEY = `main|${PATH}`;
const CHANGED = "The card changed meanwhile. Try again.";
const base = card("STORY-1", "story", "FEAT-1", "Ready");
const edited = { ...base, title: "Edited in main" };

let scanner: ReturnType<typeof createScanner>;
let repo: CardRepo;
let tree: string;
let go: string;

const actionsWith = (platform = runGit) =>
  createCopyActions({
    git: createRepoGit("git", platform),
    scan: scanner.scan,
    now: () => new Date("2026-11-05T12:00:00Z"),
  });

beforeEach(async () => {
  scanner = createScanner(createRepoGit());
  repo = await cardRepo();
  go = join(repo.root, "go");
  await repo.write(repo.main, card("FEAT-1", "feature", null, "active"));
  await repo.write(repo.main, base);
  repo.commit(repo.main, "plan");
  repo.git(repo.main, "branch", "feature/1");
  await repo.commitOn(
    "feature/1",
    (t) => repo.write(t, card("FEAT-1", "feature", null, "active", { notes: "started" })),
    "start",
  );
  tree = repo.worktree("story-1", "story-1", "feature/1");
});

afterEach(async () => {
  // Lets a git that a failed test left waiting end.
  await writeFile(go, "");
  await scanner.close();
  await repo.dispose();
});

const file = () => repo.file(repo.main, "STORY-1");
const status = () => repo.git(repo.main, "status", "--porcelain");
const staleKeys = async () => (await scanner.list(repo.main)).stale.map((s) => s.key);

/** Runs `act`, and `during` while git is writing the card's committed version. */
async function whileGitWrites<T>(act: () => Promise<T>, during: () => Promise<void>): Promise<T> {
  const writing = join(repo.root, "writing");
  const smudge = `: > ${sh(writing)}; until [ -e ${sh(go)} ]; do sleep 0.02; done; cat`;
  repo.git(repo.main, "config", "filter.hold.smudge", smudge);
  await appendFile(join(repo.main, ".git", "info", "attributes"), "*.md filter=hold\n");
  const acting = act();
  try {
    await until(() => existsSync(writing));
    await during();
  } finally {
    // Git ends before anything here fails the test, so none is left waiting for a folder that is gone.
    await writeFile(go, "");
    await acting;
  }
  return acting;
}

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
    error: "Can't apply the copy: git restore failed: fatal: no",
  });
  expect(parseCard(await repo.read(tree, "STORY-1"))).toEqual(base);
  expect(await repo.read(repo.main, "STORY-1")).toBe(serializeCard(edited));
});
