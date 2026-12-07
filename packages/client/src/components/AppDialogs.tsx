import { versionText } from "../app-info.ts";
import type { AppInfo, UpdatesBridge } from "../bridge.ts";
import { Button } from "./controls/Button.tsx";
import { Dialog } from "./Dialog.tsx";
import { RestartPrompt } from "./RestartPrompt.tsx";
import { UpdateCheckDialog } from "./UpdateCheckDialog.tsx";
import type { RestartToUpdate } from "./useRestartToUpdate.ts";

export interface AppDialogsProps {
  dialog: "about" | "resetAppData" | "checkForUpdates" | "restartToUpdate" | "newChat" | null;
  info: AppInfo | null;
  /** The host's updates, for Check for Updates (STORY-90); absent where Featra doesn't update itself. */
  updates?: UpdatesBridge;
  /** Restart to update, from the title bar or Check for Updates; asks first when agents are working (STORY-91). */
  restart: RestartToUpdate;
  onClose: () => void;
  onReset: () => void;
}

/**
 * The About, Reset App Data, Check for Updates and Restart to update dialogs (the new-chat one needs the project, so the
 * app shows it).
 */
export function AppDialogs({ dialog, info, updates, restart, onClose, onReset }: AppDialogsProps) {
  if (dialog === "checkForUpdates")
    return <UpdateCheckDialog updates={updates} onRestart={restart.request} onClose={onClose} />;
  if (dialog === "restartToUpdate") return <RestartPrompt restart={restart} onClose={onClose} />;
  if (dialog === "about") {
    return (
      <Dialog title="About Featra" onClose={onClose}>
        <p className="about-name">{info?.name ?? "Featra"}</p>
        <p>{versionText(info?.version ?? "…")}</p>
        <p>Released under the MIT licence.</p>
      </Dialog>
    );
  }
  if (dialog === "resetAppData") {
    return (
      <Dialog
        title="Reset App Data?"
        closeLabel="Cancel"
        onClose={onClose}
        actions={
          <Button
            variant="danger"
            onClick={() => {
              onClose();
              onReset();
            }}
          >
            Reset and Restart
          </Button>
        }
      >
        <p>Featra forgets its window layout, zoom and other stored settings, then restarts.</p>
        <p>Your projects and their files are not touched. Logs are kept.</p>
      </Dialog>
    );
  }
  return null;
}
