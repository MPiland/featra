import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { evidenceState, FEATURE_END_MESSAGES, parseCard, serializeCard, setStatus } from "@featra/work-format";
import { git } from "./draft-project.ts";
import { FEATURE, FEATURE_CARD, finishedFeature } from "./finished-feature.ts";
import { expect, test } from "./fixtures.ts";
import { openView } from "./nav.ts";
import { uxShot } from "./ux-shot.ts";

/**
 * BUG-124: someone put FEAT-2's commits onto main by hand, and later main lost its file, in a commit that doesn't say it
 * is a revert. Only the user can say whether it was one. Approve records their Accept, which setting the card to Done
 * needs, and merges nothing; the review screen then says what to do. The real app, server and git; GitHub is faked.
 */
test("Approve on a feature that main only seems to have reverted records the Accept and says how to finish", async () => {
  const { app, page, repo, gh, dispose } = await finishedFeature();
  const onBranch = () => parseCard(git(repo, "show", `${FEATURE}:${FEATURE_CARD}`));
  const commit = async (file: string, text: string, message: string) => {
    await writeFile(join(repo, file), text);
    git(repo, "add", "--", file);
    git(repo, "commit", "-q", "-m", message);
  };
  try {
    await expect.poll(() => onBranch().pr, { timeout: 30_000 }).toBe("https://github.com/acme/app/pull/1");
    // As a rebase leaves it: the card was approved, then the feature's Start and its work, each a commit of its own.
    const active = parseCard(git(repo, "show", `main:${FEATURE_CARD}`));
    const approved = setStatus(active, "approved", "user", "2026-11-12T09:00:00Z");
    await commit(FEATURE_CARD, serializeCard(approved), "Plan it");
    await commit(FEATURE_CARD, serializeCard(active), "Start");
    await commit("feature.txt", "the feature's work\n", "The feature's work");
    git(repo, "rm", "-q", "feature.txt");
    git(repo, "commit", "-q", "-m", "Move it to another repository");
    git(repo, "push", "-q", "origin", "main");
    const main = git(repo, "rev-parse", "main");

    await openView(page, "Work");
    await page.getByRole("button", { name: "Review FEAT-2" }).click();
    const screen = page.getByRole("region", { name: "Review FEAT-2" });
    const decision = screen.getByRole("group", { name: "Approve" });
    await expect(decision).toContainText(FEATURE_END_MESSAGES.approveSeems("main"), { timeout: 30_000 });
    const approve = screen.getByRole("button", { name: "Approve FEAT-2" });
    await expect(approve).toBeEnabled();
    await expect(screen.getByText(/seems to have reverted/)).toHaveCount(1);
    await uxShot(page, "feat9-approve-seems-reverted", decision);

    await approve.click();
    await expect(decision).toContainText(FEATURE_END_MESSAGES.acceptedSeems("main", FEATURE), { timeout: 30_000 });
    await expect(decision.getByRole("alert")).toHaveCount(0);
    await uxShot(page, "feat9-accepted-seems-reverted", decision);
    expect(evidenceState(onBranch()).accepted).toBe(true);
    expect(onBranch().status).toBe("active");
    expect(git(repo, "rev-parse", "main")).toBe(main);
    expect((await gh.load()).prs).toMatchObject([{ state: "OPEN" }]);
    await app.close();
  } finally {
    await dispose();
  }
});
