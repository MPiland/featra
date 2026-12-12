/**
 * PR #140 re-review: a Featra started again reads CI once more for a bug whose pass may have had its test report
 * unread, since only the card is left to say so. A first read that can't reach GitHub doesn't use that read up: the
 * next interval reads it, and the report proves the bug. Real services, sockets, git, cards and evidence rules;
 * GitHub (`gh`, with its PRs, checks, workflow runs and artifacts), the Agent SDK and the clock are faked.
 */
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { evidenceState } from "@featra/work-format";
import { createAllowedProjects } from "../src/allowed-projects.ts";
import { createServices } from "../src/services.ts";
import { bugBranch, type BugBranch } from "./bug-branch.ts";
import { fakeGh, FAKE_GH_TIMEOUT_MS, junitXml, type FakeGh } from "./fake-gh.ts";
import { fakeClaude } from "./fake-query.ts";
import { clockNow, storyWorld, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let gh: FakeGh;
let b: BugBranch;
let bug = "";
let own = "";
const REPO = "acme/app";
const FILE = "test/focus.test.ts";
const passing = { runs: [{ name: "test", status: "completed", conclusion: "success" }], statuses: [] };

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
const at = () => evidenceState(b.onBranch(bug));

beforeAll(async () => {
  gh = await fakeGh();
  w = await storyWorld({
    config: "checksWhere: ci\ntestReportArtifact: test-report-*\ncheckCommand: node check.cjs\n",
    github: { ghCommand: gh.command, ghTimeoutMs: FAKE_GH_TIMEOUT_MS, prTimers: first.prTimers },
  });
  b = bugBranch(w);
  b.git("remote", "add", "origin", `https://github.com/${REPO}.git`);
  bug = await b.fileBug("Lost focus");
  own = await b.commit("Fix focus", { "fixed.txt": "fixed\n" }, [
    {
      id: bug,
      status: "Acceptance",
      edit: (c) => ({
        ...c,
        acs: [{ text: "Focus returns after a send", done: false, test: `${FILE}::focus > returns` }],
      }),
    },
  ]);
  // CI passed the fix; its test report isn't there yet.
  await gh.change((s) => {
    s.prs = [{ number: 1, url: `https://github.com/${REPO}/pull/1`, head: b.feature, state: "OPEN" }];
    s.commitPulls = { [own]: [1] };
    s.commitChecks = { [own]: passing };
  });
});
afterAll(async () => {
  await w.close();
  await gh.dispose();
});

describe("a Featra started again", () => {
  it("reads CI once more for an unread report on the next interval when its first read can't reach GitHub", async () => {
    await b.read();
    await w.until(() => at().verified && at().checkedHead === own);
    expect(at().proven).toBe(false);

    // The first Featra closes the project; GitHub can't be read as the next one starts.
    w.allowed.set([]);
    await gh.change((s) => {
      s.signedIn = false;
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
      const before = (await gh.calls()).length;
      allowed.set([w.dir]);
      await w.until(async () => (await gh.calls()).slice(before).some((c) => c.args.join(" ").includes(own)));
      // An interval passes with GitHub still unreadable: every read it starts, the first among them, is finished.
      await again.passes();
      // GitHub can be read again, and the report is there.
      await gh.change((s) => {
        s.signedIn = true;
        s.runs = [
          {
            id: 7,
            headSha: own,
            artifacts: { "test-report-ubuntu": { "junit.xml": junitXml([[FILE, "focus > returns", "passed"]]) } },
          },
        ];
      });
      await again.passes();
      await w.until(() => at().proven);
      expect(at()).toMatchObject({ verified: true, proven: true, checkedHead: own });
    } finally {
      await later.close();
    }
  });
});
