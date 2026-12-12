/**
 * PR #140 re-review: where a project's checks run in CI, a bug checked on this computer before a PR includes its own
 * commit has a verdict only until CI's for that code replaces it. Verified, failed and Proven then follow CI, and the
 * card says which it shows. A bug Done on this computer's pass that CI then fails is reopened: back to Acceptance, its
 * Accept withdrawn, and its feature's approval held by it again.
 * What still waits on CI is read from the card, so a Featra started again reads it too. Real services, sockets, git,
 * cards and evidence rules; GitHub (`gh`), the Agent SDK and the clock are faked, and the check command is a small
 * Node script of the project.
 */
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BUG_CHECKS_COPY,
  CANCELLED,
  CI_REOPENED,
  ciVerdict,
  evidenceState,
  FEATURE_END_MESSAGES,
  type CardView,
} from "@featra/work-format";
import { createAllowedProjects } from "../src/allowed-projects.ts";
import { createServices } from "../src/services.ts";
import { bugBranch, type BugBranch } from "./bug-branch.ts";
import { fakeGh, FAKE_GH_TIMEOUT_MS, type FakeGh } from "./fake-gh.ts";
import { fakeClaude } from "./fake-query.ts";
import { clockNow, storyWorld, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let gh: FakeGh;
let b: BugBranch;
let bug = "";
let other = "";
let pane: () => CardView;
const REPO = "acme/app";
const COMMAND = "node check.cjs";
const ci = (conclusion: "success" | "failure") => ({
  runs: [{ name: "test", status: "completed", conclusion }],
  statuses: [],
});
// Fails until the fix is in, and while `broken.txt` says so.
const CHECK = `const fs = require("fs");
const broken = fs.existsSync("broken.txt") && fs.readFileSync("broken.txt", "utf8").trim() === "yes";
if (broken || !fs.existsSync("fixed.txt")) { console.log("still loses focus"); process.exit(1); }
`;

/** A Featra's timers on the PR interval: firing them is the interval passing. */
function intervalTimers() {
  const timers = new Map<number, { run: () => void; ms: number }>();
  let next = 1;
  return {
    prTimers: {
      set: (fn: () => void, ms: number) => {
        const id = next++;
        timers.set(id, { run: fn, ms });
        return id;
      },
      clear: (id: unknown) => void timers.delete(id as number),
    },
    /** The interval passes, and every read it starts finishes: each sets its next interval once done. */
    async passes() {
      await w.until(() => [...timers.values()].some((t) => t.ms >= 60_000));
      const last = next;
      let fired = 0;
      for (const [id, t] of timers) {
        if (t.ms < 60_000) continue;
        timers.delete(id);
        t.run();
        fired++;
      }
      await w.until(() => [...timers].filter(([id, t]) => id >= last && t.ms >= 60_000).length >= fired);
    },
  };
}
const first = intervalTimers();

const at = (id: string) => evidenceState(b.onBranch(id));
const approve = () => w.window.ask("feature.approve", { dir: w.dir, id: "FEAT-2" });

beforeAll(async () => {
  gh = await fakeGh({ prs: [{ number: 1, url: `https://github.com/${REPO}/pull/1`, head: "feature", state: "OPEN" }] });
  w = await storyWorld({
    config: `checksWhere: ci\ncheckCommand: ${COMMAND}\n`,
    github: { ghCommand: gh.command, ghTimeoutMs: FAKE_GH_TIMEOUT_MS, prTimers: first.prTimers },
  });
  b = bugBranch(w);
  b.git("remote", "add", "origin", `https://github.com/${REPO}.git`);
  const confirmed = await w.window.ask("checks.set", { dir: w.dir, patch: { confirm: ["command"] } });
  if (confirmed.ok !== true) throw new Error("The check command wasn't confirmed.");
  bug = await b.fileBug("Lost focus");
  // The feature's stories are out of the way: its bugs alone hold its approval.
  const stories = [5, 6, 7, 9, 10, 11, 12, 13].map((n) => ({ id: `STORY-${n}`, status: CANCELLED }));
  await b.commit("Add the check", { "check.cjs": CHECK }, stories);
  pane = await b.paneOf(bug);
});
afterAll(async () => {
  await w.close();
  await gh.dispose();
});

describe("a bug checked on this computer before a PR includes its commit", () => {
  it("has its pass replaced by CI's failure once CI checked that code, and its card says CI's is shown", async () => {
    const own = await b.commit("Fix focus", { "fixed.txt": "fixed\n" }, [{ id: bug, status: "Acceptance" }]);
    await b.read();
    await w.until(() => at(bug).verified && at(bug).checkedHead === own && pane().checks?.running === false);
    expect(ciVerdict(b.onBranch(bug))).toBe(false);
    expect(pane().checks?.where).toBe(BUG_CHECKS_COPY.local);
    expect(pane().checks?.last).toMatchObject({ passed: true, command: COMMAND });

    await gh.change((s) => {
      s.commitPulls = { [own]: [1] };
      s.commitChecks = { [own]: ci("failure") };
    });
    await first.passes();
    await w.until(() => !at(bug).verified && pane().checks?.last?.command === "CI");
    expect(at(bug).checkedHead).toBe(own);
    expect(ciVerdict(b.onBranch(bug))).toBe(true);
    expect(pane().checks?.where).toBe(BUG_CHECKS_COPY.inCi);
    expect(pane().checks?.last).toMatchObject({ passed: false, command: "CI" });
    expect(b.onBranch(bug).status).toBe("Acceptance");
  });

  it("has its failure replaced by CI's pass once CI checked that code", async () => {
    const own = await b.commit("Break the check", { "broken.txt": "yes\n" });
    await b.read();
    await w.until(() => at(bug).checkedHead === own && pane().checks?.last?.command === COMMAND);
    expect(at(bug).verified).toBe(false);
    expect(pane().checks?.where).toBe(BUG_CHECKS_COPY.local);

    await gh.change((s) => {
      s.commitPulls = { ...s.commitPulls, [own]: [1] };
      s.commitChecks = { ...s.commitChecks, [own]: ci("success") };
    });
    await first.passes();
    await w.until(() => at(bug).verified && pane().checks?.last?.command === "CI");
    expect(at(bug).checkedHead).toBe(own);
    expect(ciVerdict(b.onBranch(bug))).toBe(true);
    expect(pane().checks?.where).toBe(BUG_CHECKS_COPY.inCi);
  });

  it("is reopened when Done and CI then fails the commit it passed on here, and holds its feature again", async () => {
    other = await b.fileBug("Lost scroll");
    const own = await b.commit("Fix the check", { "broken.txt": "no\n" }, [{ id: other, status: "Acceptance" }]);
    await b.read();
    await w.until(() => at(other).verified && at(other).checkedHead === own);
    // The fix is pushed and CI is still running on it as the bug is accepted: CI is to speak for it once it finishes.
    await gh.change((s) => {
      s.commitPulls = { ...s.commitPulls, [own]: [1] };
      s.commitChecks = { ...s.commitChecks, [own]: { runs: [{ name: "test", status: "in_progress" }], statuses: [] } };
    });
    await first.passes();
    expect(await w.window.ask("story.accept", { dir: w.dir, id: other })).toMatchObject({ ok: true });
    await w.until(() => b.onBranch(other).status === "Done");
    expect(ciVerdict(b.onBranch(other))).toBe(false);
    expect(await approve()).toMatchObject({ ok: false, error: FEATURE_END_MESSAGES.unfinished("FEAT-2", 1) });

    await gh.change((s) => {
      s.commitChecks = { ...s.commitChecks, [own]: ci("failure") };
    });
    await first.passes();
    await w.until(() => ciVerdict(b.onBranch(other)) && ciVerdict(b.onBranch(bug)));
    expect(b.onBranch(other).status).toBe("Acceptance");
    expect(at(other)).toMatchObject({ verified: false, accepted: false, checkedHead: own });
    expect(b.onBranch(other).history.filter((e) => e.field === "reopened")).toMatchObject([
      { from: "Done", to: CI_REOPENED, by: "system" },
    ]);
    const reopened = await b.paneOf(other);
    await w.until(() => reopened().checks?.last?.command === "CI");
    expect(reopened().checks?.last).toMatchObject({ passed: false, command: "CI" });
    expect(await approve()).toMatchObject({ ok: false, error: FEATURE_END_MESSAGES.unfinished("FEAT-2", 2) });
  });
});
describe("a Featra started again", () => {
  it("reads CI again for what still waits on it, from the card: a failure re-run on GitHub", async () => {
    const own = at(bug).checkedHead ?? "";
    expect(own).toBe(at(other).checkedHead);
    // The first Featra closes the project; GitHub's checks are run again and pass.
    w.allowed.set([]);
    await gh.change((s) => {
      s.commitChecks = { ...s.commitChecks, [own]: ci("success") };
    });
    const again = intervalTimers();
    const allowed = createAllowedProjects();
    const later = createServices({
      allowed,
      log: () => {},
      now: () => clockNow,
      claude: fakeClaude().deps,
      mcpEntry: fileURLToPath(import.meta.url),
      ghCommand: gh.command,
      ghTimeoutMs: FAKE_GH_TIMEOUT_MS,
      prTimers: again.prTimers,
    });
    try {
      allowed.set([w.dir]);
      await again.passes();
      await w.until(() => at(bug).verified && at(other).verified);
      expect(at(bug).checkedHead).toBe(own);
      // Reopened, it needs the user's Accept again: acceptance is on here.
      expect(b.onBranch(other).status).toBe("Acceptance");
      expect(at(other).accepted).toBe(false);
      expect(ciVerdict(b.onBranch(other))).toBe(true);
    } finally {
      await later.close();
    }
  });
});
