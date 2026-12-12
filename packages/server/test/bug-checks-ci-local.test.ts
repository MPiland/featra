/**
 * STORY-100 re-review: CI speaks for a bug's own commit only once a PR includes it and CI has reported on it, or on a
 * later commit that differs from it in cards alone (the fix pushed with its card on top); whenever it can't, the bug's
 * checks run on this computer and its card says why. A bug settled at its own commit isn't read from GitHub again on
 * the interval, nor is a commit's test report once CI is known to have no runs for it. Real services, sockets, git,
 * cards and evidence rules; GitHub (`gh`), the Agent SDK and the clock are faked, and the check command is a small
 * Node script of the project.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BUG_CHECKS_COPY,
  CI_PROOF_COPY,
  commitChecksUrl,
  evidenceState,
  provenRuns,
  type CardView,
} from "@featra/work-format";
import { bugBranch, type BugBranch } from "./bug-branch.ts";
import { checkCounter } from "./bug-check-command.ts";
import { fakeGh, FAKE_GH_TIMEOUT_MS, junitXml, type FakeGh, type GhCall } from "./fake-gh.ts";
import { storyWorld, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let gh: FakeGh;
let b: BugBranch;
let bug = "";
let runs: () => Promise<number>;
let pane: () => CardView;
const REPO = "acme/app";
const FILE = "test/focus.test.ts";
const passing = {
  runs: [
    { name: "lint", status: "completed", conclusion: "success" },
    { name: "test", status: "completed", conclusion: "success" },
  ],
  statuses: [],
};
const verifiedAt = (commit: string) => {
  const ev = evidenceState(b.onBranch(bug));
  return ev.verified && ev.checkedHead === commit;
};
/** The timers the services set on the PR interval: firing them is the interval passing. */
const timers = new Map<number, { run: () => void; ms: number }>();
let nextTimer = 1;
/** The interval passes, and every read it starts finishes: each sets its next interval once done. */
const intervalPasses = async () => {
  const last = nextTimer;
  let fired = 0;
  for (const [id, t] of timers) {
    if (t.ms < 60_000) continue;
    timers.delete(id);
    t.run();
    fired++;
  }
  await w.until(() => [...timers].filter(([id, t]) => id >= last && t.ms >= 60_000).length >= fired);
};
/** The `gh` calls made after the first `from` of them that read a commit from GitHub. */
const commitReads = async (from: number) =>
  (await gh.calls())
    .slice(from)
    .filter((c: GhCall) => c.args.some((a) => /\/commits\//.test(a)) || (c.args[0] === "run" && c.args[1] === "list"));

beforeAll(async () => {
  gh = await fakeGh({ prs: [{ number: 1, url: `https://github.com/${REPO}/pull/1`, head: "feature", state: "OPEN" }] });
  const prTimers = {
    set: (fn: () => void, ms: number) => {
      const id = nextTimer++;
      timers.set(id, { run: fn, ms });
      return id;
    },
    clear: (id: unknown) => void timers.delete(id as number),
  };
  w = await storyWorld({
    config: "checksWhere: ci\ntestReportArtifact: test-report-*\ncheckCommand: node check.cjs\n",
    github: { ghCommand: gh.command, ghTimeoutMs: FAKE_GH_TIMEOUT_MS, prTimers },
  });
  b = bugBranch(w);
  b.git("remote", "add", "origin", `https://github.com/${REPO}.git`);
  const counter = checkCounter(w);
  runs = counter.runs;
  const confirmed = await w.window.ask("checks.set", { dir: w.dir, patch: { confirm: ["command"] } });
  if (confirmed.ok !== true) throw new Error("The check command wasn't confirmed.");
  bug = await b.fileBug("Lost focus");
  await b.commit("Add the check", { "check.cjs": counter.check() });
  pane = await b.paneOf(bug);
});
afterAll(async () => {
  await w.close();
  await gh.dispose();
});

describe("a bug whose project's checks run in CI", () => {
  it("is read from CI's checks on a commit of cards alone on top of its own commit", async () => {
    const own = await b.commit("Fix focus", { "fixed.txt": "fixed\n" }, [
      {
        id: bug,
        status: "Acceptance",
        edit: (c) => ({ ...c, acs: [{ text: "Focus returns", done: false, test: `${FILE}::focus > returns` }] }),
      },
    ]);
    // The card moved on alone, and the branch pushed with it: CI ran on that head only.
    const head = await b.commit("Note focus", {}, [
      { id: bug, status: "Acceptance", edit: (c) => ({ ...c, title: "Lost focus after a send" }) },
    ]);
    await gh.change((s) => {
      s.commitPulls = { [own]: [1], [head]: [1] };
      s.commitChecks = { [head]: passing };
      s.runs = [
        {
          id: 3,
          headSha: head,
          artifacts: { "test-report-ubuntu": { "junit.xml": junitXml([[FILE, "focus > returns", "passed"]]) } },
        },
      ];
    });
    await b.read();
    await w.until(
      () => verifiedAt(own) && evidenceState(b.onBranch(bug)).proven && pane().checks?.last?.passed === true,
    );
    expect(pane().checks?.where).toBe(BUG_CHECKS_COPY.inCi);
    expect(pane().checks?.last).toMatchObject({ passed: true, command: "CI" });
    expect(provenRuns(b.onBranch(bug)).get(1)).toBe(commitChecksUrl(REPO, head));
    expect(await runs()).toBe(0);
  });

  it("isn't read from GitHub again on the interval once settled at its own commit", async () => {
    const from = (await gh.calls()).length;
    await intervalPasses();
    expect(await commitReads(from)).toEqual([]);
  });

  it("runs on this computer when CI reported on no commit with its code, and says so", async () => {
    const own = await b.commit("Fix focus on send", { "fixed.txt": "on send\n" });
    await gh.change((s) => {
      s.commitPulls = { ...s.commitPulls, [own]: [1] };
    });
    await b.read();
    await w.until(() => verifiedAt(own) && pane().checks?.running === false);
    expect(pane().checks?.where).toBe(BUG_CHECKS_COPY.ciSilent);
    expect(pane().checks?.last?.command).not.toBe("CI");
    expect(await runs()).toBe(1);
  });

  it("runs on this computer for a commit GitHub doesn't have yet, and says a PR doesn't include it", async () => {
    const own = await b.commit("Fix focus on blur", { "fixed.txt": "on blur\n" });
    await b.read();
    await w.until(() => verifiedAt(own) && pane().checks?.running === false);
    expect(pane().checks?.where).toBe(BUG_CHECKS_COPY.local);
    expect(await runs()).toBe(2);
  });

  it("says CI has no runs for its commit, and doesn't read for a report again", async () => {
    const own = await b.commit("Fix focus on tab", { "fixed.txt": "on tab\n" });
    await gh.change((s) => {
      s.commitPulls = { ...s.commitPulls, [own]: [1] };
      s.commitChecks = { ...s.commitChecks, [own]: passing };
    });
    await b.read();
    await w.until(() => verifiedAt(own) && pane().checks?.note === CI_PROOF_COPY.noRuns);
    expect(pane().checks?.last).toMatchObject({ passed: true, command: "CI" });

    const from = (await gh.calls()).length;
    await intervalPasses();
    expect(await commitReads(from)).toEqual([]);
    expect(await runs()).toBe(2);
  });
});
