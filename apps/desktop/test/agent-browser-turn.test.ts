/**
 * STORY-83: the agent bar lasts the agent's turn, not one call. It shows from the turn's first browser call, stays
 * between calls, and clears when the server says the turns that drove the pane ended (`done`); a pane the user holds
 * stays theirs until Hand back. Over the real driver and page actions; only Electron's contents and Chromium's debugger
 * are faked (agent-browser-fakes.ts).
 */
import { describe, expect, it } from "vitest";
import { answerClick, fakePane, navigation, setup } from "./agent-browser-fakes.ts";

const open = (url: string) => ({ action: "open", url }) as const;
const consoled = { action: "console" } as const;
const click = { action: "click", target: { selector: "a" } } as const;
const DIR = "/work/app";

describe("agent browser: the bar lasts the turn (STORY-83)", () => {
  it("shows from the turn's first call and stays between its calls, until the turn ends", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    await h.drive(open("http://localhost:5173/"));
    expect(pane.told).toEqual(["driving"]);
    expect((await h.drive(consoled)).kind).toBe("page");
    expect(pane.told).toEqual(["driving"]);
    h.driver.done(DIR);
    expect(pane.told).toEqual(["driving", "off"]);
  });

  it("shows again from the next turn's first call", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    await h.drive(consoled);
    h.driver.done(DIR);
    await h.drive(consoled);
    expect(pane.told).toEqual(["driving", "off", "driving"]);
  });

  it("ending while a call is under way, keeps the guards up until the call ends, then clears", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    answerClick(pane);
    const nav = navigation("https://evil.test/");
    pane.contents.debugger.answers["Input.dispatchMouseEvent"] = (p) => {
      if (p.type !== "mouseReleased") return;
      h.driver.done(DIR);
      pane.contents.emit("will-navigate", nav);
    };
    expect(await h.drive(click)).toEqual({ kind: "done", url: "http://localhost:5173/", blocked: "evil.test" });
    expect(nav.prevented).toBe(true);
    expect(pane.told).toEqual(["driving", "off"]);
  });

  it("leaves another project's pane as it is", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    await h.drive(consoled);
    h.driver.done("/work/other");
    expect(pane.told).toEqual(["driving"]);
  });
});

describe("agent browser: the user takes the pane between calls (STORY-83)", () => {
  it("input between the turn's calls pauses the agent, and its next call answers paused", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    await h.drive(consoled);
    pane.contents.emit("input-event", {}, { type: "mouseDown" });
    expect(pane.told).toEqual(["driving", "paused"]);
    expect(await h.drive(consoled)).toEqual({ kind: "paused" });
  });

  it("a paused pane stays paused after the turn ends, and Hand back then clears the bar", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    await h.drive(consoled);
    pane.contents.emit("input-event", {}, { type: "keyDown" });
    h.driver.done(DIR);
    expect(pane.told).toEqual(["driving", "paused"]);
    h.driver.handBack(pane);
    expect(pane.told).toEqual(["driving", "paused", "off"]);
  });

  it("a paused pane whose turn ended clears when its tools are switched off", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    await h.drive(consoled);
    pane.contents.emit("input-event", {}, { type: "mouseDown" });
    h.driver.done(DIR);
    h.driver.off(DIR);
    expect(pane.told).toEqual(["driving", "paused", "off"]);
  });

  it("switched on again after its turn ended, Hand back still clears the bar", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    await h.drive(consoled);
    pane.contents.emit("input-event", {}, { type: "mouseDown" });
    h.driver.done(DIR);
    h.driver.on(DIR);
    h.driver.handBack(pane);
    expect(pane.told).toEqual(["driving", "paused", "off"]);
  });

  it("a new turn's call while paused answers paused, and Hand back gives the pane to that turn", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    await h.drive(consoled);
    pane.contents.emit("input-event", {}, { type: "mouseDown" });
    h.driver.done(DIR);
    expect(await h.drive(consoled)).toEqual({ kind: "paused" });
    h.driver.handBack(pane);
    expect(pane.told).toEqual(["driving", "paused", "driving"]);
  });
});

describe("agent browser: switched off mid-turn while the user holds the pane (STORY-83)", () => {
  it("clears the bar at once: off means off, and the pane is just the user's", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    await h.drive(consoled);
    pane.contents.emit("input-event", {}, { type: "mouseDown" });
    h.driver.off(DIR);
    expect(pane.told).toEqual(["driving", "paused", "off"]);
  });

  // Regression (review of PR #101): off, the turn's end, then on again gave the server nothing to say, so the next turn's
  // Hand back showed the agent off.
  it("then its turn ends and the tools come back: the next turn's Hand back gives the pane to that turn", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    await h.drive(consoled);
    pane.contents.emit("input-event", {}, { type: "mouseDown" });
    h.driver.off(DIR);
    h.driver.done(DIR);
    expect((await h.drive(consoled)).kind).toBe("page");
    pane.contents.emit("input-event", {}, { type: "mouseDown" });
    h.driver.handBack(pane);
    expect(pane.told).toEqual(["driving", "paused", "off", "driving", "paused", "driving"]);
  });
});
