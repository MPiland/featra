/**
 * BUG-97: what a card says when its checks couldn't run at all because of a file, or git. The user reads what is in the
 * way and what to do; the system's own words go to the log. The real check requests, bug checks, git, services and
 * cards; only the disk is stood in for: it refuses the file beside a check's temporary checkout, as a full or guarded
 * temp folder does.
 */
import type * as FsPromises from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseConfig } from "@featra/work-format";
import { createCheckRequests } from "../src/check-requests.ts";
import { createFeatureChecks } from "../src/feature-checks.ts";
import { createMergeGit } from "../src/merge-git.ts";
import { PLAIN } from "../src/plain-error.ts";
import { ownerFileOf } from "../src/temp-checkout.ts";
import { bugBranch } from "./bug-branch.ts";
import { checkCounter } from "./bug-check-command.ts";
import { storyWorld, type StoryWorld } from "./story-fixture.ts";

const disk = vi.hoisted(() => ({ refused: "" }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>();
  return {
    ...real,
    writeFile: async (...args: Parameters<typeof real.writeFile>) => {
      const file = typeof args[0] === "string" ? args[0] : "";
      if (!/featra-bug-checks-[^\\/]+\.owner$/.test(file)) return real.writeFile(...args);
      disk.refused = file;
      const message = `EACCES: permission denied, open '${file}'`;
      throw Object.assign(new Error(message), { code: "EACCES", syscall: "open", path: file });
    },
  };
});

const CONFIG = parseConfig("checkCommand: node check.cjs\n");
const HELD = "C:\\work\\app\\card.md";
const RAW = `EACCES: permission denied, open '${HELD}'`;
const refused = () => Object.assign(new Error(RAW), { code: "EACCES", syscall: "open", path: HELD });
const NOTE = `Checks couldn't run: ${PLAIN.denied(HELD)}`;

let w: StoryWorld | null = null;
afterEach(async () => {
  await w?.close();
  w = null;
});

describe("checks that couldn't run because of a file in the way", () => {
  it("say so on a bug whose temporary checkout couldn't be made", async () => {
    const world = await storyWorld({ config: "checksWhere: local\ncheckCommand: node check.cjs\n" });
    w = world;
    const b = bugBranch(world);
    const counter = checkCounter(world);
    await world.window.ask("checks.set", { dir: world.dir, patch: { confirm: ["command"] } });
    const bug = await b.fileBug("Lost focus");
    await b.commit("Fix focus", { "check.cjs": counter.check(), "fixed.txt": "fixed\n" }, [
      { id: bug, status: "Acceptance" },
    ]);
    const pane = await b.paneOf(bug);
    await b.read();
    await world.until(() => typeof pane().checks?.note === "string");
    expect(disk.refused).toBe(ownerFileOf(disk.refused.replace(/\.owner$/, "")));
    expect(pane().checks).toMatchObject({
      running: false,
      note: `Checks couldn't run: ${PLAIN.denied(disk.refused)}`,
    });
    expect(world.logged).toContainEqual(expect.stringMatching(new RegExp(`^Bug checks for ${bug} failed: EACCES: `)));
    expect(await counter.runs()).toBe(0);
  });

  it("say so on a card whose run threw, and log the system's own words", async () => {
    const logs: string[] = [];
    const log = (message: string) => void logs.push(message);
    const requests = createCheckRequests(async () => null, log, "Checks");
    requests.runs(() => Promise.reject(refused()));
    await requests.request("project", "STORY-1");
    expect(requests.states.get("project\0STORY-1")).toMatchObject({ running: false, note: NOTE });
    expect(logs).toEqual([`Checks for STORY-1 failed: ${RAW}`]);
  });

  it("say so on a feature whose run threw, and log the system's own words", async () => {
    const logs: string[] = [];
    const checks = createFeatureChecks({
      git: createMergeGit(),
      settings: { confirmed: () => Promise.reject(refused()) },
      now: () => new Date(),
      log: (message) => void logs.push(message),
      changed: () => {},
    });
    await checks.request("project", "FEAT-1", "project", "abc", CONFIG);
    expect(checks.checksFor("project", "FEAT-1")).toMatchObject({ running: false, note: NOTE });
    expect(logs).toEqual([`Checks for FEAT-1 failed: ${RAW}`]);
  });
});
