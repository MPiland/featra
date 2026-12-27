/**
 * BUG-97: a bug's checks in a project that hasn't chosen where checks run, while GitHub doesn't say whether its repo is
 * public. They wait rather than run on this computer, the card says so, and start once when it is known. Real services,
 * sockets, git, cards and evidence rules; GitHub (`gh`), the Agent SDK and the clock are faked, and the check command is
 * a small Node script of the project.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BUG_CHECKS_COPY, CHECKS_COPY, evidenceState, type CardView } from "@featra/work-format";
import { HELD_CHECKS_READS } from "../src/checks-held.ts";
import { bugBranch, type BugBranch } from "./bug-branch.ts";
import { checkCounter } from "./bug-check-command.ts";
import { FAKE_GH_TIMEOUT_MS, fakeGh, type FakeGh } from "./fake-gh.ts";
import { intervalTimers } from "./interval-timers.ts";
import { clockNow, storyWorld, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let gh: FakeGh;
let b: BugBranch;
let bug = "";
let own = "";
let time = 0;
let runs: () => Promise<number>;
let pane: () => CardView;
let interval: ReturnType<typeof intervalTimers>;

beforeEach(async () => {
  time = clockNow.getTime();
  gh = await fakeGh({
    prs: [{ number: 1, url: "https://github.com/acme/app/pull/1", head: "feature", state: "OPEN" }],
  });
  interval = intervalTimers((check) => w.until(check), HELD_CHECKS_READS);
  w = await storyWorld({
    config: "checkCommand: node check.cjs\n",
    now: () => new Date(time),
    github: { ghCommand: gh.command, ghTimeoutMs: FAKE_GH_TIMEOUT_MS, prTimers: interval.prTimers },
  });
  b = bugBranch(w);
  await mkdir(join(w.dir, ".github", "workflows"), { recursive: true });
  await writeFile(join(w.dir, ".github", "workflows", "ci.yml"), "on: push\n");
  b.git("remote", "add", "origin", "https://github.com/acme/app.git");
  // What was found before the remote was there is no longer kept.
  time += 61_000;
  const counter = checkCounter(w);
  runs = counter.runs;
  await w.window.ask("checks.set", { dir: w.dir, patch: { confirm: ["command"] } });
  bug = await b.fileBug("Lost focus");
  await b.commit("Add the check", { "check.cjs": counter.check() });
  pane = await b.paneOf(bug);
  own = await b.commit("Fix focus", { "fixed.txt": "fixed\n" }, [{ id: bug, status: "Acceptance" }]);
  await b.read();
  await w.until(() => pane().checks?.idle === CHECKS_COPY.whereUnknown);
});
afterEach(async () => {
  await w.close();
  await gh.dispose();
});

const answers = async (visibility: "PUBLIC" | "PRIVATE") => {
  await gh.change((s) => {
    s.visibility = visibility;
    s.commitPulls = { [own]: [1] };
    s.commitChecks = {
      [own]: { runs: [{ name: "test", status: "completed", conclusion: "success" }], statuses: [] },
    };
  });
  time += 15_000;
  await interval.passes();
};

describe("a bug's checks while it isn't known where they run (BUG-97)", () => {
  it("run here once, when GitHub says the repo isn't public", async () => {
    expect(await runs()).toBe(0);
    expect(evidenceState(b.onBranch(bug)).verified).toBe(false);
    await answers("PRIVATE");
    await w.until(() => b.verifiedAt(bug, own));
    expect(await runs()).toBe(1);
  });

  it("are read from CI, and never run here, when GitHub says the repo is public", async () => {
    await answers("PUBLIC");
    await w.until(() => b.verifiedAt(bug, own));
    await w.until(() => pane().checks?.where === BUG_CHECKS_COPY.inCi);
    expect(await runs()).toBe(0);
  });

  it("run here once, when the user chooses this computer", async () => {
    await w.window.ask("checks.set", { dir: w.dir, patch: { where: "local" } });
    await w.until(() => b.verifiedAt(bug, own));
    expect(await runs()).toBe(1);
    expect(interval.armed()).toBe(false);
  });

  it("don't start, and GitHub is asked no more, in a project removed while they wait", async () => {
    await w.until(() => interval.armed());
    w.allowed.set([]);
    expect(interval.armed()).toBe(false);
    expect(await runs()).toBe(0);
  });

  it("run here once, when the user runs them by hand as GitHub answers", async () => {
    await gh.change((s) => {
      s.visibility = "PRIVATE";
    });
    time += 6_000;
    expect((await w.window.ask("story.rerunChecks", { dir: w.dir, id: bug })).ok).toBe(true);
    await w.until(() => b.verifiedAt(bug, own));
    expect(await runs()).toBe(1);
    expect(interval.armed()).toBe(false);
  });
});
