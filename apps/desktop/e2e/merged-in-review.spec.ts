import { expect, test } from "./fixtures.ts";
import { mergeOn } from "../../../packages/server/test/bare-remote.ts";
import { git } from "./draft-project.ts";
import { githubApp, provenStory, type ProvenHooks } from "./proven-story.ts";
import { uxShot } from "./ux-shot.ts";

/**
 * BUG-136: a story merged on GitHub while its card is still In Review, in the world of proven-story.ts. Its folder goes
 * with the merge and nothing has its feature checked out; its card says that it is merged and what to do next, and the
 * user moves it on and accepts it: Done. With a design review still open, the user clears that first.
 */
type World = Awaited<ReturnType<typeof githubApp>>;

/** The story in review, and then its PR merged on GitHub by someone. */
async function mergedInReview(world: World, hooks: ProvenHooks = {}) {
  const { page, remote, gh } = world;
  const story = await provenStory(world, page, hooks);
  const evidence = story.card.getByRole("list", { name: "Evidence" });
  await expect(evidence).toContainText("Verified: yes", { timeout: 30_000 });
  await expect(story.card.getByRole("button", { name: "Status: In Review" })).toBeVisible();
  const head = git(remote, "rev-parse", story.branch);
  mergeOn(git, remote, "feature/2-shaping", story.branch);
  await gh.change((s) => {
    for (const pr of s.prs) Object.assign(pr, { state: "MERGED", headSha: head });
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  return { ...story, evidence };
}

// GitHub refuses Featra's own merge, so the story waits in review until someone merges it there.
const REFUSES = { mergeFails: "X Pull request acme/app#1 is not mergeable." };

test("A story merged on GitHub while in review says so, and the user moves it to Acceptance and accepts it", async () => {
  const world = await githubApp(REFUSES);
  try {
    const { page } = world;
    const { row, card, id, evidence } = await mergedInReview(world);
    const said = card.getByText("Already merged into feature/2-shaping. Move it to Acceptance, then accept it.");
    await expect(said).toBeVisible({ timeout: 30_000 });
    await uxShot(page, "bug-136-card-says-merged", said);
    await card.getByRole("button", { name: "Status: In Review" }).click();
    const list = page.getByRole("listbox", { name: "Status" });
    await expect(list.getByRole("option")).toHaveText(["In Review", "Acceptance"]);
    await uxShot(page, "bug-136-card-already-merged", said);
    await list.getByRole("option", { name: "Acceptance" }).click();

    await expect(card.getByText("Merged into feature/2-shaping.", { exact: true })).toBeVisible({ timeout: 30_000 });
    const accept = card.getByRole("button", { name: `Accept ${id}` });
    await expect(accept).toBeVisible();
    await expect(card.getByRole("button", { name: `Send back ${id}` })).toHaveCount(0);
    await uxShot(page, "bug-136-card-in-acceptance", accept);
    await accept.click();
    await expect(evidence).toContainText("Accepted: yes", { timeout: 30_000 });
    await expect(card.locator(".card-prop-status")).toContainText("Done", { timeout: 30_000 });
    await expect(row).toContainText("Merged");
  } finally {
    await world.dispose();
  }
});

test("A story merged on GitHub with its design review open is cleared by the user, then accepted", async () => {
  const config = "version: 1\nchecksWhere: ci\ntestReportArtifact: test-report-*\ndesignReview: true\n";
  const world = await githubApp(REFUSES, { files: { ".featra/config.yaml": config } });
  try {
    const { page } = world;
    const { card, id, evidence } = await mergedInReview(world, { shot: true });
    const said = card.getByText(
      "Already merged into feature/2-shaping. Clear its design review to move it to Acceptance.",
    );
    await expect(said).toBeVisible({ timeout: 30_000 });
    const review = card.getByRole("group", { name: "Design review" });
    const clear = review.getByRole("button", { name: "Clear review" });
    await expect(clear).toBeVisible();
    await expect(card.getByRole("button", { name: `Send back ${id}` })).toHaveCount(0);
    await uxShot(page, "bug-136-card-design-review-open", review);
    await clear.click();
    await expect(review).toContainText("Design review: cleared", { timeout: 30_000 });
    await card.getByRole("button", { name: `Accept ${id}` }).click();
    await expect(evidence).toContainText("Accepted: yes", { timeout: 30_000 });
    await expect(card.locator(".card-prop-status")).toContainText("Done", { timeout: 30_000 });
  } finally {
    await world.dispose();
  }
});
