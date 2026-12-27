/**
 * What can go wrong as a stale copy is put back (BUG-95): line endings git changes, a card that can't be replaced, an
 * edit at the last moment, and a crash halfway. Real git and scanner; the disk is stood in for only where another
 * program holds a file.
 */
import { chmod, readdir, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseCard, serializeCard } from "@featra/work-format";
import type { AtomicIo } from "../src/atomic-write.ts";
import { runGit } from "../src/git-run.ts";
import { PLAIN } from "../src/plain-error.ts";
import { card, cardPath } from "./card-repo.ts";
import { base, CHANGED, edited, KEY, PATH, staleCopyWorld } from "./stale-copy-world.ts";

const s = staleCopyWorld();
const main = (id = "STORY-1") => s.repo.read(s.repo.main, id);
/** The temporary folders in the checkout, which git doesn't list. */
const leftovers = async () => (await readdir(s.repo.main)).filter((name) => name.endsWith(".featra-tmp"));
const owner = async () => parseCard(await s.repo.read(s.tree, "STORY-1"));

const pause = async () => undefined;
/** A disk where another program holds the file for `times` tries, as Windows says it, with `act` at each. */
function holding(times: number, act: () => Promise<void> = pause): AtomicIo {
  let left = times;
  return {
    pause,
    rename: async (...args: Parameters<typeof rename>): Promise<void> => {
      if (left-- <= 0) return rename(...args);
      await act();
      const [path, dest] = args.map(String);
      throw Object.assign(new Error(EPERM), { code: "EPERM", syscall: "rename", path, dest });
    },
  };
}
const EPERM = "EPERM: operation not permitted, rename";
/** What the user is told of a `file` that `holding` holds. */
const heldWords = (file: string) => (process.platform === "win32" ? PLAIN.held(file) : PLAIN.denied(file));
/** Git, which can't say where its list of what to ignore is. */
const noExclude: typeof runGit = async (command, dir, args, options) =>
  args.includes("info/exclude") ? { code: 1, stdout: "", stderr: "fatal: no" } : runGit(command, dir, args, options);
const NOT_BACK = {
  ok: false,
  applied: true,
  error: "The edit was applied, but the old copy couldn't be put back.",
};

describe.each([
  ["core.autocrlf", async (): Promise<void> => void s.repo.git(s.repo.main, "config", "core.autocrlf", "true")],
  ["eol=crlf", () => writeFile(join(s.repo.main, ".git", "info", "attributes"), "*.md text eol=crlf\n")],
] as const)("a card git last saw with other line endings than %s gives", (_name, set) => {
  it.each(["apply", "discard"] as const)("isn't changed for git after %s, with nothing staged", async (action) => {
    await set();
    await s.repo.write(s.repo.main, edited);
    expect(await s.actions()[action](s.repo.main, KEY)).toEqual({ ok: true });
    expect(await main()).toBe(s.repo.show(s.repo.main, "HEAD", "STORY-1").replaceAll("\n", "\r\n"));
    expect(s.status()).toBe("");
  });

  it("is changed for git after a later edit of the same length", async () => {
    await set();
    await s.repo.write(s.repo.main, edited);
    await s.actions().discard(s.repo.main, KEY);
    await writeFile(s.file(), (await main()).replace("title: STORY-1", "title: STORY-2"));
    expect(s.status()).toBe(`M ${PATH}`);
  });
});

