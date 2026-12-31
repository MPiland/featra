/**
 * BUG-146: a bug is moved on from In Review to Acceptance by the user on its card wherever its feature's branch is, as
 * its Accept is made (STORY-98): where no checkout has it, by a commit of the card on that branch. A real repository with
 * a started feature, bugs filed through the window socket and the project's own check command; only the Agent SDK and the
 * clock are faked.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { evidenceState, MERGE_COPY } from "@featra/work-format";
import { movedMessage } from "../src/merged-move.ts";
import { bugBranch, type BugBranch } from "./bug-branch.ts";
import { storyWorld, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let b: BugBranch;

beforeAll(async () => {
  w = await storyWorld({ drafted: true, config: "checksWhere: local\ncheckCommand: node check.cjs\n" });
  b = bugBranch(w);
  const confirmed = await w.window.ask("checks.set", { dir: w.dir, patch: { confirm: ["command"] } });
  if (confirmed.ok !== true) throw new Error("The check command wasn't confirmed.");
  await b.commit("Add the check", { "check.cjs": "process.exit(0);\n" });
});
afterAll(() => w.close());

/** A bug in review with its fix on its feature's branch, Verified by its checks. */
async function inReview(title: string, file: string) {
  const bug = await b.fileBug(title);
  await b.commit(`${bug}: fixed`, { [file]: "fixed\n" }, [{ id: bug, status: "In Review" }]);
  await b.read();
  await w.until(() => evidenceState(b.onBranch(bug)).verified);
  await b.read();
  return bug;
}
const move = (id: string, from: string, to: string) =>
  w.window.ask("card.update", { dir: w.dir, id, edit: { field: "status", from, to } });
const paneNow = async (id: string) => (await b.paneOf(id))();

describe("a bug in review whose feature's branch no checkout has", () => {
  let bug = "";

  it("offers its move on to Acceptance, and says so", async () => {
    bug = await inReview("Lost focus", "focus.txt");
    const pane = await paneNow(bug);
    expect(pane.readOnly).not.toBeNull();
    expect(pane).toMatchObject({ moveOnBranch: true, mergedNext: { do: "move", stage: "Acceptance" } });
    expect(pane.statusOptions.map((o) => o.value)).toEqual(["In Review", "Acceptance"]);
    expect(MERGE_COPY.nextStep(pane.mergedNext!, pane.evidence.accepted)).toBe(
      "Move it to Acceptance, then accept it.",
    );
    expect(pane.mergedInto).toBeUndefined();
  });

  it("isn't moved anywhere else", async () => {
    const tip = b.git("rev-parse", b.feature);
    const { readOnly } = await paneNow(bug);
    expect(await move(bug, "In Review", "In Progress")).toMatchObject({ result: { ok: false, error: readOnly } });
    expect(b.git("rev-parse", b.feature)).toBe(tip);
  });

  it("is moved by one commit of its card on that branch, and the Accept after it makes it Done", async () => {
    const tip = b.git("rev-parse", b.feature);
    expect(await move(bug, "In Review", "Acceptance")).toMatchObject({
      result: { ok: true, view: { status: "Acceptance", awaiting: true, acceptOnBranch: true } },
    });
    expect(b.git("rev-parse", `${b.feature}~1`)).toBe(tip);
    expect(b.git("log", "-1", "--format=%s", b.feature)).toBe(movedMessage(bug, "Acceptance"));
    expect(b.git("diff", "--name-only", `${b.feature}~1`, b.feature)).toBe(b.fileOf(bug));
    expect(b.onBranch(bug).history.at(-1)).toMatchObject({ from: "In Review", to: "Acceptance", by: "user" });
    expect(await w.window.ask("story.accept", { dir: w.dir, id: bug })).toMatchObject({ ok: true });
    expect(b.onBranch(bug).status).toBe("Done");
    expect(evidenceState(b.onBranch(bug))).toMatchObject({ accepted: true, verified: true });
  });

  it("is moved where that branch is checked out too, on the card there", async () => {
    const other = await inReview("Lost scroll", "scroll.txt");
    const tree = w.repo.git(w.repo.main, "worktree", "list", "--porcelain");
    expect(tree).not.toContain(`refs/heads/${b.feature}`);
    const home = b.git("branch", "--show-current");
    b.git("checkout", "-q", b.feature);
    try {
      await b.read();
      expect(await move(other, "In Review", "Acceptance")).toMatchObject({
        result: { ok: true, view: { status: "Acceptance", readOnly: null } },
      });
      expect(await w.window.ask("story.accept", { dir: w.dir, id: other })).toMatchObject({ ok: true });
      expect((await paneNow(other)).status).toBe("Done");
    } finally {
      b.git("checkout", "-q", "--force", home);
    }
  });
});
