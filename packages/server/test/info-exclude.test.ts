/** What Featra adds to a repository's `info/exclude` never costs a line that is there (BUG-95). A real repository. */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { runGit } from "../src/git-run.ts";
import { excludeInGit } from "../src/info-exclude.ts";
import { cardRepo, type CardRepo } from "./card-repo.ts";

let repo: CardRepo;
beforeEach(async () => {
  repo = await cardRepo();
});
afterEach(() => repo.dispose());

const file = () => join(repo.main, ".git", "info", "exclude");
const exclude = (pattern: string) =>
  excludeInGit((dir, args, options) => runGit("git", dir, args, options), repo.main, pattern);

it("keeps every line when many are added at once", async () => {
  await writeFile(file(), "/mine\n");
  const patterns = Array.from({ length: 30 }, (_, i) => `/folder-${i}`);
  await Promise.all(patterns.map(exclude));
  const lines = (await readFile(file(), "utf8")).split("\n").filter(Boolean);
  expect(lines.toSorted()).toEqual(["/mine", ...patterns].toSorted());
});

it("leaves a line that isn't UTF-8, with no newline at its end, as it is", async () => {
  const mine = Buffer.from("/caf\u00e9", "latin1");
  await writeFile(file(), mine);
  await exclude("/added");
  await exclude("/added");
  expect(await readFile(file())).toEqual(Buffer.concat([mine, Buffer.from("\n/added\n")]));
});
