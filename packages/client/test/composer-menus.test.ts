/** STORY-82: the rules of the menus in the row under the composer's box, on the real `rowMenus`. */
import { describe, expect, it, vi } from "vitest";
import type { ChatControlState, ChatControls, SettingsChange } from "@featra/work-format/chat-controls";
import { BUILT_IN_ROLES } from "@featra/work-format/roles";
import { CHAT_COPY } from "../src/chats.ts";
import { rowMenus } from "../src/components/chat/composer-menus.ts";
import type { MenuNode } from "../src/menu.ts";
import { CLAUDE_CONTROLS } from "./chat-controls-fake.ts";

const SETTINGS = { role: "developer", model: "sonnet", effort: "high", mode: "default" };
const state = (controls: Partial<ChatControls> = {}, settings = {}): ChatControlState => ({
  controls: { ...CLAUDE_CONTROLS, ...controls },
  settings: { ...SETTINGS, ...settings },
});
const two = BUILT_IN_ROLES.filter((r) => r.id === "developer" || r.id === "qa");
const pick = () => vi.fn<(change: SettingsChange) => void>();

/** Each node as one line: a group's name and its items, or an item's label with a tick when checked. */
const shape = (nodes: readonly MenuNode[]): string[] =>
  nodes.flatMap((n) => {
    if (n.kind === "group") return [`[${n.label}]`, ...shape(n.items)];
    if (n.kind === "separator") return ["---"];
    if (n.kind === "radio") return [`${n.label}${n.checked ? " ✓" : ""}`];
    return [n.label];
  });

const leaves = (nodes: readonly MenuNode[]): Extract<MenuNode, { kind: "radio" }>[] =>
  nodes.flatMap((n) => (n.kind === "group" ? leaves(n.items) : n.kind === "radio" ? [n] : []));

describe("the row's menus", () => {
  it("come in order: the model menu, Mode, then Role", () => {
    expect(rowMenus(state(), two, pick()).map((m) => m.key)).toEqual(["model", "mode", "role"]);
  });

  it("put the models, then the effort levels in their own section, in one menu named for both", () => {
    const [model] = rowMenus(state(), two, pick());
    expect(model).toMatchObject({ label: "Model: Sonnet · High", text: "Sonnet · High", tip: CHAT_COPY.modelMenu });
    expect(shape(model!.nodes)).toEqual([
      "[Model]",
      "Sonnet ✓",
      "Opus",
      "Haiku",
      "---",
      "[Effort]",
      "Low",
      "Medium",
      "High ✓",
    ]);
  });

  it("show each choice's label, and send its value", () => {
    const changes = pick();
    const controls = {
      models: [{ value: "opus[1m]", label: "Opus 1M" }],
      efforts: [{ value: "xhigh", label: "Extra high" }],
    };
    const [model] = rowMenus(state(controls, { model: "opus[1m]", effort: "xhigh" }), two, changes);
    expect(model).toMatchObject({ label: "Model: Opus 1M · Extra high", text: "Opus 1M · Extra high" });
    expect(shape(model!.nodes)).toEqual(["[Model]", "Opus 1M ✓", "---", "[Effort]", "Extra high ✓"]);
    for (const item of leaves(model!.nodes)) item.onSelect();
    expect(changes.mock.calls.map(([c]) => c)).toEqual([{ model: "opus[1m]" }, { effort: "xhigh" }]);
  });

  it("change one value per pick", () => {
    const changes = pick();
    const [model, mode, role] = rowMenus(state(), two, changes);
    for (const menu of [model, mode, role]) for (const item of leaves(menu!.nodes)) item.onSelect();
    const keys = changes.mock.calls.map(([c]) => Object.keys(c));
    expect(keys.every((k) => k.length === 1)).toBe(true);
    expect(changes.mock.calls.map(([c]) => c)).toContainEqual({ model: "opus" });
    expect(changes.mock.calls.map(([c]) => c)).toContainEqual({ effort: "low" });
    expect(changes.mock.calls.map(([c]) => c)).toContainEqual({ mode: "plan" });
    expect(changes.mock.calls.map(([c]) => c)).toContainEqual({ role: "qa" });
  });

  it("keep a value the provider didn't list, first and checked", () => {
    const [model] = rowMenus(state({}, { model: "claude-custom" }), two, pick());
    expect(model!.text).toBe("claude-custom · High");
    expect(shape(model!.nodes).slice(0, 2)).toEqual(["[Model]", "claude-custom ✓"]);
  });

  it("hold only the effort levels when the provider has no models, named for effort", () => {
    const [model] = rowMenus(state({ models: [] }), two, pick());
    expect(model).toMatchObject({ key: "model", label: "Effort: High", text: "High", tip: CHAT_COPY.effort });
    expect(shape(model!.nodes)).toEqual(["[Effort]", "Low", "Medium", "High ✓"]);
  });

  it("hold only the models when the provider has no effort levels", () => {
    const [model] = rowMenus(state({ efforts: [] }), two, pick());
    expect(model).toMatchObject({ label: "Model: Sonnet", text: "Sonnet", tip: CHAT_COPY.modelMenu });
    expect(shape(model!.nodes)).toEqual(["[Model]", "Sonnet ✓", "Opus", "Haiku"]);
  });

  it("leave out the model menu and Mode when the provider has none of them", () => {
    const menus = rowMenus(state({ models: [], efforts: [], modes: [] }), two, pick());
    expect(menus.map((m) => m.key)).toEqual(["role"]);
  });

  it("offer Role only when the chat's agent has another role to change to", () => {
    const one = two.filter((r) => r.id === "developer");
    expect(rowMenus(state(), one, pick()).map((m) => m.key)).toEqual(["model", "mode"]);
    expect(rowMenus(state(), [], pick()).map((m) => m.key)).toEqual(["model", "mode"]);
  });

  it("mark a full-access mode in its name, on the menu and the button", () => {
    const [, mode] = rowMenus(state({}, { mode: "bypassPermissions" }), two, pick());
    expect(mode).toMatchObject({ label: `Mode: Bypass permissions (${CHAT_COPY.fullAccess})`, tip: CHAT_COPY.mode });
    expect(shape(mode!.nodes)).toEqual(["Ask", "Plan", `Bypass permissions (${CHAT_COPY.fullAccess}) ✓`]);
  });
});
