import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KNOWLEDGE_REVIEW_COPY, LOG_FILES, parseCard } from "@featra/work-format";
import { expect, test, type ElectronApplication } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { draftInNewChat, pane } from "./draft-chat.ts";
import { git, project } from "./draft-project.ts";
import { decisions } from "./knowledge-decisions.ts";
import { awaitStoryWorktree } from "./story-worktree.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";

/**
 * STORY-98: under Propose edits, a story's handed-in knowledge changes wait in the Accept view, each ticked; the user
 * unticks one, rewords another and accepts, and exactly the kept changes, as reworded, land on the story's branch by
 * one commit. The real app, its real local server, the real MCP process and real git; only the platform and the agent
 * are faked (agent.ts). The fake agent (FEATRA_E2E_REPORT=knowledge, fake-agent-knowledge.mjs) hands in a note, a term
 * and a decision through the real `hand_in_knowledge`, then moves its story to Acceptance through `update_card`.
 */
test("a story's waiting knowledge changes are reviewed at Accept: unticked dropped, edited written on its branch", async () => {
  const userData = await tempUserData();
  const repo = await project("version: 1\nknowledge: propose\n");
  writeFileSync(join(repo.dir, LOG_FILES.decision), decisions());
  git(repo.dir, "add", "-A");
  git(repo.dir, "commit", "-q", "-m", "decisions");
  const bin = await standInClaude();
  let running: ElectronApplication | undefined;
  try {
    const { app, page } = await launch(userData.dir, {
      FEATRA_PROJECT_DIR: repo.dir,
      FEATRA_E2E_AGENT_SDK: FAKE_SDK,
      FEATRA_E2E_REPORT: "knowledge",
      [PATH_KEY]: bin.path,
    });
    running = app;
    await atReviewSize(app, page);
    const draft = await draftInNewChat(page, "FEAT-2");
    await draft.getByRole("button", { name: "Approve", exact: true }).click();
    await expect.poll(() => git(repo.dir, "status", "--porcelain"), { timeout: 30_000 }).toBe("");
    await draft.getByRole("button", { name: "Start", exact: true }).click();
    await expect.poll(() => git(repo.dir, "branch", "--format=%(refname:short)")).toContain("feature/2-shaping");

    await page.getByRole("navigation", { name: "Featra" }).getByRole("button", { name: "Work" }).click();
    await page.getByRole("button", { name: "Shaping", exact: true }).click();
    const row = page.getByRole("row", { name: /Draft a feature/ });
    await row.getByRole("button", { name: /^Start STORY-\d+$/ }).click();
    const { id, folder } = await awaitStoryWorktree(repo.dir, "draft-a-feature");
    const branch = git(folder, "branch", "--show-current").trim();
    const onBranch = (file: string) => git(repo.dir, "show", `${branch}:${file}`);

    // Handed in under Propose edits: nothing is written yet; the Accept view lists each change, ticked.
    await expect(row.getByRole("button", { name: `Accept ${id}` })).toBeVisible();
    const tip = git(repo.dir, "rev-parse", branch).trim();
    await row.getByRole("button", { name: "Draft a feature" }).click();
    const card = pane(page, id);
    const review = card.getByRole("region", { name: KNOWLEDGE_REVIEW_COPY.heading });
    await expect(review.getByRole("heading", { level: 4 })).toHaveText(["CONTEXT.md", "decisions.md", "NOTES.md"]);
    await expect(review.getByRole("checkbox")).toHaveCount(3);
    for (const box of await review.getByRole("checkbox").all()) await expect(box).toBeChecked();

    // The note is dropped; the term is reworded in place.
    await review.getByRole("checkbox", { name: "Keep Unit suites" }).uncheck();
    await review.getByRole("button", { name: "Edit Hand-in" }).click();
    const edit = review.getByRole("group", { name: "Edit Hand-in" });
    await edit.getByRole("textbox", { name: "Definition" }).fill("What a session learned, reviewed at Accept.");
    await expect(review.getByText(KNOWLEDGE_REVIEW_COPY.kept(2, 3))).toBeVisible();
    await uxShot(page, "feat12-accept-knowledge-review-edit", review);
    await edit.getByRole("button", { name: KNOWLEDGE_REVIEW_COPY.done }).click();
    await expect(review.getByRole("list", { name: "CONTEXT.md" })).toContainText(
      "Hand-in — What a session learned, reviewed at Accept.",
    );
    await uxShot(page, "feat12-accept-knowledge-review", review);

    await card.getByRole("button", { name: `Accept ${id}` }).click();
    await expect.poll(() => git(repo.dir, "rev-parse", `${branch}~1`).trim(), { timeout: 30_000 }).toBe(tip);
    expect(git(repo.dir, "log", "-1", "--format=%s", branch).trim()).toBe(`${id}: knowledge accepted`);
    expect(onBranch("CONTEXT.md")).toContain("- **Hand-in** — What a session learned, reviewed at Accept.");
    expect(onBranch("CONTEXT.md")).not.toContain("handed in when it finishes");
    expect(onBranch("decisions.md")).toContain("Keep hand-ins on the card");
    expect(git(repo.dir, "ls-tree", "--name-only", branch, "NOTES.md").trim()).toBe("");

    // What the user sees after Accept: Accepted is the card's step, and the story stays in Acceptance until its checks
    // pass on the new commit; Accept and the review are gone.
    const ladder = card.getByRole("list", { name: "Evidence" });
    await expect(ladder.locator('[aria-current="step"]')).toHaveText("Accepted: yes", { timeout: 30_000 });
    const cards = join(folder, ".featra", "cards");
    const file = readdirSync(cards).find((name) => name.startsWith(`${id}-`)) ?? "";
    expect(parseCard(readFileSync(join(cards, file), "utf8")).status).toBe("Acceptance");
    await expect(card.getByRole("button", { name: `Accept ${id}` })).toHaveCount(0);
    await expect(row.getByRole("button", { name: `Accept ${id}` })).toHaveCount(0);
    await expect(review).toHaveCount(0);
    await uxShot(page, "feat12-accept-knowledge-accepted", card);
    await app.close();
  } finally {
    await running?.close().catch(() => {});
    await userData.dispose();
    await repo.dispose();
    await bin.dispose();
  }
});
