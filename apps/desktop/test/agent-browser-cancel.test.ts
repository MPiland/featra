/**
 * STORY-40, re-review of PR #99: hosts that stay allowed between calls, switching off and cancelling a call without
 * taking the pane from the user or lowering the guards, an action that runs out of time, and the user taking the pane
 * while the agent's page loads. Over the real driver and page actions; only Electron's contents and Chromium's debugger
 * are faked (agent-browser-fakes.ts).
 */
import { describe, expect, it } from "vitest";
import { BROWSER_AGENT_COPY } from "@featra/work-format";
import { answerClick, fakePane, navigation, setup, type TestPane } from "./agent-browser-fakes.ts";

const open = (url: string) => ({ action: "open", url }) as const;
const read = { action: "read", view: "text" } as const;
const click = { action: "click", target: { selector: "a" } } as const;
const sent = (pane: TestPane) => pane.contents.commands.map(([method]) => method);
const inputs = (pane: TestPane) => sent(pane).filter((m) => m.startsWith("Input."));
const cancelled = { kind: "failed", message: BROWSER_AGENT_COPY.cancelled } as const;
/** Lets every promise already settled run on. */
const drained = () => new Promise((r) => setImmediate(r));

const nothing = () => {};

/** A command the page answers only when the test says, and a promise that it was asked. */
function hold(pane: TestPane, method: string, answer: unknown = {}) {
  let release = nothing;
  let reached = nothing;
  const asked = new Promise<void>((r) => (reached = r));
  pane.contents.debugger.answers[method] = () =>
    new Promise((r) => {
      release = () => r(answer);
      reached();
    });
  return { asked, release: () => release() };
}

describe("agent browser: hosts the project always allows stay allowed between calls", () => {
  it("the page going on to an always-allowed host after the call isn't stopped, and the next call isn't blocked", async () => {
    const pane = fakePane("/work/app", "https://docs.test/a");
    const { drive } = setup([pane]);
    answerClick(pane);
    expect(await drive(click, { allowed: ["docs.test"] })).toEqual({ kind: "done", url: "https://docs.test/a" });
    const nav = navigation("https://docs.test/b");
    pane.contents.emit("will-navigate", nav);
    pane.contents.emit("did-start-navigation", navigation("https://docs.test/b"));
    expect(nav.prevented).toBe(false);
    expect(pane.contents.stops).toBe(0);
    expect(await drive(click, { allowed: ["docs.test"] })).toEqual({ kind: "done", url: "https://docs.test/a" });
  });

  it("a host allowed once lapses when its call ends", async () => {
    const pane = fakePane();
    const { drive } = setup([pane]);
    answerClick(pane);
    expect((await drive(click, { once: ["docs.test"] })).kind).toBe("done");
    const nav = navigation("https://docs.test/");
    pane.contents.emit("will-navigate", nav);
    expect(nav.prevented).toBe(true);
  });
});

describe("agent browser: switched off", () => {
  // Spec change (STORY-83, the user's decision): off means off. A pane the user holds no longer stays paused when its
  // tools are switched off: the bar goes at once, and the pane is just the user's.
  it("clears a pane the user holds at once: the bar goes, and Hand back has nothing to give back", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    await h.drive(open("http://localhost:5173/"));
    pane.contents.emit("input-event", {}, { type: "mouseDown" });
    h.driver.off("/work/app");
    expect(pane.told).toEqual(["driving", "paused", "off"]);
    h.driver.handBack(pane);
    expect(pane.told).toEqual(["driving", "paused", "off"]);
  });

  // Regression (STORY-40 final check), reshaped by the spec change above: on again, the agent's next call drives.
  it("switched on again after it cleared a pane the user held, the agent's next call drives it", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    await h.drive(open("http://localhost:5173/"));
    pane.contents.emit("input-event", {}, { type: "mouseDown" });
    h.driver.off("/work/app");
    h.driver.on("/work/app");
    expect((await h.drive(read)).kind).toBe("page");
    expect(pane.told).toEqual(["driving", "paused", "off", "driving"]);
  });

  it("a pane the user takes during a call, switched off, shows the agent off once the call ends", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    answerClick(pane);
    pane.contents.debugger.answers["Input.dispatchMouseEvent"] = (p) => {
      if (p.type !== "mouseReleased") return;
      h.driver.took(pane);
      h.driver.off("/work/app");
    };
    await h.drive(click);
    expect(pane.told).toEqual(["driving", "paused", "off"]);
  });
  it("partway through a call keeps the guards up until it ends, then shows the agent off", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    answerClick(pane);
    const nav = navigation("https://evil.test/");
    pane.contents.debugger.answers["Input.dispatchMouseEvent"] = (p) => {
      if (p.type !== "mouseReleased") return;
      h.driver.off("/work/app");
      pane.contents.emit("will-navigate", nav);
      pane.contents.emit("did-start-navigation", navigation("https://evil.test/"));
    };
    expect(await h.drive(click)).toEqual({ kind: "done", url: "http://localhost:5173/", blocked: "evil.test" });
    expect(nav.prevented).toBe(true);
    expect(pane.contents.stops).toBe(1);
    expect(pane.told).toEqual(["driving", "off"]);
  });
});

