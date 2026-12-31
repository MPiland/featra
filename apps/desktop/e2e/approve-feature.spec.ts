import { evidenceState, FEATURE_END_MESSAGES, OUTSIDE_COPY, parseCard, PR_STAGE_COPY } from "@featra/work-format";
import { mergeOn } from "../../../packages/server/test/bare-remote.ts";
import { checkRun } from "../../../packages/server/test/fake-gh.ts";
import { git } from "./draft-project.ts";
import { FEATURE, FEATURE_CARD, finishedFeature } from "./finished-feature.ts";
import { expect, test, type Page } from "./fixtures.ts";
import { openView } from "./nav.ts";
import { uxShot } from "./ux-shot.ts";

const PR = "https://github.com/acme/app/pull/1";
/** The window regains focus, so the app reads GitHub again. */
const refocus = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));

/**
 * STORY-70: Approve on a feature's review screen records the user's Accept and merges the feature to main in one
 * click (it replaces STORY-14's Accept and Merge on the card pane). The real app, its real local server and real git;
 * only the platform, the agent (agent.ts) and GitHub are faked: `gh` is a stand-in on the PATH (fake-gh.cjs) and the
 * remote is a bare repository on disk whose path names github.com. FEAT-2 is in progress on its branch with its one
 * story Done, so its PR opens and its CI runs before Approve. Approve is off, saying why, until CI passes on the
 * branch's commit; then one click merges the PR with a merge commit, main has the feature Done with the Accept, and
 * the screen shows it merged.
 */
test("Approve a feature on its review screen: off until CI passes, then one click merges it to main", async () => {
  const { app, page, repo, remote, gh, dispose } = await finishedFeature();
  try {
    await openView(page, "Work");
    await page.getByRole("button", { name: "Review FEAT-2" }).click();
    const screen = page.getByRole("region", { name: "Review FEAT-2" });
    await expect(screen.getByRole("heading", { name: "FEAT-2 Ship" })).toBeVisible();

    // Every story is finished, so the feature's PR to main opens on its own, before any Accept: its CI runs first.
    await expect.poll(async () => (await gh.load()).prs[0]?.url, { timeout: 30_000 }).toBe(PR);
    expect((await gh.load()).prs[0]).toMatchObject({ head: FEATURE, base: "main", state: "OPEN" });
    // The card's PR is set to it, on the feature branch.
    await expect
      .poll(() => parseCard(git(repo, "show", `${FEATURE}:${FEATURE_CARD}`)).pr, { timeout: 30_000 })
      .toBe(PR);

    // AC2: Approve is off, with the reason beside it, while CI hasn't passed at the branch's commit.
    const approve = screen.getByRole("button", { name: "Approve FEAT-2" });
    await expect(approve).toBeDisabled({ timeout: 30_000 });
    await expect(screen.getByRole("group", { name: "Approve" })).toContainText(FEATURE_END_MESSAGES.pending, {
      timeout: 30_000,
    });
    await uxShot(page, "feat9-approve-waiting", approve);

    // CI passes on the PR, and the window regaining focus reads it again: Approve is on.
    await gh.change((s) => {
      for (const pr of s.prs) pr.checks = [checkRun("SUCCESS")];
    });
    await refocus(page);
    await expect(approve).toBeEnabled({ timeout: 30_000 });
    await uxShot(page, "feat9-approve-ready", approve);
    const tip = git(repo, "rev-parse", FEATURE);
    const base = git(remote, "rev-parse", "main");

    // AC1: one click, no confirmation, merges the PR with a merge commit at the commit CI passed on.
    await approve.click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect.poll(async () => (await gh.load()).prs[0]?.state, { timeout: 30_000 }).toBe("MERGED");
    const merged = (await gh.calls()).find((c) => c.args.slice(0, 2).join(" ") === "pr merge");
    expect(merged?.args).toEqual(["pr", "merge", PR, "--merge", "--match-head-commit", tip]);
    expect(git(remote, "log", "-1", "--format=%P", "main").split(" ")).toEqual([base, tip]);

    // AC5: main has the feature's work, and the feature Done with the user's Accept; the screen shows it merged.
    await expect
      .poll(() => parseCard(git(repo, "show", `main:${FEATURE_CARD}`)).status, { timeout: 30_000 })
      .toBe("done");
    const done = parseCard(git(repo, "show", `main:${FEATURE_CARD}`));
    expect(evidenceState(done).accepted).toBe(true);
    expect(done.pr).toBe(PR);
    expect(git(repo, "show", "main:feature.txt")).toBe("the feature's work");
    // The feature branch is kept after the merge.
    expect(git(repo, "branch", "--list", FEATURE)).toContain(FEATURE);
    await expect(screen.getByRole("status").filter({ hasText: "Merged to main" })).toBeVisible({ timeout: 30_000 });
    await expect(approve).toHaveCount(0);
    await expect(screen.getByRole("alert")).toHaveCount(0);
    await uxShot(page, "feat9-approve-merged", screen.getByRole("group", { name: "Approve" }));
    await app.close();
  } finally {
    await dispose();
  }
});

