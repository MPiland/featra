/**
 * BUG-97: what a story's card says when its PR is open on GitHub and the card's own file can't be written. The user
 * reads which file is in the way and what to do; the system's words go to the log, and no path gets on the card. The
 * real PR opening; only `gh`, the remote, the clock and the disk's rename (refused as Windows does) are stood in for.
 */
import type * as FsPromises from "node:fs/promises";
import { afterEach, expect, it, vi } from "vitest";
import { PLAIN } from "../src/plain-error.ts";
import { prWorld, storyCard } from "./story-prs-world.ts";

const disk = vi.hoisted(() => ({ held: false }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>();
  return {
    ...real,
    rename: async (...args: Parameters<typeof real.rename>) => {
      const [path, dest] = args.map(String);
      if (!disk.held || !dest?.endsWith("STORY-1-card.md")) return real.rename(...args);
      const message = `EBUSY: resource busy or locked, rename '${path}' -> '${dest}'`;
      throw Object.assign(new Error(message), { code: "EBUSY", syscall: "rename", path, dest });
    },
  };
});
afterEach(() => void (disk.held = false));

const w = prWorld();
const PR = "https://github.com/acme/app/pull/1";
const OPEN = "The PR is open on GitHub, but it couldn't be put on the story's card.";
const said = () => `${OPEN} ${PLAIN.held(w.repo.file(w.tree, "STORY-1"))}`;
const note = () => w.prs.prState(w.repo.main, "STORY-1")?.note;

it("says that the PR is open and which file is in the way, and puts the PR on the card once it can", async () => {
  await w.start();
  await w.repo.write(w.tree, storyCard("In Review"));
  disk.held = true;
  await w.settle();
  await w.settle();
  expect(note()).toBe(said());
  expect(w.logs).toContainEqual(expect.stringMatching(/^STORY-1: The PR is open on GitHub.*: EBUSY: /));
  expect((await w.read()).pr).toBeNull();

  disk.held = false;
  w.clock.advance(120_000);
  await w.settle();
  await w.settle();
  expect((await w.read()).pr).toBe(PR);
  expect(note() ?? null).toBeNull();
  expect(await w.callsOf("api")).toHaveLength(1);
  expect(await w.repo.read(w.tree, "STORY-1")).not.toContain("can't be opened");
});

it("tells the user who clicked Create PR the same", async () => {
  await w.start({ yaml: "openStoryPrs: false\n" });
  await w.move("In Review");
  disk.held = true;
  await expect(w.prs.createPr(w.repo.main, "STORY-1")).rejects.toThrow(said());
});
