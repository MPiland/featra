import { writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseCard, serializeCard } from "@featra/work-format";
import { PR_STAGE_COPY } from "@featra/work-format/pr-stage";
import { expect, test, type ElectronApplication, type Locator, type Page } from "./fixtures.ts";
import { mergeOn } from "../../../packages/server/test/bare-remote.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { draftInNewChat, pane } from "./draft-chat.ts";
import { git, project } from "./draft-project.ts";
import { githubApp, provenStory } from "./proven-story.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";
import { awaitStoryWorktree } from "./story-worktree.ts";
import { openView } from "./nav.ts";

/**
 * STORY-79: evidence first on the card. The real app, its real local server, real git and a real check command; only
 * the platform, the agent (agent.ts) and, for the PR, GitHub are faked. A started story whose session ticked a
 * criterion with no test shows it Reported; the ladder leads the card's header and the story's Work row; in review,
 * the card says its checks failed and offers Run checks, which Verifies it; the bar's More menu works by keyboard; and
 * a PR merged on GitHub, once Featra settles the merge, reads merged beside a merged stage on the card and its row. One
 * merged into another branch doesn't (BUG-104): the card and the Inbox say where it went, and Create PR opens another.
 */
const CHECK =
  "node -e \"if(require('fs').existsSync('ok.txt'))process.exit(0);console.log('missing ok.txt');process.exit(1)\"";
const ACS = [
  { text: "It opens", done: true, test: null },
  { text: "It saves", done: false, test: null },
];

/** A screen of the card, for the design review: uxShot takes it in both themes (STORY-80). */
const shots = (page: Page, state: string, show?: Locator) => uxShot(page, `feat21-card-evidence-${state}`, show);

