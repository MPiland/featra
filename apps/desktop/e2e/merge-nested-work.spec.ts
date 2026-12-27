import { readFile, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { MERGE_MESSAGES } from "@featra/work-format";
import { expect, test } from "./fixtures.ts";
import { git } from "./draft-project.ts";
import { githubApp, provenStory } from "./proven-story.ts";
import { boxOf, fits, nameCell } from "./refusals.ts";
import { uxShot } from "./ux-shot.ts";

/**
 * BUG-93: merging a story whose folder holds another worktree with uncommitted work, in the world of proven-story.ts.
 * Auto-merge is off in the project's settings, so the user clicks Merge. The story merges, its folder stays with
 * everything in it, and the row says which worktree in it has work. A Merge refused before that is said there too.
 */
test("Merge a story with another worktree in its folder: the work there stays, and the row says so", async () => {
  const config = "version: 1\nchecksWhere: ci\ntestReportArtifact: test-report-*\nautoMerge: false\n";
  const world = await githubApp({}, { files: { ".featra/config.yaml": config } });
  try {
    const { page, repo } = world;
    const { row, id, branch, folder } = await provenStory(world);
    const side = join(folder, ".claude", "worktrees", "side");
    git(repo.dir, "worktree", "add", "-q", "-b", "side", side);
    await writeFile(join(side, "wip.txt"), "not committed\n");

    const merge = row.getByRole("button", { name: `Merge ${id}` });

    // A refusal, as long as the names of the files in it: one word, wider than the cell. It goes under the button.
    const own = `${"alongname".repeat(12)}notes.txt`;
    await writeFile(join(folder, own), "not committed\n");
    await merge.click({ timeout: 30_000 });
    const refusal = row.getByRole("alert");
    await expect(refusal).toHaveText(MERGE_MESSAGES.dirty(id, [own]), { timeout: 30_000 });
    await fits(refusal, nameCell(row));
    const button = await boxOf(merge);
    expect((await boxOf(refusal)).y).toBeGreaterThanOrEqual(button.y + button.height);
    await uxShot(page, "bug-93-merge-refused", refusal);
    await rm(join(folder, own));

    await merge.click({ timeout: 30_000 });
    const note = row.getByRole("status");
    await expect(note).toContainText(
      `${basename(folder)} is still there. It has work that may not be saved anywhere else: .claude/worktrees/side (1 file).`,
      { timeout: 30_000 },
    );
    await expect(row).toContainText("Merged");
    await fits(note, nameCell(row));
    await uxShot(page, "bug-93-merged-folder-with-other-work", note);
    expect(await readFile(join(side, "wip.txt"), "utf8")).toBe("not committed\n");
    expect(await readFile(join(folder, "work.txt"), "utf8")).toBe("the story's work\n");
    expect(git(repo.dir, "branch", "--list", branch)).not.toBe("");
  } finally {
    await world.dispose();
  }
});
