/**
 * The world of the tests on putting a stale copy back (BUG-95): STORY-1's own worktree owns it, and main has a copy to
 * edit. A real repository, git and scanner.
 */
import { existsSync } from "node:fs";
import { appendFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach } from "vitest";
import { until } from "@featra/tooling/waits";
import type { AtomicIo } from "../src/atomic-write.ts";
import { createCopyActions } from "../src/copy-actions.ts";
import { runGit } from "../src/git-run.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner } from "../src/work-scan.ts";
import { card, cardPath, cardRepo, type CardRepo } from "./card-repo.ts";

/** `path` for a shell. */
const sh = (path: string) => `'${path.replaceAll("\\", "/")}'`;

export const PATH = cardPath("STORY-1");
export const KEY = `main|${PATH}`;
export const CHANGED = "The card changed meanwhile. Try again.";
export const base = card("STORY-1", "story", "FEAT-1", "Ready");
export const edited = { ...base, title: "Edited in main" };

/** What a test puts in place of the platform: git, and the disk under the owner's write and under the copy's. */
export interface Platform {
  git?: typeof runGit;
  owner?: AtomicIo;
  copy?: AtomicIo;
}

export function staleCopyWorld() {
  let scanner: ReturnType<typeof createScanner>;
  let go: string;
  const s = {
    /** The host's log. */
    logs: [] as string[],
    repo: {} as CardRepo,
    tree: "",
    actions: ({ git = runGit, owner, copy }: Platform = {}) =>
      createCopyActions({
        git: createRepoGit("git", git, copy),
        scan: scanner.scan,
        now: () => new Date("2026-11-05T12:00:00Z"),
        io: owner,
        log: (line) => s.logs.push(line),
      }),
    file: () => s.repo.file(s.repo.main, "STORY-1"),
    status: () => s.repo.git(s.repo.main, "status", "--porcelain"),
    staleKeys: async () => (await scanner.list(s.repo.main)).stale.map((x) => x.key),
    /** Runs `act`, and `during` while git is writing the card's committed version. */
    whileGitWrites: async <T>(act: () => Promise<T>, during: () => Promise<void>): Promise<T> => {
      const writing = join(s.repo.root, "writing");
      const smudge = `: > ${sh(writing)}; until [ -e ${sh(go)} ]; do sleep 0.02; done; cat`;
      s.repo.git(s.repo.main, "config", "filter.hold.smudge", smudge);
      await appendFile(join(s.repo.main, ".git", "info", "attributes"), "*.md filter=hold\n");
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
    },
  };

  beforeEach(async () => {
    s.logs = [];
    scanner = createScanner(createRepoGit());
    const repo = await cardRepo();
    s.repo = repo;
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
    s.tree = repo.worktree("story-1", "story-1", "feature/1");
  });

  afterEach(async () => {
    // Lets a git that a failed test left waiting end.
    await writeFile(go, "");
    await scanner.close();
    await s.repo.dispose();
  });
  return s;
}
