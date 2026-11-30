import type { ChatControlState, ControlChoice, SettingsChange } from "@featra/work-format/chat-controls";
import type { Role } from "@featra/work-format/roles";
import { CHAT_COPY } from "../../chats.ts";
import type { MenuNode } from "../../menu.ts";

/** One small menu in the row under the composer's box (STORY-82). */
export interface RowMenu {
  key: "model" | "mode" | "role";
  /** The button's accessible name: what it is and what is chosen ("Model: Opus · High"). */
  label: string;
  /** What the button shows. */
  text: string;
  /** The menu's name and the button's tooltip. */
  tip: string;
  nodes: MenuNode[];
}

/** A full-access choice says so in its name. */
const marked = (c: ControlChoice): ControlChoice =>
  c.fullAccess ? { value: c.value, label: `${c.label} (${CHAT_COPY.fullAccess})`, fullAccess: true } : c;

/** The choices of a control, with the value the chat runs with kept in the list even when the provider didn't list it. */
export function choices(list: readonly ControlChoice[], current: string): ControlChoice[] {
  const all = list.some((c) => c.value === current) ? list : [{ value: current, label: current }, ...list];
  return all.map(marked);
}

/** What the composer shows for `value`: its choice's label, or the value itself when the provider didn't list it. */
export const labelOf = (list: readonly ControlChoice[] | undefined, value: string) =>
  list?.find((c) => c.value === value)?.label ?? value;

/** One radio item per choice; picking one changes that one setting. */
function radios(
  key: keyof SettingsChange,
  list: readonly ControlChoice[],
  current: string,
  pick: (change: SettingsChange) => void,
): MenuNode[] {
  return list.map((c) => ({
    kind: "radio",
    id: `${key}:${c.value}`,
    label: c.label,
    checked: c.value === current,
    onSelect: () => pick({ [key]: c.value }),
  }));
}

/**
 * The model menu: the provider's models, then its effort levels in their own section, shown together on the button as
 * "Opus · High". A control the provider has no choices for (an empty list) isn't in it; with neither, there's no menu.
 */
function modelMenu(state: ChatControlState, pick: (change: SettingsChange) => void): RowMenu | null {
  const { controls, settings } = state;
  const models = controls.models.length ? choices(controls.models, settings.model) : [];
  const efforts = controls.efforts.length ? choices(controls.efforts, settings.effort) : [];
  if (!models.length && !efforts.length) return null;
  const nodes: MenuNode[] = [];
  if (models.length) {
    nodes.push({
      kind: "group",
      id: "models",
      label: CHAT_COPY.model,
      items: radios("model", models, settings.model, pick),
    });
  }
  if (models.length && efforts.length) nodes.push({ kind: "separator", id: "model-sep" });
  if (efforts.length) {
    nodes.push({
      kind: "group",
      id: "efforts",
      label: CHAT_COPY.effort,
      items: radios("effort", efforts, settings.effort, pick),
    });
  }
  const text = [
    models.length ? labelOf(models, settings.model) : "",
    efforts.length ? labelOf(efforts, settings.effort) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  // With no models, it is the effort menu alone, and named so.
  const name = models.length ? CHAT_COPY.model : CHAT_COPY.effort;
  return { key: "model", label: `${name}: ${text}`, text, tip: models.length ? CHAT_COPY.modelMenu : name, nodes };
}

/**
 * The menus of the row under the composer's box, in order: the model menu, Mode, then Role. Each is in the provider's own
 * names, and a change applies from the next turn. Role is offered only when the chat's agent has another role to change to.
 */
export function rowMenus(
  state: ChatControlState,
  roles: readonly Role[],
  pick: (change: SettingsChange) => void,
): RowMenu[] {
  const { controls, settings } = state;
  const menus: RowMenu[] = [];
  const model = modelMenu(state, pick);
  if (model) menus.push(model);
  if (controls.modes.length) {
    const modes = choices(controls.modes, settings.mode);
    const text = labelOf(modes, settings.mode);
    menus.push({
      key: "mode",
      label: `${CHAT_COPY.mode}: ${text}`,
      text,
      tip: CHAT_COPY.mode,
      nodes: radios("mode", modes, settings.mode, pick),
    });
  }
  if (roles.length > 1) {
    const list = roles.map((r) => ({ value: r.id, label: r.name }));
    const text = labelOf(list, settings.role);
    menus.push({
      key: "role",
      label: `${CHAT_COPY.role}: ${text}`,
      text,
      tip: CHAT_COPY.role,
      nodes: radios("role", list, settings.role, pick),
    });
  }
  return menus;
}
