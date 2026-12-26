/**
 * The world of BUG-99's tests on a checkout's kept git behaviour: a real repository with FEAT-1 on its branch, checked
 * out in a worktree of its own, the real scanner, and a feature write (`commitFeature`) as a service does it.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect } from "vitest";
import { serializeCard, setStatus } from "@featra/work-format";
import { onLeftUncommitted } from "../src/checkout-files.ts";
import { commitFeature, CommitRefused, lookAt, type FeatureLook } from "../src/feature-look.ts";
import type { runGit } from "../src/git-run.ts";
import { createMergeGit } from "../src/merge-git.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner } from "../src/work-scan.ts";
import { card, cardPath, cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import { atGit, type Moment } from "./git-moments.ts";

export const BRANCH = "feature/1-ship";
export const PATH = cardPath("FEAT-1");
export const MESSAGE = "FEAT-1: recorded";

interface State {
  repo: CardRepo;
  /** The worktree that has the branch. */
  side: string;
  look: FeatureLook;
  /** The commit the branch was at when the feature was read. */
  old: string;
  /** The text Featra writes. */
  text: string;
  /** What the log was told of versions left uncommitted. */
  logged: string[];
}

/** Registers the per-test setup and teardown; the returned object is filled in before each test. */
export function commitWorld() {
  const w = {} as State;
  let scanner: ReturnType<typeof createScanner>;
  let unhear: () => void;

  beforeEach(async () => {
    w.logged = [];
    unhear = onLeftUncommitted((message) => w.logged.push(message));
    scanner = createScanner(createRepoGit());
    w.repo = await cardRepo();
    withIdentity(w.repo);
    await w.repo.write(w.repo.main, card("FEAT-1", "feature", null, "active"));
    writeFileSync(join(w.repo.main, "other.txt"), "other\n");
    w.repo.commit(w.repo.main, "plan");
    w.side = w.repo.worktree(BRANCH, "side");
    await read();
  });

  afterEach(async () => {
    unhear();
    await scanner.close();
    await w.repo.dispose();
  });

  const file = () => join(w.side, PATH);
  const git = (...args: string[]) => w.repo.git(w.side, ...args);
  const tip = () => w.repo.git(w.repo.main, "rev-parse", BRANCH);
  const status = () => git("status", "--porcelain");

  /** Reads the feature as a service does, before the write. */
  async function read() {
    const found = await lookAt(createMergeGit(), await scanner.scan(w.repo.main), "FEAT-1");
    if (!found?.root) throw new Error("FEAT-1 isn't checked out");
    w.look = found;
    w.old = tip();
    w.text = serializeCard(setStatus(w.look.card, "in review", "developer", "2026-12-26T10:00:00Z"));
  }

  /** Commits Featra's text with the git runner `run` (the platform's by default); what refused it, or null. */
  async function write(run?: typeof runGit): Promise<string | null> {
    return commitFeature(createMergeGit("git", run), w.look, w.text, MESSAGE).then(
      () => null,
      (err: unknown) => {
        expect(err).toBeInstanceOf(CommitRefused);
        return (err as CommitRefused).said;
      },
    );
  }

  /** The same, with `act` just before the git at `moment`. */
  async function writeWith(moment: Moment, act: () => void) {
    const at = atGit(file(), moment, act);
    const said = await write(at.run);
    expect(at.fired).toBe(true);
    return said;
  }

  /** What refused the write `run`, which left the branch, the card and the index as they were. */
  async function refusedAsItWas(run: () => Promise<string | null> = write) {
    const before = [readFileSync(file(), "utf8"), git("ls-files", "-s"), status()];
    const said = await run();
    expect(tip()).toBe(w.old);
    expect([readFileSync(file(), "utf8"), git("ls-files", "-s"), status()]).toEqual(before);
    return said;
  }

  /** The repository's hook `name`, a shell script. */
  function hook(name: string, body: string) {
    const hooks = join(w.repo.main, ".git", "hooks");
    mkdirSync(hooks, { recursive: true });
    writeFileSync(join(hooks, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  }

  const committed = () => w.repo.show(w.repo.main, BRANCH, "FEAT-1");
  return Object.assign(w, { file, git, tip, status, read, write, writeWith, refusedAsItWas, hook, committed });
}
