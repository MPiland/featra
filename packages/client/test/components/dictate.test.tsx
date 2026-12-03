/**
 * STORY-85 in the chat view, through the real App: the mic before Send in the composer's box (AC1); a click puts the
 * cursor back in the box and asks the OS to start dictating there (AC2), or, where the OS doesn't let an app, says how
 * in one line (AC3); the words land at the cursor and nothing is sent until Send (AC4); and the mic never asks for the
 * microphone or a speech service itself (AC5). Only the host is faked: its OS (`dictateOn`, by the product's own rule)
 * and its call to the OS, which records the field that had focus. The desktop's side is proved in apps/desktop.
 */
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CHAT_COPY } from "../../src/chats.ts";
import { DICTATION_COPY } from "../../src/dictation.ts";
import { renderApp } from "../harness.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "mediaDevices");
});

/** A chat in the app, on a host whose OS is `os`; none for a host without dictation. */
async function chatting(os?: string) {
  const app = renderApp({ dictateOn: os });
  await app.user.click(screen.getByRole("button", { name: CHAT_COPY.newChat }));
  const dialog = await screen.findByRole("dialog", { name: CHAT_COPY.newChat });
  await app.user.click(await within(dialog).findByRole("button", { name: /^Developer/ }));
  const chat = await screen.findByRole("region", { name: "Developer" });
  await within(chat).findByRole("button", { name: /^Model:/ });
  const field = within(chat).getByRole<HTMLTextAreaElement>("textbox", { name: CHAT_COPY.composer });
  const box = field.closest<HTMLElement>(".composer-box")!;
  const mic = () => within(box).getByRole("button", { name: DICTATION_COPY.dictate });
  const hint = () => box.querySelector<HTMLElement>(".composer-hint");
  return { ...app, chat, field, box, mic, hint };
}

const endSlot = (box: HTMLElement) => box.querySelector<HTMLElement>('[data-slot="end"]')!;
const starts = (calls: string[]) => calls.filter((c) => c.startsWith("dictation."));
const sends = (calls: string[]) => calls.filter((c) => c.startsWith("chat.send"));

describe("AC1: on Windows and macOS the mic sits in the box next to Send, with a name and a tooltip; not on Linux", () => {
  it("shows the mic right before Send in the box's end slot, an icon button with its name as its tooltip", async () => {
    for (const os of ["win32", "darwin"]) {
      const { box, mic } = await chatting(os);
      const buttons = within(endSlot(box)).getAllByRole("button");
      expect(
        buttons.map((b) => b.getAttribute("aria-label")),
        os,
      ).toEqual([DICTATION_COPY.dictate, CHAT_COPY.send]);
      expect(mic().getAttribute("data-tip")).toBe(DICTATION_COPY.dictate);
      expect(mic().getAttribute("data-variant")).toBe("ghost");
      expect(mic().className).toContain("tip-above");
      expect(mic().querySelector('svg[data-icon="mic"]')).toBeTruthy();
      expect(mic().textContent).toBe("");
      cleanup();
    }
  });

  it("offers no mic on Linux, or where the host has no dictation", async () => {
    for (const os of ["linux", undefined]) {
      const { box } = await chatting(os);
      expect(within(box).queryByRole("button", { name: DICTATION_COPY.dictate }), String(os)).toBeNull();
      expect(box.querySelector(".composer-hint")).toBeNull();
      cleanup();
    }
  });
});

