/**
 * PR #140 re-review: a bug Done on this computer's verdict is read from CI only while it can still matter, so it is
 * never polled forever: until CI gives a finished verdict on its commit (a commit GitHub doesn't have yet is only "not
 * yet", one cheap call an interval), and not once its feature is merged or Done, so a project switched to CI doesn't
 * start reading its old Done bugs. Where checks run on this computer, Run checks on a Done bug says why nothing ran. Real
 * services, sockets, git, cards and evidence rules; GitHub (`gh`), the Agent SDK and the clock are faked, and the check
 * command is a small Node script of the project.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CANCELLED, ciVerdict, evidenceState } from "@featra/work-format";
import { BUG_NOTES } from "../src/bug-checks.ts";
import { bugBranch, type BugBranch } from "./bug-branch.ts";
import { fakeGh, FAKE_GH_TIMEOUT_MS, type FakeGh } from "./fake-gh.ts";
import { storyWorld, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let gh: FakeGh;
let b: BugBranch;
let bug = "";
let own = "";
let open = "";
const REPO = "acme/app";
const COMMAND = "node check.cjs";
const config = (where: "local" | "ci") =>
  `version: 1\nchecksWhere: ${where}\nrequireAccept: false\ncheckCommand: ${COMMAND}\n`;
const CHECK = `if (!require("fs").existsSync("fixed.txt")) process.exit(1);\n`;

const timers = new Map<number, { run: () => void; ms: number }>();
let next = 1;
const prTimers = {
  set: (fn: () => void, ms: number) => {
    const id = next++;
    timers.set(id, { run: fn, ms });
    return id;
  },
  clear: (id: unknown) => void timers.delete(id as number),
};
/**
 * The PR intervals kept here: the story PRs' and the checks'. A poller whose list of cards changed starts again, reading
 * at once, and sets its interval only once that read is done.
 */
const INTERVALS = 2;
/** The PR interval passes, and every read it starts finishes: each sets its next interval once done. */
async function passes() {
  await w.until(() => [...timers.values()].filter((t) => t.ms >= 60_000).length >= INTERVALS);
  const last = next;
  let fired = 0;
  for (const [id, t] of timers) {
    if (t.ms < 60_000) continue;
    timers.delete(id);
    t.run();
    fired++;
  }
  await w.until(() => [...timers].filter(([id, t]) => id >= last && t.ms >= 60_000).length >= fired);
}
/**
 * The PR interval passes until `seen` holds: the checks' poller picks up a card change from its own scan of the
 * project, which may land after the test's read, so the interval that first sees it isn't known ahead.
 */
async function passesUntil(seen: () => Promise<boolean>) {
  await w.until(async () => {
    await passes();
    return seen();
  });
}
/** How many times `gh` was asked about `commit`. */
const askedAbout = async (commit: string) => (await gh.calls()).filter((c) => c.args.join(" ").includes(commit)).length;
const rerun = (id: string) => w.window.ask("story.rerunChecks", { dir: w.dir, id });
/** Where the project's checks run, as its config says. */
async function checksIn(where: "local" | "ci") {
  await writeFile(join(w.dir, ".featra", "config.yaml"), config(where));
  await b.read();
}

beforeAll(async () => {
  gh = await fakeGh({ prs: [{ number: 1, url: `https://github.com/${REPO}/pull/1`, head: "feature", state: "OPEN" }] });
  w = await storyWorld({
    config: config("local").replace("version: 1\n", ""),
    github: { ghCommand: gh.command, ghTimeoutMs: FAKE_GH_TIMEOUT_MS, prTimers },
  });
  b = bugBranch(w);
  b.git("remote", "add", "origin", `https://github.com/${REPO}.git`);
  const confirmed = await w.window.ask("checks.set", { dir: w.dir, patch: { confirm: ["command"] } });
  if (confirmed.ok !== true) throw new Error("The check command wasn't confirmed.");
  // The feature's stories are out of the way: its bugs alone are in it.
  const stories = [5, 6, 7, 9, 10, 11, 12, 13].map((n) => ({ id: `STORY-${n}`, status: CANCELLED }));
  await b.commit("Add the check", { "check.cjs": CHECK }, stories);
  open = b.onBranch("FEAT-2").status;
});
afterAll(async () => {
  await w.close();
  await gh.dispose();
});

