/**
 * BUG-92: a feature whose CI hasn't been read as passing never merges on this computer instead, whatever the reason
 * GitHub can't be used: after UAT, by Merge to main or by Approve. Once GitHub answers it carries on without a restart.
 * The real detection, settings, feature end and merge on a real repository; the stand-in `gh` goes wrong, and the clock
 * is moved by hand.
 */
import { describe, expect, it } from "vitest";
import {
  evidenceState,
  FEATURE_END_MESSAGES,
  serializeCard,
  toIso,
  uatMergeWith,
  withScenarios,
  withUatResult,
  withUatStarted,
  type Card,
  type Scenario,
} from "@featra/work-format";
import { cardPath } from "./card-repo.ts";
import { checkRun } from "./fake-gh.ts";
import { FEATURE_BRANCH, featureWorld, PR, type FeatureStartOptions } from "./feature-end-world.ts";
import { comeBack, goWrong, type Trouble } from "./sign-in-trouble.ts";

const w = featureWorld();
const ID = "FEAT-1";
const dir = () => w.repo.main;
const SCENARIO: Scenario = { title: "Sign in", steps: ["Sign in"], expected: "Home shows", story: "STORY-1" };
/** What the merge after UAT, or the click, waits on as the Work list and the card show it. */
const waits = () => uatMergeWith({ state: "merging", base: "main" }, w.features.uatRead(dir(), ID));
const checks = (conclusion: string) => w.gh.change((s) => void (s.prs[0]!.checks = [checkRun(conclusion)]));
/** A check command that passes here, beside checks that run on CI: what a local merge would go by. */
const ON_CI: FeatureStartOptions = { checks: "ci", yaml: "checkCommand: node check.cjs\n" };

const SIGN_IN = "Sign in to GitHub first: run gh auth login.";
const INSTALL = "Install the GitHub CLI (gh) and sign in to GitHub first.";
const RETRYING = "Couldn't check GitHub. Trying again. If this goes on, run gh auth login.";
const UNCHECKED = "Couldn't check GitHub. Try again. If this goes on, run gh auth login.";
const TROUBLES: [Trouble, string, string][] = [
  ["signed out", SIGN_IN, SIGN_IN],
  ["hanging", RETRYING, UNCHECKED],
  ["erroring", RETRYING, UNCHECKED],
  ["not installed", INSTALL, INSTALL],
];

/** FEAT-1 accepted at UAT with its PR open and its checks not settled yet. */
async function acceptedAtUat(options: FeatureStartOptions) {
  await w.start({ ...options, yaml: `${options.yaml ?? ""}uat: true\n` });
  const at = toIso(w.clock.now());
  const ready = withScenarios(withUatStarted(w.onFeature(), at), [SCENARIO], "session:chat-1", at);
  const passed = withUatResult(ready, 0, SCENARIO.title, "passed", at) as Card;
  await w.commitOn(FEATURE_BRANCH, cardPath(ID), serializeCard(passed));
  await w.poll();
  expect(w.onFeature().pr).toBe(PR);
}

/** Nothing merged, here or on GitHub, and the PR is still open. */
async function expectNotMerged(base: string) {
  expect(w.tip("main")).toBe(base);
  expect(await w.callsOf("pr merge")).toEqual([]);
  expect((await w.gh.load()).prs[0]?.state).toBe("OPEN");
}

describe("the merge after UAT while GitHub can't be used (BUG-92)", () => {
  it.each(TROUBLES)("doesn't merge failed CI here with gh %s, and says why", async (trouble, why) => {
    await acceptedAtUat(ON_CI);
    const base = w.tip("main");
    await checks("FAILURE");
    await goWrong(trouble, w.gh, w.detection);
    for (let i = 0; i < 2; i++) await w.poll();
    await expectNotMerged(base);
    expect(waits()).toMatchObject({ reason: why });

    await comeBack(w.gh, w.detection);
    await w.poll();
    expect(waits()).toMatchObject({ reason: FEATURE_END_MESSAGES.failed });
    await checks("SUCCESS");
    await w.poll();
    expect(await w.callsOf("pr merge")).toHaveLength(1);
    expect(w.onMain().status).toBe("done");
  });

  it("goes from hanging to failing to answering in one run, merging only once CI is read as passed", async () => {
    await acceptedAtUat(ON_CI);
    const base = w.tip("main");
    await checks("SUCCESS");
    await goWrong("hanging", w.gh, w.detection);
    await w.poll();
    await expectNotMerged(base);
    await comeBack(w.gh, w.detection);
    await goWrong("erroring", w.gh, w.detection);
    w.clock.advance(15_000);
    await w.settle();
    await expectNotMerged(base);
    expect(waits()).toMatchObject({ reason: RETRYING });
    // The second read in a row GitHub didn't answer: the next is 30 seconds later, not the whole PR interval.
    await comeBack(w.gh, w.detection);
    w.clock.advance(30_000);
    await w.settle();
    expect(await w.callsOf("pr merge")).toHaveLength(1);
    expect(w.onMain().status).toBe("done");
  });

  it("doesn't merge here past its open PR when its checks run on this computer either", async () => {
    await w.start({ yaml: "uat: true\n" });
    await w.holdChecks();
    const at = toIso(w.clock.now());
    const ready = withScenarios(withUatStarted(w.onFeature(), at), [SCENARIO], "session:chat-1", at);
    await w.commitOn(FEATURE_BRANCH, cardPath(ID), serializeCard(ready));
    await w.releaseChecks();
    await w.poll();
    const base = w.tip("main");
    expect(w.onFeature().pr).toBe(PR);
    await goWrong("signed out", w.gh, w.detection);
    w.clock.advance(61_000);
    await w.commitOn(
      FEATURE_BRANCH,
      cardPath(ID),
      serializeCard(withUatResult(w.onFeature(), 0, SCENARIO.title, "passed", at) as Card),
    );
    await w.poll();
    await expectNotMerged(base);
    expect(waits()).toMatchObject({ reason: SIGN_IN });
    await comeBack(w.gh, w.detection);
    await w.poll();
    expect((await w.gh.load()).prs[0]?.state).toBe("MERGED");
    expect(w.onMain().status).toBe("done");
  });
});

