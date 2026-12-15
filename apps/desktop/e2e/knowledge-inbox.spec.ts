import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  handInOf,
  KNOWLEDGE_INBOX_COPY,
  KNOWLEDGE_REVIEW_COPY,
  LOG_FILES,
  parseCard,
  type StoredHandIn,
} from "@featra/work-format";
import { expect, test } from "./fixtures.ts";
import { settledTip } from "./branch-cards.ts";
import { git } from "./draft-project.ts";
import { decisions } from "./knowledge-decisions.ts";
import { githubApp, provenStory } from "./proven-story.ts";
import { uxShot } from "./ux-shot.ts";
import { openView } from "./nav.ts";

/**
 * STORY-99: under Read only, a story's handed-in knowledge changes hold nothing back: the story merges into its
 * feature on its own (proven-story.ts), and its changes then wait in the Inbox as one item, each ticked. The user
 * unticks one, rewords another and approves, and exactly the kept changes, as reworded, land on the feature branch the
 * story merged into, by one commit. The real app, its real local server, the real MCP process and real git; only the
 * platform, the agent (agent.ts) and GitHub are faked. The fake agent (FEATRA_E2E_REPORT=knowledge,
 * fake-agent-knowledge.mjs) hands in a note, a term and a decision through the real `hand_in_knowledge`.
 */
test("a finished story's knowledge waits in the Inbox: unticked dropped, edited written on the merged-into branch", async () => {
  const world = await githubApp(
    {},
    { env: { FEATRA_E2E_REPORT: "knowledge" }, files: { [LOG_FILES.decision]: decisions() } },
  );
  try {
    const { page, repo } = world;
    const onFeature = (file: string) => git(repo.dir, "show", `feature/2-shaping:${file}`);
    let handed: StoredHandIn | null = null;

    const { row, id, folder } = await provenStory(world, page, {
      // The Dev Lead drafts and starts the feature; then the project turns Read only on.
      async featureStarted() {
        const config = join(repo.dir, ".featra", "config.yaml");
        writeFileSync(config, `${readFileSync(config, "utf8")}knowledge: read-only\n`);
        git(repo.dir, "commit", "-q", "-am", "Read only");
      },
      // The session hands in under Read only: its changes wait on the card for the Inbox, and nothing is written.
      async storyStarted({ file }) {
        await expect
          .poll(() => handInOf(parseCard(readFileSync(file, "utf8")))?.pending.length ?? 0, { timeout: 30_000 })
          .toBe(3);
        handed = handInOf(parseCard(readFileSync(file, "utf8")));
      },
    });
    expect(handed).toMatchObject({ inbox: true, written: [] });

    // The work isn't held back: it merges on its own, no Accept, with its changes still waiting.
    await expect(row).toContainText("Merged", { timeout: 30_000 });
    expect(git(repo.dir, "ls-tree", "--name-only", "feature/2-shaping", "NOTES.md").trim()).toBe("");
    // The row says Merged from GitHub's PR; the app's commit of the merged card lands on the branch after it (BUG-72).
    await expect.poll(() => settledTip(repo.dir, "feature/2-shaping", id), { timeout: 30_000 }).not.toBeNull();
    const tip = String(settledTip(repo.dir, "feature/2-shaping", id));

    // Once finished, the changes are one Inbox item, each listed by file, ticked; the story's worktree is gone.
    await expect.poll(() => existsSync(folder), { timeout: 30_000 }).toBe(false);
    await openView(page, "Inbox");
    const item = page.locator(`li[data-knowledge="${id}"]`);
    await expect(item.getByText(KNOWLEDGE_INBOX_COPY.kind)).toBeVisible({ timeout: 30_000 });
    const review = item.getByRole("region", { name: KNOWLEDGE_REVIEW_COPY.heading });
    await expect(review.getByRole("heading", { level: 4 })).toHaveText(["CONTEXT.md", "decisions.md", "NOTES.md"]);
    await expect(review.getByRole("checkbox")).toHaveCount(3);
    for (const box of await review.getByRole("checkbox").all()) await expect(box).toBeChecked();
    await uxShot(page, "feat12-inbox-knowledge", item);

    // The note is dropped; the term is reworded in place.
    await review.getByRole("checkbox", { name: "Keep Unit suites" }).uncheck();
    await review.getByRole("button", { name: "Edit Hand-in" }).click();
    const edit = review.getByRole("group", { name: "Edit Hand-in" });
    await edit.getByRole("textbox", { name: "Definition" }).fill("What a session learned, reviewed in the Inbox.");
    await expect(review.getByText(KNOWLEDGE_REVIEW_COPY.kept(2, 3))).toBeVisible();
    await uxShot(page, "feat12-inbox-knowledge-edit", item);
    await edit.getByRole("button", { name: KNOWLEDGE_REVIEW_COPY.done }).click();

    // Approve writes exactly the kept changes, as reworded, on the branch the story merged into, by one commit.
    // STORY-99 review spec change: Approve is named with its card (was: "Approve" alone).
    await item.getByRole("button", { name: KNOWLEDGE_INBOX_COPY.approveLabel(id) }).click();
    await expect.poll(() => git(repo.dir, "rev-parse", "feature/2-shaping~1").trim(), { timeout: 30_000 }).toBe(tip);
    expect(git(repo.dir, "log", "-1", "--format=%s", "feature/2-shaping").trim()).toBe(`${id}: knowledge approved`);
    expect(onFeature("CONTEXT.md")).toContain("- **Hand-in** — What a session learned, reviewed in the Inbox.");
    expect(onFeature("CONTEXT.md")).not.toContain("handed in when it finishes");
    expect(onFeature("decisions.md")).toContain("Keep hand-ins on the card");
    expect(git(repo.dir, "ls-tree", "--name-only", "feature/2-shaping", "NOTES.md").trim()).toBe("");
    await expect(item).toHaveCount(0);
    // What Approve wrote stays said once its item has gone.
    const said = page.getByRole("status").filter({ hasText: KNOWLEDGE_INBOX_COPY.approved(2, 0) });
    await expect(said).toBeVisible();
    await uxShot(page, "feat12-inbox-knowledge-approved", said);
  } finally {
    await world.dispose();
  }
});
