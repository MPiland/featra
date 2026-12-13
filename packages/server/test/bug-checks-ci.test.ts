/**
 * STORY-100: where a project's checks run in CI, a bug's are GitHub's checks on its own commit once a PR includes that
 * commit and CI has reported on it, read through `gh`: a running check is shown running, a failing check is a failure
 * with the checks named (on every page GitHub lists), and a passing commit makes it Verified, with its criteria proven
 * by CI's test report, read again until it is ready, each proof linked to the commit's checks. A commit no PR includes
 * yet, or CI that can't be read, is checked on this computer (more in bug-checks-ci-local.test.ts). Real services, sockets, git, cards and evidence rules; GitHub (`gh`, with its PRs, check
 * runs, workflow runs and artifacts), the Agent SDK and the clock are faked, and the check command is a small Node
 * script of the project.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BUG_CHECKS_COPY, commitChecksUrl, evidenceState, provenRuns, type CardView } from "@featra/work-format";
import { bugBranch, type BugBranch } from "./bug-branch.ts";
import { checkCounter } from "./bug-check-command.ts";
import { fakeGh, FAKE_GH_TIMEOUT_MS, junitXml, type FakeGh, type FakeRun } from "./fake-gh.ts";
import { storyWorld, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let gh: FakeGh;
let b: BugBranch;
let bug = "";
let own = "";
let runs: () => Promise<number>;
const REPO = "acme/app";
const FILE = "test/focus.test.ts";
const onBranch = () => b.onBranch(bug);
const run = (conclusion: string | null, name: string) => ({
  name,
  status: conclusion === null ? "in_progress" : "completed",
  conclusion,
});
const passing = { runs: [run("success", "lint"), run("success", "test")], statuses: [] };
const report = (id: number, sha: string, status?: FakeRun["status"]): FakeRun => ({
  id,
  headSha: sha,
  ...(status ? { status } : {}),
  artifacts: { "test-report-ubuntu": { "junit.xml": junitXml([[FILE, "focus > returns", "passed"]]) } },
});
let pane: () => CardView;
const rerun = () => w.window.ask("story.rerunChecks", { dir: w.dir, id: bug });
/** The timers the services set on the PR interval: firing them is the interval passing. */
const timers = new Map<number, { run: () => void; ms: number }>();
let nextTimer = 1;
const intervalPasses = () => {
  for (const [id, t] of timers) {
    if (t.ms < 60_000) continue;
    timers.delete(id);
    t.run();
  }
};

beforeAll(async () => {
  gh = await fakeGh();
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
  // The fix and the card in Acceptance, with a criterion linked to its test, in one commit nobody has checked out.
  own = await b.commit("Fix focus", { "check.cjs": counter.check(), "fixed.txt": "fixed\n" }, [
    {
      id: bug,
      status: "Acceptance",
      edit: (c) => ({
        ...c,
        acs: [{ text: "Focus returns after a send", done: false, test: `${FILE}::focus > returns` }],
      }),
    },
  ]);
  // The feature's PR includes the fix, and CI is running on it.
  await gh.change((s) => {
    s.prs = [{ number: 1, url: `https://github.com/${REPO}/pull/1`, head: b.feature, state: "OPEN" }];
    s.commitPulls = { [own]: [1] };
    s.commitChecks = { [own]: { runs: [run("success", "lint"), run(null, "test")], statuses: [] } };
  });
  pane = await b.paneOf(bug);
});
afterAll(async () => {
  await w.close();
  await gh.dispose();
});

