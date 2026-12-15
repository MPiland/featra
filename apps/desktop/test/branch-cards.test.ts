import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mergedStory, newCard, serializeCard, setPr, type Card } from "@featra/work-format";
import { leadCard, settledTip } from "../e2e/branch-cards.ts";
import { git, project, tryGit } from "../e2e/draft-project.ts";

// BUG-72: the e2e journeys read or commit on a feature branch only once the app's own commit there has landed.

const AT = "2026-12-01T09:00:00Z";
const BRANCH = "feature/2-ship";
const STORY_FILE = ".featra/cards/STORY-2-ship-it.md";
const FEATURE_FILE = ".featra/cards/FEAT-2-ship.md";
const story = newCard({ id: "STORY-2", type: "story", title: "Ship it", status: "Done", parent: "FEAT-2" }, "user", AT);
const feature = newCard({ id: "FEAT-2", type: "feature", title: "Ship", status: "active" }, "user", AT);
let repo: Awaited<ReturnType<typeof project>>;

/** Commits `card` to `file` on the checked-out feature branch, as the app's commit there does. */
async function commit(file: string, card: Card, message: string) {
  await writeFile(join(repo.dir, file), serializeCard(card), "utf8");
  git(repo.dir, "add", file);
  git(repo.dir, "commit", "-q", "-m", message);
}

beforeEach(async () => {
  repo = await project();
  git(repo.dir, "checkout", "-q", "-b", BRANCH);
  await commit(STORY_FILE, { ...story, branch: "featra/story-2-ship-it" }, "Merge STORY-2: Ship it");
  await commit(FEATURE_FILE, feature, "FEAT-2 at UAT");
});
afterEach(() => repo.dispose());

describe("the tip a journey keeps once a story merged on GitHub (BUG-72)", () => {
  it("is none until the story's card on the branch says it merged, then the tip with that commit", async () => {
    // GitHub's PR says Merged, so the row does; the app's commit of the merged card hasn't landed yet.
    expect(settledTip(repo.dir, BRANCH, "STORY-2")).toBeNull();
    await commit(STORY_FILE, mergedStory(story, BRANCH, "system", AT), `STORY-2: merged into ${BRANCH}`);
    expect(settledTip(repo.dir, BRANCH, "STORY-2")).toBe(git(repo.dir, "rev-parse", BRANCH));
  });

  it("finds a card whose file name has no slug", async () => {
    const bare = { ...story, id: "STORY-3" };
    await commit(".featra/cards/STORY-3.md", mergedStory(bare, BRANCH, "system", AT), `STORY-3: merged into ${BRANCH}`);
    expect(settledTip(repo.dir, BRANCH, "STORY-3")).toBe(git(repo.dir, "rev-parse", BRANCH));
  });
});

describe("a journey's git step that fails (BUG-72)", () => {
  it("says what moved the branches: each commit's author, time and message, and every ref", async () => {
    await commit(STORY_FILE, mergedStory(story, BRANCH, "system", AT), `STORY-2: merged into ${BRANCH}`);
    let message = "";
    try {
      git(repo.dir, "rev-parse", "--verify", "-q", "no-such-branch");
    } catch (err) {
      message = String(err);
    }
    expect(message).toContain("What moved the branches:");
    expect(message).toMatch(/commit: STORY-2: merged into feature\/2-ship/);
    expect(message).toMatch(/Test \d{4}-\d\d-\d\dT[\d:]+[-+Z][\d:]* STORY-2: merged into feature\/2-ship/);
    expect(message).toContain(`refs/heads/${BRANCH} `);
  });

  it("that may fail, as a poll's read, is null instead", () => {
    expect(tryGit(repo.dir, "rev-parse", "--verify", "-q", "no-such-branch")).toBeNull();
    expect(tryGit(repo.dir, "rev-parse", BRANCH)).toBe(git(repo.dir, "rev-parse", BRANCH));
  });

  it("on a detached HEAD, says so instead of a branch's reflog", () => {
    git(repo.dir, "checkout", "-q", "--detach");
    let message = "";
    try {
      git(repo.dir, "rev-parse", "--verify", "-q", "no-such-branch");
    } catch (err) {
      message = String(err);
    }
    expect(message).toContain("HEAD is detached");
    expect(message).not.toContain("symbolic-ref");
  });
});

describe("the card a journey commits to lead a finished feature (BUG-72)", () => {
  it("is none until the app has recorded the feature's PR on the branch", () => {
    expect(leadCard(repo.dir, BRANCH, feature, "chat-1")).toBeNull();
  });

  it("is the branch's card, the app's PR kept, with the lead added", async () => {
    const url = "https://github.com/acme/app/pull/7";
    await commit(FEATURE_FILE, setPr(feature, url, "system", AT), "FEAT-2: PR opened");
    const led = leadCard(repo.dir, BRANCH, feature, "chat-1");
    expect(led?.pr).toBe(url);
    expect(led?.extra["drafted-by"]).toBe("chat-1");
  });
});
