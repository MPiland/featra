/**
 * The GitHub CLI faked for the story PR tests (STORY-11): `fake-gh.cjs` behind a `gh` (or `gh.cmd`) in a temp folder,
 * with its GitHub in a JSON file the test reads and changes. Never the real `gh`, nor its login.
 */
import { chmod, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PathLike } from "node:fs";
import { fileURLToPath } from "node:url";
import { writeAtomic } from "../src/atomic-write.ts";
import { noHousekeeping } from "./bare-remote.ts";

export const FAKE_GH_SCRIPT = fileURLToPath(new URL("fake-gh.cjs", import.meta.url));

/**
 * Renames the state into place as `fake-gh.cjs` does: on Windows the rename is refused while a `gh` call has the file
 * open, and calls read it all the time, so it is tried again as often as the fake's own writes are.
 */
async function renameWhileRead(from: PathLike, to: PathLike) {
  for (let tries = 0; ; tries++) {
    try {
      return await rename(from, to);
    } catch (err) {
      const code = (err as { code?: string }).code ?? "";
      if (tries >= 200 || !["EPERM", "EACCES", "EBUSY"].includes(code)) throw err;
      await delay(10);
    }
  }
}

/**
 * The time limit the tests give `gh`: none (Node's `timeout: 0`). The product gives up on a `gh` after 15 s, as on a
 * hung network. On a busy PC a process start alone stalled for 15 to 77 s, so the product gave up on the fake mid-test
 * and took the "GitHub can't be read" path instead of the one the test was about (BUG-28). A hung fake still fails
 * the test, at the test's own time limit.
 */
export const FAKE_GH_TIMEOUT_MS = 0;

export interface FakePr {
  number: number;
  url: string;
  head: string;
  /** Its head commit, where no `remote` has its branch (STORY-100), or the one it was closed or merged at (BUG-97, BUG-113). */
  headSha?: string;
  /** The commit its merge, squash or rebase put last on its base (BUG-124). */
  mergeSha?: string;
  base?: string;
  title?: string;
  body?: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  isDraft?: boolean;
  /** It waits in the merge queue (BUG-113). */
  queued?: boolean;
  /** `statusCheckRollup` as `gh pr view` gives it. */
  checks?: unknown[];
  /** The checks of each head commit, in place of `checks`: a new push starts with none, as on GitHub. */
  checksAt?: Record<string, unknown[]>;
  /** The names of the checks the repo requires; none by default. */
  required?: string[];
  /** The owner of a fork the PR comes from; the repo's own owner by default. */
  headOwner?: string;
}

export interface FakeGhState {
  signedIn: boolean;
  prs: FakePr[];
  next: number;
  /** When set, merging a PR fails with this message, as a branch rule would make it (STORY-12). */
  mergeFails?: string;
  /**
   * When set, GitHub merges the PR but `gh` then fails with this message, as when the connection drops before GitHub's
   * answer arrives (STORY-70 review).
   */
  mergeLost?: string;
  /** When set, closing a PR fails with this message (STORY-58). */
  closeFails?: string;
  /** When set, listing PRs fails with this message, as when GitHub can't be reached (BUG-97). */
  listFails?: string;
  /** When set, opening a PR fails with this message. */
  createFails?: string;
  /** GitHub's answer to the PR that `createFails`, which `gh api` prints on standard output. */
  createAnswer?: unknown;
  /** The bare repository that stands in for GitHub's copy: a PR's head commit is its branch's tip there. */
  remote?: string;
  /** A file written while the PR opens, as a user editing the card meanwhile would. */
  whileCreating?: { file: string; text: string };
  /** What the user writes while `gh pr list` runs. */
  whileListing?: { file: string; text: string };
  /** How long `gh auth status` takes to answer, as when GitHub is slow to confirm the sign-in (BUG-92). */
  authDelayMs?: number;
  /** When set, `gh auth status` fails with this message, whatever `signedIn` says (BUG-92). */
  authFails?: string;
  /** Another account is stored beside the active one, and GitHub refuses it: without `--active` that fails (BUG-92). */
  staleAccount?: boolean;
  /** An older `gh`, which has no `--active` (BUG-92). */
  noActiveFlag?: boolean;
  /** How long `gh --version` takes to answer (BUG-92). */
  versionDelayMs?: number;
  /** When set, `gh --version` fails with this message (BUG-92). */
  versionFails?: string;
  /** What `gh repo view` says of the repo; unset, it can't say (BUG-92). */
  visibility?: "PUBLIC" | "PRIVATE";
  /** How long `gh pr view` takes to answer. */
  viewDelayMs?: number;
  /** When set, `gh pr view` fails with this message, as when GitHub can't be reached (STORY-60). */
  viewFails?: string;
  /** How long `gh pr checks` takes to answer (BUG-88). */
  checksDelayMs?: number;
  /** When set, `gh pr checks` fails with this message, as when GitHub can't be reached (BUG-88). */
  checksFail?: string;
  /** `branch` is pushed to on GitHub as `gh pr checks` runs, and is at commit `to` then (BUG-128). */
  atChecks?: { branch: string; to: string };
  /** The call of a command (`pr view`, `pr checks`), counted from 1, from which it can't reach GitHub (BUG-88). */
  failFrom?: Record<string, number>;
  /** The call of `gh pr view`, counted from 1, from which its answer has no head commit (BUG-88). */
  headlessFrom?: number;
  /** `gh pr view` answers without the PR's base branch (BUG-104). */
  baseless?: boolean;
  /**
   * What changes as `gh pr merge` runs, before GitHub merges: the PR's base, or `viewFails` from then on (BUG-104). When
   * `queued`, the PR only joins the merge queue: nothing merges yet, though `gh` succeeds (BUG-113).
   */
  atMerge?: { base?: string; viewFails?: string; queued?: boolean };
  /** GitHub has no merge queues, as an old GitHub Enterprise Server (BUG-113). */
  queueless?: boolean;
  /** How long `gh pr view` takes to start, before the call is recorded (BUG-21). */
  viewStartDelayMs?: number;
  /** How long each `gh api` call takes to answer, as on a loaded CI runner (PR #140). */
  apiDelayMs?: number;
  /** A call whose arguments have `call` in them is recorded, and answered once `file` is gone (BUG-137). */
  hold?: { call: string; file: string };
  /** Refuses a PR with no commits in it, as GitHub does (BUG-151); not by default, as many a test's story has none. */
  refusesEmpty?: true;
  /** The repo's workflow runs (STORY-57). */
  runs?: FakeRun[];
  /** When set, downloading an artifact fails with this message. */
  downloadFails?: string;
  /**
   * Each commit's check runs and commit statuses, as the REST API lists them (STORY-100). A commit named neither here
   * nor in `commitPulls` is one GitHub doesn't have (not pushed): it answers HTTP 422 for it, as GitHub does.
   */
  commitChecks?: Record<string, { runs: unknown[]; statuses: unknown[] }>;
  /** The numbers of the PRs (of `prs`) that include each commit (STORY-100). */
  commitPulls?: Record<string, number[]>;
}