test("STORY-79: the ladder leads the card, a ticked criterion is Reported, a gap offers its action, More works by keyboard", async () => {
  const userData = await tempUserData();
  const repo = await project("version: 1\nchecksWhere: local\n");
  const bin = await standInClaude();
  let running: ElectronApplication | undefined;
  try {
    const { app, page } = await launch(userData.dir, {
      FEATRA_PROJECT_DIR: repo.dir,
      FEATRA_E2E_AGENT_SDK: FAKE_SDK,
      [PATH_KEY]: bin.path,
    });
    running = app;
    await atReviewSize(app, page);
    const draft = await draftInNewChat(page, "FEAT-2");
    await draft.getByRole("button", { name: "Approve", exact: true }).click();
    await expect.poll(() => git(repo.dir, "status", "--porcelain"), { timeout: 30_000 }).toBe("");
    await draft.getByRole("button", { name: "Start", exact: true }).click();
    await expect.poll(() => git(repo.dir, "branch", "--format=%(refname:short)")).toContain("feature/2-shaping");

    await openView(page, "Work");
    await page.getByRole("button", { name: "Shaping", exact: true }).click();
    const row = page.getByRole("row", { name: /Draft a feature/ });
    await row.getByRole("button", { name: /^Start STORY-\d+$/ }).click();
    const { id, folder, file } = await awaitStoryWorktree(repo.dir, "draft-a-feature");

    // The check command, confirmed in Project settings; it fails until ok.txt is in the worktree.
    await openView(page, "Settings");
    await page
      .getByRole("navigation", { name: "Settings pages" })
      .getByRole("list", { name: "Project" })
      .getByRole("button", { name: "Workflow" })
      .click();
    const settings = page.getByRole("region", { name: "Checks" });
    // The field saves itself on Enter (STORY-80).
    await settings.getByRole("textbox", { name: "Check command" }).fill(CHECK);
    await settings.getByRole("textbox", { name: "Check command" }).press("Enter");
    await expect(settings.getByText("Saved")).toBeVisible();

    // The story's session ticks its first criterion, with no test linked.
    const card0 = parseCard(await readFile(file, "utf8"));
    await writeFile(file, serializeCard({ ...card0, acs: ACS }), "utf8");

    // AC1: the ladder leads the story's Work row, and the card's header right under its title.
    await openView(page, "Work");
    await page.getByRole("button", { name: "Shaping", exact: true }).click();
    const pips = row.locator(".pn-title > .ladder-pips");
    await expect(pips).toBeVisible();
    await expect(pips).toHaveAttribute("data-tip", "No evidence · 0 of 2 proven", { timeout: 30_000 });
    await row.getByRole("button", { name: "Draft a feature" }).click();
    const card = pane(page, id);
    const ladder = card.getByRole("list", { name: "Evidence" });
    await expect(ladder.getByRole("listitem")).toHaveText([
      "Reported: no",
      "Verified: no",
      "Proven: no",
      "Accepted: no",
    ]);
    const titleFirst = await card.locator(".card-head").evaluate((head) => {
      const title = head.querySelector(".card-title");
      const steps = head.querySelector(".ladder");
      return !!title && !!steps && (title.compareDocumentPosition(steps) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    });
    expect(titleFirst).toBe(true);

    // AC2: the ticked criterion without a passing test reads Reported, and the count is of proven ones.
    const acs = card.getByRole("region", { name: "Acceptance criteria" });
    await expect(acs.getByRole("listitem").filter({ hasText: "It opens" })).toContainText("Reported");
    await expect(acs).toContainText("0 of 2 proven");

    // AC3: in review, the checks fail; the card says so and offers Run checks, which Verifies it once fixed.
    await card.getByRole("button", { name: "Status: In Progress" }).click();
    await page.getByRole("listbox", { name: "Status" }).getByRole("option", { name: "In Review" }).click();
    const gaps = card.getByRole("group", { name: "Missing evidence" });
    await expect(gaps).toContainText("Not verified: the last checks failed.", { timeout: 30_000 });
    await expect(gaps).toContainText("Not proven: 2 with no linked test.");
    await shots(page, "gaps");
    // The title is a heading at the large size, the ladder keeps to one line in either theme, and the long failing
    // check command wraps in its own line, so the pane never scrolls sideways.
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      const look = await card.locator(".card-body").evaluate((body) => {
        const title = body.querySelector(".card-title");
        const tops = [...body.querySelectorAll(".ladder-step")].map((s) => Math.round(s.getBoundingClientRect().top));
        return {
          title: title ? getComputedStyle(title).fontSize : "",
          large: getComputedStyle(document.documentElement).getPropertyValue("--text-lg").trim(),
          lines: new Set(tops).size,
          sideways: body.scrollWidth - body.clientWidth,
        };
      });
      expect(look.title).toBe(look.large);
      expect({ lines: look.lines, sideways: look.sideways }).toEqual({ lines: 1, sideways: 0 });
    }
    await page.emulateMedia({ colorScheme: null });
    writeFileSync(join(folder, "ok.txt"), "ok\n");
    await gaps.getByRole("button", { name: "Run checks" }).click();
    await expect(ladder).toContainText("Verified: yes", { timeout: 30_000 });
    await expect(ladder.locator('[aria-current="step"]')).toHaveText("Verified: yes");
    await expect(gaps).not.toContainText("Not verified");

    // AC4: one bar, More last; its menu works by keyboard, Hold toggles, and Abandon asks first.
    const bar = card.getByRole("group", { name: "Actions" });
    const more = bar.getByRole("button", { name: `More actions for ${id}` });
    await expect(bar.getByRole("button").last()).toHaveAccessibleName(`More actions for ${id}`);
    await more.focus();
    await page.keyboard.press("ArrowDown");
    const menu = card.getByRole("menu", { name: `More actions for ${id}` });
    const hold = menu.getByRole("menuitemcheckbox", { name: "Hold" });
    await expect(hold).toBeFocused();
    await expect(hold).toHaveAttribute("aria-checked", "false");
    await shots(page, "more");
    await page.keyboard.press("Enter");
    await expect(menu).toHaveCount(0);
    await expect(more).toBeFocused();
    await expect(row).toContainText("Held");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(menu.getByRole("menuitem", { name: "Abandon…" })).toBeFocused();
    await page.keyboard.press("Enter");
    const ask = page.getByRole("alertdialog", { name: "Abandon" });
    await expect(ask).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press("Escape");
    await expect(ask).toHaveCount(0);
    await expect(more).toBeFocused();
    await expect(card.getByRole("button", { name: "Status: In Review" })).toBeVisible();
    await app.close();
  } finally {
    await running?.close().catch(() => {});
    await userData.dispose();
    await repo.dispose();
    await bin.dispose();
  }
});

const REFUSED = "X Pull request acme/app#1 is not mergeable: the base branch policy prohibits the merge.";