describe("a bug whose checks run in CI", () => {
  it("shows a running check as running, says its checks run in CI, and records nothing yet", async () => {
    expect(await rerun()).toMatchObject({ ok: true });
    expect(pane().checks?.running).toBe(true);
    expect(pane().checks?.where).toBe(BUG_CHECKS_COPY.inCi);
    expect(evidenceState(onBranch()).checkedHead).toBeNull();
    expect(await runs()).toBe(0);
  });

  it("records a failing check as a failure, naming it on the card", async () => {
    await gh.change((s) => {
      s.commitChecks = { [own]: { runs: [run("success", "lint"), run("failure", "test")], statuses: [] } };
    });
    expect(await rerun()).toMatchObject({ ok: true });
    expect(pane().checks?.last).toMatchObject({ passed: false, command: "CI", output: "Failed: test" });
    expect(evidenceState(onBranch())).toMatchObject({ verified: false, checkedHead: own });
    expect(pane().gaps.find((g) => g.step === "verified")?.action).toBe("run-checks");
  });

  it("reads every page of the commit's checks: a failure past the first hundred is a failure", async () => {
    const many = Array.from({ length: 150 }, (_, i) => run(i === 120 ? "failure" : "success", `job ${i}`));
    await gh.change((s) => {
      s.commitChecks = { [own]: { runs: many, statuses: [] } };
    });
    expect(await rerun()).toMatchObject({ ok: true });
    expect(pane().checks?.last).toMatchObject({ passed: false, command: "CI", output: "Failed: job 120" });
    expect(evidenceState(onBranch())).toMatchObject({ verified: false, checkedHead: own });
  });

  it("is Verified once every check passes, and Proven by CI's test report, linked to the commit's checks", async () => {
    await gh.change((s) => {
      s.commitChecks = { [own]: { ...passing, statuses: [{ context: "deploy", state: "success" }] } };
      s.runs = [report(7, own)];
    });
    expect(await rerun()).toMatchObject({ ok: true });
    expect(pane().checks?.last).toMatchObject({ passed: true, command: "CI" });
    expect(evidenceState(onBranch())).toMatchObject({ verified: true, proven: true, checkedHead: own });
    expect(provenRuns(onBranch()).get(1)).toBe(commitChecksUrl(REPO, own));
  });

  it("reads CI's test report again until it is ready, then is Proven by it", async () => {
    const next = await b.commit("Tidy focus", { "fixed.txt": "tidied\n" });
    await gh.change((s) => {
      s.commitPulls = { ...s.commitPulls, [next]: [1] };
      s.commitChecks = { ...s.commitChecks, [next]: passing };
      s.runs = [report(8, next, "in_progress")];
    });
    await b.read();
    // This commit's verdict read, and its report found still running.
    await w.until(
      () => evidenceState(onBranch()).checkedHead === next && pane().checks?.note === BUG_CHECKS_COPY.reportPending,
    );
    expect(evidenceState(onBranch())).toMatchObject({ verified: true, checkedHead: next });
    // The proof from the earlier commit stands until this commit's report is read.
    expect(provenRuns(onBranch()).get(1)).toBe(commitChecksUrl(REPO, own));
    expect(pane().checks?.note).toBe(BUG_CHECKS_COPY.reportPending);

    await gh.change((s) => {
      s.runs = [report(8, next)];
    });
    intervalPasses();
    await w.until(() => provenRuns(onBranch()).get(1) === commitChecksUrl(REPO, next) && !pane().checks?.note);
    expect(evidenceState(onBranch())).toMatchObject({ verified: true, proven: true, checkedHead: next });
    expect(provenRuns(onBranch()).get(1)).toBe(commitChecksUrl(REPO, next));
    own = next;
  });

  it("runs its checks on this computer until a PR includes its commit, then reads CI", async () => {
    const before = await runs();
    const solo = await b.commit("Focus on send", { "fixed.txt": "on send\n" });
    await b.read();
    await w.until(() => evidenceState(onBranch()).checkedHead === solo && pane().checks?.running === false);
    expect(evidenceState(onBranch())).toMatchObject({ verified: true, checkedHead: solo });
    expect(pane().checks?.where).toBe(BUG_CHECKS_COPY.local);
    expect(pane().checks?.last?.command).not.toBe("CI");
    expect(await runs()).toBe(before + 1);

    await gh.change((s) => {
      s.commitPulls = { ...s.commitPulls, [solo]: [1] };
      s.commitChecks = { ...s.commitChecks, [solo]: passing };
      s.runs = [report(9, solo)];
    });
    expect(await rerun()).toMatchObject({ ok: true });
    expect(pane().checks?.where).toBe(BUG_CHECKS_COPY.inCi);
    expect(pane().checks?.last).toMatchObject({ passed: true, command: "CI" });
    expect(await runs()).toBe(before + 1);
    own = solo;
  });

  it("runs its checks on this computer when CI can't be read, and says why", async () => {
    const before = await runs();
    await gh.change((s) => {
      s.signedIn = false;
    });
    expect(await rerun()).toMatchObject({ ok: true });
    expect(pane().checks?.where).toBe(BUG_CHECKS_COPY.ciUnread);
    expect(pane().checks?.last?.command).not.toBe("CI");
    expect(await runs()).toBe(before + 1);
    expect(evidenceState(onBranch())).toMatchObject({ verified: true, checkedHead: own });
  });
});
