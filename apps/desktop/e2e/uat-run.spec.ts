import { mkdir, readFile, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { expect, test, type ElectronApplication, type Page } from "./fixtures.ts";
import {
  evidenceState,
  newCard,
  parseCard,
  scenariosOf,
  serializeCard,
  setStatus,
  withScenarios,
  withUatStarted,
} from "@featra/work-format";
import { UAT_COPY } from "@featra/work-format/uat";
import { checkRun, fakeGh } from "../../../packages/server/test/fake-gh.ts";
import { FAKE_SDK, PATH_KEY, standInClaude, tempDir } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { git, project } from "./draft-project.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";

const BRANCH = "feature/2-ship";
const CARD = ".featra/cards/FEAT-2-ship.md";
const PR = "https://github.com/acme/app/pull/1";
const AT = "2026-12-01T09:00:00Z";
/** A scenario of STORY-2's, as the Tester writes one. */
const scenario = (title: string) => ({
  title,
  steps: ["Open the app", `${title} the order`],
  expected: "The order shows shipped",
  story: "STORY-2",
});

const nav = (page: Page) => page.getByRole("navigation", { name: "Featra" });
const run = (page: Page) => page.getByRole("region", { name: "FEAT-2: Ship" });
/** The scenario being run: a region named by its title. */
const current = (page: Page, title: string) => run(page).getByRole("region", { name: title });

/** Opens FEAT-2's run from the UAT view. */
async function openRun(page: Page) {
  await nav(page).getByRole("button", { name: UAT_COPY.view }).click();
  const item = page.getByRole("region", { name: UAT_COPY.view }).locator('.uat-item[data-feature="FEAT-2"]');
  await item.getByRole("button", { name: UAT_COPY.openRun }).click({ timeout: 30_000 });
  await expect(run(page)).toBeVisible();
}

/**
 * STORY-94: the user runs a feature's UAT, scenario by scenario, each Pass saved on the feature's card; the run picks
 * up where they left off, after Back and after a restart; the last Pass records the user's Accept, and the feature
 * merges to main once CI passes on its PR, as auto-merge does; while CI fails, the run says so and nothing merges. The
 * real app, its real local server and real git; only the platform, the agent (agent.ts) and GitHub are faked: `gh` is
 * a stand-in on the PATH (fake-gh.cjs) and the remote is a bare repository on disk whose path names github.com.
 */
test("Run a feature's UAT: each Pass saved, then accepted, and merged to main once CI passes", async () => {
  const userData = await tempUserData();
  const repo = await project("version: 1\nuat: true\nchecksWhere: ci\n");
  const github = await tempDir("featra-github-");
  const remote = join(github.dir, "github.com", "acme", "app.git").replace(/\\/g, "/");
  await mkdir(remote, { recursive: true });
  git(remote, "init", "-q", "--bare");
  git(repo.dir, "remote", "add", "origin", remote);

  // FEAT-2 in progress with its story Done, at UAT with two scenarios the Tester wrote.
  const active = setStatus(
    newCard({ id: "FEAT-2", type: "feature", title: "Ship", status: "approved" }, "user", AT),
    "active",
    "user",
    AT,
  );
  const feature = withScenarios(
    withUatStarted(active, AT),
    [scenario("Ship"), scenario("Ship again")],
    "session:t",
    AT,
  );
  const story = newCard(
    { id: "STORY-2", type: "story", title: "Ship it", status: "Done", parent: "FEAT-2" },
    "user",
    AT,
  );
  const cards = join(repo.dir, ".featra", "cards");
  await writeFile(join(cards, "FEAT-2-ship.md"), serializeCard(feature), "utf8");
  await writeFile(join(cards, "STORY-2-ship-it.md"), serializeCard(story), "utf8");
  git(repo.dir, "add", "-A");
  git(repo.dir, "commit", "-q", "-m", "FEAT-2 at UAT");
  git(repo.dir, "push", "-q", "origin", "main");
  git(repo.dir, "checkout", "-q", "-b", BRANCH);
  await writeFile(join(repo.dir, "feature.txt"), "the feature's work\n");
  git(repo.dir, "add", "feature.txt");
  git(repo.dir, "commit", "-q", "-m", "The feature's work");
  git(repo.dir, "checkout", "-q", "main");
  // The feature's branch is checked out beside main: the results are saved on its card there.
  const side = join(repo.dir, "..", `${repo.dir.split(/[\\/]/).at(-1)}-feature`);
  git(repo.dir, "worktree", "add", "-q", side, BRANCH);
  const onBranch = async () => parseCard(await readFile(join(side, CARD), "utf8"));
  const onMain = () => parseCard(git(repo.dir, "show", `main:${CARD}`));

  const gh = await fakeGh({ remote });
  const bin = await standInClaude();
  const env = {
    FEATRA_PROJECT_DIR: repo.dir,
    FEATRA_E2E_AGENT_SDK: FAKE_SDK,
    // The stand-in gh comes first, so the real one and its login are never used.
    [PATH_KEY]: [gh.bin, bin.path].join(delimiter),
  };
  let running: ElectronApplication | undefined;
  try {
    const first = await launch(userData.dir, env);
    running = first.app;
    const { page } = first;
    await atReviewSize(first.app, page);
    // Every story is finished, so the feature's PR to main opens on its own; its CI fails until the journey says.
    await expect.poll(async () => (await gh.load()).prs[0]?.url, { timeout: 30_000 }).toBe(PR);
    await gh.change((s) => {
      for (const pr of s.prs) pr.checks = [checkRun("FAILURE")];
    });

    // AC1: the run lists the scenarios and runs the first, with its steps, what to see, and Pass and Fail.
    await openRun(page);
    const scenarios = run(page).getByRole("navigation", { name: UAT_COPY.scenarios });
    await expect(scenarios.getByRole("button")).toHaveCount(2);
    await expect(current(page, "Ship")).toContainText("The order shows shipped");
    // AC2, AC3: Pass is saved on the feature's card, the run says how far it got, and goes on to the next scenario.
    await current(page, "Ship").getByRole("button", { name: UAT_COPY.pass }).click();
    await expect(current(page, "Ship again")).toBeVisible({ timeout: 30_000 });
    await expect(run(page)).toContainText(UAT_COPY.progress(1, 2));
    await expect
      .poll(async () => scenariosOf(await onBranch()).map((s) => s.result), { timeout: 30_000 })
      .toEqual(["passed", undefined]);
    await uxShot(page, "feat11-uat-run-midway");

    // AC2: leaving the run and opening it again picks up where the user left off.
    await run(page).getByRole("button", { name: "Back" }).click();
    await openRun(page);
    await expect(current(page, "Ship again")).toBeVisible();
    await first.app.close();

    // AC2: so does a restart: the results are on the card.
    const second = await launch(userData.dir, env);
    running = second.app;
    const again = second.page;
    await atReviewSize(second.app, again);
    await openRun(again);
    await expect(current(again, "Ship again")).toBeVisible({ timeout: 30_000 });
    await expect(run(again)).toContainText(UAT_COPY.progress(1, 2));

    // AC4: the last Pass records the user's Accept on the feature's card.
    await current(again, "Ship again").getByRole("button", { name: UAT_COPY.pass }).click();
    await expect.poll(async () => evidenceState(await onBranch()).accepted, { timeout: 30_000 }).toBe(true);
    await expect(run(again)).toContainText(UAT_COPY.progress(2, 2));

    // AC5: while its CI fails, the run says so, and the feature isn't merged.
    await again.evaluate(() => window.dispatchEvent(new Event("focus")));
    const note = run(again).getByRole("status");
    await expect(note).toHaveText(UAT_COPY.merge.failed("main"), { timeout: 30_000 });
    expect((await gh.load()).prs[0]?.state).toBe("OPEN");
    expect(onMain().status).toBe("active");
    await uxShot(again, "feat11-uat-run-ci-failed");

    // AC4: CI passes, and the window regaining focus reads it again: the feature merges to main with the Accept.
    await gh.change((s) => {
      for (const pr of s.prs) pr.checks = [checkRun("SUCCESS")];
    });
    await again.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect.poll(async () => (await gh.load()).prs[0]?.state, { timeout: 30_000 }).toBe("MERGED");
    await expect.poll(() => onMain().status, { timeout: 30_000 }).toBe("done");
    expect(evidenceState(onMain()).accepted).toBe(true);
    expect(git(repo.dir, "show", "main:feature.txt")).toBe("the feature's work");
    await expect(note).toHaveText(UAT_COPY.merge.merged("main"), { timeout: 30_000 });
    await uxShot(again, "feat11-uat-run-passed");
    await second.app.close();
  } finally {
    // Close the app first: a failing step must fail on its own, not hang the cleanup on files the app still holds.
    await running?.close().catch(() => {});
    git(repo.dir, "worktree", "remove", "--force", side);
    await userData.dispose();
    await repo.dispose();
    await github.dispose();
    await gh.dispose();
    await bin.dispose();
  }
});
