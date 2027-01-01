import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "./fixtures.ts";
import { mergeOn } from "../../../packages/server/test/bare-remote.ts";
import { git } from "./draft-project.ts";
import { openView } from "./nav.ts";
import { githubApp, provenStory } from "./proven-story.ts";
import { tempDir } from "./temp-dirs.ts";
import { uxShot } from "./ux-shot.ts";

/**
 * BUG-145, BUG-152: a story whose checks passed on this computer is merged on GitHub with a commit of someone else that
 * was never checked, in the world of proven-story.ts. Its folder outlives the merge, and the checks that pass there
 * aren't of what was merged: its card says so, isn't Verified and offers Mark done anyway.
 */
test("A story merged with more than its checks passed on isn't Verified, and its card says why", async () => {
  // GitHub refuses Featra's own merge, so the story waits until someone merges it there.
  const world = await githubApp(
    { mergeFails: "X Pull request acme/app#1 is not mergeable." },
    { files: { ".featra/config.yaml": "version: 1\nchecksWhere: local\n" } },
  );
  const theirs = await tempDir("featra-theirs-");
  try {
    const { page, repo, remote, gh } = world;
    const { card, id, branch } = await provenStory(world, page, {
      storyStarted: async ({ folder }) => {
        // Git keeps a locked folder, so the story's outlives the merge.
        git(repo.dir, "worktree", "lock", folder);
        // The user confirms the check command, which saves itself on Enter.
        await openView(page, "Settings");
        await page
          .getByRole("navigation", { name: "Settings pages" })
          .getByRole("list", { name: "Project" })
          .getByRole("button", { name: "Workflow" })
          .click();
        const settings = page.getByRole("region", { name: "Checks" });
        await settings.getByRole("textbox", { name: "Check command" }).fill('node -e "process.exit(0)"');
        await settings.getByRole("textbox", { name: "Check command" }).press("Enter");
        await expect(settings.getByText("Saved")).toBeVisible();
        await openView(page, "Work");
        await page.getByRole("button", { name: "Shaping", exact: true }).click();
      },
    });
    const evidence = card.getByRole("list", { name: "Evidence" });
    await expect(evidence).toContainText("Verified: yes", { timeout: 30_000 });
    await card.getByRole("button", { name: "Status: In Review" }).click();
    await page.getByRole("listbox", { name: "Status" }).getByRole("option", { name: "Acceptance" }).click();
    await card.getByRole("button", { name: `Accept ${id}` }).click();
    await expect(evidence).toContainText("Accepted: yes", { timeout: 30_000 });

    // Someone adds a commit to its branch on GitHub and merges its PR there, and the window regains focus.
    git(theirs.dir, "clone", "-q", "-b", branch, remote, ".");
    await writeFile(join(theirs.dir, "later.txt"), "never checked\n");
    git(theirs.dir, "add", "-A");
    git(theirs.dir, "commit", "-q", "-m", "Add more");
    git(theirs.dir, "push", "-q", "origin", branch);
    const headSha = git(remote, "rev-parse", branch);
    mergeOn(git, remote, "feature/2-shaping", branch);
    await gh.change((s) => {
      for (const pr of s.prs) Object.assign(pr, { state: "MERGED", headSha });
    });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));

    const gaps = card.getByRole("group", { name: "Missing evidence" });
    await expect(gaps).toContainText("Not verified: what was merged hasn't passed its checks.", { timeout: 30_000 });
    await expect(gaps.getByRole("button", { name: "Mark done anyway" })).toBeVisible();
    await expect(evidence).toContainText("Verified: no");
    // No criterion's test was reported, so Proven is empty too, though the user accepted it (BUG-154).
    await expect(gaps).toContainText("Not proven: 2 not run yet.");
    await expect(evidence).toContainText("Proven: no");
    await expect(evidence).toContainText("Accepted: yes");
    await uxShot(page, "bug-152-card-merged-unchecked", gaps);
    const checks = card.getByRole("region", { name: "Checks" });
    const why = checks.getByText("Not saved on the card: this folder's commit isn't the one that was merged.");
    await expect(why).toBeVisible({ timeout: 30_000 });
    await expect(checks.getByRole("status")).toContainText("Checks passed");
    await uxShot(page, "bug-145-card-checks-not-saved", why);
  } finally {
    await world.dispose();
    await theirs.dispose();
  }
});
