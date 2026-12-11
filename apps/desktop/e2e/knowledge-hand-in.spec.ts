import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addEntry, formatEntry, LOG_FILES, newLogFile } from "@featra/work-format";
import { expect, test, type ElectronApplication } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { draftInNewChat, pane } from "./draft-chat.ts";
import { git, project } from "./draft-project.ts";
import { awaitStoryWorktree } from "./story-worktree.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";

/**
 * STORY-97: a story's session hands in what it learned and the user sees it in the Accept view. The real app, its real
 * local server, the real MCP process and real git; only the platform and the agent are faked (agent.ts). Under the
 * Edit knowledge setting, the fake agent (FEATRA_E2E_REPORT=knowledge, fake-agent-knowledge.mjs) hands in a note, a
 * term and a decision that supersedes one in the project's decisions.md through the real `hand_in_knowledge`, then
 * moves its story to Acceptance through `update_card`.
 */

/** The decision the project has already, written as the MCP's decision log writes one; the hand-in supersedes it. */
const SIDE_FILE = { decision: "Keep hand-ins in a side file", why: "One file per story.", rejected: [], card: null };
const decisions = () =>
  addEntry(
    newLogFile(LOG_FILES.decision),
    formatEntry({ kind: "decision", ...SIDE_FILE }, { date: "2026-11-20", session: "Dev Lead", id: "side-file" }),
  );
test("a story handed in under Edit shows its knowledge changes by file in the Accept view, written on its branch", async () => {
  const userData = await tempUserData();
  const repo = await project("version: 1\nknowledge: edit\n");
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

    // The session hands in, then moves the story to Acceptance: the Accept view lists the changes by file, no ticks.
    await expect(row.getByRole("button", { name: `Accept ${id}` })).toBeVisible();
    await row.getByRole("button", { name: "Draft a feature" }).click();
    const changes = pane(page, id).getByRole("region", { name: "Knowledge changes" });
    await expect(changes.getByRole("heading", { level: 4 })).toHaveText(["CONTEXT.md", "decisions.md", "NOTES.md"]);
    await expect(changes.getByRole("list", { name: "NOTES.md" })).toHaveText(
      "New note Unit suites — Run them one at a time.",
    );
    await expect(changes.getByRole("list", { name: "decisions.md" }).getByRole("listitem")).toHaveText([
      "New decision Keep hand-ins on the card",
      "Superseded Keep hand-ins in a side file",
    ]);
    await expect(changes.getByRole("checkbox")).toHaveCount(0);
    await uxShot(page, "feat12-accept-knowledge-changes", changes);

    // Written onto the story's branch, in its worktree, NOTES.md created; not committed, and not in the user's checkout.
    const read = (file: string) => readFileSync(join(folder, file), "utf8");
    expect(read("NOTES.md")).toContain("- **Unit suites** — Run them one at a time.");
    expect(read("CONTEXT.md")).toContain("- **Hand-in** — What a story's session learned, handed in when it finishes.");
    expect(read("decisions.md")).toContain("Keep hand-ins on the card");
    expect(git(folder, "ls-files", "--modified", "--others", "--exclude-standard")).toContain("NOTES.md");
    expect(existsSync(join(repo.dir, "NOTES.md"))).toBe(false);
    await app.close();
  } finally {
    await running?.close().catch(() => {});
    await userData.dispose();
    await repo.dispose();
    await bin.dispose();
  }
});
