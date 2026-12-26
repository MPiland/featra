/**
 * BUG-99: Approve commits the draft exactly as Featra read and wrote it, whatever happens to its files between the
 * write and the commit. Real git, scanner, draft writer and review; the disk is changed just before one of the gits
 * Approve runs (git-moments.ts), never by timing.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseCard } from "@featra/work-format";
import { onLeftUncommitted } from "../src/checkout-files.ts";
import { createDraftReview, REVIEW_MESSAGES } from "../src/draft-review.ts";
import { runGit } from "../src/git-run.ts";
import { clock, draftFixture, input, lines } from "./draft-review-fixture.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";
import { atGit, type Moment } from "./git-moments.ts";

const f = draftFixture();

withoutInheritedGitConfig();

const STAGED: Moment = (args, env) => args[0] !== "add" && !env["GIT_INDEX_FILE"];
const MOVES: Moment = (args) => args[0] === "update-ref";
const FIRST: Moment = "the first git after the write";

const pathOf = async (id: string) => `.featra/cards/${(await f.files()).find((n) => n.startsWith(`${id}-`)) ?? ""}`;
const firstOf = async (kind: string) => `.featra/cards/${(await f.files()).find((n) => n.startsWith(kind)) ?? ""}`;
const onDisk = (path: string) => join(f.repo.main, path);
const inHead = (path: string) => `${f.repo.git(f.repo.main, "show", `HEAD:${path}`)}\n`;

/** Approves `feature` with `act` just before the git at `moment`; what it failed with, or null. */
async function approve(feature: string, moment: Moment, act: () => void): Promise<string | null> {
  const at = atGit(onDisk(await pathOf(feature)), moment, act);
  const review = createDraftReview({ scan: f.scanner.scan, now: () => clock, lane: f.lane, gitRun: at.run });
  const end = await review.approve(f.repo.main, feature).then(
    () => null,
    (err: Error) => err,
  );
  expect(at.fired).toBe(true);
  return end?.message ?? null;
}

/** A draft of two stories whose second one git tracks and the draft then cancelled. */
async function draftWithTracked() {
  const made = await f.writer.draft(f.repo.main, "chat-1", input);
  const [one, two] = made.stories as [string, string];
  const path = await pathOf(two);
  f.repo.git(f.repo.main, "add", path);
  f.repo.git(f.repo.main, "commit", "-qm", "story two", "--", path);
  await f.writer.draft(f.repo.main, "chat-1", { ...input, stories: [{ ...input.stories[0]!, id: one }] });
  return { feature: made.feature, one, two: path };
}

describe("a draft's file that goes while it is approved (BUG-99)", () => {
  it("isn't deleted from the branch when git tracks it: the approve is refused", async () => {
    const { feature, two } = await draftWithTracked();
    const at = f.head();
    const end = await approve(feature, FIRST, () => rmSync(onDisk(two)));
    expect(end ?? "it was approved").toContain("was deleted meanwhile");
    expect(f.head()).toBe(at);
    expect((await f.read(feature)).status).toBe("draft");
  });

  it("refuses the approve when a story goes once it is staged, and puts the draft back", async () => {
    const feature = await f.draft();
    const at = f.head();
    const story = await firstOf("STORY-");
    const end = await approve(feature, STAGED, () => rmSync(onDisk(story)));
    expect(end ?? "it was approved").toContain("was deleted meanwhile");
    expect(f.head()).toBe(at);
    expect((await f.read(feature)).status).toBe("draft");
    expect(lines(f.repo.git(f.repo.main, "diff", "--cached", "--name-only"))).toEqual([]);
  });

  it("commits the story as drafted when it goes before the branch moves", async () => {
    const feature = await f.draft();
    const story = await firstOf("STORY-");
    const drafted = readFileSync(onDisk(story), "utf8");
    expect(await approve(feature, MOVES, () => rmSync(onDisk(story)))).toBeNull();
    expect(inHead(story)).toBe(drafted);
  });
});

