/** What stops a story's merge is news once for each reason at each commit (BUG-98, BUG-100). The clock is faked. */
import { expect, it } from "vitest";
import { createMergeRetry } from "../src/merge-retry.ts";
import { FolderWait, GithubWait, type MergeWait } from "../src/merge-route.ts";
import { manualClock } from "./manual-clock.ts";

it("says a reason again at a later commit, also when the story was ready at both with nothing seen between", () => {
  const retry = createMergeRetry(manualClock(0).timers, () => {});
  const stopped = (why: string, at: string) => retry.stopped("C:/app", "STORY-1", new FolderWait(why), at);
  expect(stopped("A merge.", "one")).toBe(true);
  expect(stopped("A merge.", "one")).toBe(false);
  expect(stopped("A search.", "one")).toBe(true);
  expect(stopped("A merge.", "one")).toBe(false);
  expect(stopped("A merge.", "two")).toBe(true);
  expect(stopped("A merge.", "two")).toBe(false);
  retry.close();
});

it("knows that a story's last try waited for its folder only at the commit it was tried at", () => {
  const retry = createMergeRetry(manualClock(0).timers, () => {});
  const waited = (at: string) => retry.waitedForFolder("C:/app", "STORY-1", at);
  expect(waited("one")).toBe(false);
  retry.stopped("C:/app", "STORY-1", new FolderWait("Files are missing."), "one");
  expect([waited("one"), waited("two")]).toEqual([true, false]);
  retry.stopped("C:/app", "STORY-1", new GithubWait("GitHub is away."), "one");
  expect(waited("one")).toBe(false);
  retry.close();
});

it("still knows it after a try that was refused before it looked at the folder", () => {
  const clock = manualClock(0);
  const retry = createMergeRetry(clock.timers, () => {});
  const stopped = (why: MergeWait, looked?: boolean) => retry.stopped("C:/app", "STORY-1", why, "one", looked);
  const waited = () => retry.waitedForFolder("C:/app", "STORY-1", "one");
  const files = new FolderWait("Files are missing.");
  stopped(files);
  for (let i = 0; i < 3; i++) {
    clock.advance(120_000);
    expect(stopped(new GithubWait("Its PR is being opened."), false)).toBe(i === 0);
    expect(waited()).toBe(true);
  }
  // The tries in between count too.
  expect(retry.lasts("C:/app", "STORY-1", "one")).toBe(true);
  expect(stopped(files)).toBe(false);
  // A try that found the folder whole ends the wait.
  stopped(new GithubWait("GitHub is away."), true);
  stopped(new GithubWait("Its PR is being opened."), false);
  expect(waited()).toBe(false);
  retry.close();
});

it("knows that a story keeps waiting for the same thing, by the tries on its timer", () => {
  const clock = manualClock(0);
  const retry = createMergeRetry(clock.timers, () => {});
  const stopped = (why: string, at = "one") => retry.stopped("C:/app", "STORY-1", new FolderWait(why), at);
  const lasts = (at = "one") => retry.lasts("C:/app", "STORY-1", at);
  // Many tries at once, as while files arrive, aren't many tries on the timer.
  for (let i = 0; i < 9; i++) stopped("a.txt");
  expect(lasts()).toBe(false);
  for (let i = 0; i < 3; i++) {
    expect(lasts()).toBe(false);
    clock.advance(120_000);
    stopped("a.txt");
  }
  expect([lasts(), lasts("two")]).toEqual([true, false]);
  stopped("b.txt");
  expect(lasts()).toBe(false);
  retry.close();
});
