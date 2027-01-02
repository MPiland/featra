import type { ComponentType, ReactNode } from "react";
import { CHAT_PANES, type ChatPaneId } from "../../chat-panes.ts";
import { FOLDER_CHANGES_COPY } from "@featra/work-format/folder-changes";
import type { ChatBridge } from "../../chats.ts";
import { shortcutOf } from "../../shortcuts.ts";
import { ChangesPane, type ChangesPaneProps } from "../changes/ChangesPane.tsx";
import { Button } from "../controls/Button.tsx";
import { ChangesIcon } from "../icons.tsx";
import { PaneHandle } from "../work/PaneHandle.tsx";
import type { SidePaneProps } from "../work/SidePane.tsx";

const ICONS: Record<ChatPaneId, ReactNode> = { changes: <ChangesIcon /> };
const RESIZE: Record<ChatPaneId, string> = { changes: FOLDER_CHANGES_COPY.resize };

/** The button in a chat's header that opens and closes one of its panes, with its shortcut in the tooltip. */
export function ChatPaneToggle(props: {
  pane: ChatPaneId;
  shown: boolean;
  /** The slot's element id, while the pane shows in it. */
  paneId: string;
  platform: string;
  onToggle: () => void;
}) {
  const { pane, shown, paneId, platform, onToggle } = props;
  const { title, shortcut } = CHAT_PANES[pane];
  return (
    <Button
      variant="ghost"
      size="sm"
      className="chat-pane-toggle"
      icon={ICONS[pane]}
      label={title}
      shortcut={shortcutOf(shortcut, platform)}
      tipAt="end"
      aria-expanded={shown}
      aria-controls={shown ? paneId : undefined}
      data-pane={pane}
      onClick={onToggle}
    />
  );
}

type ToolProps = Omit<ChangesPaneProps, "bridge"> & { chats: ChatBridge };

const ChangesTool = ({ chats, ...pane }: ToolProps) => <ChangesPane bridge={chats.changes} {...pane} />;

const PANES: Record<ChatPaneId, ComponentType<ToolProps>> = { changes: ChangesTool };

interface ChatToolPaneProps
  extends Pick<SidePaneProps, "layout" | "paneId" | "onClose">, Pick<ChangesPaneProps, "refusal"> {
  pane: ChatPaneId;
  focus: boolean;
  chats: ChatBridge;
  /** The open chat. */
  chat: string;
}

/** A pane about the chat's own work, in the slot and at the width the card pane has beside a chat (FEAT-14). */
export function ChatToolPane(props: ChatToolPaneProps) {
  const { pane, focus, chats, chat, refusal, layout, paneId, onClose } = props;
  const Pane = PANES[pane];
  return (
    <>
      <PaneHandle
        width={layout.width}
        split={layout.split}
        paneId={paneId}
        onMove={layout.onMove}
        onChoose={layout.choose}
        onClose={onClose}
        label={RESIZE[pane]}
      />
      <Pane
        chats={chats}
        id={chat}
        paneId={paneId}
        width={layout.width}
        focusOnOpen={focus}
        onClose={onClose}
        refusal={refusal}
      />
    </>
  );
}
