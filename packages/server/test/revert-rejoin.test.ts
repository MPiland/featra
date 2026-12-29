/**
 * BUG-124: the branch of a reverted feature brought together with its base, with the whole feature in it. A plain merge
 * would leave out what the base has in its history. Real git; what Create PR does with it is in feature-rejoin.test.ts.
 */
import { describe, expect, it } from "vitest";
import type { Files } from "./fast-commit.ts";
import { FEATURE, GONE, judgeRepo } from "./judge-repo.ts";

const j = judgeRepo();
const text = (tree: string, path: string) => j.git("show", `${tree}:${path}`);
const files = (tree: string) => j.git("ls-tree", "-r", "--name-only", tree).split("\n");

/** Brings the branch at `tip` together with `main`, which reverted the feature that `merge` brought it by `head`. */
const rejoin = (of: { head: string; merge: string }, tip: string, main: string) =>
  j.judge.rejoin(j.dir, { ...of, seems: false }, tip, main);

describe("the whole feature comes back beside the base's own work", () => {
  it.each([
    { how: "merged", squashed: false },
    { how: "squash-merged", squashed: true },
  ])("for a feature that was $how, with a commit since", async ({ squashed }) => {
    const of = j.merged(squashed);
    const main = j.commit([j.commit([of.merge], GONE)], { "own.txt": "own, later\n" });
    const plain = await rejoin(of, of.head, main);
    expect(plain.conflicts).toEqual([]);
    expect(files(plain.tree)).toEqual(["a.txt", "b.txt", "own.txt"]);
    expect(text(plain.tree, "own.txt")).toBe("own, later");
    const later = await rejoin(of, j.commit([of.head], { "late.txt": "late\n" }), main);
    expect(later.conflicts).toEqual([]);
    expect(files(later.tree)).toEqual(["a.txt", "b.txt", "late.txt", "own.txt"]);
  });

  it.each<{ what: string; since: Files | null; has: string[] }>([
    { what: "nothing since", since: null, has: ["a.txt", "b.txt", "own.txt"] },
    { what: "a new commit since", since: { "late.txt": "late\n" }, has: ["a.txt", "b.txt", "late.txt", "own.txt"] },
    { what: "one of its files put back", since: { "b.txt": "b\n" }, has: ["a.txt", "b.txt", "own.txt"] },
    { what: "all of it put back", since: FEATURE, has: ["a.txt", "b.txt", "own.txt"] },
  ])("when the branch got the revert, with $what", async ({ since, has }) => {
    const of = j.merged();
    const main = j.commit([of.merge], GONE);
    const { tree, conflicts } = await rejoin(of, since ? j.commit([main], since) : main, main);
    expect(conflicts).toEqual([]);
    expect(files(tree)).toEqual(has);
    expect(text(tree, "a.txt")).toBe(FEATURE["a.txt"].trim());
  });
});

describe("a file that conflicts is named, and holds both texts", () => {
  it("when the base has other text in it since the revert", async () => {
    const of = j.merged();
    const main = j.commit([j.commit([of.merge], GONE)], { "a.txt": "something else\n" });
    const { tree, conflicts } = await rejoin(of, of.head, main);
    expect(conflicts).toEqual(["a.txt"]);
    expect(files(tree)).toEqual(["a.txt", "b.txt", "own.txt"]);
    expect(text(tree, "a.txt")).toMatch(/^<<<<<<< [^]*something else/);
  });

  it("when the branch got the revert and wrote the file again", async () => {
    const of = j.merged();
    const main = j.commit([of.merge], GONE);
    const { tree, conflicts } = await rejoin(of, j.commit([main], { "a.txt": "written again\n" }), main);
    expect(conflicts).toEqual(["a.txt"]);
    expect(files(tree)).toEqual(["a.txt", "b.txt", "own.txt"]);
    expect(text(tree, "a.txt")).toMatch(/^<<<<<<< [^]*written again/);
  });
});
