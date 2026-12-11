/**
 * STORY-98 review fix: the push of a story's branch after Accept runs in the background. Accept neither waits for the
 * network nor fails with it; a push that fails is the PR poller's to try again (story-prs-open.test.ts). Real
 * repository, worktree, scanner, card lane and work-format rules; the push (GitHub) and the clock are faked.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { evidenceState, parseCard } from "@featra/work-format";
import { createStoryAcceptance } from "../src/story-acceptance.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner } from "../src/work-scan.ts";
import { card, cardRepo, type CardRepo } from "./card-repo.ts";

let scanner: ReturnType<typeof createScanner>;
let repo: CardRepo;
let tree: string;
const clock = new Date("2026-11-12T09:30:00Z");
const story = () => ({ ...card("STORY-1", "story", "FEAT-1", "Acceptance"), pr: "https://github.com/acme/app/pull/1" });

/** Accept, with `pushAgain` standing in for the push to GitHub. */
const acceptWith = (pushAgain: () => Promise<void>) =>
  createStoryAcceptance({
    scan: scanner.scan,
    now: () => clock,
    chats: { storySession: () => null, open: async () => {}, send: () => {} },
    pushAgain,
  }).accept(repo.main, "STORY-1");

beforeEach(async () => {
  scanner = createScanner(createRepoGit());
  repo = await cardRepo();
  await repo.write(repo.main, card("FEAT-1", "feature", null, "active"));
  await repo.write(repo.main, card("STORY-1", "story", "FEAT-1", "Ready"));
  repo.commit(repo.main, "plan");
  repo.git(repo.main, "branch", "feature/1");
  // The story's own worktree, with a PR and commits never pushed (it has no upstream).
  tree = repo.worktree("story-1", "story-1", "feature/1");
  await repo.write(tree, story());
});
afterEach(async () => {
  await scanner.close();
  await repo.dispose();
});

describe("the push after Accept", () => {
  it("doesn't hold up the Accept: it is recorded while the push is still under way", async () => {
    let pushes = 0;
    const accepted = acceptWith(() => {
      pushes++;
      return new Promise<void>(() => {});
    });
    await expect(accepted).resolves.toBeNull();
    expect(pushes).toBe(1);
    expect(evidenceState(parseCard(await repo.read(tree, "STORY-1"))).accepted).toBe(true);
  });

  it("doesn't turn an Accept that succeeded into an error when it fails", async () => {
    await expect(
      acceptWith(async () => {
        throw new Error("Couldn't reach GitHub");
      }),
    ).resolves.toBeNull();
    expect(evidenceState(parseCard(await repo.read(tree, "STORY-1"))).accepted).toBe(true);
  });
});
