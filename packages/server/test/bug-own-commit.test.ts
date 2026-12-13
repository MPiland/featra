/**
 * STORY-100 (ADR 0068): a bug's own commit, read from a real repository by the server's own query. Featra's commits of
 * cards alone, however many, never make it the oldest one read: the commit is the newest first-parent one that changes
 * more than cards, or a merge, and none at all when the branch has only commits of cards.
 */
import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { ownCommitAt, sameCodeCommits } from "../src/check-evidence.ts";
import { createMergeGit } from "../src/merge-git.ts";
import { cardPath, cardRepo, type CardRepo } from "./card-repo.ts";
import { cleanGitEnv } from "./temp-folder.ts";

let repo: CardRepo | null = null;
afterEach(async () => {
  await repo?.dispose();
  repo = null;
});

const BRANCH = "refs/heads/feature/2-x";
const data = (text: string) => `data ${Buffer.byteLength(text)}\n${text}\n`;
const commit = (n: number, from: string | null, files: Record<string, string>, merge?: string) =>
  [
    `commit ${BRANCH}\n`,
    `mark :${n}\n`,
    `committer Test <test@example.invalid> ${1_800_000_000 + n} +0000\n`,
    data(`commit ${n}`),
    from ? `from ${from}\n` : "",
    merge ? `merge ${merge}\n` : "",
    ...Object.entries(files).map(([path, text]) => `M 100644 inline ${path}\n${data(text)}`),
  ].join("");

/** Writes `stream` with `git fast-import`: hundreds of commits in one process. */
function fastImport(main: string, stream: string) {
  execFileSync("git", ["fast-import", "--quiet"], { cwd: main, env: cleanGitEnv(), input: `${stream}done\n` });
}

const CARD = cardPath("BUG-1");
const tip = (r: CardRepo) => r.git(r.main, "rev-parse", BRANCH);
const own = (r: CardRepo) => ownCommitAt(createMergeGit(), r.main, BRANCH);
const markOf = (r: CardRepo, n: number) => r.git(r.main, "rev-parse", `${BRANCH}~${n}`);

describe("a bug's own commit, read from git", () => {
  it("is the code commit under more card commits than any window of history", async () => {
    repo = await cardRepo();
    repo.commit(repo.main, "first");
    const base = repo.git(repo.main, "rev-parse", "HEAD");
    const cards = Array.from({ length: 250 }, (_, i) => commit(i + 2, i === 0 ? ":1" : null, { [CARD]: `v${i}` }));
    fastImport(repo.main, [commit(1, base, { "src/fix.ts": "fixed" }), ...cards].join(""));
    expect(await own(repo)).toBe(markOf(repo, 250));
  });

  it("isn't moved by its own card commits nor another bug's, and is moved by a commit with knowledge in it", async () => {
    repo = await cardRepo();
    repo.commit(repo.main, "first");
    const base = repo.git(repo.main, "rev-parse", "HEAD");
    const other = cardPath("BUG-2");
    fastImport(
      repo.main,
      [
        commit(1, base, { "src/fix.ts": "fixed", [CARD]: "fixed" }),
        commit(2, null, { [CARD]: "recorded" }),
        commit(3, null, { [other]: "recorded", [CARD]: "accepted" }),
      ].join(""),
    );
    expect(await own(repo)).toBe(markOf(repo, 2));
    fastImport(repo.main, commit(4, tip(repo), { "CONTEXT.md": "learned", [CARD]: "accepted" }));
    expect(await own(repo)).toBe(tip(repo));
  });

  it("is a merge, though it brought in cards alone, and not the code commit before it", async () => {
    repo = await cardRepo();
    repo.commit(repo.main, "first");
    const base = repo.git(repo.main, "rev-parse", "HEAD");
    fastImport(
      repo.main,
      [
        commit(1, base, { "src/fix.ts": "fixed" }),
        `commit refs/heads/side\nmark :2\ncommitter Test <test@example.invalid> 1800000002 +0000\n${data("side")}from ${base}\nM 100644 inline ${cardPath("STORY-3")}\n${data("s")}`,
        commit(3, ":1", {}, ":2"),
        commit(4, null, { [CARD]: "recorded" }),
      ].join(""),
    );
    expect(await own(repo)).toBe(markOf(repo, 1));
  });

  it("has the commits of cards just after it found as its code, under more later commits than git lists at once", async () => {
    repo = await cardRepo();
    repo.commit(repo.main, "first");
    const base = repo.git(repo.main, "rev-parse", "HEAD");
    const later = Array.from({ length: 150 }, (_, i) => commit(i + 3, null, { "src/later.ts": `v${i}` }));
    fastImport(
      repo.main,
      [commit(1, base, { "src/fix.ts": "fixed" }), commit(2, null, { [CARD]: "recorded" }), ...later].join(""),
    );
    const same = await sameCodeCommits(createMergeGit(), repo.main, markOf(repo, 151), BRANCH);
    expect(same).toEqual([markOf(repo, 150)]);
  });

  it("is none when the branch has only commits of cards, or is gone", async () => {
    repo = await cardRepo();
    repo.commit(repo.main, "first");
    fastImport(repo.main, [commit(1, null, { [CARD]: "filed" }), commit(2, null, { [CARD]: "recorded" })].join(""));
    expect(tip(repo)).toMatch(/^[0-9a-f]{40}$/);
    expect(await own(repo)).toBeNull();
    expect(await ownCommitAt(createMergeGit(), repo.main, "refs/heads/nowhere")).toBeNull();
  });
});
