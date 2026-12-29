/**
 * BUG-124: what isn't a revert of a merged feature, or isn't clear, never holds it up, and is never said as sure. Real
 * feature end, PRs, merge, poller, Inbox item, scanner and git over a bare remote; GitHub, the chats and the clock are
 * faked (feature-end-world.ts). What tells a revert from other work is in revert-judge.test.ts.
 */
import { describe, expect, it } from "vitest";
import { FEATURE_END_MESSAGES, revertedNotice } from "@featra/work-format";
import { cardViewIn, createCardActions } from "../src/card-actions.ts";
import { card } from "./card-repo.ts";
import { FEATURE_BRANCH, featureWorld } from "./feature-end-world.ts";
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

describe.each(["rebased", "fast-forwarded"])("a finished feature that someone %s onto main by hand", (how) => {
  it("is Done once the user does what the reason says, when main didn't revert it", async () => {
    await w.repo.write(r.dir(), card(ID, "feature", null, "approved", { title: "Ship it" }));
    w.repo.commit(r.dir(), "approved");
    await r.begin({
      accepted: false,
      startOnly: true,
      ...(how === "rebased" ? {} : { yaml: "openFeaturePrs: false\n" }),
    });
    await r.inBranch((run) => {
      const tip = run("rev-parse", "HEAD").trim();
      const from = run("merge-base", "main", tip).trim();
      if (how === "rebased") {
        run("checkout", "-q", "--detach", "main");
        run("commit", "-q", "--allow-empty", "-m", "Main's own");
        run("cherry-pick", `${from}..${tip}`);
      } else run("checkout", "-q", "--detach");
      // Main took the feature's files out in other words: maybe on purpose, so Featra can't tell.
      run("push", "-q", "origin", "HEAD:main");
      run("rm", "-q", "feature.txt", "more.txt");
      run("commit", "-q", "-m", "Move them to another repository");
      run("push", "-q", "origin", "HEAD:main");
    });
    r.git("pull", "-q", "--ff-only", "origin", "main");
    await w.poll();
    const why = m.reverted("main", true, false);
    expect(why).toMatch(/If it didn't, .*set the card to Done\.$/);
    expect(blocked()).toBe(why);
    await expect(w.features.approve(r.dir(), ID)).rejects.toThrow(why);
    const cards = createCardActions({ scan: w.watches.scan, now: w.clock.now });
    const set = () => cards.update(r.dir(), ID, { field: "status", from: "active", to: "done" });
    // Its card says where it can be edited.
    expect(await set()).toMatchObject({ error: expect.stringContaining(`Switch the project to ${FEATURE_BRANCH}`) });
    r.git("switch", "-q", FEATURE_BRANCH);
    await w.poll();
    expect(await set()).toMatchObject({ ok: true });
    await w.poll();
    const shown = cardViewIn(await w.watches.scan(r.dir()), ID, undefined, w.features.prState(r.dir(), ID));
    expect(shown).toMatchObject({ status: "done" });
    expect(shown?.prState?.stageNote).toBeUndefined();
    expect(r.items()).toEqual([]);
  });
});
