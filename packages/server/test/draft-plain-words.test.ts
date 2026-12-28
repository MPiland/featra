/**
 * BUG-106: a draft that can't be approved, rejected or saved says why in plain words, and the system's own text goes to
 * the log. Real git, files and lane; only the clock is faked, and a disk that fails, as Node says it.
 */
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import { createDraftReview, REVIEW_MESSAGES, type DraftReviewDeps } from "../src/draft-review.ts";
import { createDraftWriter } from "../src/draft-writer.ts";
import { runGit } from "../src/git-run.ts";
import { PLAIN, plainError } from "../src/plain-error.ts";
import { clock, draftFixture, input } from "./draft-review-fixture.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";

const f = draftFixture();
withoutInheritedGitConfig();

/** What Node throws when another program has `file` open. */
const busyFile = (file: string) =>
  Object.assign(new Error(`EBUSY: resource busy or locked, rename '${file}.tmp' -> '${file}'`), {
    code: "EBUSY",
    syscall: "rename",
    path: `${file}.tmp`,
    dest: file,
  });
const RAW = /EBUSY|ENOENT|resource busy|no such file|git \w+ failed/;

function reviewWith(deps: Partial<DraftReviewDeps> = {}) {
  const logged: string[] = [];
  const review = createDraftReview({
    scan: f.scanner.scan,
    now: () => clock,
    lane: f.lane,
    log: (message) => logged.push(message),
    ...deps,
  });
  return { review, logged };
}
const failureOf = (work: Promise<unknown>) =>
  work.then(
    () => null,
    (err: Error & { detail?: string }) => err,
  );
const pathOf = async (id: string) =>
  join(f.cardsDir(), (await f.files()).find((name) => name.startsWith(`${id}-`)) ?? "");

describe("a draft that can't be approved (BUG-106)", () => {
  it("names the file another program has open, and logs what the system said", async () => {
    const feature = await f.draft();
    const file = await pathOf(feature);
    const { review, logged } = reviewWith({
      write: async () => {
        throw busyFile(file);
      },
    });
    const failure = await failureOf(review.approve(f.repo.main, feature));
    expect(failure?.message).toBe(REVIEW_MESSAGES.commit(feature, PLAIN.held(file)));
    expect(logged).toEqual([`Approve ${feature} failed: ${REVIEW_MESSAGES.commit(feature, busyFile(file).message)}`]);
    expect((await f.read(feature)).status).toBe("draft");
  });

  it("says what git said after a plain sentence, and keeps sign-ins out of both", async () => {
    const feature = await f.draft();
    f.hook("echo 'hook says no to https://sam:hunter2@example.invalid/x' >&2\nexit 1");
    const { review, logged } = reviewWith();
    const failure = await failureOf(review.approve(f.repo.main, feature));
    const said = "hook says no to https://example.invalid/x";
    expect(failure?.message).toBe(REVIEW_MESSAGES.commit(feature, PLAIN.git(said)));
    expect(logged).toEqual([
      `Approve ${feature} failed: ${REVIEW_MESSAGES.commit(feature, `git commit failed: ${said}`)}`,
    ]);
  });
});

/** A git whose list of the draft's files is where another program deletes `gone`, cards of the draft. */
const deletedMeanwhile =
  (...gone: string[]): typeof runGit =>
  async (command, dir, args, options) => {
    const r = await runGit(command, dir, args, options);
    if (args[0] === "ls-files") for (const file of gone) rmSync(file);
    return r;
  };

