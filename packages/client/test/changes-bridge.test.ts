/** STORY-26: the Changes pane's bridge over the real server client. Only the network is faked. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { noChanges, serverChanges, type ChangesUpdate } from "../src/changes-bridge.ts";
import { SERVER_LOST } from "../src/bridge.ts";
import { changed, listed, newFile } from "./changes-fake.ts";
import { setup } from "./fake-socket.ts";

afterEach(() => vi.useRealTimers());

async function watching() {
  const s = setup();
  const changes = serverChanges(s.client);
  const updates: ChangesUpdate[] = [];
  const stop = changes.watch("chat-1", (u) => updates.push(u));
  const ws = await s.socket();
  ws.open();
  await expect.poll(() => ws.sent.length).toBe(1);
  return { ws, changes, updates, stop };
}

describe("the Changes pane's bridge", () => {
  it("hears the list and each push, and the server stops following once it stops", async () => {
    const { ws, updates, stop } = await watching();
    expect(ws.sent[0]).toMatchObject({ method: "changes.watch", params: { id: "chat-1" } });
    ws.answer({ id: 1, ok: true, result: { state: "waiting" } });
    await expect.poll(() => updates).toEqual([{ changes: { state: "waiting" }, error: null }]);
    const list = listed([changed("a.ts")]);
    ws.answer({ event: "changes.view", watch: 1, data: list });
    expect(updates.at(-1)).toEqual({ changes: list, error: null });
    stop();
    await expect.poll(() => ws.sent.at(-1)).toMatchObject({ method: "work.unwatch", params: { watch: 1 } });
  });

  it("keeps the last list, with why, when the connection drops, and says when an answer can't be read", async () => {
    const { ws, updates } = await watching();
    const list = listed([changed("a.ts")]);
    ws.answer({ id: 1, ok: true, result: list });
    await expect.poll(() => updates.length).toBe(1);
    ws.answer({ event: "changes.view", watch: 1, data: { state: "?" } });
    expect(updates.at(-1)).toEqual({ changes: { state: "unreadable", reason: "" }, error: null });
    ws.answer({ event: "changes.view", watch: 1, data: list });
    vi.useFakeTimers();
    ws.emit("close", {});
    await vi.advanceTimersByTimeAsync(0);
    expect(updates.at(-1)).toEqual({ changes: list, error: SERVER_LOST });
  });

  it("asks for a file's lines, and answers a refusal or an answer it can't read as an error", async () => {
    const { ws, changes } = await watching();
    ws.answer({ id: 1, ok: true, result: { state: "waiting" } });
    const ask = async (n: number, frame: object) => {
      const answer = changes.file("chat-1", "src/a.ts");
      await expect.poll(() => ws.sent.length).toBe(n);
      ws.answer({ id: n, ...frame });
      return answer;
    };
    expect(await ask(2, { ok: true, result: newFile("one") })).toEqual({ ok: true, patch: newFile("one") });
    expect(ws.sent[1]).toMatchObject({ method: "changes.file", params: { id: "chat-1", path: "src/a.ts" } });
    expect(await ask(3, { ok: false, error: "Not an open chat." })).toEqual({ ok: false, error: "Not an open chat." });
    expect(await ask(4, { ok: true, result: null })).toEqual({ ok: false, error: "No changes in the answer." });
  });

  it("says why in a browser tab", async () => {
    const updates: ChangesUpdate[] = [];
    const none = noChanges("Open the app.");
    none.watch("chat-1", (u) => updates.push(u))();
    expect(updates).toEqual([{ changes: null, error: "Open the app." }]);
    expect(await none.file("chat-1", "a.ts")).toEqual({ ok: false, error: "Open the app." });
  });
});
