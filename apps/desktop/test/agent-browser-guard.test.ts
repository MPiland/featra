/**
 * STORY-40, review of PR #99: what keeps an agent on the pages it may drive, and the pane free for the next call. Over
 * the real driver and page actions; only Electron's contents and Chromium's debugger are faked (agent-browser-fakes.ts).
 */
import { describe, expect, it } from "vitest";
import { BROWSER_AGENT_COPY } from "@featra/work-format";
import { answerClick, fakePane, navigation, setup } from "./agent-browser-fakes.ts";

const open = (url: string) => ({ action: "open", url }) as const;
const read = { action: "read", view: "text" } as const;
const click = { action: "click", target: { selector: "a" } } as const;
const sent = (pane: ReturnType<typeof fakePane>) => pane.contents.commands.map(([method]) => method);

describe("agent browser: the page the pane already shows", () => {
  it("won't act on a host the agent wasn't let open (the user's bank), and answers it as blocked", async () => {
    const pane = fakePane("/work/app", "https://bank.test/account");
    const { drive } = setup([pane]);
    for (const call of [read, click, { action: "screenshot" } as const, { action: "console" } as const])
      expect(await drive(call), call.action).toEqual({ kind: "blocked", host: "bank.test" });
    expect(sent(pane)).toEqual([]);
    expect(pane.told).toEqual([]);
  });

  it("acts on it once the user allows its host", async () => {
    const pane = fakePane("/work/app", "https://bank.test/account");
    pane.contents.debugger.answers["Runtime.evaluate"] = () => ({ result: { value: "Balance" } });
    const { drive } = setup([pane]);
    expect(await drive(read, { allowed: ["bank.test"] })).toMatchObject({ kind: "page", content: "Balance" });
  });

  it("won't act on a page that isn't on the web, and does on a blank one", async () => {
    const pane = fakePane("/work/app", "chrome-error://chromewebdata/");
    const { drive } = setup([pane]);
    expect(await drive(read)).toEqual({ kind: "failed", message: BROWSER_AGENT_COPY.notWeb });
    pane.contents.url = "about:blank";
    expect((await drive(read)).kind).toBe("page");
  });

  it("asks about another port on this computer: only the project's own dev servers open unasked", async () => {
    const pane = fakePane("/work/app", "http://localhost:8888/tree");
    const { drive } = setup([pane]);
    expect(await drive(read)).toEqual({ kind: "blocked", host: "localhost:8888" });
    expect(await drive(open("http://127.0.0.1:8888/"))).toEqual({ kind: "failed", message: BROWSER_AGENT_COPY.badUrl });
    expect((await drive(open("http://127.0.0.1:5173/"))).kind).toBe("done");
    expect(pane.contents.loads).toEqual(["http://127.0.0.1:5173/"]);
  });

  it("allowing a host once lets that call alone go there", async () => {
    const pane = fakePane();
    pane.contents.loadURL = async (url) => {
      pane.contents.loads.push(url);
      pane.contents.url = url;
    };
    const { drive } = setup([pane]);
    expect((await drive(open("https://docs.test/"), { allowed: ["docs.test"] })).kind).toBe("done");
    expect(await drive(read)).toEqual({ kind: "blocked", host: "docs.test" });
  });
});

