/**
 * BUG-153: Featra closes while a merged story, or a feature, settles. What git does on this computer by then is waited for, so it is
 * never cut off with git's lock left behind, and what hasn't begun waits for the next start. GitHub is waited for, and
 * asked, no more. The real services and git; only GitHub (`gh`) and the clock are stood in for.
 */
import { existsSync, readFileSync } from "node:fs";
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, isMerged, parseCard, toIso, withCheckEvidence } from "@featra/work-format";
import { createAllowedProjects } from "../src/allowed-projects.ts";
import type { Connection } from "../src/api.ts";
import { runGit } from "../src/git-run.ts";
import { createServices } from "../src/services.ts";
import { PASS } from "./accepted-world.ts";
import { bareRemote } from "./bare-remote.ts";
import { card, cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import { FAKE_GH_TIMEOUT_MS, fakeGh, type FakeGh } from "./fake-gh.ts";
import { manualClock } from "./manual-clock.ts";
import { FEATURE_BRANCH, STORY_BRANCH, storyCard } from "./story-prs-world.ts";
import { until } from "./until.ts";

const PR = "https://github.com/acme/app/pull/1";
const connection: Connection = { push: () => {}, keep: () => {}, unwatch: () => false };

let repo: CardRepo;
/** The story's folder, and its feature's. */
let tree: string;
let feature: string;
let remote: string;
let gh: FakeGh;
let clock: ReturnType<typeof manualClock>;
let services: ReturnType<typeof createServices>;
let logs: string[];
/** Written by a git that waits, which goes on once `go` is there. */
let waiting: string;
let go: string;

const sh = (path: string) => `'${path.replaceAll("\\", "/")}'`;
/** What such a git runs; it ends with its test, too. */
const waits = () => `: > ${sh(waiting)}; until [ -e ${sh(go)} ] || [ ! -e ${sh(waiting)} ]; do sleep 0.02; done`;
const tip = (dir: string, ref: string) => repo.git(dir, "rev-parse", ref).trim();
const merged = () => isMerged(parseCard(repo.show(repo.main, FEATURE_BRANCH, "STORY-1")));
const hasBranch = (dir: string) => repo.git(dir, "branch", "--list", STORY_BRANCH).trim() !== "";
const locked = (dir = feature) => existsSync(join(tip(dir, "--absolute-git-dir"), "index.lock"));

function start() {
  logs = [];
  const allowed = createAllowedProjects();
  allowed.set([repo.main]);
  services = createServices({
    allowed,
    log: (line) => void logs.push(line),
    now: clock.now,
    dataDir: join(repo.root, "data"),
    ghCommand: gh.command,
    ghTimeoutMs: FAKE_GH_TIMEOUT_MS,
    prTimers: clock.timers,
  });
}
/** The user's click, again while it is refused, as the PR or the checks may not have been read yet. */
async function click(method: "story.merge" | "feature.approve", id: string) {
  let begun = false;
  while (!begun)
    begun = await services.api(method, { dir: repo.main, id }, 1, connection).then(
      () => true,
      () => existsSync(waiting) || !existsSync(method === "story.merge" ? tree : repo.main),
    );
}

/** The clock goes on until `done`. */
const goesOn = (done: () => boolean) =>
  until(() => {
    clock.advance(120_000);
    return done();
  });

/** Git waits as it brings `folder`, the feature's by default, up to date with `file`, its index locked. */
async function holdFolder(folder = feature, file = "work.txt") {
  const smudge = `if [ "$(basename "$(pwd)")" = ${basename(folder)} ]; then ${waits()}; fi; cat`;
  repo.git(repo.main, "config", "filter.hold.smudge", smudge);
  await appendFile(join(repo.main, ".git", "info", "attributes"), `${file} filter=hold\n`);
}

/**
 * Git waits as it fetches the feature's branch once GitHub merged into it, or, `again`, the time after: the last fetch
 * before the settling writes anything, as one that Featra didn't merge has the merged commit's checks looked up first.
 */
async function holdFetch(again: boolean) {
  const script = join(repo.root, "upload-pack.sh");
  const at = (dir: string, ref: string) => `$(git --git-dir=${sh(dir)} rev-parse ${ref})`;
  const lines = [
    `there="${at(remote, FEATURE_BRANCH)}"`,
    `had="${at(join(repo.main, ".git"), `origin/${FEATURE_BRANCH}`)}"`,
    `if [ "$there" != ${tip(feature, "HEAD")} ] && [ "$there" ${again ? "=" : "!="} "$had" ]; then`,
    `  ${waits()}`,
    "fi",
    'exec git upload-pack "$@"',
  ];
  await writeFile(script, `${lines.join("\n")}\n`);
  repo.git(repo.main, "config", "remote.origin.uploadpack", `sh ${sh(script)}`);
}

/** GitHub merged the story's PR without Featra. */
async function mergeOnGithub() {
  const [into, head] = [tip(remote, FEATURE_BRANCH), tip(remote, STORY_BRANCH)];
  const files = tip(remote, `${STORY_BRANCH}^{tree}`);
  const commit = repo.git(feature, "commit-tree", files, "-p", into, "-p", head, "-m", "Merge pull request #1").trim();
  repo.git(feature, "push", "-q", "origin", `${commit}:refs/heads/${FEATURE_BRANCH}`);
  await gh.change((s) => {
    for (const pr of s.prs) Object.assign(pr, { state: "MERGED", mergeSha: commit, headSha: head });
  });
}

beforeEach(async () => {
  repo = await cardRepo();
  withIdentity(repo);
  waiting = join(repo.root, "waiting");
  go = join(repo.root, "go");
  await repo.write(repo.main, card("FEAT-1", "feature", null, "active"));
  await repo.write(repo.main, storyCard("Ready"));
  repo.commit(repo.main, "plan");
  feature = repo.worktree(FEATURE_BRANCH, "feature", "main");
  await writeFile(join(feature, "feature.txt"), "one\n");
  repo.commit(feature, "feature work");
  tree = repo.worktree(STORY_BRANCH, "story-1", FEATURE_BRANCH);
  await writeFile(join(tree, "work.txt"), "story\n");
  clock = manualClock(Date.parse("2026-12-31T10:00:00Z"));
});
afterEach(async () => {
  await writeFile(go, "");
  await services.close();
  await gh.dispose();
  await repo.dispose();
});

/** The story done and its checks passed, on GitHub too when `there`; it merges on its own with `autoMerge`. */
async function given({ there, autoMerge }: { there: boolean; autoMerge: boolean }) {
  const config = `version: 1\nchecksWhere: local\nautoMerge: ${autoMerge}\n`;
  await writeFile(join(repo.main, ".featra", "config.yaml"), config);
  const story = storyCard("In Review", there ? { pr: PR } : {});
  await repo.write(tree, story);
  repo.commit(tree, "work");
  const passed = { passed: true, acs: [{ ac: 1, passed: true }], head: tip(tree, "HEAD") };
  await repo.write(tree, withCheckEvidence(story, DEFAULT_CONFIG, passed, "system", toIso(clock.now())));
  await onRemote(there, STORY_BRANCH, FEATURE_BRANCH);
}
/** A remote, which when `there` has the branches, and the PR of `head` into `base`. */
async function onRemote(there: boolean, head: string, base: string) {
  remote = bareRemote(join(repo.root, "github.com", "acme", "app.git"));
  if (there) {
    repo.git(repo.main, "remote", "add", "origin", remote);
    repo.git(repo.main, "push", "-q", "origin", ...new Set(["main", base, head]));
  }
  const pr = { number: 1, url: PR, head, base, state: "OPEN" as const, checks: PASS };
  gh = await fakeGh({ remote, prs: there ? [pr] : [], next: 2 });
}

/** The feature finished, its one story Done, with its PR to main on GitHub when `there`. */
async function finished(there: boolean) {
  const config = `version: 1\nchecksWhere: ${there ? "ci" : "local\ncheckCommand: git --version"}\n`;
  await writeFile(join(repo.main, ".featra", "config.yaml"), config);
  repo.git(repo.main, "worktree", "remove", "--force", tree);
  repo.git(repo.main, "branch", "-D", STORY_BRANCH);
  await repo.write(feature, card("FEAT-1", "feature", null, "active", there ? { pr: PR } : {}));
  await repo.write(feature, storyCard("Done"));
  repo.commit(feature, "finished");
  await onRemote(there, FEATURE_BRANCH, "main");
}

/** Featra closes, and is still waiting when another git, started after that, is done; then the held one goes on. */
async function closedOnceDone() {
  const closing = services.close().then(() => "closed");
  const other = runGit("git", repo.main, ["rev-parse", "HEAD"]).then(() => "waits");
  expect(await Promise.race([closing, other])).toBe("waits");
  await writeFile(go, "");
  await closing;
}

type Way = [string, { autoMerge: boolean; act: () => unknown }];
const byItself: Way = ["Featra merged by itself", { autoMerge: true, act: () => {} }];
const byClick: Way = ["the user merged", { autoMerge: false, act: () => void click("story.merge", "STORY-1") }];
const onGithub: Way = ["was merged on GitHub", { autoMerge: false, act: mergeOnGithub }];

describe("closing Featra while a merged story settles (BUG-153)", () => {
  it.each([byItself, byClick, onGithub])("finishes what git does on this computer for one that %s", async (_, way) => {
    await given({ there: true, autoMerge: way.autoMerge });
    await holdFolder();
    start();
    await way.act();
    await goesOn(() => existsSync(waiting));
    expect(locked()).toBe(true);
    await closedOnceDone();
    expect(locked()).toBe(false);
    expect(merged()).toBe(true);
    expect(existsSync(tree)).toBe(false);
    expect(hasBranch(repo.main)).toBe(false);
    // GitHub hears nothing of it any more, not even that the story's branch there is to go.
    expect(logs).toContain(
      `STORY-1 settled as Featra closed. Its branch ${STORY_BRANCH} wasn't looked for on a remote.`,
    );
    expect(hasBranch(remote)).toBe(true);
  });

  it("says in the Inbox only that it didn't delete the remote branch, while git here lists one", async () => {
    await given({ there: true, autoMerge: false });
    await holdFolder();
    start();
    await mergeOnGithub();
    // As GitHub can do by itself once it merged.
    repo.git(remote, "update-ref", "-d", `refs/heads/${STORY_BRANCH}`);
    await goesOn(() => existsSync(waiting));
    await closedOnceDone();
    const file = join(repo.main, ".git", "featra", "outside-merges.json");
    const notes = async () =>
      (JSON.parse(await readFile(file, "utf8")) as { notes: string[] }[]).map((item) => item.notes);
    const note = `Featra closed before it could delete the remote branch ${STORY_BRANCH}.`;
    expect(await notes()).toEqual([[note]]);
    start();
    // The Inbox has an item from before only once it was looked at again.
    let inbox: unknown;
    const pushed: Connection = { ...connection, push: (_event, _watch, data) => void (inbox = data) };
    inbox = await services.api("inbox.watch", { waitMs: 0 }, 1, pushed);
    await until(() => JSON.stringify(inbox).includes('"outside"'));
    expect(inbox).toMatchObject({ outside: [{ story: "STORY-1", notes: [note] }] });
    await services.close();
    expect(await notes()).toEqual([[note]]);
    repo.git(repo.main, "fetch", "-q", "--prune", "origin");
    start();
    await goesOn(() => readFileSync(file, "utf8").trim() === "[]");
  });

  it.each([byItself, byClick, onGithub])("begins nothing for one that %s and waits for GitHub", async (_, way) => {
    await given({ there: true, autoMerge: way.autoMerge });
    await holdFetch(way === onGithub[1]);
    start();
    await way.act();
    await goesOn(() => existsSync(waiting));
    const before = tip(repo.main, FEATURE_BRANCH);
    const text = await repo.read(tree, "STORY-1");
    await services.close();
    expect(existsSync(go)).toBe(false);
    await writeFile(go, "");
    await until(() => merged() || logs.some((l) => l.startsWith("STORY-1 merged, but the project couldn't be read")));
    expect(tip(repo.main, FEATURE_BRANCH)).toBe(before);
    expect(await repo.read(tree, "STORY-1")).toBe(text);
    start();
    await goesOn(() => !existsSync(tree) && !hasBranch(repo.main));
    expect(merged()).toBe(true);
  });

  it.each([byItself, byClick])("finishes the merge on this computer of one that %s", async (_, way) => {
    await given({ there: false, autoMerge: way.autoMerge });
    await holdFolder();
    start();
    await way.act();
    await goesOn(() => existsSync(waiting));
    expect(locked()).toBe(true);
    await closedOnceDone();
    expect(locked()).toBe(false);
    expect(merged()).toBe(true);
    start();
    await goesOn(() => !existsSync(tree) && !hasBranch(repo.main));
  });
});

describe("closing Featra while a feature the user approved merges (BUG-153)", () => {
  it.each([
    ["on this computer", false],
    ["on GitHub", true],
  ])("finishes what git does on this computer for one merged %s", async (_, there) => {
    await finished(there);
    await holdFolder(repo.main, "feature.txt");
    start();
    if (!there) {
      await services.api("checks.set", { dir: repo.main, patch: { confirm: ["command"] } }, 1, connection);
      await services.api("feature.rerunChecks", { dir: repo.main, id: "FEAT-1" }, 1, connection);
    }
    void click("feature.approve", "FEAT-1");
    await goesOn(() => existsSync(waiting));
    expect(locked(repo.main)).toBe(true);
    await closedOnceDone();
    expect(locked(repo.main)).toBe(false);
    expect(parseCard(repo.show(repo.main, "main", "FEAT-1")).status).toBe("done");
    expect(existsSync(join(repo.main, "feature.txt"))).toBe(true);
  });
});