describe("another program that changes a draft's file while it is approved (BUG-99)", () => {
  const THEIRS = "someone else's text\n";

  /** The first card of `kind` in a new draft, overwritten just before the git at `moment` and still there after. */
  async function overwritten(moment: Moment, kind: string) {
    const feature = await f.draft();
    const path = await firstOf(kind);
    const drafted = readFileSync(onDisk(path), "utf8");
    expect(await approve(feature, moment, () => writeFileSync(onDisk(path), THEIRS))).toBeNull();
    expect(readFileSync(onDisk(path), "utf8")).toBe(THEIRS);
    expect(f.status()).toEqual([` M ${path}`]);
    return { drafted, inHead: inHead(path) };
  }

  it.each([
    ["the first git", FIRST],
    ["the gits after it is staged", STAGED],
  ])("is never committed as the feature, when it writes before %s", async (_name, moment) => {
    expect(parseCard((await overwritten(moment, "FEAT-")).inHead).status).toBe("approved");
  });

  it.each([
    ["the first git", FIRST],
    ["the gits after it is staged", STAGED],
    ["the branch moves", MOVES],
  ])("is never committed as a story, when it writes before %s", async (_name, moment) => {
    const story = await overwritten(moment, "STORY-");
    expect(story.inHead).toBe(story.drafted);
  });

  it("keeps its text, and the refusal says so, when a hook then refuses the commit", async () => {
    const feature = await f.draft();
    const at = f.head();
    const path = await pathOf(feature);
    f.hook("echo 'hook says no' >&2\nexit 1");
    const end = await approve(feature, FIRST, () => writeFileSync(onDisk(path), THEIRS));
    expect(end ?? "it was approved").toContain("hook says no");
    expect(end ?? "it was approved").toContain(`Another program changed ${path} meanwhile, so it was left as it is.`);
    expect(f.head()).toBe(at);
    expect(readFileSync(onDisk(path), "utf8")).toBe(THEIRS);
  });
});

describe("what an approve keeps of the user's git (BUG-99)", () => {
  it("commits the draft's own story when a hook writes another, which stays on disk and is logged", async () => {
    const logged: string[] = [];
    const stop = onLeftUncommitted((message) => logged.push(message));
    const feature = await f.draft();
    const path = await firstOf("STORY-");
    const drafted = readFileSync(onDisk(path), "utf8");
    f.hook(`sed 's/^title:.*/title: Hooked/' ${path} > t && mv t ${path}\ngit add ${path}`);
    await f.review.approve(f.repo.main, feature);
    stop();
    expect(inHead(path)).toBe(drafted);
    expect(readFileSync(onDisk(path), "utf8")).toContain("title: Hooked");
    expect(f.status()).toEqual([` M ${path}`]);
    expect(logged).toEqual([expect.stringContaining(`${path} in ${f.repo.main} was changed by a git hook`)]);
  });

  it("refuses a draft with a card staged as another version, which stays staged", async () => {
    const feature = await f.draft();
    const path = await pathOf(feature);
    const drafted = readFileSync(onDisk(path), "utf8");
    writeFileSync(onDisk(path), drafted.replace(/^title:.*/m, "title: Staged"));
    f.repo.git(f.repo.main, "add", path);
    writeFileSync(onDisk(path), drafted);
    const at = f.head();
    await expect(f.review.approve(f.repo.main, feature)).rejects.toThrow(`${path} is staged as another version`);
    expect(f.head()).toBe(at);
    expect(f.repo.git(f.repo.main, "show", `:${path}`)).toContain("title: Staged");
    expect(readFileSync(onDisk(path), "utf8")).toBe(drafted);
  });
});

describe("another git that keeps the index locked once the draft is staged (BUG-99)", () => {
  it("is refused as git being busy, with the draft and the index as they were", async () => {
    const feature = await f.draft();
    const at = f.head();
    const lock = join(f.repo.main, ".git", "index.lock");
    // Held from the moment the index is to take the commit's cards until Approve puts the index back.
    const gitRun: typeof runGit = async (command, dir, args, options) => {
      if (args[0] === "commit-tree") writeFileSync(lock, "");
      if (args[0] === "reset") rmSync(lock);
      return runGit(command, dir, args, options);
    };
    const review = createDraftReview({ scan: f.scanner.scan, now: () => clock, lane: f.lane, gitRun });
    await expect(review.approve(f.repo.main, feature)).rejects.toThrow(REVIEW_MESSAGES.busy(feature));
    expect(f.head()).toBe(at);
    expect((await f.read(feature)).status).toBe("draft");
    expect(lines(f.repo.git(f.repo.main, "diff", "--cached", "--name-only"))).toEqual([]);
  });
});

describe("the project's folder that goes while a draft is approved (BUG-99)", () => {
  it("is refused as gone, not as git missing", async () => {
    const feature = await f.draft();
    const cards = f.cardsDir();
    const end = await approve(feature, STAGED, () => rmSync(cards, { recursive: true }));
    expect(end ?? "it was approved").toContain("was deleted meanwhile");
    expect(existsSync(cards)).toBe(false);
  });
});
