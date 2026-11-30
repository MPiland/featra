import { join } from "node:path";
import type { BrowserOutcome } from "@featra/work-format";
import { describe, expect, it } from "vitest";
import { createServerProcess } from "../src/server-process.ts";

/**
 * STORY-40: the server's asks to drive the Browser pane across a server restart. Real child processes; they run
 * browsing-server.mjs, which asks call 1 and cancels it when the test says. Only the Browser pane is faked.
 */
const BROWSING = join(import.meta.dirname, "browsing-server.mjs");

function browsingServer() {
  const ons: string[] = [];
  const dones: string[] = [];
  const calls: { signal: AbortSignal; finish: (outcome: BrowserOutcome) => void }[] = [];
  const server = createServerProcess({
    script: BROWSING,
    execPath: process.execPath,
    log: () => {},
    browse: (_request, signal) => new Promise((finish) => calls.push({ signal, finish })),
    browserOn: (dir) => void ons.push(dir),
    browserDone: (dir) => void dones.push(dir),
  });
  return { server, calls, ons, dones };
}

const settled = () => new Promise((resolve) => setImmediate(resolve));

// Regressions (STORY-40 final check): calls outlived their server, and one server's call 1 was taken for the next's.
describe("the server's Browser pane asks across a restart", () => {
  it("ends the calls of a server that exits", async () => {
    const { server, calls } = browsingServer();
    await server.setProjects(["browse"]);
    await server.stop();
    expect(calls[0]?.signal.aborted).toBe(true);
  });

  it("leaves the next server's call 1 its own to cancel when the stopped server's call 1 finishes", async () => {
    const { server, calls } = browsingServer();
    await server.setProjects(["browse"]);
    await server.stop();
    await server.setProjects(["browse"]);
    calls[0]?.finish({ kind: "failed", message: "stopped" });
    await settled();
    await server.setProjects(["cancel"]);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.signal.aborted).toBe(true);
    await server.stop();
  });

  it("passes on a project's browser tools coming back on", async () => {
    const { server, ons } = browsingServer();
    await server.setProjects(["on"]);
    expect(ons).toEqual(["D:/p"]);
    await server.stop();
  });
});

describe("the agent bar across a server restart (STORY-83)", () => {
  it("passes on the turns that drove a project's pane ending", async () => {
    const { server, dones } = browsingServer();
    await server.setProjects(["done"]);
    expect(dones).toEqual(["D:/p"]);
    await server.stop();
  });

  it("clears the bar of each project a server drove when it exits, as its turns end with it", async () => {
    const { server, dones } = browsingServer();
    await server.setProjects(["browse"]);
    expect(dones).toEqual([]);
    await server.stop();
    expect(dones).toEqual(["D:/p"]);
  });

  it("clears no bar for a server that drove no pane", async () => {
    const { server, dones } = browsingServer();
    await server.setProjects(["on"]);
    await server.stop();
    expect(dones).toEqual([]);
  });
});