/** A workflow run of one commit, with its artifacts: each a map of a file's path inside it to the file's text. */
export interface FakeRun {
  id: number;
  headSha: string;
  /** `completed` by default. */
  status?: "queued" | "in_progress" | "waiting" | "requested" | "pending" | "completed";
  artifacts?: Record<string, Record<string, string>>;
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A JUnit report as vitest writes one: each test is `[file, full name with " > ", "passed" | "failed" | "skipped"]`. */
export function junitXml(tests: readonly (readonly [string, string, "passed" | "failed" | "skipped"])[]): string {
  const cases = tests.map(([file, name, status]) => {
    const inner =
      status === "failed"
        ? `<failure message="expected true" type="AssertionError">at line 3</failure>`
        : status === "skipped"
          ? "<skipped/>"
          : "";
    return `    <testcase classname="${esc(file)}" name="${esc(name)}" time="0.01">${inner}</testcase>`;
  });
  return `<?xml version="1.0" encoding="UTF-8" ?>\n<testsuites name="vitest tests" tests="${tests.length}">\n  <testsuite name="tests">\n${cases.join("\n")}\n  </testsuite>\n</testsuites>\n`;
}

export interface GhCall {
  args: string[];
  input: string;
}

/** A check run as `statusCheckRollup` lists it. */
export const checkRun = (conclusion: string | null, name = "ci") => ({
  __typename: "CheckRun",
  name,
  status: conclusion === null ? "IN_PROGRESS" : "COMPLETED",
  conclusion: conclusion ?? "",
});

/** Writes the wrapper for this platform, which runs the script with `node` and the state file named. */
export async function writeGhWrapper(bin: string, script = FAKE_GH_SCRIPT) {
  const state = join(bin, "gh-state.json");
  if (process.platform === "win32") {
    const path = join(bin, "gh.cmd");
    await writeFile(path, `@echo off\r\nset "FAKE_GH_STATE=%~dp0gh-state.json"\r\nnode "${script}" %*\r\n`);
    return { command: path, state };
  }
  const path = join(bin, "gh");
  await writeFile(path, `#!/bin/sh\nFAKE_GH_STATE="$(dirname "$0")/gh-state.json" exec node "${script}" "$@"\n`);
  await chmod(path, 0o755);
  return { command: path, state };
}

export async function fakeGh(initial: Partial<FakeGhState> = {}) {
  // The remote stands in for GitHub, so it does no housekeeping in a pusher's time (bare-remote.ts).
  if (initial.remote) noHousekeeping(initial.remote);
  const bin = await mkdtemp(join(tmpdir(), "featra-gh-"));
  const { command, state } = await writeGhWrapper(bin);
  // Written whole, then renamed into place (BUG-65): a `gh` call reading it sees the old state or the new one.
  const save = (s: FakeGhState) => writeAtomic(state, JSON.stringify(s, null, 2), { rename: renameWhileRead });
  await save({ signedIn: true, prs: [], next: 1, ...initial });
  const load = async (): Promise<FakeGhState> => JSON.parse(await readFile(state, "utf8")) as FakeGhState;
  return {
    bin,
    /** The `gh` to give the server as `ghCommand`. */
    command,
    load,
    /** Changes the fake GitHub. */
    async change(edit: (s: FakeGhState) => void) {
      const s = await load();
      edit(s);
      await save(s);
    },
    /** Every call so far, in order. */
    async calls(): Promise<GhCall[]> {
      const text = await readFile(`${state}.calls`, "utf8").catch(() => "");
      return text
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as GhCall);
    },
    dispose: () => rm(bin, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }),
  };
}

export type FakeGh = Awaited<ReturnType<typeof fakeGh>>;
