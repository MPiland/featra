/**
 * BUG-124: what isn't a revert of a merged feature, or isn't clear, never holds it up, and is never said as sure. Real
 * feature end, PRs, merge, poller, Inbox item, scanner and git over a bare remote; GitHub, the chats and the clock are
 * faked (feature-end-world.ts). What tells a revert from other work is in revert-judge.test.ts.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  evidenceState,
  FEATURE_END_MESSAGES,
  parseCard,
  revertedNotice,
  type FeatureReview,
} from "@featra/work-format";
import type { Connection } from "../src/api-types.ts";
import { createFeatureApi } from "../src/api-feature.ts";
import { createWatchApi } from "../src/api-watch.ts";
import { cardViewIn, createCardActions } from "../src/card-actions.ts";
import { card } from "./card-repo.ts";
import { fastCommit, type Files } from "./fast-commit.ts";
import { FEATURE_BRANCH, featureWorld } from "./feature-end-world.ts";
import { ID, revertedWorld } from "./feature-reverted-world.ts";

const w = featureWorld();
const r = revertedWorld(w);
const m = FEATURE_END_MESSAGES;
const { blocked } = r;
const at = () => ({ features: w.features, card: (): [string, string] => [r.dir(), ID] });
const connection: Connection = { push: () => {}, keep: (_watch, stop) => stop(), unwatch: () => false };

/** Where FEAT-1's approval stands on its review screen, as the local API sends it. */
async function approval() {
  const none = { checksFor: () => undefined, prState: () => undefined, decorate: <T>(_dir: string, list: T) => list };
  const watch = createWatchApi({ watches: w.watches, allowed: w.allowed, checks: none, prs: none, ...at() });
  return ((await watch("review.watch", {}, 1, connection)) as FeatureReview | null)?.approval;
}

/** The review screen's Approve, clicked while it is on. */
async function clickApprove() {
  expect(await approval()).toMatchObject({ step: "approve", ready: true });
  return createFeatureApi(at())("feature.approve", {});
}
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
    // The Inbox names a PR that was merged; the other has none.
    expect(r.items()).toHaveLength(how === "rebased" ? 1 : 0);
    expect(evidenceState(w.onFeature()).accepted).toBe(false);
    const main = [w.tip("main"), w.remoteGit("rev-parse", "main")];
    // An Accept that can't be recorded is the failure, and nothing of it is kept.
    const tip = w.tip(FEATURE_BRANCH);
    w.beforeLane = async () => void fastCommit(r.dir(), { branch: FEATURE_BRANCH, files: { "late.txt": "late\n" } });
    await expect(clickApprove()).rejects.toThrow(m.approveMoved(FEATURE_BRANCH));
    expect(JSON.parse(await readFile(join(r.dir(), ".git", "featra", "approved.json"), "utf8"))).toEqual([]);
    r.git("branch", "-f", FEATURE_BRANCH, tip);
    await w.poll();
    // Nor is one whose branch someone checks out meanwhile, with the card changed there.
    const late = join(w.repo.root, "late");
    w.onGit = async ([command]) => {
      if (command !== "commit-tree") return;
      w.onGit = null;
      r.git("worktree", "add", "-q", late, FEATURE_BRANCH);
      await w.repo.write(late, { ...parseCard(await w.repo.read(late, ID)), title: "Changed there" });
    };
    await expect(clickApprove()).rejects.toThrow(m.approveBusy(FEATURE_BRANCH));
    r.git("worktree", "remove", "--force", late);
    await w.poll();
    // Only the Accept is recorded, which the screen then says, with the way to Done.
    expect(await clickApprove()).toEqual({ remains: [] });
    await w.poll();
    expect(evidenceState(w.onFeature()).accepted).toBe(true);
    expect(await approval()).toMatchObject({
      step: "merge",
      ready: false,
      reason: m.acceptedSeems("main", FEATURE_BRANCH),
    });
    r.stillOpen();
    expect([w.tip("main"), w.remoteGit("rev-parse", "main")]).toEqual(main);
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

it("isn't Done, nor sent again, when git reverted one that main was moved up to and then changed", async () => {
  const main = (files: Files, message = "Main's own") => fastCommit(r.dir(), { branch: "main", files, message });
  await w.repo.write(r.dir(), card(ID, "feature", null, "approved", { title: "Ship it" }));
  await writeFile(join(r.dir(), "feature.txt"), "one\ntwo\nthree\n");
  await writeFile(join(r.dir(), "more.txt"), "ONE\ntwo\nthree\n");
  w.repo.commit(r.dir(), "approved");
  await r.begin({ yaml: "openFeaturePrs: false\n", startOnly: true, accepted: false });
  await w.acceptOnBranch();
  r.git("checkout", "-q", "--detach");
  const work = r.git("log", "-1", "--format=%H", FEATURE_BRANCH, "--", "more.txt");
  r.git("branch", "-f", "main", FEATURE_BRANCH);
  main({ "feature.txt": "feature\nlast\n", "more.txt": "one\ntwo\nthree\nlast\n" });
  r.git("checkout", "-q", "main");
  await writeFile(join(r.dir(), "feature.txt"), "one\ntwo\nthree\nlast\n");
  await writeFile(join(r.dir(), "more.txt"), "ONE\ntwo\nthree\nlast\n");
  w.repo.commit(r.dir(), `Revert "work"\n\nThis reverts commit ${work}.`);
  r.git("push", "-q", "origin", "main");
  const refused = async () => {
    await w.settle();
    await w.poll();
    expect(blocked()).toBe(m.reverted("main", true, false));
    await expect(r.createPr()).rejects.toThrow(m.reverted("main", true, false));
    await expect(r.merge()).rejects.toThrow(m.reverted("main", true, false));
    expect(await r.prs()).toEqual([]);
    r.stillOpen();
  };
  await refused();
  await r.mergeMainIn();
  await refused();
});
