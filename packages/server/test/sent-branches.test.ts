/**
 * What git here is told of a branch Featra sent to GitHub, or saw there (BUG-109): a story's upstream, and the note that
 * a branch was there, by which it isn't sent back once it was deleted. The real push over a bare remote.
 */
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PR_NOTES, pushStory } from "../src/github-prs.ts";
import { bareRemote } from "./bare-remote.ts";
import { cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";

const FEATURE = "feature/1-ship";
const STORY = "featra/story-1-first";
const REMOTE = { name: "origin", repo: "Acme/App" };

let repo: CardRepo;
let remote: string;
let logs: string[];
const git = (...args: string[]) => repo.git(repo.main, ...args).trim();
const setting = (branch: string, key: string) => `branch.${branch}.${key}`;
/** Every value git's config has for it, one a line; none is "". */
const all = (branch: string, key: string) =>
  git("config", "--list")
    .split("\n")
    .flatMap((line) => {
      const start = `${setting(branch, key)}=`.toLowerCase();
      return line.toLowerCase().startsWith(start) ? [line.slice(start.length)] : [];
    })
    .join("\n");
const onRemote = () => repo.git(remote, "branch", "--format=%(refname:short)").trim().split("\n").filter(Boolean);
/** A feature's branch sent by the user's click, or by Featra itself. */
const send = (branch: string, by: "user" | "featra") =>
  pushStory(
    repo.main,
    REMOTE,
    null,
    branch,
    { log: (m) => logs.push(m) },
    {
      feature: true,
      keepGone: by === "featra" ? [branch] : [],
    },
  );
const sendStory = () => pushStory(repo.main, REMOTE, FEATURE, STORY);
/** A story's new commits sent by Featra itself. */
const sendAgain = () => pushStory(repo.main, REMOTE, null, STORY, {}, { keepGone: [STORY] });
/** `branch` deleted on GitHub, and git here has forgotten that it was there. */
const deletedAndForgotten = (branch: string) => {
  repo.git(remote, "update-ref", "-d", `refs/heads/${branch}`);
  git("fetch", "-q", "--prune", "origin");
  expect(git("branch", "-r")).not.toContain(branch);
};

beforeEach(async () => {
  logs = [];
  repo = await cardRepo();
  withIdentity(repo);
  repo.commit(repo.main, "plan");
  remote = bareRemote(join(repo.root, "remote.git"));
  git("remote", "add", "origin", remote);
  git("branch", "--no-track", FEATURE);
  git("branch", "--no-track", STORY);
});
afterEach(() => repo.dispose());

describe("a story's branch", () => {
  it("follows its own on GitHub once sent, when it followed none", async () => {
    expect(await sendStory()).toBeNull();
    expect(onRemote()).toContain(STORY);
    expect([all(STORY, "remote"), all(STORY, "merge")]).toEqual(["origin", `refs/heads/${STORY}`]);
  });

  it("keeps the upstream it has", async () => {
    git("config", setting(STORY, "remote"), "fork");
    git("config", setting(STORY, "merge"), "refs/heads/mine");
    expect(await sendStory()).toBeNull();
    expect(onRemote()).toContain(STORY);
    expect([all(STORY, "remote"), all(STORY, "merge")]).toEqual(["fork", "refs/heads/mine"]);
  });
});

describe("the note that a story's branch was on GitHub (BUG-117)", () => {
  it.each([
    ["Featra sent", sendStory],
    [
      "someone else sent, once Featra sees it there",
      async () => {
        git("push", "-q", remote, STORY);
        return sendAgain();
      },
    ],
  ])("keeps a deleted one %s from being sent again, whatever it follows", async (_, sent) => {
    git("config", setting(STORY, "remote"), "fork");
    git("config", setting(STORY, "merge"), "refs/heads/mine");
    expect(await sent()).toBeNull();
    deletedAndForgotten(STORY);
    expect(all(STORY, "featraSent")).toBe(`acme/app:refs/heads/${STORY}`);
    expect(await sendAgain()).toBe(PR_NOTES.gone(STORY));
    expect(onRemote()).not.toContain(STORY);
  });
});

describe("a branch Featra has no note of", () => {
  const deleted = () => repo.git(remote, "update-ref", "-d", `refs/heads/${STORY}`);

  it("isn't sent again when git read it there and hasn't looked since", async () => {
    git("push", "-q", "origin", STORY);
    deleted();
    expect([all(STORY, "featraSent"), all(STORY, "merge")]).toEqual(["", ""]);
    expect(await sendAgain()).toBe(PR_NOTES.gone(STORY));
    expect(onRemote()).toEqual([]);
  });

  it("isn't sent again when it follows its own there, though git forgot it", async () => {
    git("push", "-q", "-u", "origin", STORY);
    deletedAndForgotten(STORY);
    expect(all(STORY, "featraSent")).toBe("");
    expect(await sendAgain()).toBe(PR_NOTES.gone(STORY));
    expect(onRemote()).toEqual([]);
  });

  it.each([
    ["the feature's branch", "origin", `refs/heads/${FEATURE}`],
    ["a branch of its name elsewhere", "fork", `refs/heads/${STORY}`],
  ])("is sent when it follows %s: that says nothing of it", async (_, follows, merge) => {
    git("config", setting(STORY, "remote"), follows);
    git("config", setting(STORY, "merge"), merge);
    expect(await sendAgain()).toBeNull();
    expect(onRemote()).toEqual([STORY]);
  });
});

describe("a project whose origin points at another repository since", () => {
  it("has its story's branch sent there: it was never on that one", async () => {
    expect(await sendStory()).toBeNull();
    const other = bareRemote(join(repo.root, "other.git"));
    git("remote", "set-url", "origin", other);
    // What git knew of the old one is still here: its copy, and what the branch follows.
    expect(git("branch", "-r")).toContain(`origin/${STORY}`);
    expect([all(STORY, "remote"), all(STORY, "merge")]).toEqual(["origin", `refs/heads/${STORY}`]);
    const there = { name: "origin", repo: "Acme/Other" };
    expect(await pushStory(repo.main, there, null, STORY, {}, { keepGone: [STORY] })).toBeNull();
    expect(repo.git(other, "branch", "--format=%(refname:short)").trim()).toBe(STORY);
    expect(all(STORY, "featraSent")).toBe(`acme/other:refs/heads/${STORY}`);
  });
});

describe("the note that a feature's branch was on GitHub", () => {
  const SENT = `acme/app:refs/heads/${FEATURE}`;

  it("keeps a deleted branch from being sent again", async () => {
    expect(await send(FEATURE, "featra")).toBeNull();
    deletedAndForgotten(FEATURE);
    expect(await send(FEATURE, "featra")).toBe(PR_NOTES.gone(FEATURE));
    expect(onRemote()).toEqual([]);
  });

  it("doesn't count for another repository", async () => {
    git("config", setting(FEATURE, "featraSent"), `acme/other:refs/heads/${FEATURE}`);
    expect(await send(FEATURE, "featra")).toBeNull();
    expect(onRemote()).toEqual([FEATURE]);
    expect(all(FEATURE, "featraSent")).toBe(SENT);
  });

  it("doesn't count for the name a branch was given since", async () => {
    await send(FEATURE, "featra");
    deletedAndForgotten(FEATURE);
    git("branch", "-m", FEATURE, "feature/1-renamed");
    // Git took the note along.
    expect(all("feature/1-renamed", "featraSent")).toBe(SENT);
    expect(await send("feature/1-renamed", "featra")).toBeNull();
    expect(onRemote()).toEqual(["feature/1-renamed"]);
  });

  it("is written over notes that are there twice", async () => {
    for (const other of ["acme/old", "acme/older"])
      git("config", "--add", setting(FEATURE, "featraSent"), `${other}:refs/heads/${FEATURE}`);
    expect(await send(FEATURE, "featra")).toBeNull();
    expect(all(FEATURE, "featraSent")).toBe(SENT);
    expect(logs).toEqual([]);
  });

  it.each([
    ["the feature's own PR", () => send(FEATURE, "featra")],
    ["a story's PR", () => pushStory(repo.main, REMOTE, FEATURE, STORY, {}, { keepGone: [FEATURE] })],
  ])("is written for a branch the user sent, once Featra sees it there for %s", async (_, look) => {
    // By its address: git keeps no tracking ref and no upstream.
    git("push", "-q", remote, FEATURE);
    expect(await look()).toBeNull();
    deletedAndForgotten(FEATURE);
    expect(await send(FEATURE, "featra")).toBe(PR_NOTES.gone(FEATURE));
    expect(onRemote()).not.toContain(FEATURE);
  });

  it("is logged when git can't write it, and written the next time Featra sees the branch", async () => {
    const lock = join(repo.main, ".git", "config.lock");
    writeFileSync(lock, "");
    expect(await send(FEATURE, "featra")).toBeNull();
    expect(onRemote()).toEqual([FEATURE]);
    expect(logs).toEqual([expect.stringMatching(`^Couldn't note that ${FEATURE} is on GitHub: .*config`)]);
    expect(all(FEATURE, "featraSent")).toBe("");
    rmSync(lock);
    expect(await send(FEATURE, "featra")).toBeNull();
    expect(all(FEATURE, "featraSent")).toBe(SENT);
    expect(logs).toHaveLength(1);
  });
});
