/**
 * PR #140 re-review: a bug Done on this computer's verdict whose own commit CI will never report on, as when it was
 * pushed with a later commit of code and CI ran on that one only, is settled: its local verdict stands, the card says
 * so, and GitHub isn't asked about it again. CI's verdict on the later commit is never taken for the bug's, so a failure
 * there doesn't reopen it. A feature whose PR merged on GitHub isn't open, before Featra records the merge: its Done
 * bugs aren't read from CI nor reopened. Real services, sockets, git, cards and evidence rules; GitHub (`gh`), the Agent
 * SDK and the clock are faked, and the check command is a small Node script of the project.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BUG_CHECKS_COPY, CANCELLED, ciVerdict, evidenceState } from "@featra/work-format";
import { BUG_NOTES } from "../src/bug-checks.ts";
import { bugBranch, type BugBranch } from "./bug-branch.ts";
import { intervalTimers } from "./interval-timers.ts";
import { fakeGh, FAKE_GH_TIMEOUT_MS, type FakeGh } from "./fake-gh.ts";
import { storyWorld, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let gh: FakeGh;
let b: BugBranch;
const REPO = "acme/app";
const COMMAND = "node check.cjs";
const failing = { runs: [{ name: "test", status: "completed", conclusion: "failure" }], statuses: [] };
/** Passes once `fixed.txt` is in. */
const CHECK = `if (!require("fs").existsSync("fixed.txt")) process.exit(1);\n`;

/** The bug checks' PR interval: each pass is one read of theirs. */
const { prTimers, passes, armed } = intervalTimers((check) => w.until(check));
const rerun = (id: string) => w.window.ask("story.rerunChecks", { dir: w.dir, id });
/** How many times `gh` was asked about any of `commits`. */
const askedAbout = async (...commits: string[]) =>
  (await gh.calls()).filter((c) => commits.some((commit) => c.args.join(" ").includes(commit))).length;
/** The PR interval passes until one passes with no call about `commits`, then two more pass with none. */
async function readsStop(...commits: string[]) {
  let seen = await askedAbout(...commits);
  await w.until(async () => {
    await passes();
    const now = await askedAbout(...commits);
    const still = now === seen;
    seen = now;
    return still;
  });
  await passes();
  await passes();
  expect(await askedAbout(...commits)).toBe(seen);
}
/** A bug filed and fixed by a commit of its own, Done on this computer's pass: GitHub doesn't have that commit yet. */
async function doneHere(title: string, file: string) {
  const bug = await b.fileBug(title);
  const own = await b.commit(`Fix ${title}`, { [file]: "fixed\n" }, [{ id: bug, status: "Acceptance" }]);
  await b.read();
  await w.until(() => b.onBranch(bug).status === "Done");
  expect(evidenceState(b.onBranch(bug))).toMatchObject({ verified: true, checkedHead: own });
  return { bug, own };
}
const reopened = (id: string) => b.onBranch(id).history.filter((e) => e.field === "reopened");

beforeAll(async () => {
  gh = await fakeGh();
  w = await storyWorld({
    config: `checksWhere: ci\nrequireAccept: false\ncheckCommand: ${COMMAND}\n`,
    github: { ghCommand: gh.command, ghTimeoutMs: FAKE_GH_TIMEOUT_MS, prTimers },
  });
  b = bugBranch(w);
  b.git("remote", "add", "origin", `https://github.com/${REPO}.git`);
  const confirmed = await w.window.ask("checks.set", { dir: w.dir, patch: { confirm: ["command"] } });
  if (confirmed.ok !== true) throw new Error("The check command wasn't confirmed.");
  // One story is left to do, so the feature isn't finished (and merged, acceptance being off) once its bugs are Done.
  const stories = [5, 6, 7, 9, 10, 11, 12].map((n) => ({ id: `STORY-${n}`, status: CANCELLED }));
  await b.commit("Add the check", { "check.cjs": CHECK, "fixed.txt": "fixed\n" }, stories);
});
afterAll(async () => {
  await w.close();
  await gh.dispose();
});

describe("a bug Done on this computer's verdict", () => {
  it("is settled when CI ran only on a later commit pushed with its fix, and its failure there isn't the bug's", async () => {
    const { bug, own } = await doneHere("Lost focus", "focus.txt");
    const pane = await b.paneOf(bug);
    // A later commit of code, pushed with the fix: the PR's head, the only commit CI ran on, and it failed.
    const later = await b.commit("Tidy focus", { "focus.txt": "tidied\n" });
    await gh.change((s) => {
      s.prs = [{ number: 1, url: `https://github.com/${REPO}/pull/1`, head: b.feature, headSha: later, state: "OPEN" }];
      s.commitPulls = { [own]: [1], [later]: [1] };
      s.commitChecks = { [later]: failing };
    });
    // The card change may have started the read already: the interval passes only while the poller waits on it.
    await w.until(async () => {
      if (armed()) await passes();
      return b.onBranch(bug).history.some((e) => e.field === "evidence" && e.to === `ci-later:${own}`);
    });
    expect(b.onBranch(bug).status).toBe("Done");
    expect(reopened(bug)).toEqual([]);
    expect(ciVerdict(b.onBranch(bug))).toBe(false);
    expect(evidenceState(b.onBranch(bug))).toMatchObject({ verified: true, checkedHead: own });
    await w.until(() => pane().checks?.where === BUG_CHECKS_COPY.ciLater);
    // Settled: nothing is left for the PR interval to read, and Run checks asks GitHub nothing about it either.
    await w.until(() => !armed());
    const settled = await askedAbout(own, later);
    expect(await rerun(bug)).toMatchObject({ ok: false, error: BUG_NOTES.done });
    expect(await askedAbout(own, later)).toBe(settled);
  });

  it("isn't read from CI nor reopened once its feature's PR merged on GitHub, before Featra records it", async () => {
    const { bug, own } = await doneHere("Lost scroll", "scroll.txt");
    // The feature's PR, with the fix in it, merged on GitHub; CI failed the fix.
    await gh.change((s) => {
      s.prs = s.prs.map((pr) => ({ ...pr, headSha: own, state: "MERGED" as const }));
      s.commitPulls = { ...s.commitPulls, [own]: [1] };
      s.commitChecks = { ...s.commitChecks, [own]: failing };
    });
    const before = (await gh.calls()).length;
    const pulls = `api repos/${REPO}/commits/${own}/pulls`;
    await w.until(async () => {
      await passes();
      return (await gh.calls()).slice(before).some((c) => c.args.join(" ") === pulls);
    });
    await readsStop(own);
    expect(b.onBranch(bug).status).toBe("Done");
    expect(reopened(bug)).toEqual([]);
    expect(ciVerdict(b.onBranch(bug))).toBe(false);
    // Only which PRs have the commit was asked: none of its checks.
    expect(new Set((await gh.calls()).map((c) => c.args.join(" ")).filter((l) => l.includes(own)))).toEqual(
      new Set([pulls]),
    );
  });
});
