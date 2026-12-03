/**
 * STORY-85: the desktop's seam to the OS's dictation (ADR 0059). Only the OS is faked: the call that sends a responder
 * action, and the session that answers the page's permission requests.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { guardWindowSession, START_DICTATION, startDictation, windowMayHave } from "../src/dictation.ts";

/** An OS that records the actions sent to it. */
const os = (platform: string) => {
  const sent: string[] = [];
  return { sent, platform, sendAction: (action: string) => void sent.push(action) };
};

describe("startDictation: the mic asks the OS to dictate", () => {
  it("sends macOS the Edit menu's Start Dictation action, once, and nothing else", () => {
    const mac = os("darwin");
    expect(startDictation(mac)).toBe(true);
    expect(mac.sent).toEqual([START_DICTATION]);
    expect(START_DICTATION).toBe("startDictation:");
  });

  it("sends nothing where the OS doesn't let an app start it, or has no dictation", () => {
    for (const platform of ["win32", "linux", "web"]) {
      const other = os(platform);
      expect(startDictation(other), platform).toBe(false);
      expect(other.sent, platform).toEqual([]);
    }
  });
});

describe("guardWindowSession: Featra never hears the user itself (AC5)", () => {
  it("refuses the page the microphone and camera, and grants what Electron grants by default", () => {
    expect(windowMayHave("media")).toBe(false);
    for (const permission of ["clipboard-sanitized-write", "fullscreen", "notifications", "pointerLock"])
      expect(windowMayHave(permission), permission).toBe(true);
  });

  it("answers the window's permission requests with that rule", () => {
    let handler: ((contents: unknown, permission: string, decide: (granted: boolean) => void) => void) | undefined;
    guardWindowSession({ setPermissionRequestHandler: (h) => void (handler = h), setPermissionCheckHandler: () => {} });
    const answer = (permission: string) => {
      const given: boolean[] = [];
      handler!(null, permission, (granted) => void given.push(granted));
      return given;
    };
    expect(answer("media")).toEqual([false]);
    expect(answer("fullscreen")).toEqual([true]);
  });

  it("answers the page's checks of what it has with that rule too, so the mic never reads as granted", () => {
    let check: ((contents: unknown, permission: string) => boolean) | undefined;
    guardWindowSession({ setPermissionRequestHandler: () => {}, setPermissionCheckHandler: (h) => void (check = h) });
    expect(check!(null, "media")).toBe(false);
    expect(check!(null, "fullscreen")).toBe(true);
  });

  it("has no code that records audio or calls a speech service, in the window or the desktop", () => {
    const roots = ["../src", "../../../packages/client/src"].map((r) => fileURLToPath(new URL(r, import.meta.url)));
    const sources = roots.flatMap((root) =>
      readdirSync(root, { recursive: true, encoding: "utf8" })
        .filter((f) => /\.(ts|tsx|mts|cts)$/.test(f))
        .map((f) => ({ file: join(root, f), text: readFileSync(join(root, f), "utf8") })),
    );
    expect(sources.length).toBeGreaterThan(100);
    const hearing = /getUserMedia|MediaRecorder|SpeechRecognition|AudioContext|createMediaStreamSource/;
    expect(sources.filter((s) => hearing.test(s.text)).map((s) => s.file)).toEqual([]);
  });
});
