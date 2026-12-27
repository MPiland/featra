/**
 * BUG-97: a project that hasn't chosen where its checks run, while GitHub doesn't say whether its repo is public. Its
 * stories' checks wait rather than run on this computer, the card says so, and each starts once when GitHub answers or
 * the user chooses a place. The real settings, detection and checks; only `gh` and the clock are stand-ins.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CHECKS_COPY, evidenceState } from "@featra/work-format";
import { CHECK_NOTES } from "../src/story-checks.ts";
import { fakeGh, type FakeGh } from "./fake-gh.ts";
import { gate } from "./gate.ts";
import { manualClock } from "./manual-clock.ts";
import { detectingWith, newDetection } from "./sign-in-trouble.ts";
import { checksWorld } from "./story-checks-world.ts";
import { until } from "./until.ts";

const w = checksWorld();
let gh: FakeGh;
let clock: ReturnType<typeof manualClock>;

beforeEach(async () => {
  gh = await fakeGh();
  clock = manualClock();
});
afterEach(() => gh.dispose());

/** The project, its place not chosen, with a GitHub remote and workflows unless `remote` is false. */
async function start({ remote = true } = {}) {
  if (remote) w.repo.git(w.repo.main, "remote", "add", "origin", "https://github.com/acme/app.git");
  await mkdir(join(w.repo.main, ".github", "workflows"), { recursive: true });
  await writeFile(join(w.repo.main, ".github", "workflows", "ci.yml"), "on: push\n");
  const detection = newDetection();
  await w.start({
    where: null,
    timers: clock.timers,
    settings: (deps) => detectingWith(detection, gh.command, { ...deps, now: clock.now }),
  });
}
/** GitHub says the repo is `visibility`, and the next try comes. */
async function answer(visibility: "PUBLIC" | "PRIVATE") {
  await gh.change((s) => {
    s.visibility = visibility;
  });
  await until(() => clock.timersSet() > 0);
  clock.advance(15_000);
  await w.checks.idle();
}
const runs = async () => (await w.lines("runs.log")).length;

describe("checks while it isn't known where they run (BUG-97)", () => {
  it("wait, and the card says so", async () => {
    await start();
    await w.toReview();
    expect(await runs()).toBe(0);
    expect(w.state()).toMatchObject({ running: false, idle: CHECKS_COPY.whereUnknown, last: null });
  });

  it("run here once GitHub says the repo isn't public", async () => {
    await start();
    await w.toReview();
    await answer("PRIVATE");
    expect(await runs()).toBe(1);
    expect(evidenceState(await w.read()).verified).toBe(true);
  });

  it("don't run here once GitHub says the repo is public", async () => {
    await start();
    await w.toReview();
    await answer("PUBLIC");
    expect(await runs()).toBe(0);
    expect(w.state()?.idle ?? null).not.toBe(CHECKS_COPY.whereUnknown);
    expect(await w.checks.rerun(w.repo.main, "STORY-1").catch((err: Error) => err.message)).toBe(CHECK_NOTES.ci);
  });

  it("start once when the user runs them by hand just as GitHub answers", async () => {
    await start();
    await w.toReview();
    await until(() => clock.timersSet() > 0);
    await gh.change((s) => {
      s.visibility = "PRIVATE";
    });
    // The answer they had is no longer kept, and the next try hasn't come.
    clock.advance(6_000);
    await w.checks.rerun(w.repo.main, "STORY-1");
    clock.advance(60_000);
    await w.checks.idle();
    expect(await runs()).toBe(1);
  });

  it("start once, at the newest commit, when commits arrive meanwhile", async () => {
    await start();
    await w.toReview();
    for (const text of ["one", "two"]) {
      await writeFile(w.inTree("new.txt"), text);
      w.repo.commit(w.tree, text);
      await w.watches.scan(w.repo.main);
      await w.checks.idle();
    }
    await answer("PRIVATE");
    expect(await runs()).toBe(1);
  });

  it("start once the user chooses this computer, though GitHub still doesn't answer", async () => {
    await start();
    await w.toReview();
    await w.settings.set(w.repo.main, { where: "local" });
    await until(async () => evidenceState(await w.read()).verified);
    await w.checks.idle();
    expect(await runs()).toBe(1);
    expect(clock.timersSet()).toBe(0);
  });

  it("don't start for a story that left review meanwhile", async () => {
    await start();
    await w.toReview();
    await w.toReview("In Progress");
    await answer("PRIVATE");
    expect(await runs()).toBe(0);
  });

  it("don't start in a project removed while GitHub was asked", async () => {
    await start();
    const asked = gate();
    const answered = gate();
    const { github } = w.settings;
    w.settings.github = async (dir) => {
      asked.open();
      await answered.passed;
      return github(dir);
    };
    const reviewed = w.toReview();
    await asked.passed;
    w.allowed.set([]);
    answered.open();
    await reviewed;
    expect(clock.timersSet()).toBe(0);
    expect(await runs()).toBe(0);
  });

  it("don't start, and GitHub is asked no more, in a project removed while they wait", async () => {
    await start();
    await w.toReview();
    await until(() => clock.timersSet() > 0);
    w.allowed.set([]);
    expect(clock.timersSet()).toBe(0);
    expect(await runs()).toBe(0);
  });

  it("run at once in a project with no GitHub remote", async () => {
    await start({ remote: false });
    await w.toReview();
    expect(await runs()).toBe(1);
    expect(clock.timersSet()).toBe(0);
  });
});
