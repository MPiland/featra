/**
 * STORY-82 in the chat view, through the real App: one framed box with Send inside it, Stop in Send's place while the
 * agent works, slots kept for FEAT-22, and the session controls in one small row under the box, with one model menu.
 * The host's server is faked (chat-server.ts, chat-controls-fake.ts); what a change does to the next turn is proved in
 * packages/server and apps/desktop/e2e/composer.spec.ts.
 */
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BUILT_IN_ROLES } from "@featra/work-format/roles";
import { CHAT_COPY } from "../../src/chats.ts";
import { labelOf } from "../../src/components/chat/composer-menus.ts";
import { CLAUDE_CONTROLS } from "../chat-server.ts";
import { renderApp } from "../harness.tsx";

afterEach(cleanup);

const DEV = BUILT_IN_ROLES.find((r) => r.id === "developer")!;
/** The developer's model and effort, under the labels the provider gave them ("Sonnet", "High"). */
const MODEL = labelOf(CLAUDE_CONTROLS.models, DEV.model);
const EFFORT = labelOf(CLAUDE_CONTROLS.efforts, DEV.effort);

async function chatting() {
  const app = renderApp();
  await app.user.click(screen.getByRole("button", { name: CHAT_COPY.newChat }));
  const dialog = await screen.findByRole("dialog", { name: CHAT_COPY.newChat });
  await app.user.click(await within(dialog).findByRole("button", { name: /^Developer/ }));
  const chat = await screen.findByRole("region", { name: "Developer" });
  await within(chat).findByRole("button", { name: /^Model:/ });
  const field = within(chat).getByRole<HTMLTextAreaElement>("textbox", { name: CHAT_COPY.composer });
  const box = field.closest<HTMLElement>(".composer-box")!;
  const form = field.closest("form")!;
  return { ...app, chat, field, box, form };
}

const slot = (box: HTMLElement, at: "start" | "end") => box.querySelector<HTMLElement>(`[data-slot="${at}"]`)!;
const names = (els: Iterable<Element>) => [...els].map((el) => el.getAttribute("aria-label"));
const items = (group: HTMLElement) => within(group).getAllByRole("menuitemradio");

/** Opens the model menu. */
async function open(app: Awaited<ReturnType<typeof chatting>>) {
  await app.user.click(within(app.chat).getByRole("button", { name: /^Model:/ }));
  return within(app.chat).getByRole("menu", { name: CHAT_COPY.modelMenu });
}

describe("AC1: the composer is one framed box, with Send inside at its bottom right", () => {
  it("holds the text first, then a foot whose right end is Send", async () => {
    const { box, field } = await chatting();
    expect(box.firstElementChild).toBe(field);
    // The text's ring is drawn round the box: the text names it, and nothing else in the box needs a marker.
    expect(field.closest(field.dataset.focusFrame!)).toBe(box);
    expect(box.querySelectorAll("[data-focus-frame]")).toHaveLength(1);
    const foot = box.lastElementChild!;
    expect(foot.className).toBe("composer-foot");
    expect(foot.lastElementChild).toBe(slot(box, "end"));
    expect(slot(box, "end").lastElementChild).toBe(within(box).getByRole("button", { name: CHAT_COPY.send }));
  });
});