describe("a card that can't be replaced at once", () => {
  it("is put back when it is read-only", async () => {
    await s.repo.write(s.repo.main, edited);
    await chmod(s.file(), 0o444);
    expect(await s.actions().discard(s.repo.main, KEY)).toEqual({ ok: true });
    expect(s.status()).toBe("");
  });

  it("is put back once another program lets it go", async () => {
    await s.repo.write(s.repo.main, edited);
    expect(await s.actions({ copy: holding(3) }).apply(s.repo.main, KEY)).toEqual({ ok: true });
    expect(s.status()).toBe("");
  });

  it("keeps an edit made while it was held", async () => {
    await s.repo.write(s.repo.main, edited);
    const later = { ...edited, title: "Edited once more" };
    const copy = holding(1, () => s.repo.write(s.repo.main, later));
    expect(await s.actions({ copy }).discard(s.repo.main, KEY)).toEqual({
      ok: false,
      error: `Can't discard the copy: ${CHANGED}`,
    });
    expect(await main()).toBe(serializeCard(later));
  });

  it("stays, and the user is told that its edit was applied", async () => {
    await s.repo.write(s.repo.main, edited);
    expect(await s.actions({ copy: holding(99) }).apply(s.repo.main, KEY)).toEqual(NOT_BACK);
    expect((await owner()).title).toBe(edited.title);
    expect(await main()).toBe(serializeCard(edited));
    expect(await leftovers()).toEqual([]);
  });

  it("stays read-only when it can't be put back", async () => {
    await s.repo.write(s.repo.main, edited);
    await chmod(s.file(), 0o444);
    expect(await s.actions({ copy: holding(99) }).apply(s.repo.main, KEY)).toEqual(NOT_BACK);
    expect((await stat(s.file())).mode & 0o200).toBe(0);
    expect(await main()).toBe(serializeCard(edited));
  });

  it.each([
    ["discard", "copy"],
    ["apply", "owner"],
  ] as const)(
    "names the file in plain words when %s can't change the %s's, and logs the system's",
    async (action, whose) => {
      await s.repo.write(s.repo.main, edited);
      const file = whose === "copy" ? s.file() : s.repo.file(s.tree, "STORY-1");
      const error = `Can't ${action} the copy: ${heldWords(file)}`;
      expect(await s.actions({ [whose]: holding(99) })[action](s.repo.main, KEY)).toEqual({ ok: false, error });
      expect(s.logs).toEqual([`Can't ${action} the copy of STORY-1: ${EPERM}`]);
    },
  );

  it("has the reason in the log when only its edit was applied", async () => {
    await s.repo.write(s.repo.main, edited);
    expect(await s.actions({ copy: holding(99) }).apply(s.repo.main, KEY)).toEqual(NOT_BACK);
    expect(s.logs).toEqual([`Can't put back the copy of STORY-1: ${EPERM}`]);
  });

  it("stays with its edit not applied when it is the owner's file that is held", async () => {
    await s.repo.write(s.repo.main, edited);
    expect(await s.actions({ owner: holding(99) }).apply(s.repo.main, KEY)).toMatchObject({
      ok: false,
      error: expect.stringContaining("Can't apply the copy: "),
    });
    expect(await owner()).toEqual(base);
    expect(await main()).toBe(serializeCard(edited));
  });
});

it("keeps a copy never committed that is edited as the owner is written", async () => {
  const mine = { ...card("STORY-9", "story", "FEAT-1", "Ready"), title: "New in main" };
  const held = join(s.repo.root, "held");
  s.repo.git(s.repo.main, "worktree", "add", "-q", held, "feature/1");
  await s.repo.write(held, card("STORY-9", "story", "FEAT-1", "Ready"));
  await s.repo.write(s.repo.main, mine);
  const later = { ...mine, title: "Edited once more" };
  const written = {
    rename: async (...args: Parameters<typeof rename>) => {
      await rename(...args);
      await s.repo.write(s.repo.main, later);
    },
  };
  expect(await s.actions({ owner: written }).apply(s.repo.main, `main|${cardPath("STORY-9")}`)).toEqual(NOT_BACK);
  expect(await main("STORY-9")).toBe(serializeCard(later));
});

it("leaves nothing for git to list when Featra ends halfway", async () => {
  await s.repo.write(s.repo.main, edited);
  const seen: string[] = [];
  // As the owner is written, git's copy waits in the temporary folder.
  const disk: AtomicIo = {
    rename: async (...args) => {
      seen.push(`${(await leftovers()).length} left`, s.status());
      await rename(...args);
    },
  };
  expect(await s.actions({ owner: disk }).apply(s.repo.main, KEY)).toEqual({ ok: true });
  expect(seen).toEqual(["1 left", `M ${PATH}`]);
});

it("is put back even if git can't be told to ignore the temporary folder", async () => {
  await s.repo.write(s.repo.main, edited);
  expect(await s.actions({ git: noExclude }).discard(s.repo.main, KEY)).toEqual({ ok: true });
  expect(s.status()).toBe("");
});
