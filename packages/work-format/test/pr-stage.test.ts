import { describe, expect, it } from "vitest";
import { prBesideStage, PR_STAGE_COPY } from "../src/pr-stage.ts";
import { readPr, withPrStatus } from "../src/prs.ts";
import {
  bringBackNotice,
  buildCardView,
  CANCELLED,
  mergedStory,
  NOTICE_SUMMARY_MAX,
  recordEvidence,
  revertedNotice,
  setStatus,
  type Card,
} from "../src/index.ts";
import { VERIFIED } from "../src/evidence.ts";
import { normalizeCardPr, type CardPr, type PrState, type PrStatus } from "../src/prs-types.ts";
import type { WorkList } from "../src/work-list-types.ts";
import { at, config, feature, story } from "./fixtures.ts";

const pr = (state: PrState): PrStatus => ({ state, checks: "passing" });
const live = { merged: false, cancelled: false };
const merged = { merged: true, cancelled: false };
const cancelled = { merged: false, cancelled: true };

describe("prBesideStage", () => {
  it.each([
    ["open", merged, "merged", null],
    ["draft", merged, "merged", null],
    ["merged", merged, "merged", null],
    ["closed", merged, "closed", PR_STAGE_COPY.closedMerged],
    ["open", live, "open", null],
    ["draft", live, "draft", null],
    ["merged", live, "merged", PR_STAGE_COPY.mergedOutside],
    ["closed", live, "closed", PR_STAGE_COPY.closedUnmerged],
    ["open", cancelled, "open", PR_STAGE_COPY.openCancelled],
    ["draft", cancelled, "draft", PR_STAGE_COPY.openCancelled],
    ["closed", cancelled, "closed", null],
    ["merged", cancelled, "merged", null],
  ] as const)("a %s PR beside %o shows %s, with note %s", (state, stage, shown, note) => {
    expect(prBesideStage(pr(state), stage)).toEqual({ status: { state: shown, checks: "passing" }, note });
  });

  it("names the branch a PR was merged into in place of the feature's, until the story is merged (BUG-104)", () => {
    const note = "The PR was merged into release/1, so its feature doesn't have the work.";
    expect(prBesideStage(pr("merged"), live, "release/1")).toEqual({ status: pr("merged"), note });
    expect(prBesideStage(pr("merged"), merged, "release/1").note).toBeNull();
    expect(prBesideStage(pr("merged"), cancelled, "release/1").note).toBeNull();
  });

  it("leaves a PR not read yet alone", () => {
    expect(prBesideStage(null, merged)).toEqual({ status: null, note: null });
  });
});

const worktree = { kind: "worktree" as const, branch: "story-4", path: "/w/story-4" };
const cardPr = (state: PrState) => ({ status: pr(state), create: false, opening: false, note: null });
const viewOf = (card: Card, state: PrState) =>
  buildCardView(
    { card, owner: worktree, shownFrom: worktree, path: "x.md" },
    true,
    { config, cards: [feature("FEAT-2"), card] },
    undefined,
    cardPr(state),
  );

describe("a story's card never contradicts its PR (STORY-79)", () => {
  const base = { ...story("STORY-4", "FEAT-2", { status: "In Review" }), pr: "https://github.com/o/r/pull/4" };

  it("shows a merged story's stale open PR as merged", () => {
    const card = mergedStory(base, "feature/x", "user", at(3));
    expect(viewOf(card, "open").prState).toEqual(cardPr("merged"));
  });

  it("says why a cancelled story's PR is still open", () => {
    const card = setStatus(base, CANCELLED, "user", at(3));
    expect(viewOf(card, "open").prState?.stageNote).toBe(PR_STAGE_COPY.openCancelled);
  });

  it("leaves a story and PR that agree as they are", () => {
    expect(viewOf(base, "open").prState).toEqual(cardPr("open"));
  });

  it("forgets where its PR went once the story is merged, on the card and its Work row (BUG-104)", () => {
    const went = { ...cardPr("merged"), elsewhere: "release/1" };
    const seen = (card: Card) =>
      buildCardView(
        { card, owner: worktree, shownFrom: worktree, path: "x.md" },
        true,
        { config, cards: [feature("FEAT-2"), card] },
        undefined,
        went,
      ).prState?.status?.elsewhere;
    expect(seen(base)).toBe("release/1");
    expect(seen(mergedStory(base, "feature/x", "user", at(3)))).toBeUndefined();
    const rowOf = (isMerged: boolean) => {
      const row = { id: "STORY-4", pr: base.pr, merged: isMerged, tone: "review" };
      const list = { epics: [{ features: [{ stories: [row] }] }], stale: [], problems: [] } as unknown as WorkList;
      const out = withPrStatus(list, () => ({ ...pr("merged"), elsewhere: "release/1" }));
      return out.epics[0]?.features[0]?.stories[0]?.prStatus?.elsewhere;
    };
    expect(rowOf(false)).toBe("release/1");
    expect(rowOf(true)).toBeUndefined();
  });

  it("offers no Merge while its closed PR gives way to a new one, on the card and its Work row (BUG-117)", () => {
    const ready = recordEvidence(setStatus(base, "Done", "user", at(3)), VERIFIED, "system", at(4));
    const seen = (closedOff: boolean) => {
      const source = { card: ready, owner: worktree, shownFrom: worktree, path: "x.md" };
      const state = { ...cardPr("closed"), ...(closedOff ? { closedOff: true as const } : {}) };
      return buildCardView(source, true, { config, cards: [feature("FEAT-2"), ready] }, undefined, state).mergeable;
    };
    expect(seen(false)).toBe(true);
    expect(seen(true)).toBeUndefined();
    const rowOf = (closedOff: boolean) => {
      const row = { id: "STORY-4", pr: base.pr, merged: false, mergeable: true, tone: "done" };
      const list = { epics: [{ features: [{ stories: [row] }] }], stale: [], problems: [] } as unknown as WorkList;
      const out = withPrStatus(
        list,
        () => pr("closed"),
        () => closedOff,
      );
      return out.epics[0]?.features[0]?.stories[0]?.mergeable;
    };
    expect(rowOf(false)).toBe(true);
    expect(rowOf(true)).toBe(false);
  });

  it("shows a merged story's stale open PR as merged in its Work row too", () => {
    const row = { id: "STORY-4", pr: base.pr, merged: true, tone: "done" };
    const list = { epics: [{ features: [{ stories: [row] }] }], stale: [], problems: [] } as unknown as WorkList;
    const out = withPrStatus(list, () => pr("open"));
    expect(out.epics[0]?.features[0]?.stories[0]?.prStatus).toEqual(pr("merged"));
  });
});

