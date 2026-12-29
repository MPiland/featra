import { evidenceState, FEATURE_END_MESSAGES, OUTSIDE_COPY, parseCard, PR_STAGE_COPY } from "@featra/work-format";
import { mergeOn } from "../../../packages/server/test/bare-remote.ts";
import { checkRun } from "../../../packages/server/test/fake-gh.ts";
import { git } from "./draft-project.ts";
import { FEATURE, FEATURE_CARD, finishedFeature } from "./finished-feature.ts";
import { expect, test } from "./fixtures.ts";
import { openView } from "./nav.ts";
import { uxShot } from "./ux-shot.ts";

/**
 * BUG-124: FEAT-2's PR is merged on GitHub and main reverts it there before Featra reads it. The feature isn't Done: its
 * review screen, its card and the Inbox say that main reverted it. Create PR, on the click, brings the whole feature back
 * beside what main got since, and Approve merges that PR. The real app, server and git; GitHub is faked (fake-gh.cjs).
 */
test("A feature that main reverted stays open and says so, and Create PR brings the whole feature back", async () => {
  const { app, page, repo, remote, gh, dispose } = await finishedFeature();
  const onMain = () => parseCard(git(repo, "show", `main:${FEATURE_CARD}`));
  const said = PR_STAGE_COPY.featureReverted("main", false, true);
  /** The window regains focus, so the app reads GitHub again. */
  const refocus = () => page.evaluate(() => window.dispatchEvent(new Event("focus")));
  try {
    await openView(page, "Work");
    await page.getByRole("button", { name: "Review FEAT-2" }).click();
    const screen = page.getByRole("region", { name: "Review FEAT-2" });
    await expect
      .poll(() => parseCard(git(repo, "show", `${FEATURE}:${FEATURE_CARD}`)).pr, { timeout: 30_000 })
      .toBe("https://github.com/acme/app/pull/1");

    // Merged on GitHub, and reverted there.
    const before = git(remote, "rev-parse", "main");
    const mergeSha = mergeOn(git, remote, "main", FEATURE);
    const reverted = git(remote, "commit-tree", `${before}^{tree}`, "-p", mergeSha, "-m", "Revert it");
    git(remote, "update-ref", "refs/heads/main", reverted);
    await gh.change((s) => void Object.assign(s.prs[0]!, { state: "MERGED", mergeSha, checks: [checkRun("SUCCESS")] }));
    await refocus();
    const decision = screen.getByRole("group", { name: "Approve" });
    await expect(decision).toContainText(FEATURE_END_MESSAGES.reverted("main", false, true), { timeout: 30_000 });
    await expect(screen.getByRole("button", { name: "Approve FEAT-2" })).toBeDisabled();
    expect(onMain().status).toBe("active");
    await uxShot(page, "feat9-approve-reverted", decision);
    await screen.getByRole("button", { name: "Back", exact: true }).click();

    await openView(page, "Inbox");
    await expect(page.getByText(said)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(OUTSIDE_COPY.reverted("FEAT-2", "main", false))).toBeVisible();
    await uxShot(page, "feat9-inbox-reverted");

    // The item leads to the card, which has what to do next.
    await page.getByRole("button", { name: OUTSIDE_COPY.openCardOf("FEAT-2") }).click();
    const card = page.getByRole("complementary", { name: "FEAT-2 card" });
    const section = card.getByRole("region", { name: "PR" });
    await expect(section).toContainText(said);
    await uxShot(page, "feat9-card-reverted", section.getByText(said));

    // Another PR opens on the click, not before, and Approve merges that one with the whole feature.
    expect((await gh.load()).prs).toHaveLength(1);
    await section.getByRole("button", { name: "Create PR" }).click();
    await expect(section.getByRole("link", { name: "#2", exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(section).not.toContainText(said);
    await gh.change((s) => void Object.assign(s.prs[1]!, { checks: [checkRun("SUCCESS")] }));
    await refocus();
    await card.getByRole("button", { name: "Review FEAT-2" }).click();
    const approve = screen.getByRole("button", { name: "Approve FEAT-2" });
    await expect(approve).toBeEnabled({ timeout: 30_000 });
    await approve.click();
    await expect.poll(() => onMain().status, { timeout: 30_000 }).toBe("done");
    expect(evidenceState(onMain()).accepted).toBe(true);
    expect(git(repo, "show", "main:feature.txt")).toBe("the feature's work");
    await app.close();
  } finally {
    await dispose();
  }
});