describe("agent browser: a call the server cancels", () => {
  it("is skipped if it hasn't started: the pane isn't touched", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    answerClick(pane);
    const quads = hold(pane, "DOM.getContentQuads", { quads: [[10, 20, 110, 20, 110, 60, 10, 60]] });
    const first = h.drive(click);
    await quads.asked;
    const stop = new AbortController();
    const second = h.drive(click, {}, stop.signal);
    stop.abort();
    quads.release();
    expect((await first).kind).toBe("done");
    expect(await second).toEqual(cancelled);
    expect(inputs(pane).length).toBe(3);
  });

  it("sends nothing more once it is cancelled partway, and the guards stay up", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    answerClick(pane);
    const stop = new AbortController();
    const nav = navigation("https://evil.test/");
    pane.contents.debugger.answers["Input.dispatchMouseEvent"] = (p) => {
      if (p.type !== "mousePressed") return;
      stop.abort();
      pane.contents.emit("will-navigate", nav);
    };
    expect(await h.drive(click, {}, stop.signal)).toEqual(cancelled);
    expect(pane.contents.debugger.commands.map(([, p]) => (p as { type?: string } | undefined)?.type)).not.toContain(
      "mouseReleased",
    );
    expect(nav.prevented).toBe(true);
  });
});

describe("agent browser: an action that runs out of time", () => {
  it("sends nothing after it has failed, and says it ran out of time, not that no element matched", async () => {
    const pane = fakePane();
    const h = setup([pane], 1000, 50);
    answerClick(pane);
    const focus = hold(pane, "DOM.focus");
    const typed = await h.drive({ action: "type", target: { selector: "input" }, text: "hi", submit: true });
    expect(typed).toEqual({ kind: "failed", message: "The page didn't answer in time." });
    focus.release();
    await drained();
    expect(sent(pane)).not.toContain("DOM.resolveNode");
    expect(inputs(pane)).toEqual([]);
  });

  it("makes Featra's world again after a command in it fails", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    let calls = 0;
    pane.contents.debugger.answers["Runtime.evaluate"] = () => {
      calls++;
      if (calls === 1) throw new Error("Cannot find context with specified id");
      return { result: { value: "Back" } };
    };
    expect((await h.drive(read)).kind).toBe("failed");
    expect(await h.drive(read)).toMatchObject({ kind: "page", content: "Back" });
    expect(sent(pane).filter((m) => m === "Page.createIsolatedWorld")).toHaveLength(2);
  });
});

describe("agent browser: the user takes the pane while the agent's page loads", () => {
  it("answers paused, not done at the user's address", async () => {
    const pane = fakePane();
    pane.contents.loadURL = async (url) => {
      pane.contents.loads.push(url);
      pane.contents.emit("input-event", {}, { type: "mouseDown" });
      pane.contents.url = "https://user.test/";
      throw new Error("ERR_ABORTED (-3) loading 'http://localhost:5173/'");
    };
    const { drive } = setup([pane]);
    expect(await drive(open("http://localhost:5173/"))).toEqual({ kind: "paused" });
  });
});
