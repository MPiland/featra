/**
 * STORY-100: a bug's own commit, which its checks run on and its Verified is for, and GitHub's checks of it as one
 * verdict. The rules run for real; only the log text and GitHub's answers are built here.
 */
import { describe, expect, it } from "vitest";
import {
  BUG_CHECKS_COPY,
  buildCardView,
  checksRecordedMessage,
  codeCommitArgs,
  commitChecks,
  LATER_LIMIT,
  laterCommitsArgs,
  loggedCommit,
  newestMergeArgs,
  setStatus,
  type CardChecks,
  type OwnedCard,
} from "../src/index.ts";
import { at, config, feature, story } from "./fixtures.ts";

const sha = (n: number) => String(n).repeat(40).slice(0, 40);
const CARD = ".featra/cards/BUG-1-x.md";

// Which commit is the bug's own is git's to find, in a real repository: server test/bug-own-commit.test.ts.
describe("the queries for a bug's own commit", () => {
  it("ask git for the newest first-parent commit outside the cards folder, and the merges after it", () => {
    const ref = "refs/heads/feature/2-x";
    expect(codeCommitArgs(ref)).toEqual([
      "log",
      "--first-parent",
      "-n1",
      "--format=%H",
      ref,
      "--",
      ":/",
      ":(top,exclude).featra/cards",
    ]);
    expect(newestMergeArgs(ref, sha(1)).at(-1)).toBe(`${sha(1)}..${ref}`);
    expect(newestMergeArgs(ref, null).at(-1)).toBe(ref);
    expect(newestMergeArgs(ref, null)).toContain("--merges");
  });

  it("ask git for at most the newest hundred first-parent commits after it, so a long branch stays cheap", () => {
    expect(LATER_LIMIT).toBe(100);
    expect(laterCommitsArgs(sha(1), "refs/heads/feature/x")).toEqual([
      "rev-list",
      "--first-parent",
      "--max-count=100",
      "--reverse",
      `${sha(1)}..refs/heads/feature/x`,
    ]);
  });

  it("read the one commit printed, and none for no output", () => {
    expect(loggedCommit(`${sha(3)}\n`)).toBe(sha(3));
    expect(loggedCommit("")).toBeNull();
    expect(loggedCommit("fatal: bad revision")).toBeNull();
  });
});

const run = (name: string, status: string, conclusion: string | null) => ({ name, status, conclusion });
const status = (context: string, state: string) => ({ context, state });
const runs = (...list: unknown[]) => ({ total_count: list.length, check_runs: list });
const statuses = (...list: unknown[]) => ({ state: "x", statuses: list });

describe("GitHub's checks of a commit", () => {
  it("pass only when every check run and status passed", () => {
    expect(commitChecks(runs(run("test", "completed", "success")), statuses(status("ci/x", "success")))).toEqual({
      verdict: "passing",
      failing: [],
    });
    expect(commitChecks(runs(run("lint", "completed", "skipped")), statuses())?.verdict).toBe("passing");
  });

  it("fail when any failed, naming each, even with others still running", () => {
    const read = commitChecks(
      runs(run("test", "completed", "failure"), run("e2e", "in_progress", null)),
      statuses(status("deploy", "error")),
    );
    expect(read).toEqual({ verdict: "failing", failing: ["test", "deploy"] });
    expect(BUG_CHECKS_COPY.failing(read!.failing)).toBe("Failed: test, deploy");
    expect(BUG_CHECKS_COPY.failing([])).toBe("");
  });

  it("are pending while any runs, none when nothing reported, and unread when an answer isn't GitHub's", () => {
    expect(commitChecks(runs(run("test", "queued", null)), statuses())?.verdict).toBe("pending");
    expect(commitChecks(runs(), statuses(status("ci", "pending")))?.verdict).toBe("pending");
    expect(commitChecks(runs(), statuses())?.verdict).toBe("none");
    expect(commitChecks(null, statuses())).toBeNull();
    expect(commitChecks(runs(), { message: "Not Found" })).toBeNull();
  });

  it("are unread when GitHub counts more than the answer lists, as a page left unread may hold a failure", () => {
    const passing = run("test", "completed", "success");
    expect(commitChecks({ total_count: 101, check_runs: [passing] }, statuses())).toBeNull();
    expect(commitChecks(runs(passing), { total_count: 2, statuses: [status("ci", "success")] })).toBeNull();
    expect(commitChecks(runs(passing), { total_count: 1, statuses: [status("ci", "success")] })?.verdict).toBe(
      "passing",
    );
  });

  it("are recorded, where no checkout has the branch, by a commit that says so", () => {
    expect(checksRecordedMessage("BUG-1")).toBe("BUG-1: checks recorded");
  });
});

describe("a bug's card no checkout has", () => {
  const feat = { kind: "feature" as const, branch: "feature/2-x" };
  const bug = setStatus(story("BUG-1", "FEAT-2", { type: "bug", status: "In Progress" }), "Acceptance", "x", at(5));
  const owned: OwnedCard = { card: bug, owner: feat, shownFrom: feat, path: CARD };
  const ctx = { config, cards: [feature("FEAT-2"), bug] };
  const checks: CardChecks = { running: false, idle: null, last: null, failedAcs: [], note: null };

  it("still offers Run checks and Accept, which act on its branch; a story's read-only card offers neither", () => {
    const view = buildCardView(owned, false, ctx, checks);
    expect(view.readOnly).not.toBeNull();
    expect(view.gaps.map((g) => [g.step, g.action])).toEqual([
      ["verified", "run-checks"],
      ["accepted", "accept"],
    ]);
    const asStory = { ...owned, card: { ...bug, id: "STORY-1", type: "story" as const } };
    expect(buildCardView(asStory, false, ctx, checks).gaps.map((g) => g.action)).toEqual([null, null]);
  });
});
