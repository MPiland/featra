/** STORY-26: what a merged story's pane lists, read by the real reader from real merges. */
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FOLDER_CHANGES_MESSAGES } from "@featra/work-format";
import { createChangesReader } from "../src/changes-read.ts";
import type { ChangesTarget } from "../src/changes-target.ts";
import type { CardRepo } from "./card-repo.ts";
import { changesRepo, FEATURE, lines, rows, STORY, submodule } from "./changes-repo.ts";

const reader = createChangesReader();
let repo: CardRepo;
/** The story's folder, made from the feature's branch. */
let tree: string;

const put = (path: string, text: string, dir = tree) => writeFile(join(dir, path), text);
const list = async (t: ChangesTarget) => rows(await reader.list(t));
const file = async (path: string, t: ChangesTarget) => lines(await reader.file(t, path));

beforeEach(async () => {
  ({ repo, tree } = await changesRepo());
});
afterEach(() => repo.dispose());

const merged = (extra: Partial<Extract<ChangesTarget, { kind: "merged" }>> = {}): ChangesTarget => ({
  kind: "merged",
  dir: repo.main,
  into: FEATURE,
  feature: true,
  tip: "",
  story: { id: "STORY-1", pr: "https://github.com/acme/app/pull/7", branch: STORY },
  ...extra,
});
/** Merges the story's branch into the feature's, as GitHub's PR merge does. */
const merge = (message = `Merge pull request #7 from acme/${STORY}`) =>
  repo.commitOn(FEATURE, async (t) => void repo.git(t, "merge", "-q", "--no-ff", "--no-commit", STORY), message);

describe("a merged story", () => {
  it("shows every round it was merged in, and nothing that came after", async () => {
    await put("a.txt", "one\n2\nthree\n");
    await put("new.txt", "n\n");
    repo.commit(tree, "round one");
    await merge();
    await repo.commitOn(FEATURE, (t) => put("later.txt", "later\n", t), "later");
    await put("a.txt", "one\n2\n3\n");
    repo.commit(tree, "round two");
    await merge();
    await rm(tree, { recursive: true, force: true });
    const changes = await reader.list(merged());
    expect(rows(changes)).toEqual(["modified a.txt +2 -2", "added new.txt +1 -0"]);
    expect(changes).toMatchObject({ scope: { kind: "merged", branch: FEATURE } });
    expect(await file("a.txt", merged())).toEqual([
      [" 1 one", "-2 two", "+2 2", " 3 three"],
      [" 1 one", " 2 2", "-3 three", "+3 3"],
    ]);
    expect(await file("later.txt", merged())).toBe("none");
  });

  it("finds it in the base once the feature's branch is gone, and when its PR was squashed", async () => {
    await put("a.txt", "one\n2\nthree\n");
    repo.commit(tree, "work");
    await merge();
    repo.git(repo.main, "merge", "-q", "--no-ff", "-m", "feature", FEATURE);
    const base = { into: "main", feature: false };
    expect(await list(merged(base))).toEqual(["modified a.txt +1 -1"]);
    await repo.commitOn("main", (t) => put("squashed.txt", "s\n", t), "See the changes (#12)");
    const squashed = { id: "STORY-9", pr: "https://github.com/acme/app/pull/12", branch: "featra/story-9" };
    expect(await list(merged({ ...base, story: squashed }))).toEqual(["added squashed.txt +1 -0"]);
    expect(await file("squashed.txt", merged({ ...base, story: squashed }))).toEqual([["+1 s"]]);
  });

  it("shows a submodule's commit, also one that took a folder's place", async () => {
    await mkdir(join(tree, "was"));
    await put("was/in.txt", "inner\n");
    repo.commit(tree, "folder");
    await merge();
    await rm(join(tree, "was"), { recursive: true });
    repo.git(tree, "add", "-A");
    const sub = await submodule(repo, tree, "sub");
    const was = await submodule(repo, tree, "was");
    repo.commit(tree, "submodules");
    await merge();
    expect(await file("sub", merged())).toEqual([[`+1 Subproject commit ${sub}`]]);
    expect(await file("was", merged())).toEqual([[`+1 Subproject commit ${was}`]]);
    expect(await file("was/in.txt", merged())).toEqual([["+1 inner"], ["-1 inner"]]);
  });

  it("says when its merge can't be found", async () => {
    expect(await list(merged())).toEqual([FOLDER_CHANGES_MESSAGES.noMerge(FEATURE)]);
  });
});
