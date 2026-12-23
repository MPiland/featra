/** BUG-85: a fake server's first update comes a task after its watch starts, as over a socket, never in a microtask. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { firstUpdate } from "./first-update.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("sends the first update a task after the watch starts, not in a microtask", async () => {
  const send = vi.fn<() => void>();
  firstUpdate(send, () => {});
  await Promise.resolve();
  expect(send).not.toHaveBeenCalled();
  vi.runAllTimers();
  expect(send).toHaveBeenCalledTimes(1);
});

it("sends nothing to a watch stopped before its first update, and unwatches it", () => {
  const send = vi.fn<() => void>();
  const unwatch = vi.fn<() => void>();
  firstUpdate(send, unwatch)();
  vi.runAllTimers();
  expect(send).not.toHaveBeenCalled();
  expect(unwatch).toHaveBeenCalledTimes(1);
});
