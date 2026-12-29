/**
 * BUG-124: what isn't a revert of a merged feature, or isn't clear, never holds it up, and is never said as sure. Real
 * feature end, PRs, merge, poller, Inbox item, scanner and git over a bare remote; GitHub, the chats and the clock are
 * faked (feature-end-world.ts). What tells a revert from other work is in revert-judge.test.ts.
 */
import { describe, expect, it } from "vitest";
import { FEATURE_END_MESSAGES, revertedNotice } from "@featra/work-format";
import { featureWorld } from "./feature-end-world.ts";
import { ID, revertedWorld } from "./feature-reverted-world.ts";

const w = featureWorld();
const r = revertedWorld(w);
const m = FEATURE_END_MESSAGES;
const { blocked } = r;
it("starts no git for the answer again while nothing moved", async () => {
  await r.begin();
  r.revertOnGithub(await w.mergedOnGithub());
  await w.poll();
  const judged: string[] = [];
  w.onGit = async ([command = ""]) =>
    void (/^(merge-tree|commit-tree|diff-tree)$/.test(command) && judged.push(command));
  await w.poll();
  expect(blocked()).toBe(m.reverted("main", false, true));
  expect(judged).toEqual([]);
});

describe("a revert that is only likely", () => {
  it("is said as likely, to the user and the Dev Lead", async () => {
    // Main reverted the feature, and then got a file of its own by the name of one of the feature's.
    await r.begin();
    r.revertOnGithub(await w.mergedOnGithub());
    r.commitOnGithub("feature.txt", "something else\n");
    await w.poll();
    r.stillOpen();
    expect(blocked()).toBe(m.reverted("main", true, true));
    expect(blocked()).toMatch(/seems to have/);
    expect(w.features.prState(r.dir(), ID)).toMatchObject({ create: true, reverted: "seems" });
    expect(r.told()).toEqual([revertedNotice("main", true, true)]);
  });
});

describe("what isn't a revert", () => {
  // Other work that isn't one, such as a file emptied, is in revert-judge.test.ts.
  it("doesn't hold it up: a later change of its lines", async () => {
    await r.begin();
    await w.mergedOnGithub();
    r.commitOnGithub("more.txt", "one\n2\nthree\n");
    await w.poll();
    expect(w.onMain().status).toBe("done");
    expect(r.git("show", "main:more.txt")).toBe("one\n2\nthree");
    expect(r.told()).toEqual([]);
  });

  it("leaves a feature that is Done as it is", async () => {
    await r.begin();
    const merge = await w.mergedOnGithub();
    await w.poll();
    expect(w.onMain().status).toBe("done");
    r.revertOnGithub(merge);
    await w.poll();
    r.git("fetch", "-q", "origin");
    r.git("merge", "-q", "-X", "ours", "--no-edit", "origin/main");
    expect(r.files(r.dir(), "main")).toEqual([]);
    await w.poll();
    expect(w.onMain().status).toBe("done");
    expect(r.told()).toEqual([]);
    expect(r.items()).toEqual([]);
  });

  it("goes on as without the check when git fails, and the log says why", async () => {
    await r.begin();
    r.revertOnGithub(await w.mergedOnGithub());
    w.onGit = async (args) => {
      if (/^(merge|diff)-tree$/.test(args[0] ?? "")) throw new Error("git is out of order");
    };
    await w.poll();
    expect(blocked() ?? "").not.toMatch(/reverted/);
    expect(w.logs.filter((l) => /Couldn't tell whether .* reverted .*git is out of order/.test(l))).toHaveLength(1);
  });
});
