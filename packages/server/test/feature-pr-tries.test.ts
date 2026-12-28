/**
 * A finished feature's PR that couldn't be opened (BUG-109): only a branch that is back on GitHub has Featra try again
 * by itself, and why it couldn't is shown at once. Real git, PRs, scanner and card lane; only `gh` and the clock are
 * stood in for.
 */
import { watch, type WatchListener, type WatchOptions } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { WatchFolder } from "../src/work-watch.ts";
import { card } from "./card-repo.ts";
import { FEATURE_BRANCH, featureWorld } from "./feature-end-world.ts";
import { MINUTE } from "./manual-clock.ts";

const NO = "gh: Resource not accessible by integration (HTTP 403)";

describe("a finished feature's PR that couldn't be opened", () => {
  let deaf = false;
  // The system's own watcher, until a test has it report nothing, as one that is late does.
  const watchFolder = ((path: string, options: WatchOptions, heard: WatchListener<string>) =>
    watch(path, options, (type, name) => {
      if (!deaf) heard(type, name as string | null);
    })) as WatchFolder;
  const w = featureWorld({ watchFolder });
  beforeEach(() => {
    deaf = false;
  });
  const note = () => w.features.prState(w.repo.main, "FEAT-1")?.note ?? null;
  const tries = async () => (await w.callsOf("api repos/{owner}/{repo}/pulls")).length;
  const start = (yaml = "openFeaturePrs: true\n") =>
    w.start({ yaml, gh: { prs: [], next: 1 }, checks: "ci", story2: "In Progress" });
  const finish = async () => {
    await w.repo.commitOn(
      FEATURE_BRANCH,
      (tree) => w.repo.write(tree, card("STORY-2", "story", "FEAT-1", "Done")),
      "STORY-2 finished",
    );
    await w.poll();
  };

  it("isn't tried again by itself when GitHub refused it, also once GitHub would take it", async () => {
    await start();
    await w.gh.change((s) => {
      s.createFails = NO;
    });
    await finish();
    const why = note();
    expect(why).toMatch(/^Couldn't open the PR/);
    expect(await tries()).toBe(1);
    await w.gh.change((s) => {
      delete s.createFails;
    });
    await w.poll();
    await w.poll();
    expect(await tries()).toBe(1);
    expect(note()).toBe(why);

    await w.features.createPr(w.repo.main, "FEAT-1");
    // The reads it started end before the folder goes.
    await w.settle();
    expect(await tries()).toBe(2);
    expect(note()).toBeNull();
  });

  it("shows why to those who watch the project while GitHub can't be reached, though nothing else changed", async () => {
    await start("openFeaturePrs: false\n");
    await finish();
    expect(await tries()).toBe(0);
    let shown: string | null = null;
    const { stop } = await w.watches.observe(w.repo.main, note, (next) => {
      shown = next;
    });
    // Only the feature's own read shows it: git fetches nothing, no watcher reports, and nothing here asks for a scan.
    deaf = true;
    await rename(w.remote, `${w.remote}.away`);
    const config = join(w.repo.main, ".featra", "config.yaml");
    await writeFile(config, (await readFile(config, "utf8")).replace("openFeaturePrs: false", "openFeaturePrs: true"));
    w.clock.advance(3 * MINUTE);
    await w.features.idle();
    stop();
    expect(note()).toMatch(/^Couldn't send/);
    expect(shown).toBe(note());
  });
});
