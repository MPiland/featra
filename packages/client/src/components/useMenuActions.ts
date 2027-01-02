import { useMemo } from "react";
import type { FeatraBridge } from "../bridge.ts";
import type { MenuActions } from "../menu.ts";
import type { ProjectMenuActions } from "../project-menu.ts";
import { DEFAULT_ZOOM, zoomIn, zoomOut } from "../zoom.ts";

type AppDialog = "about" | "resetAppData" | "checkForUpdates" | "newChat";

/** What the app's own state gives the menu: the rest of its actions go straight to the host. */
export interface MenuWiring {
  projectActions: ProjectMenuActions;
  hasProject: boolean;
  open: MenuActions["open"];
  showKeyboardShortcuts: () => void;
  toggleSidebar: () => void;
  toggleChatPane: MenuActions["toggleChatPane"];
  setZoom: (f: (z: number) => number) => void;
  back: () => void;
  forward: () => void;
  setDialog: (dialog: AppDialog) => void;
}

/** The app menu's and the shortcuts' actions, kept stable while what they use is. */
export function useMenuActions(bridge: FeatraBridge, wiring: MenuWiring): MenuActions {
  const {
    projectActions,
    hasProject,
    open,
    showKeyboardShortcuts,
    toggleSidebar,
    toggleChatPane,
    setZoom,
    back,
    forward,
    setDialog,
  } = wiring;
  return useMemo(
    () => ({
      ...projectActions,
      // Without a project there is nowhere to start a chat: Work offers to open or create one.
      newChat: () => (hasProject ? setDialog("newChat") : open("work")),
      openSettings: () => open("settings"),
      showKeyboardShortcuts,
      closeWindow: () => bridge.window.close(),
      quit: () => bridge.app.quit(),
      edit: (command) => bridge.edit(command),
      toggleSidebar,
      toggleChatPane,
      zoomReset: () => setZoom(() => DEFAULT_ZOOM),
      zoomIn: () => setZoom(zoomIn),
      zoomOut: () => setZoom(zoomOut),
      toggleFullScreen: () => bridge.window.toggleFullScreen(),
      reload: () => bridge.app.reload(),
      back,
      forward,
      open,
      showLogs: () => bridge.app.showLogs(),
      toggleDevTools: () => bridge.app.toggleDevTools(),
      clearCacheAndRestart: () => bridge.app.clearCacheAndRestart(),
      resetAppData: () => setDialog("resetAppData"),
      showAbout: () => setDialog("about"),
      checkForUpdates: () => setDialog("checkForUpdates"),
    }),
    [
      bridge,
      projectActions,
      hasProject,
      open,
      showKeyboardShortcuts,
      toggleSidebar,
      toggleChatPane,
      setZoom,
      back,
      forward,
      setDialog,
    ],
  );
}