/** The PR on FEAT-2's card, as its view shows it. */
function featurePr(status: "active" | "done", read: CardPr) {
  const card = { ...feature("FEAT-2", status), pr: "https://github.com/o/r/pull/4" };
  const source = { card, owner: worktree, shownFrom: worktree, path: "x.md" };
  return buildCardView(source, true, { config, cards: [card] }, undefined, read).prState;
}

const noteOf = (status: "active" | "done", reverted: "sure" | "seems", create = true) =>
  featurePr(status, { ...cardPr("merged"), create, reverted })?.stageNote;

describe("a feature's card whose merge main reverted (BUG-124)", () => {
  it("reads the commit its merge put on that branch, once it is merged (BUG-124)", () => {
    const raw = {
      number: 14,
      url: "https://github.com/o/r/pull/14",
      state: "MERGED",
      mergeCommit: { oid: "0123456789ABCDEF0123456789abcdef01234567" },
    };
    expect(readPr(raw)?.merge).toBe("0123456789abcdef0123456789abcdef01234567");
    expect(readPr({ ...raw, state: "OPEN" })).not.toHaveProperty("merge");
    for (const mergeCommit of [null, {}, { oid: "--all" }])
      expect(readPr({ ...raw, mergeCommit })).not.toHaveProperty("merge");
  });

  it("says so, and only that it seems so when that isn't certain", () => {
    const sure = "main reverted this feature after it was merged.";
    expect(noteOf("active", "sure")).toBe(`${sure} Create PR brings it back.`);
    expect(noteOf("active", "seems")).toBe("main seems to have reverted this feature. Create PR brings it back.");
    expect(noteOf("active", "sure", false)).toBe(`${sure} To bring it back, revert that on main.`);
  });

  it("tells the Dev Lead of a revert in a notice that fits, and to leave bringing it back to the user (BUG-124)", () => {
    expect(revertedNotice("main", false, true)).toContain("Don't merge main into its branch");
    expect(revertedNotice("main", true, true)).toContain(
      "Change nothing and don't merge main in until the user decides",
    );
    for (const seems of [true, false]) {
      expect(revertedNotice("main", seems, true)).toContain("with Create PR.");
      expect(revertedNotice("main", seems, false)).toContain("by reverting that on main.");
      for (const create of [true, false])
        expect(revertedNotice("main", seems, create).length).toBeLessThanOrEqual(NOTICE_SUMMARY_MAX);
    }
    expect(bringBackNotice("feature.txt, more.txt", "featra/back/FEAT-1").length).toBeLessThanOrEqual(
      NOTICE_SUMMARY_MAX,
    );
  });

  it("tells the Dev Lead which files have no conflict marks, and whose they are", () => {
    const ref = "featra/back/FEAT-1";
    const kept = [
      { files: "old.txt", of: "main" },
      { files: "new.txt", of: "feature/1-ship" },
    ];
    const whole =
      " Files kept as main has them, without marks: old.txt." +
      " Files kept as feature/1-ship has them, without marks: new.txt." +
      " Change or delete each of those, or name it in a commit message to keep it so.";
    expect(bringBackNotice("", ref, kept)).toBe(
      `On its branch, run git merge ${ref}, settle the files below and commit. Then the user creates its PR.${whole}`,
    );
    expect(bringBackNotice("a.txt", ref, kept)).toBe(`${bringBackNotice("a.txt", ref)}${whole}`);
  });
  it("crosses the socket checked", () => {
    const read = ["sure", "seems", "maybe"].map((reverted) => normalizeCardPr({ create: true, reverted })?.reverted);
    expect(read).toEqual(["sure", "seems", undefined]);
  });

  it("says nothing of it once the feature is Done", () => {
    expect(noteOf("done", "sure")).toBeUndefined();
  });
});

describe("a feature's card whose PR was merged into another branch than main (BUG-113)", () => {
  const went = { ...cardPr("merged"), create: true, elsewhere: "release/1" };
  const seen = (status: "active" | "done") => featurePr(status, went);

  it("names the branch, as main doesn't have the work", () => {
    expect(seen("active")?.stageNote).toBe("The PR was merged into release/1, so main doesn't have the work.");
    expect(seen("active")?.status?.elsewhere).toBe("release/1");
  });

  it("says nothing of it once the feature is Done", () => {
    expect(seen("done")?.stageNote).toBeUndefined();
    expect(seen("done")?.status?.elsewhere).toBeUndefined();
  });
});