describe("AC2: Send is a round icon button with a name; Stop takes its place while the agent works", () => {
  it("is an icon with a name and a tooltip, and no text", async () => {
    const { box } = await chatting();
    const send = within(box).getByRole("button", { name: CHAT_COPY.send });
    expect(send.className).toBe("button icon composer-send tip-above tip-end");
    expect(send.getAttribute("data-variant")).toBe("primary");
    expect(send.getAttribute("data-tip")).toBe(CHAT_COPY.send);
    expect(send.querySelector('svg[data-icon="send"]')).toBeTruthy();
    expect(send.textContent).toBe("");
  });

  it("becomes Stop in the same place while a turn runs, and Send again once it ends", async () => {
    const { user, chats, box, field, calls } = await chatting();
    await user.type(field, "hi{Enter}");
    const stop = within(slot(box, "end")).getByRole("button", { name: CHAT_COPY.stop });
    expect(stop.getAttribute("data-tip")).toBe(CHAT_COPY.stop);
    expect(stop.querySelector('svg[data-icon="stop"]')).toBeTruthy();
    expect(within(box).queryByRole("button", { name: CHAT_COPY.send })).toBeNull();
    await user.click(stop);
    expect(calls).toContain("chat.stop:chat-1");
    chats.emit("chat-1", { type: "turn-end", outcome: "stopped" });
    expect(slot(box, "end").lastElementChild).toBe(within(box).getByRole("button", { name: CHAT_COPY.send }));
  });
});

describe("AC3: Enter sends, Shift+Enter adds a line, and Send is off while the box is empty", () => {
  it("turns Send on once there is text, and off again when it's cleared", async () => {
    const { user, box, field, calls } = await chatting();
    const send = () => within(box).getByRole<HTMLButtonElement>("button", { name: CHAT_COPY.send });
    expect(send().disabled).toBe(true);
    await user.type(field, "a");
    expect(send().disabled).toBe(false);
    await user.clear(field);
    expect(send().disabled).toBe(true);
    await user.type(field, "by click");
    await user.click(send());
    expect(calls).toContain("chat.send:chat-1:by click");
  });

  it("keeps the user in the text after Send is clicked, to write the next message", async () => {
    const { user, box, field } = await chatting();
    await user.type(field, "by click");
    await user.click(within(box).getByRole("button", { name: CHAT_COPY.send }));
    expect(document.activeElement).toBe(field);
    await user.keyboard("next");
    expect(field.value).toBe("next");
  });
});

describe("AC4: the box keeps a slot for + and one for the mic, with no dead buttons", () => {
  it("has an empty slot at the foot's left, and only Send at its right", async () => {
    const { box } = await chatting();
    expect(slot(box, "start").childElementCount).toBe(0);
    expect(names(slot(box, "end").children)).toEqual([CHAT_COPY.send]);
    expect(names(within(box).getAllByRole("button"))).toEqual([CHAT_COPY.send]);
  });
});

describe("AC5: one small row under the box holds the model menu, Mode, Role and the context meter", () => {
  it("lists them in that order, after the box, with no Effort control of its own", async () => {
    const { chat, chats, box, form } = await chatting();
    chats.emit("chat-1", { type: "usage", used: 12_345, window: 200_000 });
    const row = form.querySelector<HTMLElement>(".composer-row")!;
    expect(box.nextElementSibling).toBe(row);
    expect(names(within(row).getAllByRole("button"))).toEqual([
      `${CHAT_COPY.model}: ${MODEL} · ${EFFORT}`,
      `${CHAT_COPY.mode}: Ask`,
      `${CHAT_COPY.role}: ${DEV.name}`,
    ]);
    expect(row.lastElementChild?.className).toBe("context-meter");
    expect(within(row).getByRole("meter", { name: CHAT_COPY.context })).toBeTruthy();
    expect(within(chat).queryByRole("button", { name: /^Effort:/ })).toBeNull();
  });
});

