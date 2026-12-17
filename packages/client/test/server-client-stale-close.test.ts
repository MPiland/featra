import { describe, expect, it } from "vitest";
import { SERVER_LOST, SERVER_UNAVAILABLE, type ServerClient } from "../src/bridge.ts";
import { setup, type FakeSocket } from "./fake-socket.ts";

/**
 * Only the socket the client is using can drop the connection (BUG-79). A socket whose connect failed reports "error"
 * and then "close"; the client opens a new socket on the next call, so that close can come after it.
 */
const call = (client: ServerClient) => client.call("project.setupStatus", { dir: "/p" });

/** The first connect fails with "error" only; the test sends its "close" later. */
async function afterFailedConnect() {
  const s = setup();
  const first = call(s.client);
  const failed = await s.socket();
  failed.emit("error", {});
  await expect(first).rejects.toThrow(SERVER_UNAVAILABLE);
  return { ...s, failed };
}

async function next(sockets: FakeSocket[]) {
  await expect.poll(() => sockets.length).toBe(2);
  const ws = sockets[1] as FakeSocket;
  ws.open();
  await expect.poll(() => ws.sent.length).toBe(1);
  return ws;
}

describe("a late close from an old socket (BUG-79)", () => {
  it("leaves a call waiting on the new socket, and the client keeps that socket", async () => {
    const { client, sockets, failed } = await afterFailedConnect();
    const waiting = call(client);
    const ws = await next(sockets);
    failed.emit("close", {});
    ws.answer({ id: 1, ok: true, result: { state: "ready" } });
    expect(await waiting).toEqual({ state: "ready" });

    const later = call(client);
    await expect.poll(() => ws.sent.length).toBe(2);
    ws.answer({ id: 2, ok: true, result: { state: "no-git" } });
    expect(await later).toEqual({ state: "no-git" });
    expect(sockets).toHaveLength(2);
  });

  it("leaves a watch on the new socket running; the new socket's own close still drops it", async () => {
    const { client, sockets, failed } = await afterFailedConnect();
    const data: unknown[] = [];
    const errors: string[] = [];
    client.watch("work.watch", { dir: "/p" }, { data: (d) => data.push(d), error: (e) => errors.push(e) });
    const ws = await next(sockets);
    ws.answer({ id: 1, ok: true, result: "answer" });
    await expect.poll(() => data).toEqual(["answer"]);

    failed.emit("close", {});
    ws.answer({ event: "work.list", watch: 1, data: "push" });
    expect(data).toEqual(["answer", "push"]);
    expect(errors).toEqual([]);

    const waiting = call(client);
    await expect.poll(() => ws.sent.length).toBe(2);
    ws.emit("close", {});
    await expect(waiting).rejects.toThrow(SERVER_LOST);
    expect(errors).toEqual([SERVER_LOST]);
    ws.answer({ event: "work.list", watch: 1, data: "after close" });
    expect(data).toEqual(["answer", "push"]);
  });

  it("a socket that closes before it opens, with no error, fails the call, and the next call connects again", async () => {
    const { client, sockets, socket } = setup();
    const first = call(client);
    (await socket()).emit("close", {});
    await expect(first).rejects.toThrow(SERVER_UNAVAILABLE);
    const retry = call(client);
    const ws = await next(sockets);
    ws.answer({ id: 1, ok: true, result: { state: "ready" } });
    expect(await retry).toEqual({ state: "ready" });
  });
});
