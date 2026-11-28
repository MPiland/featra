/**
 * STORY-76: a pick is classified by the page it was made on (ADR 0049). The page can navigate while its screenshot and
 * source hint are being captured; an annotation then would carry one page's markup under another page's address, so
 * an external page's text could pass as the user's own. The capture is dropped instead. Fakes only the platform.
 */
import { describe, expect, it } from "vitest";
import { fakeImage } from "./browser-fakes.ts";
import { OVERLAY_WORLD } from "@featra/client/annotate";
import { pick, settle, setup } from "./annotator-fakes.ts";

const EXTERNAL = "https://example.com/shop";
const LOCAL = "http://localhost:5173/";

describe("a pick whose page navigates while it is captured", () => {
  it("is dropped when the page loads another document, here the user's own dev server", async () => {
    const t = setup();
    t.go(EXTERNAL);
    await t.start();
    t.capture.mockImplementationOnce(async () => {
      t.go(LOCAL);
      t.page.emit("did-navigate");
      return fakeImage().toDataURL();
    });
    t.report(pick());
    await settle();
    expect(t.capture).toHaveBeenCalledOnce();
    expect(t.last().list).toEqual([]);
    expect(t.last().capturing).toBe(false);
    expect(t.logs).toContain("Annotate dropped a pick: the page changed while it was captured.");
  });

  it("is dropped when Featra's world in the page is made again, as a new document makes it", async () => {
    const t = setup();
    t.go(EXTERNAL);
    await t.start();
    t.capture.mockImplementationOnce(async () => {
      t.go(LOCAL);
      t.context(7, OVERLAY_WORLD, false);
      t.report({ type: "ready" }, 7);
      return fakeImage().toDataURL();
    });
    t.report(pick());
    await settle();
    expect(t.last().list).toEqual([]);
  });

  it("is kept with the address it was made on when nothing navigated", async () => {
    const t = setup();
    t.go(EXTERNAL);
    await t.start();
    t.capture.mockImplementationOnce(async () => {
      // The fragment changes without a new document: the same page.
      t.go(`${EXTERNAL}#reviews`);
      return fakeImage().toDataURL();
    });
    t.report(pick());
    await settle();
    expect(t.last().list.map((a) => a.url)).toEqual([EXTERNAL]);
  });
});
