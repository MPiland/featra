/**
 * A working tree's folder that goes away and comes back, for the watch's own file watchers (BUG-116). No scan runs but
 * those a test asks for, so what is heard is heard by a watcher. Real folders and file events, as Linux gives them.
 * So too for a file or a `.featra` that is replaced (BUG-119), and for a watch that ends as it starts its watchers.
 */
import { EventEmitter } from "node:events";
import type { FSWatcher } from "node:fs";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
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

const common = () => join(at("main"), ".git");
/** Everything watched after a scan that found the working trees. */
const targets = () =>
  targetsOf(at("main"), {
    collected: { paths: { top: at("main"), common: common() }, roots: trees },
  } as unknown as Scan);

/** The watch, and `look`: what its scans do with the watchers, until one starts none. */
function watching(watchFolder: WatchFolder = linuxWatch) {
  const { rewatch } = watchTargets(watchFolder, () => void heard++, "folders");
  return async () => {
    while (await rewatch(set, targets()));
    return set.watchers.size;
  };
}

/** Replaces `file` as git and many programs save one: a new file, renamed over it. */
async function replace(file: string) {
  await writeFile(`${file}.lock`, String(heard));
  await rename(`${file}.lock`, file);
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
    // Its own three watchers ended; its parent's took their place.
    expect(await look()).toBe(all - 2);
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
    expect(await look()).toBe(all - 4);
    for (const [i, tree] of ["one", "two"].entries()) {
      await hears(() => move(at(`away-${tree}`), at(tree)));
      expect(await look()).toBe(all - 2 + 2 * i);
      await hears(() => edit(tree));
    }
  });

  it("leaves nothing watching for it once git no longer lists it", async () => {
    const look = watching();
    const all = await look();
    await hears(() => move(at("one"), at("away")));
    expect(await look()).toBe(all - 2);
    trees.delete("one");
    expect(await look()).toBe(all - 3);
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
    expect(old).toHaveLength(3);
    // All Linux tells by the time the other folder is there.
    old.find((w) => w.path === at("one"))?.hear("rename", basename(at("one")));
    expect(old.map((w) => w.closed)).toEqual([true, true, true]);
    expect(await look()).toBe(all);
  });
});

describe("a file that is replaced, not rewritten (BUG-119)", () => {
  it("is heard each time, and so is an edit of a card after it", async () => {
    const look = watching();
    const card = join(at("one"), ".featra", "cards", "STORY-1.md");
    await edit("one");
    const all = await look();
    for (let i = 0; i < 3; i++) await hears(() => replace(card));
    await hears(() => edit("one"));
    await hears(() => edit("one"));
    expect(await look()).toBe(all);
  });

  it("is heard after each commit on a branch, also one in a folder made later", async () => {
    const look = watching();
    const heads = join(common(), "refs", "heads");
    const all = await look();
    for (let i = 0; i < 3; i++) await hears(() => replace(join(heads, "main")));
    await hears(() => mkdir(join(heads, "feature")));
    expect(await look()).toBe(all + 1);
    set.gitChanged = false;
    for (let i = 0; i < 3; i++) await hears(() => replace(join(heads, "feature", "1")));
    expect(set.gitChanged).toBe(true);
  });

  it("is heard at any depth: a branch named in several parts, and a folder in a folder of `.featra`", async () => {
    const watched: string[] = [];
    const look = watching(((path: string, options: object, hear: () => void) => {
      watched.push(path);
      return linuxWatch(path, options, hear);
    }) as unknown as WatchFolder);
    const deep = [
      { folder: join(common(), "refs", "heads", "a", "b", "c"), file: "d" },
      { folder: join(at("one"), ".featra", "a", "b", "c"), file: "note.md" },
    ];
    for (const { folder } of deep) await mkdir(folder, { recursive: true });
    const all = await look();
    // By name too: Windows also tells a folder of a change to one directly in it.
    expect(watched).toEqual(expect.arrayContaining(deep.map((d) => d.folder)));
    for (const { folder, file } of deep) for (let i = 0; i < 3; i++) await hears(() => replace(join(folder, file)));
    expect(await look()).toBe(all);
  });

  it("is heard after `.featra` itself was replaced at once", async () => {
    const look = watching();
    const all = await look();
    const featra = join(at("one"), ".featra");
    await hears(async () => {
      await rm(featra, { recursive: true, maxRetries: 20, retryDelay: 100 });
      await mkdir(join(featra, "cards"), { recursive: true });
    });
    expect(await look()).toBe(all);
    await hears(() => edit("one"));
    await hears(() => edit("one"));
  });

  it("takes no more watchers for more cards", async () => {
    const look = watching();
    const all = await look();
    await Promise.all(
      Array.from({ length: 50 }, (_, i) => writeFile(join(at("one"), ".featra", "cards", `BUG-${i}.md`), "")),
    );
    expect(await look()).toBe(all);
  });
});

describe("a watch that ends while its watchers are being started", () => {
  it.each(["rewatch", "watchGit"] as const)("starts none after it (%s)", async (how) => {
    const watch = watchTargets(linuxWatch, () => void heard++, "folders");
    const starting = how === "rewatch" ? watch.rewatch(set, targets()) : watch.watchGit(set, common(), true);
    set.closed = true;
    await starting;
    expect(set.watchers.size).toBe(0);
    expect(heard).toBe(0);
  });
});