describe("AC6: the model menu shows the model and effort together, and lists models, then effort levels", () => {
  it("shows both on its button, with a tooltip", async () => {
    const { chat } = await chatting();
    const button = within(chat).getByRole("button", { name: /^Model:/ });
    expect(button.textContent).toBe(`${MODEL} · ${EFFORT}`);
    expect(button.getAttribute("data-tip")).toBe(CHAT_COPY.modelMenu);
  });

  it("lists the provider's models, then its effort levels in their own section, the chosen ones checked", async () => {
    const app = await chatting();
    const menu = await open(app);
    const groups = within(menu).getAllByRole("group");
    expect(names(groups)).toEqual([CHAT_COPY.model, CHAT_COPY.effort]);
    expect(items(groups[0]!).map((i) => i.textContent)).toEqual(CLAUDE_CONTROLS.models.map((c) => c.label));
    expect(items(groups[1]!).map((i) => i.textContent)).toEqual(CLAUDE_CONTROLS.efforts.map((c) => c.label));
    const checked = within(menu)
      .getAllByRole("menuitemradio", { checked: true })
      .map((i) => i.textContent);
    expect(checked).toEqual([MODEL, EFFORT]);
    expect(document.activeElement).toBe(items(groups[0]!)[0]);
  });

  it("changes only the model on a model pick, and only the effort on an effort pick", async () => {
    const app = await chatting();
    await app.user.click(within(await open(app)).getByRole("menuitemradio", { name: "Opus" }));
    expect(within(app.chat).getByRole("button", { name: /^Model:/ }).textContent).toBe(`Opus · ${EFFORT}`);
    await app.user.click(within(await open(app)).getByRole("menuitemradio", { name: "Low" }));
    expect(within(app.chat).getByRole("button", { name: /^Model:/ }).textContent).toBe("Opus · Low");
    expect(app.calls.filter((c) => c.startsWith("chat.configure"))).toEqual([
      'chat.configure:chat-1:{"model":"opus"}',
      'chat.configure:chat-1:{"effort":"low"}',
    ]);
  });

  it("moves through both sections with the arrow keys, and Escape closes it back to its button", async () => {
    const app = await chatting();
    const menu = await open(app);
    const all = within(menu).getAllByRole("menuitemradio");
    await app.user.keyboard("{End}");
    expect(document.activeElement).toBe(all.at(-1));
    await app.user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(all[0]);
    await app.user.keyboard("{ArrowUp}{ArrowUp}");
    expect(document.activeElement).toBe(all.at(-2));
    await app.user.keyboard("{Escape}");
    expect(within(app.chat).queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(within(app.chat).getByRole("button", { name: /^Model:/ }));
  });

  it("opens on what is chosen, and Up on its button opens it on its last item", async () => {
    const app = await chatting();
    await app.user.click(within(await open(app)).getByRole("menuitemradio", { name: "Opus" }));
    const button = within(app.chat).getByRole("button", { name: /^Model:/ });
    await app.user.click(button);
    expect(document.activeElement).toBe(within(app.chat).getByRole("menuitemradio", { name: "Opus" }));
    await app.user.keyboard("{Escape}{ArrowUp}");
    const all = within(within(app.chat).getByRole("menu")).getAllByRole("menuitemradio");
    expect(document.activeElement).toBe(all.at(-1));
    expect(all.at(-1)?.textContent).toBe(CLAUDE_CONTROLS.efforts.at(-1)?.label);
  });
});

describe("AC7: Role and Mode are small menus in the row, as before", () => {
  it("picks a mode and a role from their menus, each a change of its own", async () => {
    const { chat, user, calls } = await chatting();
    await user.click(within(chat).getByRole("button", { name: /^Mode:/ }));
    const modes = within(chat).getByRole("menu", { name: CHAT_COPY.mode });
    expect(
      within(modes)
        .getAllByRole("menuitemradio")
        .map((i) => i.textContent),
    ).toEqual(["Ask", "Plan", `Bypass permissions (${CHAT_COPY.fullAccess})`]);
    await user.click(within(modes).getByRole("menuitemradio", { name: "Plan" }));
    await user.click(within(chat).getByRole("button", { name: /^Role:/ }));
    await user.click(within(chat).getByRole("menuitemradio", { name: "QA" }));
    expect(calls.filter((c) => c.startsWith("chat.configure"))).toEqual([
      'chat.configure:chat-1:{"mode":"plan"}',
      'chat.configure:chat-1:{"role":"qa"}',
    ]);
    expect(await screen.findByRole("region", { name: "QA" })).toBeTruthy();
  });
});