describe("a draft that can't be rejected (BUG-106)", () => {
  it("says which card is gone, keeps the others as they were, and doesn't bring that one back", async () => {
    const { feature, stories } = await f.writer.draft(f.repo.main, "chat-1", input);
    const file = await pathOf(stories[0] ?? "");
    const others = (await f.files()).filter((name) => !file.endsWith(name));
    const { review } = reviewWith({ gitRun: deletedMeanwhile(file) });
    const failure = await failureOf(review.reject(f.repo.main, feature));
    expect(failure?.message).toBe(REVIEW_MESSAGES.reject(feature, PLAIN.gone(file)));
    expect(failure?.detail).toMatch(/ENOENT/);
    expect(await f.files()).toEqual(others);
    expect((await f.read(feature)).status).toBe("draft");
    expect(existsSync(file)).toBe(false);
  });

  it("names every card that couldn't be deleted", async () => {
    const { feature, stories } = await f.writer.draft(f.repo.main, "chat-1", input);
    const gone = await Promise.all(stories.map(pathOf));
    expect(gone.length).toBeGreaterThan(1);
    const { review } = reviewWith({ gitRun: deletedMeanwhile(...gone) });
    const failure = await failureOf(review.reject(f.repo.main, feature));
    expect(failure?.message).toBe(REVIEW_MESSAGES.reject(feature, gone.map(PLAIN.gone).join(" ")));
    for (const file of gone) expect(failure?.detail).toContain(basename(file));
  });

  it("never says that nothing was changed when a card couldn't be put back", async () => {
    const { feature, stories } = await f.writer.draft(f.repo.main, "chat-1", input);
    const [gone, kept] = [await pathOf(stories[0] ?? ""), await pathOf(stories[1] ?? "")];
    const { review } = reviewWith({
      gitRun: deletedMeanwhile(gone),
      write: async (file) => {
        throw busyFile(file);
      },
    });
    const failure = await failureOf(review.reject(f.repo.main, feature));
    expect(failure?.message).toMatch(new RegExp(`^Couldn't reject ${feature}, and some of its cards`));
    expect(failure?.message).toContain(PLAIN.gone(gone));
    expect(failure?.message).toContain(PLAIN.held(kept));
    expect(failure?.message).not.toContain("nothing was changed");
    expect(failure?.message).not.toMatch(RAW);
    expect(failure?.detail).toMatch(/ENOENT[^]*EBUSY/);
  });

  it("says why of each card that couldn't be deleted when another couldn't be put back", async () => {
    const { feature, stories } = await f.writer.draft(f.repo.main, "chat-1", input);
    const gone = await pathOf(stories[0] ?? "");
    const inTheWay = await pathOf(stories[1] ?? "");
    const lost = await pathOf(feature);
    const { review } = reviewWith({
      gitRun: async (...args) => {
        const r = await deletedMeanwhile(gone, inTheWay)(...args);
        // Another program puts a folder where the card was: that can't be deleted as a file.
        if (args[2][0] === "ls-files") mkdirSync(inTheWay);
        return r;
      },
      write: async (file) => {
        throw busyFile(file);
      },
    });
    const failure = await failureOf(review.reject(f.repo.main, feature));
    const why = await failureOf(rm(inTheWay));
    expect(why?.message).toContain(basename(inTheWay));
    expect(failure?.message).toBe(
      REVIEW_MESSAGES.rejectAndRestore(
        feature,
        `.featra/cards/${basename(lost)}. ${[PLAIN.gone(gone), plainError(why).message, PLAIN.held(lost)].join(" ")}`,
      ),
    );
    for (const said of ["ENOENT", why?.message, busyFile(lost).message]) expect(failure?.detail).toContain(said);
  });

  it.each([
    // As Node says a full disk: with no file.
    { code: "ENOSPC", syscall: "write", at: null },
    { code: "EPERM", syscall: "open", at: ".STORY-1.0a1b2c.featra-tmp" },
  ])("names every card that couldn't be put back, and says one reason once: $code", async ({ code, syscall, at }) => {
    const path = at && join(f.cardsDir(), at);
    const err = Object.assign(new Error(`${code}: the system says no, ${syscall}`), {
      code,
      syscall,
      ...(path && { path }),
    });
    const { feature, stories } = await f.writer.draft(f.repo.main, "chat-1", input);
    const names = await Promise.all([feature, ...stories].map(async (id) => basename(await pathOf(id))));
    const { review } = reviewWith({
      gitRun: deletedMeanwhile(await pathOf(stories[0] ?? "")),
      write: async () => {
        throw err;
      },
    });
    const failure = await failureOf(review.reject(f.repo.main, feature));
    const others = names.filter((_, i) => i !== 1);
    expect(others.length).toBeGreaterThan(1);
    for (const name of others) expect(failure?.message).toContain(name);
    expect(failure?.message.split(plainError(err).message)).toHaveLength(2);
    for (const name of others) expect(failure?.detail).toContain(name);
    expect(failure?.detail?.split(err.message)).toHaveLength(2);
  });

  it("names every card of a failed approve that couldn't be put back, and the one another program changed", async () => {
    const { feature, two } = await f.draftWithCancelled();
    const added = await f.addStory(feature, "STORY-90", "Cancelled");
    const theirs = basename(await pathOf(feature));
    const lost = await Promise.all([two, added].map(async (id) => basename(await pathOf(id))));
    const inTheWay = lost.map((name) => `mkdir ".featra/cards/${name}"`).join("\n");
    f.hook(`echo 'hook says no' >&2\necho theirs > ".featra/cards/${theirs}"\n${inTheWay}\nexit 1`);
    const failure = await failureOf(reviewWith().review.approve(f.repo.main, feature));
    expect(failure?.message).toMatch(/putting things back failed too/);
    for (const name of lost) expect(failure?.message).toContain(name);
    expect(failure?.message).toContain(REVIEW_MESSAGES.left([`.featra/cards/${theirs}`]));
  });
});

describe("a draft that can't be saved (BUG-106)", () => {
  it("names the file, and keeps what the system said for the log", async () => {
    const writer = createDraftWriter({
      scan: f.scanner.scan,
      now: () => clock,
      lane: f.lane,
      io: {
        create: async (file) => {
          throw busyFile(file);
        },
      },
    });
    const failure = await failureOf(writer.draft(f.repo.main, "chat-1", input));
    expect(failure?.message).toMatch(/^Can't save the draft: .+ can't be opened or changed\. Another program/);
    expect(failure?.message).not.toMatch(RAW);
    expect(failure?.detail).toMatch(/^EBUSY/);
  });
});
