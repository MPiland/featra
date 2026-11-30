/**
 * STORY-40: the desktop host's half of an agent driving the Browser pane, over the real driver and page actions; only
 * Electron's contents and Chromium's debugger are faked (agent-browser-fakes.ts).
 */
import { describe, expect, it } from "vitest";
import { BROWSER_AGENT_COPY } from "@featra/work-format";
import { answerClick, fakePane, navigation, setup } from "./agent-browser-fakes.ts";

const open = (url: string) => ({ action: "open", url }) as const;

describe("agent browser: which pane", () => {
  it("drives the project's open pane, and tells the window the agent is using it", async () => {
    const pane = fakePane();
    const { drive } = setup([pane]);
    expect(await drive(open("http://localhost:5173/agent"))).toEqual({ kind: "done", url: "http://localhost:5173/" });
    expect(pane.contents.loads).toEqual(["http://localhost:5173/agent"]);
    expect(pane.told).toEqual(["driving"]);
  });

  it("won't drive another project's pane", async () => {
    const pane = fakePane("/work/other");
    const { drive } = setup([pane]);
    expect(await drive(open("http://localhost:5173/"))).toEqual({
      kind: "failed",
      message: BROWSER_AGENT_COPY.otherProject,
    });
    expect(pane.contents.loads).toEqual([]);
  });

  it("with no pane open and no story to open it on, says so", async () => {
    const { drive, asked } = setup([]);
    expect(await drive(open("http://localhost:5173/"))).toEqual({ kind: "failed", message: BROWSER_AGENT_COPY.noPane });
    expect(asked).toEqual([]);
  });

  it("with no pane open, asks the window to open one on the chat's story, and drives it once it opens", async () => {
    const h = setup([]);
    const pane = fakePane();
    const driven = h.drive(open("http://localhost:5173/"), { story: "STORY-9" });
    expect(h.asked).toEqual([{ dir: "/work/app", id: "STORY-9" }]);
    h.open(fakePane("/work/other"));
    h.open(pane);
    expect(await driven).toEqual({ kind: "done", url: "http://localhost:5173/" });
    expect(pane.contents.loads).toEqual(["http://localhost:5173/"]);
  });

  it("says the pane isn't open when the window doesn't open it in time", async () => {
    const h = setup([], 1);
    expect(await h.drive(open("http://localhost:5173/"), { story: "STORY-9" })).toEqual({
      kind: "failed",
      message: BROWSER_AGENT_COPY.noPane,
    });
  });
});

describe("agent browser: where the page may go", () => {
  it("opens only what the server allowed, by the address itself", async () => {
    const pane = fakePane();
    const { drive } = setup([pane]);
    expect((await drive(open("http://localhost.evil.test/"))).kind).toBe("failed");
    expect((await drive(open("http://[::1]:3000/"))).kind).toBe("done");
    expect((await drive(open("http://docs.test:8080/"), { allowed: ["docs.test:8080"] })).kind).toBe("done");
    expect((await drive(open("http://docs.test:9090/"), { allowed: ["docs.test:8080"] })).kind).toBe("failed");
    expect(pane.contents.loads).toEqual(["http://[::1]:3000/", "http://docs.test:8080/"]);
  });

  it("stops a redirect to a host not allowed and answers it as blocked", async () => {
    const pane = fakePane();
    const redirects: ReturnType<typeof navigation>[] = [];
    pane.contents.loadURL = async (url) => {
      pane.contents.loads.push(url);
      for (const to of ["http://localhost:5173/next", "https://evil.test/landing"]) {
        const e = navigation(to);
        redirects.push(e);
        pane.contents.emit("will-redirect", e, to, false, true);
      }
      throw new Error("ERR_ABORTED (-3) loading 'http://localhost:5173/go'");
    };
    const { drive } = setup([pane]);
    expect(await drive(open("http://localhost:5173/go"))).toEqual({ kind: "blocked", host: "evil.test" });
    expect(redirects.map((e) => e.prevented)).toEqual([false, true]);
  });

  it("stops a link the page follows to a host not allowed, and says so with the click's answer", async () => {
    const pane = fakePane();
    const { drive } = setup([pane]);
    answerClick(pane);
    pane.contents.debugger.answers["Input.dispatchMouseEvent"] = (p) => {
      if (p.type === "mouseReleased") pane.contents.emit("will-navigate", navigation("http://127.0.0.1.nip.io/"));
    };
    expect(await drive({ action: "click", target: { selector: "a" } })).toEqual({
      kind: "done",
      url: "http://localhost:5173/",
      blocked: "127.0.0.1.nip.io",
    });
  });

  it("leaves a subframe's navigation, and the user's own while the agent is paused, to the pane", async () => {
    const pane = fakePane();
    const { drive } = setup([pane]);
    await drive(open("http://localhost:5173/"));
    const frame = navigation("https://ads.test/", false);
    pane.contents.emit("will-navigate", frame);
    pane.contents.emit("input-event", {}, { type: "mouseDown" });
    const users = navigation("https://example.com/");
    pane.contents.emit("will-navigate", users);
    expect([frame.prevented, users.prevented]).toEqual([false, false]);
  });
});

describe("agent browser: the user takes the pane", () => {
  it("a click, key, wheel or touch in the page pauses the agent; moving the mouse doesn't", async () => {
    for (const type of ["mouseDown", "rawKeyDown", "keyDown", "char", "mouseWheel", "touchStart"]) {
      const pane = fakePane();
      const { drive } = setup([pane]);
      await drive(open("http://localhost:5173/"));
      pane.contents.emit("input-event", {}, { type: "mouseMove" });
      expect(pane.told, type).toEqual(["driving"]);
      pane.contents.emit("input-event", {}, { type });
      expect(pane.told, type).toEqual(["driving", "paused"]);
    }
  });

  it("while paused, a call answers paused and does nothing; handed back, the agent goes on", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    await h.drive(open("http://localhost:5173/"));
    pane.contents.emit("input-event", {}, { type: "mouseDown" });
    expect(await h.drive(open("http://localhost:5173/b"))).toEqual({ kind: "paused" });
    expect(await h.drive({ action: "screenshot" })).toEqual({ kind: "paused" });
    expect(pane.contents.loads).toEqual(["http://localhost:5173/"]);
    h.driver.handBack(pane);
    expect(await h.drive(open("http://localhost:5173/b"))).toEqual({ kind: "done", url: "http://localhost:5173/" });
    expect(pane.told).toEqual(["driving", "paused", "driving"]);
  });

  it("the address bar, back, forward or reload pause it too; before the agent drives, nothing pauses", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    h.driver.took(pane);
    pane.contents.emit("input-event", {}, { type: "mouseDown" });
    expect(pane.told).toEqual([]);
    await h.drive(open("http://localhost:5173/"));
    h.driver.took(pane);
    expect(pane.told).toEqual(["driving", "paused"]);
  });

  it("the agent's own clicks and keys don't pause it", async () => {
    const pane = fakePane();
    const { drive } = setup([pane]);
    answerClick(pane);
    pane.contents.debugger.answers["Input.dispatchMouseEvent"] = (p) => {
      if (p.type === "mousePressed") pane.contents.emit("input-event", {}, { type: "mouseDown" });
    };
    expect((await drive({ action: "click", target: { selector: "#add" } })).kind).toBe("done");
    expect(pane.told).toEqual(["driving"]);
  });
});
