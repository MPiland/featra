/**
 * STORY-100: where a project's checks run in CI, a bug's are GitHub's checks on its own commit, read through `gh`:
 * nothing reported yet is said on its card, a failing check is a failure with the checks named, and a passing commit
 * makes it Verified, with its criteria proven by CI's test report. Real services, sockets, git, cards and evidence
 * rules; GitHub (`gh`, with its check runs, workflow runs and artifacts), the Agent SDK and the clock are faked.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BUG_CHECKS_COPY,
  evidenceState,
  parseCard,
  serializeCard,
  setStatus,
  type CardView,
} from "@featra/work-format";
import { fakeGh, FAKE_GH_TIMEOUT_MS, junitXml, type FakeGh } from "./fake-gh.ts";
import { storyWorld, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let gh: FakeGh;
let feature = "";
let bug = "";
let own = "";
const git = (...args: string[]) => w.repo.git(w.repo.main, ...args).trim();
const FILE = "test/focus.test.ts";
const fileOf = (id: string) =>
  `.featra/cards/${
    git("ls-tree", "--name-only", `${feature}:.featra/cards`)
      .split("\n")
      .find((n) => n.startsWith(`${id}-`)) ?? ""
  }`;
const onBranch = () => parseCard(git("show", `${feature}:${fileOf(bug)}`));
const run = (conclusion: string | null, name: string) => ({
  name,
  status: conclusion === null ? "in_progress" : "completed",
  conclusion,
});
let pane: () => CardView;
const rerun = () => w.window.ask("story.rerunChecks", { dir: w.dir, id: bug });

beforeAll(async () => {
  gh = await fakeGh();
  w = await storyWorld({
    config: "checksWhere: ci\ntestReportArtifact: test-report-*\n",
    github: { ghCommand: gh.command, ghTimeoutMs: FAKE_GH_TIMEOUT_MS, prTimers: { set: () => 0, clear: () => {} } },
  });
  git("remote", "add", "origin", "https://github.com/acme/app.git");
  feature = git("for-each-ref", "--format=%(refname:short)", "refs/heads/feature/").split("\n")[0]!;
  const filed = await w.window.ask("bug.file", {
    dir: w.dir,
    title: "Lost focus",
    description: "",
    cause: "FEAT-2",
    placement: "feature:FEAT-2",
  });
  bug = (filed.result as { id: string }).id;
  // The fix and the card in Acceptance, with a criterion linked to its test, in one commit nobody has checked out.
  const path = fileOf(bug);
  const fixed = {
    ...setStatus(onBranch(), "Acceptance", "dev-lead", "2026-11-10T12:00:00Z"),
    acs: [{ text: "Focus returns after a send", done: false, test: `${FILE}::focus > returns` }],
  };
  await w.repo.commitOn(
    feature,
    async (tree) => {
      await writeFile(join(tree, "fixed.txt"), "fixed\n");
      await writeFile(join(tree, path), serializeCard(fixed));
    },
    "Fix focus",
  );
  own = git("rev-parse", feature);
  const answered = await w.window.ask("card.watch", { dir: w.dir, id: bug });
  pane = () =>
    w.window.socket.frames
      .filter((f) => f.event === "card.view" && f.watch === answered.id)
      .map((f) => f.data as CardView)
      .at(-1) ?? (answered.result as CardView);
});
afterAll(async () => {
  await w.close();
  await gh.dispose();
});

describe("a bug whose checks run in CI", () => {
  it("says CI hasn't reported on its own commit yet", async () => {
    await w.window.ask("checks.load", { dir: w.dir });
    await w.until(() => pane().checks?.idle === BUG_CHECKS_COPY.waiting(own));
    expect(evidenceState(onBranch()).checkedHead).toBeNull();
  });

  it("shows a running check as running, and records nothing yet", async () => {
    await gh.change((s) => {
      s.commitChecks = { [own]: { runs: [run("success", "lint"), run(null, "test")], statuses: [] } };
    });
    expect(await rerun()).toMatchObject({ ok: true });
    expect(pane().checks?.running).toBe(true);
    expect(evidenceState(onBranch()).checkedHead).toBeNull();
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

  it("is Verified once every check passes, and Proven by CI's test report", async () => {
    await gh.change((s) => {
      s.commitChecks = {
        [own]: {
          runs: [run("success", "lint"), run("success", "test")],
          statuses: [{ context: "deploy", state: "success" }],
        },
      };
      s.runs = [
        {
          id: 7,
          headSha: own,
          artifacts: { "test-report-ubuntu": { "junit.xml": junitXml([[FILE, "focus > returns", "passed"]]) } },
        },
      ];
    });
    expect(await rerun()).toMatchObject({ ok: true });
    expect(pane().checks?.last).toMatchObject({ passed: true, command: "CI" });
    const ev = evidenceState(onBranch());
    expect(ev).toMatchObject({ verified: true, proven: true, checkedHead: own });
  });

  it("says when CI can't be read", async () => {
    await gh.change((s) => {
      s.signedIn = false;
    });
    expect(await rerun()).toMatchObject({ ok: true });
    expect(pane().checks?.note).toBe(BUG_CHECKS_COPY.unread);
    // What was recorded stands.
    expect(evidenceState(onBranch())).toMatchObject({ verified: true, checkedHead: own });
  });
});
