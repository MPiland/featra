/**
 * The server sends to the host only while the channel is open (review of PR #101). A chat's session ending as the host
 * goes tells the host its turn ended (STORY-83, `browserDone`); sent on the closed channel, Node raised it as an error.
 * A real forked process and its real IPC channel; nothing is faked.
 */
import { fork, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createHostBrowser } from "../src/host-browser.ts";
import { hostSender } from "../src/host-send.ts";

const CHILD = fileURLToPath(new URL("./host-send-child.mjs", import.meta.url));
let child: ChildProcess | undefined;
afterEach(() => void child?.kill());

/** A forked child, once it is up. */
async function forked(): Promise<ChildProcess> {
  const c = fork(CHILD, [], { stdio: "ignore" });
  await new Promise((resolve, reject) => c.once("spawn", resolve).once("error", reject));
  return c;
}

describe("sending to the host once it is gone", () => {
  it("sends nothing, so a turn's end told to the host raises no closed-channel error", async () => {
    child = await forked();
    const errors: Error[] = [];
    child.on("error", (err) => errors.push(err));
    child.disconnect();
    createHostBrowser(hostSender(child)).done("/work/app");
    await new Promise((resolve) => setImmediate(resolve));
    expect(errors).toEqual([]);
  });

  it("sends while the channel is open", async () => {
    child = await forked();
    expect(hostSender(child)({ type: "browserDone", dir: "/work/app" })).toBe(true);
  });
});
