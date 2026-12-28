/**
 * A working tree's folder that goes away and comes back, for the watch's own file watchers (BUG-116). No scan runs but
 * those a test asks for, so what is heard is heard by a watcher. Real folders and file events, as Linux gives them.
 */
import { EventEmitter } from "node:events";
import type { FSWatcher } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Scan } from "../src/work-scan.ts";
import { targetsOf, watchTargets, type WatchFolder, type WatchSet } from "../src/work-watch-targets.ts";
import { move } from "./missing-folder.ts";
import { until } from "./until.ts";
import { linuxRename, linuxWatch } from "./watch-spy.ts";

let root: string;
let set: WatchSet;
let trees: Map<string, string>;
let heard: number;

const at = (name: string) => join(root, name);
const edit = (tree: string) => writeFile(join(at(tree), ".featra", "cards", "STORY-1.md"), String(heard));

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "featra-return-"));
  for (const dir of ["main/.git/refs/heads", "main/.git/worktrees/one", "main/.featra/cards"])
    await mkdir(at(dir), { recursive: true });
  for (const tree of ["one", "two"]) await mkdir(join(at(tree), ".featra", "cards"), { recursive: true });
  set = { watchers: new Map(), gitChanged: false, closed: false };
  trees = new Map(["main", "one", "two"].map((name) => [name, at(name)]));
  heard = 0;
});

afterEach(async () => {
  set.closed = true;
  for (const w of set.watchers.values()) w.close();
  await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

/** The watch, and `look`: what its scans do with the watchers, until one starts none. */
function watching(watchFolder: WatchFolder = linuxWatch) {
  const { rewatch } = watchTargets(watchFolder, () => void heard++, false);
  return async () => {
    const paths = { top: at("main"), common: join(at("main"), ".git") };
    const scan = { collected: { paths, roots: trees } } as unknown as Scan;
    while (await rewatch(set, targetsOf(at("main"), scan)));
    return set.watchers.size;
  };
}

/** Does `what`, and waits until a watcher hears it. */
async function hears(what: () => Promise<unknown>) {
  const before = heard;
  await what();
  await until(() => heard > before);
}

describe("a working tree's folder that comes back", () => {
  it.each([
    ["deleted and put back", move],
    ["renamed away and back", linuxRename],
  ])("is heard when %s, and so is each edit after it", async (_how, go) => {
    const look = watching();
    const all = await look();
    await hears(() => go(at("one"), at("away")));
    // Its own two watchers ended; its parent's took their place.
    expect(await look()).toBe(all - 1);
    await hears(() => go(at("away"), at("one")));
    expect(await look()).toBe(all);
    await hears(() => edit("one"));
    await hears(() => edit("one"));
  });

  it("is heard for each of several that are missing", async () => {
    const look = watching();
    const all = await look();
    await hears(() => move(at("one"), at("away-one")));
    await hears(() => move(at("two"), at("away-two")));
    expect(await look()).toBe(all - 2);
    for (const [i, tree] of ["one", "two"].entries()) {
      await hears(() => move(at(`away-${tree}`), at(tree)));
      expect(await look()).toBe(all - 1 + i);
      await hears(() => edit(tree));
    }
  });

  it("leaves nothing watching for it once git no longer lists it", async () => {
    const look = watching();
    const all = await look();
    await hears(() => move(at("one"), at("away")));
    expect(await look()).toBe(all - 1);
    trees.delete("one");
    expect(await look()).toBe(all - 2);
  });

  it("is watched anew when it was swapped for another at once, its cards too", async () => {
    const made: { path: string; closed: boolean; hear: (type: string, name: string) => void }[] = [];
    const look = watching(((path: string, _options: object, hear: (type: string, name: string) => void) => {
      const own = { path, closed: false, hear };
      made.push(own);
      return Object.assign(new EventEmitter(), { close: () => void (own.closed = true) }) as unknown as FSWatcher;
    }) as unknown as WatchFolder);
    const all = await look();
    const old = made.filter((w) => w.path.startsWith(at("one")));
    expect(old).toHaveLength(2);
    // All Linux tells by the time the other folder is there.
    old.find((w) => w.path === at("one"))?.hear("rename", basename(at("one")));
    expect(old.map((w) => w.closed)).toEqual([true, true]);
    expect(await look()).toBe(all);
  });
});
