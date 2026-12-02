/**
 * STORY-84's edges in the chat view, through the real App and composer: an image that can't be read any more still
 * shows, by its name; the draft's files show even where nothing more can be attached; two attaches that finish together
 * both land; refusals that say the same thing each show; and the composer tells the host how large an image the chat's
 * agent takes, so a larger one is scaled down for it (ADR 0058). Only the host is faked (attach-fake.ts).
 */
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ATTACHMENT_COPY } from "@featra/work-format/attachment-files";
import { Composer } from "../../src/components/chat/Composer.tsx";
import { ComposerDraftsContext, createComposerDrafts } from "../../src/components/chat/composer-drafts.ts";
import { ATTACH_DIR } from "../attach-fake.ts";
import { binary, chatting, chipNames, chips, paste, picked, RULES, text } from "../attach-chat.ts";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const fileIcon = (el: Element | undefined) => el?.querySelector('svg[data-icon="file"]') ?? null;

describe("an attached image that can't be read (the host's reader gives nothing)", () => {
  it("shows in the composer as a file, by its name, and in the sent message too", async () => {
    // A picked file the fake host has no picture of: chat.image answers null, as for a file swept after a week.
    const { user, box, chat, field, calls } = await chatting({ rules: RULES, picks: [[picked("wide.png", "image")]] });
    await user.click(within(box).getByRole("button", { name: ATTACHMENT_COPY.attach }));
    await waitFor(() => expect(chipNames(box)).toEqual(["wide.png"]));
    await waitFor(() => expect(calls).toContain(`chat.image:${ATTACH_DIR}/picked/wide.png`));
    const [chip] = within(chips(box)!).getAllByRole("listitem");
    await waitFor(() => expect(fileIcon(chip)).toBeTruthy());
    expect(chip?.querySelector("img")).toBeNull();

    await user.type(field, "see{Enter}");
    const images = await within(chat).findByRole("list", { name: ATTACHMENT_COPY.images });
    await waitFor(() => expect(within(images).getByText("wide.png")).toBeTruthy());
    expect(fileIcon(within(images).getByRole("listitem"))).toBeTruthy();
    expect(within(images).queryByRole("button")).toBeNull();
  });
});

describe("the draft's files where nothing more can be attached", () => {
  it("still shows each, with Remove, so what Send sends is never hidden", async () => {
    const drafts = createComposerDrafts();
    drafts.set("c1", { text: "", annotations: [], files: [{ ...picked("notes.md"), path: "/a/notes.md" }] });
    render(
      <ComposerDraftsContext.Provider value={drafts}>
        <Composer chatId="c1" running={false} onSend={async () => null} onStop={() => {}} />
      </ComposerDraftsContext.Provider>,
    );
    const list = screen.getByRole("list", { name: ATTACHMENT_COPY.attachments });
    expect(within(list).getByText("notes.md")).toBeTruthy();
    expect(within(list).getByRole("button", { name: ATTACHMENT_COPY.remove("notes.md") })).toBeTruthy();
    expect(screen.queryByRole("button", { name: ATTACHMENT_COPY.attach })).toBeNull();
  });
});

describe("attaching", () => {
  it("keeps the files of two attaches that finish together", async () => {
    const { field, box } = await chatting();
    paste(field, [text("a.txt")]);
    paste(field, [text("b.txt")]);
    await waitFor(() => expect(chipNames(box)).toEqual(["a.txt", "b.txt"]));
  });

  it("shows each refusal, even two that say the same thing", async () => {
    const error = vi.spyOn(console, "error");
    const { field, chat } = await chatting();
    paste(field, [binary("tool.exe"), binary("tool.exe")]);
    const why = ATTACHMENT_COPY.kind("tool.exe", RULES.agent);
    await waitFor(() =>
      expect(
        within(chat)
          .getAllByRole("alert")
          .map((a) => a.textContent),
      ).toEqual([why, why]),
    );
    expect(error.mock.calls.flat().join("\n")).not.toMatch(/same key/);
  });

  it("tells the host how large an image the chat's agent takes", async () => {
    const fit = { maxSide: 2000, maxBytes: 3_750_000 };
    const { user, field, box, calls } = await chatting({ rules: { ...RULES, image: fit }, picks: [[]] });
    await user.click(within(box).getByRole("button", { name: ATTACHMENT_COPY.attach }));
    paste(field, [text("a.txt")]);
    await waitFor(() => expect(calls.filter((c) => c.startsWith("attach.fit:"))).toHaveLength(2));
    expect(calls).toContain(`attach.fit:${JSON.stringify(fit)}`);
  });
});
