import { useId } from "react";
import type { SettingsChange } from "@featra/work-format/chat-controls";
import { MenuButton } from "../controls/MenuButton.tsx";
import { ChevronDownIcon } from "../icons.tsx";
import { rowMenus } from "./composer-menus.ts";
import type { ChatControlsModel } from "./use-chat-controls.ts";

/**
 * The session controls in the row under the composer's box (STORY-82): one model menu (model and effort), Mode and
 * Role, each a small menu of the provider's choices, under their labels. Each opens on what is chosen; a change applies
 * from the next turn, and one pick changes one value.
 */
export function ComposerControls({
  model,
  onError,
}: {
  model: ChatControlsModel;
  onError: (why: string | null) => void;
}) {
  const id = useId();
  const { state, roles, change } = model;
  if (!state) return null;
  const pick = (next: SettingsChange) => {
    onError(null);
    void change(next).then(onError);
  };
  return (
    <div className="composer-controls">
      {rowMenus(state, roles, pick).map((menu) => (
        <MenuButton
          key={menu.key}
          id={`${id}-${menu.key}`}
          label={menu.label}
          menuLabel={menu.tip}
          tip={menu.tip}
          nodes={menu.nodes}
          className="composer-menu tip-above"
          menuClassName="up"
          openOnChecked
        >
          <span className="composer-menu-text">{menu.text}</span>
          <ChevronDownIcon />
        </MenuButton>
      ))}
    </div>
  );
}
