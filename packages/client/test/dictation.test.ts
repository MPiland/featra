/**
 * STORY-85: how the mic starts dictation on each OS (ADR 0059). macOS lets an app start Dictation, and the mic says
 * where to turn it on in case it is off; Windows starts voice
 * typing only on the user's Win+H, so the mic says so; Linux and a browser tab have no built-in dictation, so no mic.
 */
import { describe, expect, it } from "vitest";
import { DICTATION_COPY, dictationBridge, dictationWay } from "../src/dictation.ts";

describe("dictationWay: the mic's way on each OS", () => {
  it("starts Dictation on macOS, with one short line on where to turn it on", () => {
    expect(dictationWay("darwin")).toEqual({ kind: "start", hint: "Dictation off? Turn it on in Keyboard settings" });
    expect(DICTATION_COPY.macHint).not.toContain("\n");
  });

  it("says how on Windows, in one short line", () => {
    expect(dictationWay("win32")).toEqual({ kind: "hint", hint: "Press Win+H to dictate" });
    expect(DICTATION_COPY.windowsHint).not.toContain("\n");
  });

  it("has none on Linux, in a browser tab or on any other OS", () => {
    for (const platform of ["linux", "web", "freebsd", "openbsd", "sunos", "aix", ""])
      expect(dictationWay(platform), platform).toBeNull();
  });
});

/** The host's call to the OS. */
const start = () => {};

describe("dictationBridge: what the host offers the mic", () => {
  it("offers the OS's way and its start call where there is dictation, and nothing where there is none", () => {
    expect(dictationBridge("darwin", start)).toEqual({ way: dictationWay("darwin"), start });
    expect(dictationBridge("win32", start)).toEqual({ way: dictationWay("win32"), start });
    expect(dictationBridge("linux", start)).toBeUndefined();
    expect(dictationBridge("web", start)).toBeUndefined();
  });
});
