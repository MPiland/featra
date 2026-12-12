/**
 * STORY-100: a bug's own commit, which its checks run on and its Verified is for, and GitHub's checks of it as one
 * verdict. The rules run for real; only the log text and GitHub's answers are built here.
 */
import { describe, expect, it } from "vitest";
import {
  BUG_CHECKS_COPY,
  buildCardView,
  cardsOnly,
  checksRecordedMessage,
  commitChecks,
  firstParentLogArgs,
  ownCommit,
  parseFirstParentLog,
  setStatus,
  type CardChecks,
  type FirstParentCommit,
  type OwnedCard,
} from "../src/index.ts";
import { at, config, feature, story } from "./fixtures.ts";

const sha = (n: number) => String(n).repeat(40).slice(0, 40);
const block = (commit: string, parents: string[], files: string[]) =>
  `\x1e${commit}\x1f${parents.join(" ")}\n\n${files.join("\n")}\n`;
const c = (n: number, files: string[], parents = 1): FirstParentCommit => ({ commit: sha(n), parents, files });
const CARD = ".featra/cards/BUG-1-x.md";
const OTHER = ".featra/cards/BUG-2-y.md";

describe("a branch's first-parent log", () => {
  it("is read newest first, with each commit's parents and the files it changed", () => {
    const out = [
      block(sha(3), [sha(2)], [CARD]),
      block(sha(2), [sha(1), sha(9)], []),
      block(sha(1), [], ["src/a.ts", CARD]),
    ].join("");
    expect(parseFirstParentLog(out)).toEqual([c(3, [CARD]), c(2, [], 2), c(1, ["src/a.ts", CARD], 0)]);
    expect(parseFirstParentLog("")).toEqual([]);
    expect(firstParentLogArgs("refs/heads/feature/2-x")).toContain("--first-parent");
    expect(firstParentLogArgs("refs/heads/feature/2-x").at(-1)).toBe("refs/heads/feature/2-x");
  });
});

describe("a bug's own commit", () => {
  it("is the newest that changes more than cards", () => {
    expect(ownCommit([c(3, [CARD]), c(2, ["src/fix.ts", CARD]), c(1, ["src/a.ts"])])).toBe(sha(2));
    expect(ownCommit([c(2, ["src/fix.ts"]), c(1, [CARD])])).toBe(sha(2));
  });

  it("isn't moved by a commit recording its own evidence or Accept, nor by another bug's", () => {
    const fix = c(1, ["src/fix.ts"]);
    // BUG-1's checks recorded, then BUG-2's: neither moves the other's own commit, so neither runs the other's again.
    expect(ownCommit([c(3, [OTHER]), c(2, [CARD]), fix])).toBe(sha(1));
    expect(cardsOnly(c(2, [CARD, OTHER]))).toBe(true);
  });

  it("is moved by a knowledge commit, a merge, or a commit that changes no file", () => {
    expect(ownCommit([c(3, ["CONTEXT.md", CARD]), c(1, ["src/fix.ts"])])).toBe(sha(3));
    expect(ownCommit([c(3, [CARD], 2), c(1, ["src/fix.ts"])])).toBe(sha(3));
    expect(ownCommit([c(3, []), c(1, ["src/fix.ts"])])).toBe(sha(3));
    expect(ownCommit([c(3, [CARD], 0)])).toBe(sha(3));
  });

  it("is the oldest read when every commit read is of cards alone, and none for no history", () => {
    expect(ownCommit([c(3, [CARD]), c(2, [OTHER])])).toBe(sha(2));
    expect(ownCommit([])).toBeNull();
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
    expect(BUG_CHECKS_COPY.waiting(sha(7))).toBe("CI hasn't reported on 7777777 yet.");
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
