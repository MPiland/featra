import { readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { expect, test } from "./fixtures.ts";
import { git } from "./draft-project.ts";
import { githubApp, provenStory } from "./proven-story.ts";
import { uxShot } from "./ux-shot.ts";
import { openView } from "./nav.ts";

/**
 * BUG-93: merging a story whose folder holds another worktree with uncommitted work, in the world of proven-story.ts.
 * Auto-merge is turned off, so the user clicks Merge. The story merges, its folder stays with everything in it, and
 * the row says which worktree in it has work.
 */
test("Merge a story with another worktree in its folder: the work there stays, and the row says so", async () => {
  const world = await githubApp();
  try {
    const { page, repo } = world;
    await openView(page, "Settings");
    await page
      .getByRole("navigation", { name: "Settings pages" })
      .getByRole("list", { name: "Project" })
      .getByRole("button", { name: "Workflow" })
      .click();
    const autoMerge = page.getByRole("switch", { name: "Auto-merge stories" });
    await autoMerge.click();
    await expect(autoMerge).toHaveAttribute("aria-checked", "false");

    const { row, id, branch, folder } = await provenStory(world);
    const side = join(folder, ".claude", "worktrees", "side");
    git(repo.dir, "worktree", "add", "-q", "-b", "side", side);
    await writeFile(join(side, "wip.txt"), "not committed\n");

    await row.getByRole("button", { name: `Merge ${id}` }).click({ timeout: 30_000 });
    const note = row.getByRole("status");
    await expect(note).toContainText(
      `${basename(folder)} is still there. It has work that may not be saved anywhere else: .claude/worktrees/side (1 file).`,
      { timeout: 30_000 },
    );
    await expect(row).toContainText("Merged");
    await uxShot(page, "bug-93-merged-folder-with-other-work", note);
    expect(await readFile(join(side, "wip.txt"), "utf8")).toBe("not committed\n");
    expect(await readFile(join(folder, "work.txt"), "utf8")).toBe("the story's work\n");
    expect(git(repo.dir, "branch", "--list", branch)).not.toBe("");
  } finally {
    await world.dispose();
  }
});
