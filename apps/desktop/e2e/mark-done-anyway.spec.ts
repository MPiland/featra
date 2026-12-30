import { expect, test } from "./fixtures.ts";
import { mergeOn } from "../../../packages/server/test/bare-remote.ts";
import { checkRun } from "../../../packages/server/test/fake-gh.ts";
import { git } from "./draft-project.ts";
import { githubApp, provenStory } from "./proven-story.ts";
import { uxShot } from "./ux-shot.ts";

/**
 * BUG-133: a story the user accepted is merged on GitHub though its check failed, in the world of proven-story.ts. Its
 * card says why it isn't Verified and offers Mark done anyway, which asks once. Then the story is Done and still reads
 * Not verified.
 */
test("An accepted story merged on GitHub with a failed check is marked done anyway by the user", async () => {
  // GitHub refuses Featra's own merge, so the story waits in review until someone merges it there.
  const world = await githubApp({ mergeFails: "X Pull request acme/app#1 is not mergeable." });
  try {
    const { page, repo, remote, gh } = world;
    const { row, card, id, branch, story } = await provenStory(world);
    const evidence = card.getByRole("list", { name: "Evidence" });
    await expect(evidence).toContainText("Verified: yes", { timeout: 30_000 });
    const checksFail = () =>
      gh.change((s) => {
        for (const pr of s.prs) pr.checks = [checkRun("FAILURE")];
      });
    const focus = () => page.evaluate(() => window.dispatchEvent(new Event("focus")));

    // Its check fails after all, and the user accepts it from its card. Its report proved it, so
    // Proven keeps its tick, but Verified is empty, as the line below the ladder says (BUG-140).
    const gaps = card.getByRole("group", { name: "Missing evidence" });
    await checksFail();
    await focus();
    await expect(gaps).toContainText("Not verified: the PR's checks failed.", { timeout: 30_000 });
    await expect(evidence).toContainText("Verified: no");
    await expect(evidence).toContainText("Proven: yes");
    await uxShot(page, "bug-133-card-in-review-failed", gaps);
    await card.getByRole("button", { name: "Status: In Review" }).click();
    await page.getByRole("listbox", { name: "Status" }).getByRole("option", { name: "Acceptance" }).click();
    await card.getByRole("button", { name: `Accept ${id}` }).click();
    await expect(evidence).toContainText("Accepted: yes", { timeout: 30_000 });
    // Its feature's branch has the card once merged, which isn't checked out: its status is then plain text.
    const status = card.locator(".card-prop-status");
    const mark = gaps.getByRole("button", { name: "Mark done anyway" });
    await expect(mark).toHaveCount(0);

    // Someone merges its PR on GitHub, and the window regains focus.
    const head = git(remote, "rev-parse", branch);
    expect(git(repo.dir, "merge-base", story, head)).toBe(story);
    mergeOn(git, remote, "feature/2-shaping", branch);
    await gh.change((s) => {
      for (const pr of s.prs) Object.assign(pr, { state: "MERGED", headSha: head });
    });
    await checksFail();
    await focus();
    await expect(mark).toBeVisible({ timeout: 30_000 });
    await expect(gaps).toContainText("Not verified: the PR's checks failed.");
    await expect(evidence).toContainText("Verified: no");
    await uxShot(page, "bug-133-card-not-verified", gaps);

    // It asks once; Cancel leaves the story as it is.
    const question = card.getByRole("alertdialog", { name: "Mark done anyway" });
    await mark.click();
    await expect(question).toBeVisible();
    await uxShot(page, "bug-133-card-asks", question);
    await question.getByRole("button", { name: "Cancel" }).click();
    await expect(status).toContainText("Acceptance");
    await mark.click();
    await question.getByRole("button", { name: "Mark done", exact: true }).click();

    await expect(status).toContainText("Done", { timeout: 30_000 });
    await expect(gaps).toContainText("Not verified: the PR's checks failed. You marked it done anyway.");
    await expect(mark).toHaveCount(0);
    await expect(evidence).toContainText("Verified: no");
    await expect(row).toContainText("Merged");
    await uxShot(page, "bug-133-card-done-anyway", gaps);
  } finally {
    await world.dispose();
  }
});
