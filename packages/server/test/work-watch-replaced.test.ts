/**
 * A card that is replaced rather than rewritten, and a branch, which git replaces at every commit, show each time
 * (BUG-119). The real scanner, watches and git, with this system's own file watcher: Linux's is the one that went deaf.
 */
import { rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { serializeCard, type WorkList } from "@featra/work-format";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner } from "../src/work-scan.ts";
import { createWorkWatches } from "../src/work-watch.ts";
import { card, cardPath, cardRepo, type CardRepo } from "./card-repo.ts";
import { untimedLog } from "./untimed-log.ts";
import { until } from "./until.ts";

const scanner = createScanner(createRepoGit());
const logged: string[] = [];
const watches = createWorkWatches(scanner, untimedLog(logged));
let repo: CardRepo;

beforeAll(async () => {
  repo = await cardRepo();
  await repo.write(repo.main, card("FEAT-1", "feature", null, "draft"));
  repo.commit(repo.main, "plan");
});

afterAll(async () => {
  watches.close();
  await scanner.close();
  await repo.dispose();
});

const text = (title: string) => serializeCard(card("FEAT-1", "feature", null, "draft", { title }));
const titles = (list: WorkList) => list.epics.flatMap((e) => e.features.map((f) => f.title));

it("shows each save of a card that is replaced, and each edit after it", async () => {
  let shown: string[] = [];
  const { stop } = await watches.watch(repo.main, (list) => (shown = titles(list)));
  const file = join(repo.main, cardPath("FEAT-1"));
  for (const title of ["One", "Two", "Three"]) {
    await writeFile(`${file}.tmp`, text(title));
    await rename(`${file}.tmp`, file);
    await until(() => shown.includes(title));
  }
  for (const title of ["Four", "Five"]) {
    await writeFile(file, text(title));
    await until(() => shown.includes(title));
  }
  expect(shown).toEqual(["Five"]);
  stop();
});

it("shows each of several commits on the same branch", async () => {
  let head: string | undefined;
  const { stop } = await watches.observe(
    repo.main,
    (scan) => scan?.collected.git.branches.find((b) => b.name === "main")?.head,
    (value) => (head = value),
  );
  for (let i = 0; i < 3; i++) {
    repo.git(repo.main, "commit", "-q", "--allow-empty", "-m", `empty ${i}`);
    const tip = repo.git(repo.main, "rev-parse", "HEAD");
    await until(() => head === tip);
  }
  expect(head).toBe(repo.git(repo.main, "rev-parse", "main"));
  stop();
});
