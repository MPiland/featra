/**
 * One real git repository for all of a file's tests of the revert judge (BUG-124): each makes commits of its own, on no
 * branch, so none sees another's. The judge is new for each test, with nothing remembered.
 */
import { afterAll, beforeAll, beforeEach } from "vitest";
import { runGit } from "../src/git-run.ts";
import { createRevertJudge, type RevertJudge } from "../src/revert-judge.ts";
import { cardRepo, type CardRepo } from "./card-repo.ts";
import { fastCommit, type Files } from "./fast-commit.ts";

export const FEATURE = { "a.txt": "a1\na2\na3\n", "b.txt": "b\n" };
export const GONE = { "a.txt": null, "b.txt": null };

export function judgeRepo() {
  let repo: CardRepo;
  const j = {
    dir: "",
    /** The commit everything starts from; it has no files. */
    start: "",
    judge: null as unknown as RevertJudge,
    /** How many gits the judge started. */
    starts: 0,
    logs: [] as string[],
    git: (...args: string[]) => repo.git(repo.main, ...args),
    /** A commit on `parents` with the files of the first, changed by `files`. */
    commit: (parents: string[], files: Files, message = "work") => fastCommit(repo.main, { parents, files, message }),
    /** A feature of one commit, merged into a main with work of its own; squashed, the merge has main alone before it. */
    merged(squashed = false) {
      const head = j.commit([j.start], FEATURE);
      const main = j.commit([j.start], { "own.txt": "own\n" });
      return { head, merge: j.commit(squashed ? [main] : [main, head], FEATURE) };
    },
  };
  beforeAll(async () => {
    repo = await cardRepo();
    j.git("commit", "-q", "--allow-empty", "-m", "start");
    [j.dir, j.start] = [repo.main, j.git("rev-parse", "HEAD")];
  });
  beforeEach(() => {
    [j.starts, j.logs] = [0, []];
    j.judge = createRevertJudge(
      (top, args, options) => {
        j.starts++;
        return runGit("git", top, args, options);
      },
      (line) => void j.logs.push(line),
    );
  });
  afterAll(() => repo.dispose());
  return j;
}