describe("a bug Done on this computer's verdict", () => {
  it("says on Run checks why nothing ran, where checks run on this computer", async () => {
    bug = await b.fileBug("Lost focus");
    own = await b.commit("Fix focus", { "fixed.txt": "fixed\n" }, [{ id: bug, status: "Acceptance" }]);
    await b.read();
    await w.until(() => b.onBranch(bug).status === "Done");
    expect(evidenceState(b.onBranch(bug))).toMatchObject({ verified: true, checkedHead: own });
    // A Run checks while the read's own check of it is in flight joins that one: the next is refused on its own.
    await w.until(async () => (await rerun(bug)).ok === false);
    expect(await rerun(bug)).toMatchObject({ ok: false, error: BUG_NOTES.done });
  });

  it("isn't read from CI once its feature is Done, when the project switches to CI", async () => {
    // A bug in review keeps the PR interval going: it is checked on this computer until a PR includes its commit.
    const sentinel = await b.fileBug("Lost scroll");
    await b.commit("FEAT-2: done", {}, [{ id: "FEAT-2", status: "done" }]);
    await checksIn("ci");
    const at = await b.commit("Fix scroll", { "scroll.txt": "fixed\n" }, [{ id: sentinel, status: "Acceptance" }]);
    await b.read();
    await w.until(() => evidenceState(b.onBranch(sentinel)).checkedHead === at);
    await passes();
    await passes();
    expect(await askedAbout(own)).toBe(0);
    expect(b.onBranch(bug).status).toBe("Done");
  });

  it("done before its push is read once an interval until CI passes it, then settled and read no more", async () => {
    await b.commit("FEAT-2: open again", {}, [{ id: "FEAT-2", status: open }]);
    await b.read();
    // GitHub doesn't have its commit: only "not yet". One cheap call an interval, and no checks read for it.
    await passesUntil(async () => (await askedAbout(own)) > 0);
    const before = await askedAbout(own);
    await passes();
    expect((await askedAbout(own)) - before).toBe(1);
    expect(ciVerdict(b.onBranch(bug))).toBe(false);

    await gh.change((s) => {
      s.commitPulls = { [own]: [1] };
      s.commitChecks = {
        [own]: { runs: [{ name: "test", status: "completed", conclusion: "success" }], statuses: [] },
      };
    });
    await passes();
    await w.until(() => ciVerdict(b.onBranch(bug)));
    expect(evidenceState(b.onBranch(bug))).toMatchObject({ verified: true, checkedHead: own });
    expect(b.onBranch(bug).status).toBe("Done");
    const settled = await askedAbout(own);
    await passes();
    await passes();
    expect(await askedAbout(own)).toBe(settled);
  });

  it("isn't read any more once its feature is Done, while CI never reported on its commit", async () => {
    const late = await b.fileBug("Lost cursor");
    const fix = await b.commit("Fix cursor", { "cursor.txt": "fixed\n" }, [{ id: late, status: "Acceptance" }]);
    await b.read();
    await w.until(() => b.onBranch(late).status === "Done");
    // A later commit of code, so the bug in review checks another commit than this one.
    await b.commit("Tidy scroll", { "scroll.txt": "tidied\n" });
    await b.read();
    const before = await askedAbout(fix);
    await passesUntil(async () => (await askedAbout(fix)) > before);
    expect(await askedAbout(fix)).toBeGreaterThan(before);

    await b.commit("FEAT-2: done", {}, [{ id: "FEAT-2", status: "done" }]);
    await b.read();
    // Once its scan sees the feature Done, an interval passes with no read of it.
    let seen = await askedAbout(fix);
    await passesUntil(async () => {
      const now = await askedAbout(fix);
      const still = now === seen;
      seen = now;
      return still;
    });
    const finished = await askedAbout(fix);
    await passes();
    await passes();
    expect(await askedAbout(fix)).toBe(finished);
    expect(b.onBranch(late).status).toBe("Done");
  });
});