/**
 * BUG-139: someone moved main up to FEAT-2's branch by hand and sent it to GitHub, with no PR. Approve says main has its
 * commits already and to check its work, and one click marks it Done: no PR opens and nothing merges. Create PR isn't
 * offered, as a PR would have nothing in it (BUG-151). With its branch open in the project again, it says that it is merged
 * and what stays to do (BUG-147).
 */
test("Approve on a feature that main got by hand only marks it Done", async () => {
  const { app, page, repo, remote, gh, dispose } = await finishedFeature("openFeaturePrs: false\n");
  const onMain = () => parseCard(git(repo, "show", `main:${FEATURE_CARD}`));
  try {
    git(repo, "merge", "-q", "--ff-only", FEATURE);
    git(repo, "push", "-q", "origin", "main");
    const tip = git(repo, "rev-parse", FEATURE);

    await openView(page, "Work");
    await page.getByRole("button", { name: "Review FEAT-2" }).click();
    const screen = page.getByRole("region", { name: "Review FEAT-2" });
    const decision = screen.getByRole("group", { name: "Approve" });
    await expect(decision).toContainText(FEATURE_END_MESSAGES.onBase("main", "Approve"), { timeout: 30_000 });
    const approve = screen.getByRole("button", { name: "Approve FEAT-2" });
    await expect(approve).toBeEnabled();
    await expect(screen.getByRole("button", { name: "Create PR" })).toHaveCount(0);
    await uxShot(page, "feat9-approve-by-hand", decision);

    await approve.click();
    await expect.poll(() => onMain().status, { timeout: 30_000 }).toBe("done");
    expect(evidenceState(onMain()).accepted).toBe(true);
    await expect(screen.getByRole("status").filter({ hasText: "Merged to main" })).toBeVisible({ timeout: 30_000 });
    await expect(approve).toHaveCount(0);
    await uxShot(page, "feat9-approve-by-hand-done", decision);
    // The Done card alone is new on main here.
    expect(git(repo, "rev-list", "--parents", "-1", "main").split(" ").slice(1)).toEqual([tip]);
    expect(git(repo, "diff", "--name-only", tip, "main")).toBe(FEATURE_CARD);
    expect(git(remote, "rev-parse", "main")).toBe(tip);
    expect((await gh.load()).prs).toEqual([]);

    git(repo, "checkout", "-q", FEATURE);
    await expect(decision).toContainText(
      `${FEATURE} is still open in the project, so its cards stay there. Switch the project to main.`,
      { timeout: 30_000 },
    );
    await expect(screen.getByRole("status").filter({ hasText: "Merged to main" })).toBeVisible();
    await expect(approve).toHaveCount(0);
    await expect(screen.getByRole("button", { name: "Create PR" })).toHaveCount(0);
    await uxShot(page, "feat9-approve-merged-still-open", decision);
    await app.close();
  } finally {
    await dispose();
  }
});

