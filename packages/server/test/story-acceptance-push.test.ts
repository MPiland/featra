/**
 * STORY-98 review fix: the push of a story's branch after Accept runs in the background. Accept neither waits for the
 * network nor fails with it; a push that fails is the PR poller's to try again (story-prs-open.test.ts). Accept
 * judges Verified by the commit its verdict was recorded for, or without one by the PR's head as last read, whatever
 * upstream the branch has. Real repository, worktree, scanner, card lane and work-format rules; the push (GitHub) and
 * the clock are faked.
 */
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ACCEPT_MESSAGES, checkedEvent, evidenceState, parseCard, recordEvidence } from "@featra/work-format";
import { createStoryAcceptance } from "../src/story-acceptance.ts";
import { runGit } from "../src/git-run.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner } from "../src/work-scan.ts";
import { card, cardRepo, type CardRepo } from "./card-repo.ts";

let scanner: ReturnType<typeof createScanner>;
let repo: CardRepo;
let tree: string;
const clock = new Date("2026-11-12T09:30:00Z");
const NO_CHATS = { storySession: () => null, open: async () => {}, send: () => {} };
const story = () => ({ ...card("STORY-1", "story", "FEAT-1", "Acceptance"), pr: "https://github.com/acme/app/pull/1" });

/** Accept, with `pushAgain` standing in for the push to GitHub. */
const acceptWith = (pushAgain: () => Promise<void>) =>
  createStoryAcceptance({
    scan: scanner.scan,
    now: () => clock,
    chats: NO_CHATS,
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

/** Accepts the verified story, its PR's head as last read being `head`, and git run through `gitRun`. */
async function acceptAt(head: (tip: string) => string, gitRun = runGit) {
  await repo.write(tree, recordEvidence(story(), "verified", "system", "2026-11-12T09:00:00Z"));
  repo.commit(tree, "work");
  const tip = repo.git(tree, "rev-parse", "HEAD").trim();
  await createStoryAcceptance({
    scan: scanner.scan,
    now: () => clock,
    chats: NO_CHATS,
    gitRun,
    prHead: (_dir, id, url) => (id === "STORY-1" && url === story().pr ? head(tip) : null),
  }).accept(repo.main, "STORY-1");
  return parseCard(await repo.read(tree, "STORY-1"));
}

describe("a CI-verified story whose PR was adopted, so its branch has no upstream", () => {
  it("keeps Verified when the PR's head is the branch's tip, and moves it to Done", async () => {
    const accepted = await acceptAt((tip) => tip);
    expect(evidenceState(accepted)).toMatchObject({ accepted: true, verified: true });
    expect(accepted.status).toBe("Done");
  });

  it("withdraws Verified when the branch has moved past the PR's head", async () => {
    const accepted = await acceptAt(() => "0".repeat(40));
    expect(evidenceState(accepted)).toMatchObject({ accepted: true, verified: false });
    expect(accepted.status).toBe("Acceptance");
  });
});

/** A bare remote with the feature's branch and the story's, as they are now. */
function pushAll() {
  const remote = join(repo.root, "remote.git");
  repo.git(repo.main, "init", "-q", "--bare", remote);
  repo.git(repo.main, "remote", "add", "origin", remote);
  repo.git(repo.main, "push", "-q", "origin", "feature/1", "story-1");
}
describe("a CI-verified story whose branch has an upstream (BUG-121)", () => {
  /** What git was asked while the story was accepted. */
  const asked: string[] = [];
  const recording: typeof runGit = (command, dir, args, options) => {
    asked.push(args.join(" "));
    return runGit(command, dir, args, options);
  };
  beforeEach(() => void asked.splice(0));

  it("is judged against its PR's head, and git isn't asked for the upstream's commit", async () => {
    pushAll();
    repo.git(tree, "branch", "-q", "--set-upstream-to=origin/story-1");
    // Its upstream, as last fetched, is behind the tip that the PR was last read at.
    const accepted = await acceptAt((tip) => tip, recording);
    expect(repo.git(tree, "rev-parse", "@{upstream}")).not.toBe(repo.git(tree, "rev-parse", "HEAD"));
    expect(evidenceState(accepted)).toMatchObject({ accepted: true, verified: true });
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.filter((args) => args.includes("@{upstream}"))).toEqual([]);
  });

  it("keeps Verified when that upstream is its feature's branch, as autoSetupMerge=always makes it", async () => {
    pushAll();
    repo.git(repo.main, "worktree", "remove", "--force", tree);
    repo.git(repo.main, "branch", "-q", "-D", "story-1");
    repo.git(repo.main, "config", "branch.autoSetupMerge", "always");
    tree = repo.worktree("story-1", "story-1", "feature/1");
    expect(repo.git(tree, "rev-parse", "--symbolic-full-name", "@{upstream}").trim()).toBe("refs/heads/feature/1");
    const accepted = await acceptAt((tip) => tip, recording);
    expect(evidenceState(accepted)).toMatchObject({ accepted: true, verified: true });
    expect(accepted.status).toBe("Done");
  });
});

describe("a story verified by local checks whose branch moved on before Accept", () => {
  it("is accepted while its checks re-run: Verified withdrawn before the Accept, so Send back stays refused", async () => {
    repo.commit(tree, "work");
    const checked = repo.git(tree, "rev-parse", "HEAD").trim();
    const verified = recordEvidence(story(), checkedEvent(checked), "system", "2026-11-12T09:00:00Z");
    await repo.write(tree, recordEvidence(verified, "verified", "system", "2026-11-12T09:00:00Z"));
    repo.commit(tree, "more work, its checks not run yet");
    await acceptWith(async () => {});
    const accepted = parseCard(await repo.read(tree, "STORY-1"));
    expect(evidenceState(accepted)).toMatchObject({ accepted: true, verified: false });
    expect(accepted.status).toBe("Acceptance");
    const acceptance = createStoryAcceptance({ scan: scanner.scan, now: () => clock, chats: NO_CHATS });
    await expect(acceptance.sendBack(repo.main, "STORY-1", "Fix it", false)).rejects.toThrow(
      ACCEPT_MESSAGES.accepted("STORY-1"),
    );
  });
});