describe("the user's click while GitHub can't be used (BUG-92)", () => {
  const clicks = [
    ["Merge to main", true],
    ["Approve", false],
  ] as const;
  const cases = clicks.flatMap(([click, accepted]) =>
    TROUBLES.map(([trouble, , why]) => [click, trouble, why, accepted] as const),
  );
  it.each(cases)("%s doesn't merge failed CI here with gh %s, and says why", async (_, trouble, why, accepted) => {
    await w.start(ON_CI);
    if (accepted) await w.acceptOnBranch();
    await w.poll();
    expect(w.onFeature().pr).toBe(PR);
    const base = w.tip("main");
    await checks("FAILURE");
    await goWrong(trouble, w.gh, w.detection);
    // Read meanwhile, so what this computer's own check command found is there to be gone by.
    await w.poll();
    await w.settle();
    const click = () => (accepted ? w.features.merge(dir(), ID) : w.features.approve(dir(), ID));
    await expect(click()).rejects.toThrow(why);
    await w.settle();
    await expectNotMerged(base);

    await comeBack(w.gh, w.detection);
    await checks("SUCCESS");
    await w.poll();
    expect(evidenceState(w.onFeature()).accepted).toBe(true);
    await w.features.merge(dir(), ID);
    expect(await w.callsOf("pr merge")).toHaveLength(1);
    expect(w.onMain().status).toBe("done");
  });
});

const dropRemote = async () => void w.repo.git(dir(), "remote", "remove", "origin");

describe("a merge whose GitHub remote can't be read just then (BUG-92)", () => {
  it.each(["when it is judged", "once it is judged"])("merges nothing if that is %s, then merges", async (when) => {
    await w.start(ON_CI);
    await w.acceptOnBranch();
    await w.poll();
    await checks("SUCCESS");
    await w.poll();
    const base = w.tip("main");
    // Asked just now, so the merge goes by that answer: GitHub is usable.
    expect((await w.settings.githubUse(dir())).usable).toBe(true);
    await w.settings.github(dir());
    if (when === "when it is judged") await dropRemote();
    else w.beforeLane = dropRemote;
    await expect(w.features.merge(dir(), ID)).rejects.toThrow(UNCHECKED);
    await expectNotMerged(base);

    w.repo.git(dir(), "remote", "add", "origin", w.remote);
    await w.poll();
    await w.features.merge(dir(), ID);
    expect(await w.callsOf("pr merge")).toHaveLength(1);
  });
});

describe("a project whose merges are this computer's (BUG-92)", () => {
  it("merges with no GitHub remote and no gh, asking gh nothing", async () => {
    w.detection.ghCommand = "gh-that-is-not-installed";
    await w.start({ remote: false });
    await w.acceptOnBranch();
    await w.poll();
    await w.features.merge(dir(), ID);
    expect(w.onMain().status).toBe("done");
    expect(await w.gh.calls()).toEqual([]);
  });

  it("merges here with a GitHub remote, no PR and its checks here, once gh clearly isn't signed in", async () => {
    await w.start({ gh: { signedIn: false } });
    await w.acceptOnBranch();
    await w.poll();
    await w.features.merge(dir(), ID);
    expect(w.onMain().status).toBe("done");
  });

  it("doesn't take that for granted while gh gives no clear answer", async () => {
    await w.start({ gh: { authFails: "error connecting to github.com" } });
    await w.acceptOnBranch();
    await w.poll();
    const base = w.tip("main");
    await expect(w.features.merge(dir(), ID)).rejects.toThrow(UNCHECKED);
    await expect(w.features.createPr(dir(), ID)).rejects.toThrow(UNCHECKED);
    expect(w.tip("main")).toBe(base);
  });
});
