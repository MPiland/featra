import { writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { expect, test, type ElectronApplication } from "./fixtures.ts";
import { bareRemote } from "../../../packages/server/test/bare-remote.ts";
import { fakeGh } from "../../../packages/server/test/fake-gh.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, openedExternal, tempUserData } from "./app.ts";
import { draftInNewChat, pane } from "./draft-chat.ts";
import { git, project } from "./draft-project.ts";
import { openView } from "./nav.ts";
import { awaitStoryWorktree } from "./story-worktree.ts";
import { tempDir } from "./temp-dirs.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";

/**
 * BUG-97: a story's PR and a GitHub sign-in that comes and goes. The real app, its real local server and real git; only
 * the platform, the agent (agent.ts) and GitHub are faked: `gh` is a stand-in on the PATH (fake-gh.cjs) and the remote is
 * a bare repository on disk whose path names github.com. In review while signed out, the card says to sign in, and the
 * PR opens by itself after it. Signed out again and Featra restarted, Abandon warns that the PR may stay open, and says
 * so once more when the story is gone.
 */
test("A story's PR opens by itself after a sign-in, and abandoning it signed out says the PR may stay open", async () => {
  const userData = await tempUserData();
  const repo = await project("version: 1\nchecksWhere: ci\n");
  const github = await tempDir("featra-github-");
  const remote = bareRemote(join(github.dir, "github.com", "acme", "app.git"));
  git(repo.dir, "remote", "add", "origin", remote);
  const gh = await fakeGh({ remote, signedIn: false });
  const bin = await standInClaude();
  const env = {
    FEATRA_PROJECT_DIR: repo.dir,
    FEATRA_E2E_AGENT_SDK: FAKE_SDK,
    // The stand-in gh comes first, so the real one and its login are never used.
    [PATH_KEY]: [gh.bin, bin.path].join(delimiter),
  };
  const url = "https://github.com/acme/app/pull/1";
  let running: ElectronApplication | undefined;
  try {
    const first = await launch(userData.dir, env);
    running = first.app;
    let { page } = first;
    await atReviewSize(first.app, page);
    const draft = await draftInNewChat(page, "FEAT-2");
    await draft.getByRole("button", { name: "Approve", exact: true }).click();
    await expect.poll(() => git(repo.dir, "status", "--porcelain"), { timeout: 30_000 }).toBe("");
    await draft.getByRole("button", { name: "Start", exact: true }).click();
    await expect.poll(() => git(repo.dir, "branch", "--format=%(refname:short)")).toContain("feature/2-shaping");
    await openView(page, "Work");
    await page.getByRole("button", { name: "Shaping", exact: true }).click();
    let row = page.getByRole("row", { name: /Draft a feature/ });
    await row.getByRole("button", { name: /^Start STORY-\d+$/ }).click();
    const { branch, id, folder } = await awaitStoryWorktree(repo.dir, "draft-a-feature");
    await writeFile(join(folder, "work.txt"), "the story's work\n");
    git(folder, "add", "work.txt");
    git(folder, "commit", "-q", "-m", "Draft a feature");

    // In review while signed out: nothing is sent, and the card says what its PR needs.
    await row.getByRole("button", { name: "Draft a feature" }).click();
    let card = pane(page, id);
    await card.getByRole("button", { name: "Status: In Progress" }).click();
    await page.getByRole("listbox", { name: "Status" }).getByRole("option", { name: "In Review" }).click();
    const section = card.getByRole("region", { name: "PR" });
    await expect(section).toContainText("Its PR isn't open yet. Sign in to GitHub first: run gh auth login.", {
      timeout: 30_000,
    });
    expect(git(remote, "branch", "--list", branch)).toBe("");
    await uxShot(page, "bug-97-pr-needs-sign-in", section);

    // Signed in and back in Featra: the PR opens, with no click.
    await gh.change((s) => void (s.signedIn = true));
    const chip = section.getByRole("link", { name: "#1", exact: true });
    await expect
      .poll(
        async () => {
          await page.evaluate(() => window.dispatchEvent(new Event("focus")));
          return chip.count();
        },
        { timeout: 30_000 },
      )
      .toBe(1);
    expect((await gh.load()).prs[0]).toMatchObject({ head: branch, base: "feature/2-shaping", state: "OPEN" });
    await first.app.close();

    // Signed out again: Abandon can't close the PR, and says so before and after.
    await gh.change((s) => void (s.signedIn = false));
    const second = await launch(userData.dir, env);
    running = second.app;
    page = second.page;
    await atReviewSize(second.app, page);
    await openView(page, "Work");
    row = page.getByRole("row", { name: /Draft a feature/ });
    const feature = page.getByRole("button", { name: "Shaping", exact: true });
    await expect(feature).toBeVisible({ timeout: 30_000 });
    if ((await row.count()) === 0) await feature.click();
    await row.getByRole("button", { name: "Draft a feature" }).click();
    card = pane(page, id);
    await card.getByRole("button", { name: `More actions for ${id}` }).click();
    await card.getByRole("menuitem", { name: "Abandon…" }).click();
    const ask = page.getByRole("alertdialog", { name: "Abandon" });
    const left = ask.getByRole("listitem").filter({ hasText: "PR #1 may stay open on GitHub" });
    await expect(left).toBeVisible();
    await uxShot(page, "bug-97-abandon-signed-out", ask);
    await left.getByRole("link", { name: "#1", exact: true }).click();
    await expect.poll(() => openedExternal(second.app)).toEqual([url]);
    await ask.getByRole("button", { name: "Keep as Cancelled" }).click();
    const said = card.getByRole("status").filter({ hasText: "PR #1 may still be open on GitHub." });
    await expect(said).toContainText(url, { timeout: 30_000 });
    await uxShot(page, "bug-97-abandoned-signed-out", said);
    await expect(row).toContainText("Cancelled", { timeout: 30_000 });
    expect((await gh.load()).prs[0]?.state).toBe("OPEN");
    await second.app.close();
  } finally {
    await running?.close().catch(() => {});
    await userData.dispose();
    await repo.dispose();
    await github.dispose();
    await gh.dispose();
    await bin.dispose();
  }
});
