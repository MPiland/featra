import { readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { expect, test } from "./fixtures.ts";
import { OUTSIDE_COPY, parseCard } from "@featra/work-format";
import { mergeOn } from "../../../packages/server/test/bare-remote.ts";
import { git } from "./draft-project.ts";
import { githubApp, provenStory } from "./proven-story.ts";
import { openView } from "./nav.ts";
import { uxShot } from "./ux-shot.ts";

/**
 * STORY-60: an automatic merge that fails, in the world of proven-story.ts. The story goes to review (its PR opens),
 * CI's checks pass and its report proves every criterion, so it tries to merge on its own; GitHub refuses the merge for
 * the feature branch's rules. Nothing merges, the story stays in review, and its card and session say why.
 *
 * BUG-94: someone then merges the PR on GitHub, while a file in the story's folder isn't committed. The folder stays,
 * and the Inbox says so until it is dismissed.
 */
const BRANCH_RULE = "X Pull request acme/app#1 is not mergeable: the base branch policy prohibits the merge.";

test("A story that can't merge on its own says why on its card and in its session", async () => {
  const world = await githubApp({ mergeFails: BRANCH_RULE });
  try {
    const { page, remote, gh } = world;
    const { row, card, id, branch, folder, file, story, base } = await provenStory(world);

    // AC3, AC4: GitHub refuses the merge. The story stays in review, untried again, and its card says why.
    const why = /Didn't merge on its own\. .*base branch policy prohibits the merge/;
    await expect(card.getByRole("status").filter({ hasText: why })).toBeVisible({ timeout: 30_000 });
    await uxShot(page, "feat-8-merge-failed-card", card.getByRole("status").filter({ hasText: why }));
    await expect(card.getByRole("button", { name: "Status: In Review" })).toBeVisible();
    await expect(row).not.toContainText("Merged");
    expect((await gh.calls()).filter((c) => c.args.slice(0, 2).join(" ") === "pr merge")).toHaveLength(1);
    expect(git(remote, "rev-parse", "feature/2-shaping")).toBe(base);
    const saved = parseCard(await readFile(file, "utf8"));
    expect(saved.history.findLast((e) => e.field === "not-merged")).toMatchObject({ from: story, by: "system" });

    // AC4: its session says so too.
    await row.getByRole("button", { name: `Open the session of ${id}` }).click();
    const session = page.getByRole("region", { name: "Developer" });
    await expect(session.getByRole("status").filter({ hasText: why })).toBeVisible();
    await uxShot(page, "feat-8-merge-failed-session", session.getByRole("status").filter({ hasText: why }));

    // BUG-94: the PR is merged on GitHub, and the window regains focus.
    await writeFile(join(folder, "draft.txt"), "not committed\n");
    mergeOn(git, remote, "feature/2-shaping", branch);
    await gh.change((s) => {
      for (const pr of s.prs) pr.state = "MERGED";
    });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await openView(page, "Inbox");
    const left = page.getByRole("listitem").filter({ hasText: OUTSIDE_COPY.kind(id) });
    await expect(left).toContainText(basename(folder), { timeout: 30_000 });
    await uxShot(page, "bug-94-inbox-merged-on-github", left);
    await left.getByRole("button", { name: OUTSIDE_COPY.dismissLabel(id) }).click();
    await expect(left).toHaveCount(0);
    expect(await readFile(join(folder, "draft.txt"), "utf8")).toBe("not committed\n");
  } finally {
    await world.dispose();
  }
});
