import { describe, expect, it } from "vitest";
import { SERVER_LOST, SERVER_UNAVAILABLE, type ServerClient } from "../src/bridge.ts";
import { setup, type FakeSocket } from "./fake-socket.ts";

/**
 * Only the socket the client is using can drop the connection (BUG-79). A socket whose connect failed reports "error"
 * and then "close", and a socket `close()` closed reports its close later; the client may have opened a new socket by
 * then.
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

/** Opens the client's second socket once a call has asked for it, and waits for that call's frame. */
async function openSecondSocket(sockets: FakeSocket[]) {
  await expect.poll(() => sockets.length).toBe(2);
  const ws = sockets[1] as FakeSocket;
  ws.open();
  await expect.poll(() => ws.sent.length).toBe(1);
  return ws;
}

/** A browser socket reports its close some time after `close()`; the test sends it. */
const closeLater = (ws: FakeSocket) => {
  ws.close = () => {
    ws.closed = true;
  };
};

/** How a call ended, polled so a call left waiting fails the test instead of hanging it. */
function outcome(p: Promise<unknown>) {
  let ended: string | null = null;
  p.then(
    () => (ended = "resolved"),
    (e: unknown) => (ended = e instanceof Error ? e.message : String(e)),
  );
  return () => ended;
}

describe("a late close from an old socket (BUG-79)", () => {
  it("leaves a call waiting on the new socket, and the client keeps that socket", async () => {
    const { client, sockets, failed } = await afterFailedConnect();
    const waiting = call(client);
    const ws = await openSecondSocket(sockets);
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
    const ws = await openSecondSocket(sockets);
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

  it("an old socket's late open doesn't make it the socket in use", async () => {
    const { client, sockets, failed } = await afterFailedConnect();
    const waiting = outcome(call(client));
    const ws = await openSecondSocket(sockets);
    failed.open();
    failed.emit("close", {});
    ws.answer({ id: 1, ok: true, result: { state: "ready" } });
    await expect.poll(waiting).toBe("resolved");
  });
});

describe("close() and then a call (BUG-79)", () => {
  it("the old socket's close landing before the new socket opens leaves the new one in use", async () => {
    const { client, sockets, socket } = setup();
    const first = call(client);
    const old = await socket();
    old.open();
    await expect.poll(() => old.sent.length).toBe(1);
    closeLater(old);
    client.close();
    await expect(first).rejects.toThrow(SERVER_LOST);
    await expect.poll(() => old.closed).toBe(true);

    const waiting = call(client);
    await expect.poll(() => sockets.length).toBe(2);
    old.emit("close", {});
    const ws = await openSecondSocket(sockets);
    ws.answer({ id: 2, ok: true, result: { state: "ready" } });
    expect(await waiting).toEqual({ state: "ready" });

    const held = outcome(call(client));
    await expect.poll(() => ws.sent.length).toBe(2);
    expect(sockets).toHaveLength(2);
    ws.emit("close", {});
    await expect.poll(held).toBe(SERVER_LOST);
  });

  it("a call waiting on a connect that close() cut off fails, even when that socket's close lands late", async () => {
    const { client, sockets, socket } = setup();
    const cutOff = outcome(call(client));
    const old = await socket();
    closeLater(old);
    client.close();
    old.open();
    await expect.poll(() => old.closed).toBe(true);

    const waiting = call(client);
    const ws = await openSecondSocket(sockets);
    old.emit("close", {});
    await expect.poll(cutOff).toBe(SERVER_LOST);
    ws.answer({ id: ws.sent[0]?.id, ok: true, result: { state: "ready" } });
    expect(await waiting).toEqual({ state: "ready" });
  });

  it("a connect that close() cut off failing late leaves the new socket in use", async () => {
    const { client, sockets, socket } = setup();
    void call(client).catch(() => {});
    const old = await socket();
    client.close();
    const waiting = call(client);
    const ws = await openSecondSocket(sockets);
    old.emit("error", {});
    old.emit("close", {});
    ws.answer({ id: ws.sent[0]?.id, ok: true, result: { state: "ready" } });
    expect(await waiting).toEqual({ state: "ready" });

    const later = call(client);
    await expect.poll(() => ws.sent.length).toBe(2);
    expect(sockets).toHaveLength(2);
    ws.answer({ id: ws.sent[1]?.id, ok: true, result: { state: "no-git" } });
    expect(await later).toEqual({ state: "no-git" });
  });
});

describe("a socket that closes before it opens (BUG-79)", () => {
  it("with no error, fails the call, and the next call connects again", async () => {
    const { client, sockets, socket } = setup();
    const first = call(client);
    (await socket()).emit("close", {});
    await expect(first).rejects.toThrow(SERVER_UNAVAILABLE);
    const retry = call(client);
    const ws = await openSecondSocket(sockets);
    ws.answer({ id: 1, ok: true, result: { state: "ready" } });
    expect(await retry).toEqual({ state: "ready" });
  });
});
