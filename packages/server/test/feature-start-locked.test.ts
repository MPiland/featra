/**
 * BUG-34: Start while another git holds the lock on the branch it creates, as git does for every ref it writes. Real
 * git repository, scanner, review and start, and a real lock file; the only fakes are the clock and, where a test says,
 * the platform's git letting that lock go once Start's first try at the branch has failed on it.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createFeatureStart, START_MESSAGES } from "../src/feature-start.ts";
import { GIT_BUSY, runGit } from "../src/git-run.ts";
import { clock } from "./draft-review-fixture.ts";
import { BRANCH, startFixture } from "./feature-start-fixture.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";

withoutInheritedGitConfig();
const { f, s, git, branches, approved, snapshot, nothingChanged } = startFixture();

const lockFile = () => join(f.repo.main, ".git", "refs", "heads", `${BRANCH}.lock`);
/** Another git takes the new branch's lock, as one writing that ref does. */
function takeLock() {
  mkdirSync(dirname(lockFile()), { recursive: true });
  writeFileSync(lockFile(), "");
}
const releaseLock = () => rmSync(lockFile(), { force: true });
afterEach(releaseLock);

describe("starting a feature while another git holds its new branch's lock (BUG-34)", () => {
  it("waits for the lock and makes the branch once it is free", async () => {
    const feature = await approved();
    const base = git("rev-parse", "main");
    const tried: string[][] = [];
    // The other git lets go once Start's first try at the branch has failed.
    const run: typeof runGit = async (command, dir, args, options) => {
      const r = await runGit(command, dir, args, options);
      if (args[0] === "update-ref" && tried.push(args) === 1) releaseLock();
      return r;
    };
    const starts = createFeatureStart({
      scan: (dir) => f.scanner.scan(dir),
      now: () => clock,
      lane: f.lane,
      beforeBranch: async () => takeLock(),
      run,
    });
    expect(await starts.start(f.repo.main, feature, "user")).toEqual({ branch: BRANCH });
    expect(tried).toHaveLength(2);
    expect(branches()).toEqual([BRANCH, "main"]);
    expect(git("rev-parse", `${BRANCH}~1`)).toBe(base);
  });

  it("says git is busy in one line, with nothing changed, when the lock stays", async () => {
    const feature = await approved();
    const before = snapshot();
    s.before = async () => takeLock();
    const failure = await s.starts.start(f.repo.main, feature, "user").then(
      () => null,
      (e: Error) => e,
    );
    releaseLock();
    expect(failure?.message).toBe(START_MESSAGES.failed(feature, GIT_BUSY));
    // What the server logs behind it: git's own words, which name the lock (BUG-103).
    expect(failure).toHaveProperty("detail", expect.stringContaining(`${BRANCH}.lock`));
    await nothingChanged(before);
  });
});