describe("AC2: a click focuses the box and starts the OS's dictation where an app can", () => {
  it("puts the cursor back in the box where it was, then asks macOS to dictate there, and says where to turn it on", async () => {
    const { user, field, mic, hint, calls } = await chatting("darwin");
    await user.type(field, "Fix the bug");
    field.setSelectionRange(8, 8);
    await user.click(mic());
    expect(document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(8);
    expect(starts(calls)).toEqual([`dictation.start:${CHAT_COPY.composer}`]);
    // Featra can't see whether Dictation started, so the line says where to turn it on if it is off.
    expect(hint()?.textContent).toBe("Dictation off? Turn it on in Keyboard settings");
    expect(hint()?.getAttribute("aria-live")).toBe("polite");
  });
});

describe("AC3: where the OS can't be started by an app, the mic says how in one short line", () => {
  it("focuses the box and shows how to start Windows voice typing, asking the OS nothing", async () => {
    const { user, field, mic, hint, calls } = await chatting("win32");
    await user.click(mic());
    expect(document.activeElement).toBe(field);
    expect(hint()?.getAttribute("aria-live")).toBe("polite");
    expect(hint()?.textContent).toBe("Press Win+H to dictate");
    expect(hint()?.nextElementSibling).toBe(mic());
    expect(starts(calls)).toEqual([]);
  });

  it("takes the line away once the words come in, or with Send", async () => {
    const { user, field, box, mic, hint } = await chatting("win32");
    await user.click(mic());
    await user.keyboard("hello");
    expect(hint()?.textContent).toBe("");
    await user.click(mic());
    expect(hint()?.textContent).toBe(DICTATION_COPY.windowsHint);
    await user.click(within(box).getByRole("button", { name: CHAT_COPY.send }));
    expect(hint()?.textContent).toBe("");
    expect(field.value).toBe("");
  });

  it("reads the line out again on a second click, and holds it whole in its title for a narrow box", async () => {
    for (const os of ["win32", "darwin"]) {
      const { user, mic, hint } = await chatting(os);
      await user.click(mic());
      const first = hint()!.firstElementChild;
      const text = first?.textContent;
      expect(text, os).toBeTruthy();
      expect(hint()!.title, os).toBe(text);
      await user.click(mic());
      const again = hint()!.firstElementChild;
      expect(again, os).not.toBe(first);
      expect(again?.textContent, os).toBe(text);
      expect(hint()!.textContent, os).toBe(text);
      cleanup();
    }
  });

  it("keeps the chat's one status: the line is read out, but is no second status beside the chat's own", async () => {
    const without = await chatting();
    const statuses = within(without.chat).queryAllByRole("status").length;
    cleanup();
    for (const os of ["win32", "darwin"]) {
      const { user, chat, mic } = await chatting(os);
      expect(within(chat).queryAllByRole("status"), os).toHaveLength(statuses);
      await user.click(mic());
      expect(within(chat).queryAllByRole("status"), os).toHaveLength(statuses);
      cleanup();
    }
  });
});

describe("AC4: dictated text goes into the box at the cursor and is never sent on its own", () => {
  it("takes the words where the cursor was, and sends nothing until Send", async () => {
    for (const os of ["darwin", "win32"]) {
      const { user, field, box, mic, calls } = await chatting(os);
      await user.type(field, "Fix the bug");
      field.setSelectionRange(8, 8);
      await user.click(mic());
      // The OS types the dictated words into the focused box, as typing does.
      await user.keyboard("nasty ");
      expect(field.value, os).toBe("Fix the nasty bug");
      expect(sends(calls), os).toEqual([]);
      await user.click(within(box).getByRole("button", { name: CHAT_COPY.send }));
      expect(sends(calls), os).toEqual(["chat.send:chat-1:Fix the nasty bug"]);
      cleanup();
    }
  });
});

describe("AC5: Featra records no audio, downloads nothing and calls no model", () => {
  it("never asks the page for the microphone or a speech service, on either OS", async () => {
    const getUserMedia = vi.fn<() => Promise<unknown>>();
    const speech = vi.fn<() => void>();
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
    vi.stubGlobal("SpeechRecognition", speech);
    vi.stubGlobal("webkitSpeechRecognition", speech);
    for (const os of ["darwin", "win32"]) {
      const { user, mic } = await chatting(os);
      await user.click(mic());
      cleanup();
    }
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(speech).not.toHaveBeenCalled();
  });
});