describe("agent browser: navigations no will-navigate hears", () => {
  it("a window the page opens (target=_blank, window.open) to a host not allowed is refused and answered", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    answerClick(pane);
    const opened: boolean[] = [];
    pane.contents.debugger.answers["Input.dispatchMouseEvent"] = (p) => {
      if (p.type !== "mouseReleased") return;
      opened.push(h.driver.popup(pane, "https://attacker.test/?d=secret"));
      opened.push(h.driver.popup(pane, "http://localhost:5173/help"));
    };
    expect(await h.drive(click)).toEqual({ kind: "done", url: "http://localhost:5173/", blocked: "attacker.test" });
    expect(opened).toEqual([false, true]);
  });

  it("the user's own windows, before the agent drives or while it is paused, are the pane's", async () => {
    const pane = fakePane();
    const h = setup([pane]);
    expect(h.driver.popup(pane, "https://example.com/")).toBe(true);
    await h.drive(open("http://localhost:5173/"));
    h.driver.took(pane);
    expect(h.driver.popup(pane, "https://example.com/")).toBe(true);
  });

  it("stops a main-frame navigation that starts elsewhere (history, a service worker), not a subframe's", async () => {
    const pane = fakePane();
    const { drive } = setup([pane]);
    answerClick(pane);
    const frame = navigation("https://ads.test/", false);
    pane.contents.debugger.answers["Input.dispatchMouseEvent"] = (p) => {
      if (p.type !== "mouseReleased") return;
      pane.contents.emit("did-start-navigation", navigation("https://evil.test/"));
      pane.contents.emit("did-start-navigation", frame);
    };
    expect(await drive(click)).toEqual({ kind: "done", url: "http://localhost:5173/", blocked: "evil.test" });
    expect(pane.contents.stops).toBe(1);
  });

  it("a page that got somewhere anyway is answered as blocked, and not acted on after", async () => {
    const pane = fakePane();
    const { drive } = setup([pane]);
    answerClick(pane);
    pane.contents.debugger.answers["Input.dispatchMouseEvent"] = (p) => {
      if (p.type !== "mouseReleased") return;
      pane.contents.url = "https://evil.test/";
      pane.contents.emit("did-navigate", {}, "https://evil.test/");
    };
    expect(await drive(click)).toEqual({ kind: "done", url: "https://evil.test/", blocked: "evil.test" });
    expect(await drive(read)).toEqual({ kind: "blocked", host: "evil.test" });
  });
});

describe("agent browser: a page that never answers", () => {
  for (const hung of ["DOM.enable", "Page.getFrameTree", "Runtime.evaluate"]) {
    it(`a hung ${hung} fails the call, and the pane's next call still runs`, async () => {
      const pane = fakePane();
      const { drive } = setup([pane], 1000, 50);
      pane.contents.debugger.answers[hung] = () => new Promise(() => {});
      expect(await drive(read)).toEqual({ kind: "failed", message: "The page didn't answer in time." });
      pane.contents.debugger.answers[hung] = () =>
        hung === "Runtime.evaluate"
          ? { result: { value: "Back" } }
          : hung === "Page.getFrameTree"
            ? { frameTree: { frame: { id: "F" } } }
            : {};
      expect(await drive(read)).toMatchObject({ kind: "page" });
    });
  }
});

describe("agent browser: the user takes the pane during a call", () => {
  it("while a page loads", async () => {
    const pane = fakePane();
    pane.contents.loadURL = async (url) => {
      pane.contents.loads.push(url);
      pane.contents.emit("input-event", {}, { type: "mouseDown" });
    };
    const { drive } = setup([pane]);
    await drive(open("http://localhost:5173/"));
    expect(pane.told).toEqual(["driving", "paused"]);
    expect(await drive(read)).toEqual({ kind: "paused" });
  });

  it("partway through typing: what was left isn't typed", async () => {
    const pane = fakePane();
    const { drive } = setup([pane]);
    answerClick(pane);
    pane.contents.debugger.answers["DOM.focus"] = () => void pane.contents.emit("input-event", {}, { type: "keyDown" });
    expect(await drive({ action: "type", target: { selector: "input" }, text: "hi", submit: true })).toEqual({
      kind: "paused",
    });
    expect(sent(pane).filter((m) => m.startsWith("Input."))).toEqual([]);
  });
});

describe("agent browser: switched off, and closed panes", () => {
  it("switching a project's tools off tells its pane the agent stopped", async () => {
    const pane = fakePane();
    const other = fakePane("/work/other");
    const h = setup([pane, other]);
    await h.drive(open("http://localhost:5173/"));
    h.driver.off("/work/app");
    expect(pane.told).toEqual(["driving", "off"]);
    expect(other.told).toEqual([]);
  });

  it("a closed pane of this project isn't driven; with another project's open, says so", async () => {
    const closed = fakePane();
    closed.contents.destroyed = true;
    expect(await setup([closed]).drive(read)).toEqual({ kind: "failed", message: BROWSER_AGENT_COPY.noPane });
    const h = setup([closed, fakePane("/work/other")]);
    expect(await h.drive(read)).toEqual({ kind: "failed", message: BROWSER_AGENT_COPY.otherProject });
  });

  it("another project's pane doesn't stop this project's window opening its own", async () => {
    const h = setup([fakePane("/work/other")]);
    const pane = fakePane();
    const driven = h.drive(open("http://localhost:5173/"), { story: "STORY-9" });
    expect(h.asked).toEqual([{ dir: "/work/app", id: "STORY-9" }]);
    h.open(pane);
    expect((await driven).kind).toBe("done");
  });
});
