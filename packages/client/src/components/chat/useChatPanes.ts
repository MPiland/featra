import { useCallback, useMemo, useState } from "react";
import type { ChatPaneControls, ChatPaneId } from "../../chat-panes.ts";
import { buildAppMenu, listShortcuts, type MenuContext } from "../../menu.ts";

/**
 * What the app knows of the open chat's panes, as the chat tells it (`onPanes`, null once it closes), so View and the
 * shortcuts can open and close them. No chat, nothing to toggle.
 */
export function useChatPanes() {
  const [panes, onPanes] = useState<ChatPaneControls | null>(null);
  const toggle = panes?.toggle;
  const toggleChatPane = useCallback((pane: ChatPaneId) => toggle?.(pane), [toggle]);
  return { chatPane: panes ? panes.shown : undefined, toggleChatPane, onPanes };
}

/**
 * The app menu, and every shortcut for Settings' page: that page shows with no chat open, so the list is read from the
 * menu as it is with one, or it would miss the panes'.
 */
export function useAppMenu(context: MenuContext) {
  const { platform, sidebarShown, fullScreen, canGoBack, canGoForward, chatPane, actions } = context;
  return useMemo(() => {
    const base = { platform, sidebarShown, fullScreen, canGoBack, canGoForward, actions };
    return {
      menu: buildAppMenu({ ...base, chatPane }),
      shortcuts: listShortcuts(buildAppMenu({ ...base, chatPane: null })),
    };
  }, [platform, sidebarShown, fullScreen, canGoBack, canGoForward, chatPane, actions]);
}