/**
 * BUG-113: someone changes the base of FEAT-2's PR on GitHub. While it is open, Approve waits, saying to change it back.
 * Merged there, the feature isn't Done, though CI passed: its card and the Inbox say where the PR went, and Create PR
 * opens another into main, only on the click, which Approve then merges.
 */
test("A feature's PR merged into another branch isn't merged to main: its card and the Inbox say so, and Create PR opens another", async () => {
  const { app, page, repo, remote, gh, dispose } = await finishedFeature();
  const onMain = () => parseCard(git(repo, "show", `main:${FEATURE_CARD}`));
  try {
    await openView(page, "Work");
    await page.getByRole("button", { name: "Review FEAT-2" }).click();
    const screen = page.getByRole("region", { name: "Review FEAT-2" });
    await expect
      .poll(() => parseCard(git(repo, "show", `${FEATURE}:${FEATURE_CARD}`)).pr, { timeout: 30_000 })
      .toBe(PR);

    // Its CI passes, but it goes into release/1 now: Approve waits, saying so.
    git(remote, "branch", "release/1", "main");
    await gh.change((s) => void Object.assign(s.prs[0]!, { base: "release/1", checks: [checkRun("SUCCESS")] }));
    await refocus(page);
    const decision = screen.getByRole("group", { name: "Approve" });
    await expect(decision).toContainText(FEATURE_END_MESSAGES.prBase("release/1", "main"), { timeout: 30_000 });
    await expect(screen.getByRole("button", { name: "Approve FEAT-2" })).toBeDisabled();
    await uxShot(page, "feat9-approve-other-base", decision);

    // Merged there: still not Done, and Approve still waits.
    mergeOn(git, remote, "release/1", FEATURE);
    await gh.change((s) => void Object.assign(s.prs[0]!, { state: "MERGED" }));
    await refocus(page);
    await expect(decision).toContainText(FEATURE_END_MESSAGES.prElsewhere("release/1", "main"), { timeout: 30_000 });
    await expect(screen.getByRole("button", { name: "Approve FEAT-2" })).toBeDisabled();
    expect(onMain().status).toBe("active");
    await screen.getByRole("button", { name: "Back", exact: true }).click();

    const went = PR_STAGE_COPY.featureElsewhere("release/1", "main");
    await openView(page, "Inbox");
    await expect(page.getByText(went)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(OUTSIDE_COPY.elsewhereNext)).toBeVisible();
    await uxShot(page, "feat9-inbox-merged-elsewhere");

    await openView(page, "Work");
    await page.getByRole("button", { name: "Open FEAT-2" }).click();
    const card = page.getByRole("complementary", { name: "FEAT-2 card" });
    const section = card.getByRole("region", { name: "PR" });
    await expect(section).toContainText("Merged into release/1");
    await expect(section).toContainText(went);
    await uxShot(page, "feat9-card-merged-elsewhere", section.getByText(went));

    // Another PR opens into main on the click, not before, and Approve merges that one.
    expect((await gh.load()).prs).toHaveLength(1);
    await section.getByRole("button", { name: "Create PR" }).click();
    await expect(section.getByRole("link", { name: "#2", exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(section).not.toContainText(went);
    expect((await gh.load()).prs[1]).toMatchObject({ head: FEATURE, base: "main", state: "OPEN" });
    await gh.change((s) => void Object.assign(s.prs[1]!, { checks: [checkRun("SUCCESS")] }));
    await refocus(page);
    await card.getByRole("button", { name: "Review FEAT-2" }).click();
    const approve = screen.getByRole("button", { name: "Approve FEAT-2" });
    await expect(approve).toBeEnabled({ timeout: 30_000 });
    await approve.click();
    await expect.poll(() => onMain().status, { timeout: 30_000 }).toBe("done");
    expect(onMain().pr).toBe("https://github.com/acme/app/pull/2");
    expect(git(repo, "show", "main:feature.txt")).toBe("the feature's work");
    await expect(screen.getByRole("status").filter({ hasText: "Merged to main" })).toBeVisible({ timeout: 30_000 });
    await app.close();
  } finally {
    await dispose();
  }
});
