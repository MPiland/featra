import { sizeButtonFor, type FeatraBridge, type WindowState } from "../bridge.ts";
import { shortcutOf } from "../shortcuts.ts";
import type { MenuNode } from "../menu.ts";
import { AppMenu } from "./AppMenu.tsx";
import { Button } from "./controls/Button.tsx";
import { UpdateButton } from "./UpdateButton.tsx";
import type { RestartToUpdate } from "./useRestartToUpdate.ts";
import { BackIcon, CloseIcon, ForwardIcon, MaximizeIcon, MinimizeIcon, RestoreIcon, SidebarIcon } from "./icons.tsx";

export interface TitleBarProps {
  bridge: FeatraBridge;
  title: string;
  /** The current project's name, after the title. */
  project?: string | undefined;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  canGoBack: boolean;
  canGoForward: boolean;
  onBack: () => void;
  onForward: () => void;
  menu: readonly MenuNode[];
  windowState: WindowState;
  /** Restart to update and its wait for agents to finish (STORY-89, STORY-91). */
  restart: RestartToUpdate;
}

export function TitleBar(p: TitleBarProps) {
  const { platform } = p.bridge;
  const isMac = platform === "darwin";
  // macOS keeps its native traffic lights; a plain browser has no window to control.
  const ownWindowControls = platform === "win32" || platform === "linux";
  const size = sizeButtonFor(p.windowState, platform);
  return (
    <header className={isMac ? "titlebar mac" : "titlebar"}>
      <AppMenu nodes={p.menu} />
      <Button
        variant="ghost"
        className="tb"
        icon={<SidebarIcon />}
        label="Toggle sidebar"
        shortcut={shortcutOf("toggleSidebar", platform)}
        aria-expanded={!p.sidebarCollapsed}
        aria-controls="sidebar"
        onClick={p.onToggleSidebar}
      />
      <Button
        variant="ghost"
        className="tb"
        icon={<BackIcon />}
        label="Back"
        shortcut={shortcutOf("back", platform)}
        disabled={!p.canGoBack}
        onClick={p.onBack}
      />
      <Button
        variant="ghost"
        className="tb"
        icon={<ForwardIcon />}
        label="Forward"
        shortcut={shortcutOf("forward", platform)}
        disabled={!p.canGoForward}
        onClick={p.onForward}
      />
      {/* STORY-29 turns the title into the chat actions menu (rename, fork, export, move). */}
      <h1 className="ttl" id="view-title">
        {p.title}
      </h1>
      {p.project && <span className="ttl-proj">· {p.project}</span>}
      <span className="grow" />
      <UpdateButton restart={p.restart} />
      {/* STORY-26..28: pane toggles (changes, terminal, environment) go here. */}
      {ownWindowControls && (
        <>
          <span className="sep" aria-hidden="true" />
          <Button
            variant="ghost"
            className="tb"
            icon={<MinimizeIcon />}
            label="Minimize"
            onClick={() => p.bridge.window.minimize()}
          />
          <Button
            variant="ghost"
            className="tb"
            icon={size.icon === "restore" ? <RestoreIcon /> : <MaximizeIcon />}
            label={size.label}
            onClick={() => p.bridge.window.toggleMaximize()}
          />
          <Button
            variant="ghost"
            className="tb close"
            tipAt="end"
            icon={<CloseIcon />}
            label="Close window"
            tip="Close"
            shortcut={shortcutOf("closeWindow", platform)}
            onClick={() => p.bridge.window.close()}
          />
        </>
      )}
    </header>
  );
}
