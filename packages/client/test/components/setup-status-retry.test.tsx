/**
 * BUG-76: the setup page's status check over the real client, only the socket and the clock faked. A check that
 * never reached the server (its connection failed, as Windows' net::ERR_NO_BUFFER_SPACE did at launch) says nothing
 * about the project: no setup page, and the status is asked again, as a dropped watch is.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { browserBridge, REWATCH_MS, serverSetup, type FeatraBridge } from "../../src/bridge.ts";
import { useProjectSetup } from "../../src/components/useProjectSetup.tsx";
import { DEFAULT_WORK_SETTINGS } from "../../src/settings.ts";
import { setup, type FakeSocket } from "../fake-socket.ts";

afterEach(() => vi.useRealTimers());

const STATUS = { id: 1, method: "project.setupStatus", params: { dir: "/p" } };

/** The hook for project /p on a desktop bridge whose setup goes over the real client. */
async function opening() {
  const s = setup();
  const bridge: FeatraBridge = { ...browserBridge(), platform: "win32", setup: serverSetup(s.client) };
  const hook = renderHook(() => useProjectSetup(bridge, "/p", DEFAULT_WORK_SETTINGS));
  const first = await s.socket();
  return { ...s, hook, first };
}

/** Lets `ms` pass on the fake clock, with React told of what it sets. */
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

/** The socket the client opens next, opened, once it has sent `frame`. */
async function nextSocket(sockets: FakeSocket[], at: number, frame: unknown) {
  await expect.poll(() => sockets.length).toBe(at + 1);
  const ws = sockets[at] as FakeSocket;
  ws.open();
  await expect.poll(() => ws.sent).toEqual([frame]);
  return ws;
}

describe("the setup status when the server can't be reached", () => {
  it("a check whose connection failed shows no setup page, and asks again", async () => {
    const { hook, first, sockets } = await opening();
    vi.useFakeTimers();
    first.emit("error", {});
    await pass(0);
    expect(hook.result.current.setupPage).toBeNull();
    await pass(REWATCH_MS);
    vi.useRealTimers();
    const next = await nextSocket(sockets, 1, STATUS);
    act(() => next.answer({ id: 1, ok: true, result: { state: "ready" } }));
    await act(async () => {});
    expect(hook.result.current.setupPage).toBeNull();
  });

  it("the answer that comes once it is reached decides: a project not set up gets the page", async () => {
    const { hook, first, sockets } = await opening();
    vi.useFakeTimers();
    first.emit("error", {});
    await pass(REWATCH_MS);
    vi.useRealTimers();
    const next = await nextSocket(sockets, 1, STATUS);
    next.answer({ id: 1, ok: true, result: { state: "no-featra" } });
    await expect.poll(() => hook.result.current.setupPage).not.toBeNull();
  });

  it("a connection lost before the answer is asked again too", async () => {
    const { hook, first, sockets } = await opening();
    first.open();
    await expect.poll(() => first.sent).toEqual([STATUS]);
    vi.useFakeTimers();
    first.emit("close", {});
    await pass(0);
    expect(hook.result.current.setupPage).toBeNull();
    await pass(REWATCH_MS);
    vi.useRealTimers();
    await nextSocket(sockets, 1, { ...STATUS, id: 2 });
  });

  it("an error the server answers is about the project: the page shows it", async () => {
    const { hook, first } = await opening();
    first.open();
    await expect.poll(() => first.sent).toEqual([STATUS]);
    first.answer({ id: 1, ok: false, error: "Not an open project." });
    await expect.poll(() => hook.result.current.setupPage).not.toBeNull();
  });

  it("stops asking once the project is closed", async () => {
    const { hook, first, sockets } = await opening();
    vi.useFakeTimers();
    first.emit("error", {});
    await pass(0);
    hook.unmount();
    await pass(REWATCH_MS * 3);
    expect(sockets).toHaveLength(1);
  });
});
