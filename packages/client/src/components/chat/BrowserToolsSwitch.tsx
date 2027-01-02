import { useEffect, useState } from "react";
import { CHAT_COPY, type ChatBridge } from "../../chats.ts";
import { BrowserToolsIcon } from "../icons.tsx";
import { HeadButton } from "./HeadButton.tsx";

/**
 * The chat header's switch for its agent's browser tools (STORY-40): pressed while the agent has them, and saying On or Off. It starts as the
 * project's setting says; switched here, it holds for this chat alone. Off, the agent isn't given the tools at all.
 */
export function BrowserToolsSwitch({
  chats,
  id,
  onError,
}: {
  chats: ChatBridge;
  id: string;
  onError: (error: string | null) => void;
}) {
  // The chat's state as the server last said it; another chat's isn't shown while this one's loads.
  const [said, setSaid] = useState<{ id: string; on: boolean } | null>(null);
  const on = said?.id === id ? said.on : null;
  const { browserTools } = chats;
  useEffect(() => {
    const live = { now: true };
    void browserTools?.(id).then((r) => {
      if (live.now && r.ok) setSaid({ id, on: r.on });
    });
    return () => {
      live.now = false;
    };
  }, [browserTools, id]);
  if (!browserTools || on === null) return null;
  return (
    <HeadButton
      className="browser-tools-switch"
      aria-pressed={on}
      icon={<BrowserToolsIcon />}
      words={CHAT_COPY.browserTools}
      onClick={() => {
        onError(null);
        void browserTools(id, !on).then((r) => (r.ok ? setSaid({ id, on: r.on }) : onError(r.error)));
      }}
    >
      <span className="browser-tools-state">{on ? CHAT_COPY.switchOn : CHAT_COPY.switchOff}</span>
    </HeadButton>
  );
}
