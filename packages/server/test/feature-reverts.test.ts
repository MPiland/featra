/**
 * BUG-124: a merged feature that main on GitHub reverted is found, however it was merged and whatever this computer's
 * main has of it. The real scanner, look, judge and record over real git and a bare remote; what the feature end then
 * does and says is in feature-reverted.test.ts.
 */
import { expect, it } from "vitest";
import { fastCommit } from "./fast-commit.ts";
import { BRANCH, cardAt, revertsRepo, WORK } from "./reverts-repo.ts";

const r = revertsRepo();
const cases = ["merged", "squash-merged"].flatMap((how) =>
  ["none of it", "the merge alone", "all of it"].map((here) => ({ how, here })),
);

it.each(cases)("finds and remembers a feature that was $how and reverted, with $here here", async ({ how, here }) => {
  const head = r.started();
  const remote = r.remote();
  const base = r.git("rev-parse", "main");
  const files = { ...WORK, ...cardAt("active") };
  const parents = how === "merged" ? [base, head] : [base];
  const merge = fastCommit(remote, { branch: "main", parents, files, message: how });
  const pull = () => r.git("fetch", "-q", "origin", "main:main");
  if (here === "the merge alone") pull();
  fastCommit(remote, { branch: "main", files: { "feature.txt": null, "more.txt": null, ...cardAt("approved") } });
  if (here === "all of it") pull();

  const found = { merge, head, seems: false };
  expect(await r.of({ head, merge }, "origin")).toEqual(found);
  expect(r.recorded()).toEqual({ ...found, branch: BRANCH });
  expect(r.logs).toEqual([]);
});