// A PR merged on GitHub while the story has its worktree is settled by Featra (STORY-12), so the PR and the stage end
// up agreeing: merged on both. The note for a PR merged outside Featra that couldn't be settled is proven against the
// real view in card-evidence.test.tsx and pr-stage.test.ts.
test("STORY-79 AC6: a PR merged on GitHub shows as merged beside a story Featra settled as merged, on its card and row", async () => {
  const world = await githubApp({ mergeFails: REFUSED });
  try {
    const { page, gh } = world;
    const { row, card } = await provenStory(world);
    await expect(card.getByRole("status").filter({ hasText: /Didn't merge on its own/ })).toBeVisible({
      timeout: 30_000,
    });
    const section = card.getByRole("region", { name: "PR" });
    await expect(section).toContainText("Open");

    // BUG-104: someone changes the PR's base on GitHub and merges it there. The card and the Inbox say where it went,
    // and Create PR opens another into the feature, only on the click.
    const { remote, prs } = await gh.load();
    git(remote!, "branch", "release/1", prs[0]!.base!);
    mergeOn(git, remote!, "release/1", prs[0]!.head);
    await gh.change((s) => void Object.assign(s.prs[0]!, { base: "release/1", state: "MERGED" }));
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const went = PR_STAGE_COPY.mergedElsewhere("release/1");
    await expect(section).toContainText(went, { timeout: 30_000 });
    const create = section.getByRole("button", { name: "Create PR" });
    await expect(create).toBeVisible();
    await expect(row).toContainText("Merged into release/1");
    await shots(page, "pr-merged-elsewhere", section.getByText(went));
    await openView(page, "Inbox");
    await expect(page.getByText(went)).toBeVisible();
    await shots(page, "inbox-merged-elsewhere");
    await openView(page, "Work");
    if ((await row.count()) === 0) await page.getByRole("button", { name: "Shaping", exact: true }).click();
    if ((await section.count()) === 0) await row.getByRole("button", { name: "Draft a feature" }).click();
    expect((await gh.load()).prs).toHaveLength(1);
    await create.click();
    await expect(section.getByRole("link", { name: "#2", exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(section).not.toContainText(went);
    expect((await gh.load()).prs[1]).toMatchObject({ base: prs[0]!.base, head: prs[0]!.head, state: "OPEN" });
    await expect(section).toContainText("Open");

    // BUG-117: someone deletes the story's branch on GitHub, which closes the PR. The card says what Create PR does
    // then, and nothing is sent until the click.
    const { head } = prs[0]!;
    const headSha = git(remote!, "rev-parse", `refs/heads/${head}`).trim();
    git(remote!, "update-ref", "-d", `refs/heads/${head}`);
    await gh.change((s) => void Object.assign(s.prs[1]!, { state: "CLOSED", headSha }));
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const closed = section.getByText(`${head} isn't on GitHub any more. Create PR sends it again`);
    await expect(closed).toBeVisible({ timeout: 30_000 });
    await expect(create).toBeVisible();
    // Merge would only refuse a closed PR, so neither the card nor its row offers it.
    await expect(card.getByRole("button", { name: /^Merge STORY-/ })).toHaveCount(0);
    await expect(row.getByRole("button", { name: /^Merge STORY-/ })).toHaveCount(0);
    await shots(page, "pr-branch-gone", closed);
    expect(git(remote!, "for-each-ref", "--format=%(refname)", `refs/heads/${head}`).trim()).toBe("");
    await create.click();
    await expect(section.getByRole("link", { name: "#3", exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(closed).toHaveCount(0);
    expect((await gh.load()).prs[2]).toMatchObject({ base: prs[0]!.base, head, state: "OPEN" });

    await gh.change((s) => {
      for (const pr of s.prs) pr.state = "MERGED";
    });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const merged = card.getByText("Already merged into feature/2-shaping. Move it to Acceptance, then accept it.");
    await expect(merged).toBeVisible({ timeout: 30_000 });
    await expect(section).toContainText("Merged");
    await expect(section).not.toContainText("Open");
    await expect(section).not.toContainText(PR_STAGE_COPY.mergedOutside);
    await expect(row).toContainText("· Merged");
    await expect(row).not.toContainText("Open");
    await shots(page, "pr-merged");
  } finally {
    await world.dispose();
  }
});
